"""Finds who speaks when in a podcast episode, for the creator-calls capture (PLAN.md step 7).

    python3 scripts/diarize.py <audio> <out.json>

Writes {"version": 1, "model": ..., "turns": [[start, end, speaker], ...]}: times
in seconds, speakers numbered from 0. Turns overlap where people talk over each
other. src/lib/creators/speakers.ts puts the labels on the transcript lines.

Two models, because neither is enough alone:

1. When: NVIDIA's Nemotron 3 Diarization finds the turns, to a few hundredths of
   a second. It names the voices too, but it mixed up two hosts who sound alike.
2. Who: a speaker-embedding model (3D-Speaker's CAM++) turns each few seconds of
   a turn into a voice fingerprint, and the fingerprints are grouped. Nobody says
   how many people there are, and nothing about a voice is kept after the run:
   the output only has times and numbers.

Both download from Hugging Face without an account, pinned to one revision:
Nemotron in onnx-community's 8-bit ONNX export (about 120 MB, OpenMDW-1.1
licence) and CAM++ (about 30 MB, Apache-2.0). Needs ffmpeg and
`pip install sherpa-onnx scipy onnxruntime huggingface_hub`.

Nemotron reads 30 seconds at a time, and at each step is also shown a cache of
the clearest frames of every speaker so far. The export leaves that cache to the
caller, so mel_features and SpeakerCache below are numpy versions of the ones in
Hugging Face Transformers (models/nemotron3_diarization and
models/nemotron_asr_streaming, Apache-2.0, Copyright 2026 The HuggingFace Inc.
team), for one recording at a time.
"""

import argparse
import json
import math
import os
import subprocess
import sys
import time

import numpy as np

REPO = "onnx-community/Nemotron-3-Diarization-ONNX"
REVISION = "353b6f8ad2cac3580e982d7fbdf0a010786b0406"
MODEL_FILES = ("onnx/model_quantized.onnx", "onnx/model_quantized.onnx_data")
VOICE_REPO = "csukuangfj/speaker-embedding-models"
VOICE_REVISION = "7829dca2f727a909e19d85983779c16db91a8f98"
VOICE_FILE = "3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx"

# Fingerprints are taken from pieces of about this many seconds, so a change of
# speaker that the turns missed can still show.
PIECE_SECONDS = 3.0
# A piece starts a group only if it is this long and one person speaks for this much of it.
CLEAR_SECONDS = 1.5
CLEAR_SHARE = 0.8
# Shorter ones are matched to a group, but below this there is too little voice to go by.
MATCH_SECONDS = 0.5
# Groups further apart than this (average cosine distance) are different people.
# On three-host pods anything from 0.45 to 0.55 separated the hosts; higher puts
# similar voices together, which is the mistake that matters, lower only splits one.
SAME_VOICE_DISTANCE = 0.5
# A laugh or a clipped phrase can sound like nobody. A group with less speech than
# STRAY_SECONDS joins a bigger one that Nemotron heard as the same voice, if it
# sounds at least this much like it and clearly less like any other such group.
STRAY_SECONDS = 20.0
STRAY_LIKENESS = 0.25
STRAY_MARGIN = 0.1

SAMPLE_RATE = 16000
HOP = 160
N_FFT = 512
WINDOW = 400
MELS = 128
PREEMPHASIS = 0.97

# The model's own settings (config.json), in encoder frames of 80 ms: its
# offline mode, the most accurate one.
STACK = 8  # 10 ms mel frames per encoder frame
CHUNK = 340
LOOKAHEAD = 40
FIFO = 40
CACHE = 264
CACHE_UPDATE = 300
SPEAKERS = 8
SILENCE_FRAMES = 1
SCORE_THRESHOLD = 0.25
LATEST_BOOST = 0.05
_BUDGET = CACHE // SPEAKERS - SILENCE_FRAMES
MIN_POSITIVE = math.floor(_BUDGET * 0.5)
STRONG_BOOSTED = math.floor(_BUDGET * 0.75)
WEAK_BOOSTED = math.floor(_BUDGET * 1.5)

FRAME_SECONDS = HOP / SAMPLE_RATE


def decode(path: str) -> np.ndarray:
    """16 kHz mono float32 samples, decoded by ffmpeg."""
    pcm = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", path, "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "s16le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0


