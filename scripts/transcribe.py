"""Transcribes a podcast episode for the creator-calls capture (PLAN.md step 7).

    python3 scripts/transcribe.py <audio> <out.json> [--model base.en] [--prompt-file names.txt]

Writes {"version": 2, "segments": [{"start", "end", "text", "words": [[start, end, text], ...]}]},
times in seconds. The word times are what lets src/lib/creators/speakers.ts match
each word to a voice found by scripts/diarize.py; it also turns this into the
"[mm:ss] S1: text" lines the model reads. Needs ffmpeg and
`pip install faster-whisper`; the model downloads from Hugging Face on first
use. On two CPU cores base.en runs at about 16x real time.

The prompt file (optional) holds player names, which helps the model spell
them; the extraction step corrects the rest.
"""

import argparse
import json
import subprocess
import sys
import time

import numpy as np
from faster_whisper import WhisperModel


def decode(path: str) -> np.ndarray:
    """16 kHz mono float32 samples, decoded by ffmpeg (avoids PyAV version clashes)."""
    pcm = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", path, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("audio")
    parser.add_argument("out")
    parser.add_argument("--model", default="base.en")
    parser.add_argument("--prompt-file")
    args = parser.parse_args()

    prompt = None
    if args.prompt_file:
        with open(args.prompt_file, encoding="utf-8") as f:
            prompt = f.read().strip() or None

    started = time.time()
    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    segments, info = model.transcribe(decode(args.audio), initial_prompt=prompt, vad_filter=True, beam_size=1, word_timestamps=True)
    out = [
        {
            "start": round(s.start, 2),
            "end": round(s.end, 2),
            "text": s.text.strip(),
            "words": [[round(w.start, 2), round(w.end, 2), w.word] for w in s.words or []],
        }
        for s in segments
    ]
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"version": 2, "segments": out}, f, ensure_ascii=False)
    print(
        f"Transcribed {info.duration / 60:.1f} min of audio in {(time.time() - started) / 60:.1f} min.",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