def _mel_filters() -> np.ndarray:
    """Slaney-scale, area-normalised triangular filters, (N_FFT // 2 + 1, MELS)."""
    linear_hz = 200.0 / 3
    log_step = math.log(6.4) / 27

    def to_hz(mel: np.ndarray) -> np.ndarray:
        return np.where(mel < 15, mel * linear_hz, 1000.0 * np.exp(log_step * (mel - 15)))

    top = 15 + math.log(SAMPLE_RATE / 2 / 1000.0) / log_step
    edges = to_hz(np.linspace(0, top, MELS + 2))
    bins = np.linspace(0, SAMPLE_RATE / 2, N_FFT // 2 + 1)[:, None]
    rising = (bins - edges[:-2]) / (edges[1:-1] - edges[:-2])
    falling = (edges[2:] - bins) / (edges[2:] - edges[1:-1])
    filters = np.maximum(0, np.minimum(rising, falling)) * (2.0 / (edges[2:] - edges[:-2]))
    return filters.astype(np.float32)


def mel_features(samples: np.ndarray, block: int = 6000) -> np.ndarray:
    """Log-mel spectrogram, one row of MELS per 10 ms, worked out a minute at a time."""
    frames = len(samples) // HOP
    emphasised = np.append(samples[:1], samples[1:] - PREEMPHASIS * samples[:-1])
    padded = np.pad(emphasised, (N_FFT // 2, N_FFT))
    window = np.zeros(N_FFT, np.float32)
    left = (N_FFT - WINDOW) // 2
    window[left : left + WINDOW] = np.hanning(WINDOW)
    filters = _mel_filters()
    out = np.empty((frames, MELS), np.float32)
    for start in range(0, frames, block):
        rows = np.arange(start, min(start + block, frames))
        windows = padded[rows[:, None] * HOP + np.arange(N_FFT)] * window
        power = np.abs(np.fft.rfft(windows, axis=1)) ** 2
        out[rows] = np.log(power @ filters + 2.0**-24)
    return out


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


def _top_rows(scores: np.ndarray, count: int) -> np.ndarray:
    return np.argpartition(-scores, count - 1, axis=0)[:count]


class SpeakerCache:
    """The frames shown again at every step: the clearest of each speaker, then the latest."""

    def __init__(self, silence: np.ndarray):
        self.silence = silence
        self.embeds = np.zeros((0, silence.shape[0]), np.float32)
        self.probs = np.zeros((0, SPEAKERS), np.float32)
        self.fifo = np.zeros((0, silence.shape[0]), np.float32)
        self.compressed = False

    def frames(self) -> np.ndarray:
        return np.concatenate([self.embeds, self.fifo])

    def update(self, chunk: np.ndarray, probs: np.ndarray) -> None:
        """Adds a step's chunk (without its look-ahead). `probs` covers frames() and then the chunk."""
        cached = len(self.embeds)
        fifo = np.concatenate([self.fifo, chunk])
        if len(fifo) > FIFO:
            popped = min(max(CACHE_UPDATE, len(fifo) - FIFO), len(fifo))
            # Until it is first compressed the cache is the start of the episode,
            # and this step's probabilities for it are better than the stored ones.
            stored = self.probs if self.compressed else probs[:cached]
            self.embeds = np.concatenate([self.embeds, fifo[:popped]])
            self.probs = np.concatenate([stored, probs[cached : cached + popped]])
            fifo = fifo[popped:]
            if len(self.embeds) > CACHE:
                self._compress()
        self.fifo = fifo

    def _compress(self) -> None:
        """Keeps the CACHE most telling frames, grouped by speaker and in time order within one."""
        probs = self.probs
        count = len(probs)
        log_p = np.log(np.maximum(probs, SCORE_THRESHOLD))
        log_not = np.log(np.maximum(1.0 - probs, SCORE_THRESHOLD))
        # High where this speaker talks and nobody else does.
        scores = log_p - log_not + log_not.sum(axis=1, keepdims=True) - math.log(0.5)
        speech = probs > 0.5
        scores[~speech] = -np.inf
        positive = scores > 0
        enough = positive.sum(axis=0, keepdims=True) >= MIN_POSITIVE
        scores[~positive & speech & enough] = -np.inf
        scores[CACHE:] += LATEST_BOOST
        for boosted, boost in ((STRONG_BOOSTED, 2 * math.log(2)), (WEAK_BOOSTED, math.log(2))):
            rows = _top_rows(scores, boosted)
            scores[rows, np.arange(SPEAKERS)] += boost
        # Every speaker also keeps a slot of silence, stored as row `count`.
        scores = np.concatenate([scores, np.full((SILENCE_FRAMES, SPEAKERS), np.inf, scores.dtype)])
        flat = scores.T.reshape(-1)
        best = _top_rows(flat, CACHE)
        picked = np.sort(best[flat[best] > -np.inf]) % (count + SILENCE_FRAMES)
        rows = np.concatenate([np.minimum(picked, count), np.full(CACHE - len(picked), count, picked.dtype)])
        self.embeds = np.concatenate([self.embeds, self.silence[None]])[rows]
        self.probs = np.concatenate([probs, np.zeros((1, SPEAKERS), probs.dtype)])[rows]
        self.compressed = True


def speaker_logits(session, mel: np.ndarray) -> np.ndarray:
    """One row of SPEAKERS logits per 10 ms."""
    step = CHUNK * STACK
    out = []
    cache = None
    for start in range(0, len(mel), step):
        features = mel[start : start + step + LOOKAHEAD * STACK]
        cached = np.zeros((0, 512), np.float32) if cache is None else cache.frames()
        total = len(cached) + math.ceil(len(features) / STACK)
        logits, embeds, silence = session.run(
            ["logits", "chunk_embeds", "silence_embeds"],
            {
                "input_features": features[None],
                "cached_embeds": cached[None],
                "attention_mask": np.ones((1, total), np.int64),
            },
        )
        if cache is None:
            cache = SpeakerCache(silence)
        logits = logits[0].reshape(total, STACK, SPEAKERS)
        chunk = embeds[0][:CHUNK]
        cache.update(chunk, _sigmoid(logits).mean(axis=1))
        out.append(logits[len(cached) : len(cached) + len(chunk)].reshape(-1, SPEAKERS))
    return np.concatenate(out)[: len(mel)]


def turns_of(logits: np.ndarray) -> list[list[float]]:
    """[start, end, speaker] for every stretch where a speaker is more likely talking than not."""
    turns = []
    for speaker in range(logits.shape[1]):
        active = np.concatenate([[False], logits[:, speaker] > 0, [False]])
        edges = np.flatnonzero(active[1:] != active[:-1]).reshape(-1, 2)
        turns += [[round(s * FRAME_SECONDS, 2), round(e * FRAME_SECONDS, 2), speaker] for s, e in edges.tolist()]
    return sorted(turns)


def pieces_of(turns: list[list[float]], seconds: float) -> list[tuple[float, float, int, float]]:
    """(start, end, speaker, share of it with nobody else talking) for each turn, cut to about PIECE_SECONDS."""
    talking = np.zeros(int(seconds * 100) + 2, np.int32)
    for start, end, _ in turns:
        talking[round(start * 100) : round(end * 100)] += 1
    pieces = []
    for start, end, speaker in turns:
        edges = np.linspace(start, end, max(1, round((end - start) / PIECE_SECONDS)) + 1)
        for a, b in zip(edges[:-1], edges[1:]):
            alone = talking[round(a * 100) : round(b * 100)] == 1
            pieces.append((float(a), float(b), int(speaker), float(alone.mean()) if len(alone) else 0.0))
    return pieces


def regroup(turns: list[list[float]], seconds: float, fingerprint) -> list[list[float]]:
    """The turns with speakers told apart by voice. `fingerprint(start, end)` is a unit vector."""
    from scipy.cluster.hierarchy import fcluster, linkage

    pieces = pieces_of(turns, seconds)
    clear = [i for i, (a, b, _, alone) in enumerate(pieces) if b - a >= CLEAR_SECONDS and alone >= CLEAR_SHARE]
    if len(clear) < 2:
        return turns
    prints = np.stack([fingerprint(*pieces[i][:2]) for i in clear])
    groups = fcluster(linkage(prints, "average", metric="cosine"), SAME_VOICE_DISTANCE, "distance")
    speaker_of = dict(zip(clear, groups.tolist()))
    centres = {g: prints[groups == g].mean(axis=0) for g in set(speaker_of.values())}
    centres = {g: centre / np.linalg.norm(centre) for g, centre in centres.items()}

    spoken: dict[int, float] = {}
    voices_in: dict[int, set[int]] = {}
    for i, g in speaker_of.items():
        spoken[g] = spoken.get(g, 0.0) + pieces[i][1] - pieces[i][0]
        voices_in.setdefault(pieces[i][2], set()).add(g)
    main = {g for g, time_spoken in spoken.items() if time_spoken >= STRAY_SECONDS}
    joins = {}
    for i, g in speaker_of.items():
        if g in main:
            continue
        likeness = sorted(((float(centres[g] @ centres[m]), m) for m in main & voices_in[pieces[i][2]]), reverse=True)
        runner_up = likeness[1][0] if len(likeness) > 1 else -1.0
        if likeness and likeness[0][0] >= max(STRAY_LIKENESS, runner_up + STRAY_MARGIN):
            joins[i] = likeness[0][1]
    speaker_of |= joins

    # The rest are short or talked over: match each to the people that Nemotron
    # heard as the same voice, by sound, or by who of them spoke nearest in time.
    heard_as: dict[int, list[int]] = {}
    for i in clear:
        heard_as.setdefault(pieces[i][2], []).append(i)
    spare = max(centres) + 1
    out = []
    for i, (a, b, voice, _) in enumerate(pieces):
        speaker = speaker_of.get(i)
        if speaker is None:
            near = heard_as.get(voice)
            if not near:
                speaker = spare + voice
            elif b - a >= MATCH_SECONDS:
                sound = fingerprint(a, b)
                speaker = max({speaker_of[j] for j in near}, key=lambda g: float(sound @ centres[g]))
            else:
                speaker = speaker_of[min(near, key=lambda j: max(pieces[j][0] - b, a - pieces[j][1], 0))]
        # Pieces of one turn by one person are one turn again.
        if out and out[-1][2] == speaker and out[-1][3] == voice and a - out[-1][1] < 0.005:
            out[-1][1] = b
        else:
            out.append([a, b, speaker, voice])
    numbers: dict[int, int] = {}
    return [[round(a, 2), round(b, 2), numbers.setdefault(g, len(numbers))] for a, b, g, _ in sorted(out)]


def load_nemotron():
    import onnxruntime
    from huggingface_hub import hf_hub_download

    graph, _ = [hf_hub_download(REPO, name, revision=REVISION) for name in MODEL_FILES]
    options = onnxruntime.SessionOptions()
    # Left alone it starts one thread per physical core, which on a hosted runner is half of them.
    options.intra_op_num_threads = os.cpu_count() or 1
    return onnxruntime.InferenceSession(graph, options, providers=["CPUExecutionProvider"])


def load_fingerprint(samples: np.ndarray):
    import sherpa_onnx
    from huggingface_hub import hf_hub_download

    model = hf_hub_download(VOICE_REPO, VOICE_FILE, revision=VOICE_REVISION)
    extractor = sherpa_onnx.SpeakerEmbeddingExtractor(
        sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=model, num_threads=os.cpu_count() or 1)
    )

    def fingerprint(start: float, end: float) -> np.ndarray:
        stream = extractor.create_stream()
        stream.accept_waveform(SAMPLE_RATE, samples[int(start * SAMPLE_RATE) : int(end * SAMPLE_RATE)])
        stream.input_finished()
        vector = np.array(extractor.compute(stream), np.float32)
        return vector / np.linalg.norm(vector)

    return fingerprint


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("audio")
    parser.add_argument("out")
    args = parser.parse_args()

    samples = decode(args.audio)
    if len(samples) < SAMPLE_RATE:
        raise ValueError("less than a second of audio")
    nemotron, fingerprint = load_nemotron(), load_fingerprint(samples)
    started = time.time()
    turns = turns_of(speaker_logits(nemotron, mel_features(samples)))
    turns = regroup(turns, len(samples) / SAMPLE_RATE, fingerprint)
    # Written beside the output and moved, so a half-written file is never read.
    partial = f"{args.out}.part"
    with open(partial, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "model": f"{REPO}@{REVISION[:12]} {VOICE_FILE}@{VOICE_REVISION[:12]}", "turns": turns}, f)
    os.replace(partial, args.out)
    print(
        f"Found {len({t[2] for t in turns})} voices in {len(samples) / SAMPLE_RATE / 60:.1f} min of audio "
        f"in {(time.time() - started) / 60:.1f} min.",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
