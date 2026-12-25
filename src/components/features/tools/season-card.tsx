"use client";

// "Share your season" on /tools/season/: a picture of the season to post in a
// group chat. It is made in the browser, and only when asked for: nothing is
// uploaded, and it goes nowhere unless the visitor sends it. What it says is
// src/lib/stats/season-card.ts's, read from the page's own review.

import * as React from "react";
import { cardAlt, cardOptions, hasFigures, seasonCard, type CardPartId } from "@/lib/stats/season-card";
import type { SeasonReview } from "@/lib/stats/season-review";
import styles from "./season-card.module.css";

/** One drawing of the card: which card, and the picture. */
interface Picture {
  key: string;
  file: File;
  url: string;
}

const never = () => () => {};
const no = () => false;
let shares: boolean | null = null;
/** Whether the device's share sheet takes a picture. Asked once: it doesn't change. */
const canShareFiles = () => (shares ??= typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] }));
const canCopyImages = () => typeof ClipboardItem === "function" && typeof navigator.clipboard?.write === "function";

const BY_HAND = "Press and hold the picture (right-click on a computer) to save or copy it, or download it.";

export function SeasonCard({ review, season, example }: Readonly<{ review: SeasonReview; season: string; example: boolean }>) {
  const maker = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [without, setWithout] = React.useState<ReadonlySet<CardPartId>>(new Set());
  const [picture, setPicture] = React.useState<Picture | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [said, setSaid] = React.useState("");
  const sharing = React.useSyncExternalStore(never, canShareFiles, no);
  const copying = React.useSyncExternalStore(never, canCopyImages, no);

  const card = React.useMemo(() => seasonCard(review, { season, example, without }), [review, season, example, without]);
  const parts = React.useMemo(() => cardOptions(seasonCard(review, { season, example })), [review, season, example]);
  const enough = hasFigures(card);
  const key = JSON.stringify(card);

  // Draws the card as it is now; a drawing that finishes after a newer one was asked for is dropped.
  React.useEffect(() => {
    if (!open || !enough) return;
    let current = true;
    void (async () => {
      let blob: Blob | null = null;
      try {
        const { drawSeasonCard } = await import("./season-card-draw");
        blob = await drawSeasonCard(card);
      } catch {
        // Said below.
      }
      if (!current) return;
      setFailed(!blob);
      if (!blob) return;
      const file = new File([blob], `${example ? "example" : "my"}-fpl-season-gw${review.through}.png`, { type: "image/png" });
      setPicture({ key, file, url: URL.createObjectURL(blob) });
    })();
    return () => {
      current = false;
    };
  }, [open, enough, card, key, example, review.through]);

  // Each picture is let go once another has taken its place.
  const url = picture?.url;
  React.useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const ready = picture !== null && picture.key === key && enough && !failed;
  // Between two drawings the buttons wait without fading, so a tick doesn't make them blink.
  const dim = picture && enough && !failed ? "" : "opacity-60";
  const start = () => {
    setOpen(true);
    // The button goes, so focus moves to what takes its place.
    requestAnimationFrame(() => maker.current?.focus({ preventScroll: true }));
  };
  const toggle = (id: CardPartId) => {
    setSaid("");
    setWithout((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const share = async () => {
    if (!picture) return;
    try {
      await navigator.share({ files: [picture.file] });
      setSaid("");
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setSaid(`Your browser couldn't share it. ${BY_HAND}`);
    }
  };
  const copy = async () => {
    if (!picture) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": picture.file })]);
      setSaid("Copied. Paste it into your chat.");
    } catch {
      setSaid(`Your browser didn't allow that. ${BY_HAND}`);
    }
  };

  return (
    <section aria-labelledby="share-season" className="panel min-w-0 p-[18px] md:p-6">
      <h3 id="share-season" className="kicker">
        {example ? "Share your season as a picture" : "Share your season"}
      </h3>
      <p className="mt-1.5 max-w-prose text-[15px] leading-normal text-fg2">
        {example
          ? "Your own season can be made into a picture for your group chat. Try it with the made-up team: its picture says it is an example."
          : "A picture of these figures for your group chat. It is made in your browser and goes nowhere unless you send it."}
      </p>
      {!open ? (
        <button type="button" className="btn btn-brand mt-4" onClick={start}>
          {example ? "Make the example picture" : "Make my picture"}
        </button>
      ) : (
        <div ref={maker} role="group" aria-label="Your picture" tabIndex={-1} className="mt-4 grid items-start outline-none gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-7">
          <div className="mx-auto w-full max-w-[440px]">
            <div className={styles.frame} aria-busy={!ready && enough && !failed}>
              {picture && enough && !failed ? (
                // A picture made a moment ago in this browser: there is nothing for next/image to do.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={picture.url} alt={cardAlt(card)} width={1080} height={1350} />
              ) : (
                <p className="max-w-[28ch] text-center text-[15px] text-fg2">
                  {!enough ? "Tick at least one figure." : failed ? "Your browser couldn't make the picture. Reload the page to try again." : "Making the picture…"}
                </p>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {sharing && (
                <button type="button" className={`btn btn-brand ${dim} max-sm:flex-1`} disabled={!ready} onClick={() => void share()}>
                  Share…
                </button>
              )}
              {ready ? (
                <a href={picture.url} download={picture.file.name} className={`btn max-sm:flex-1 ${sharing ? "" : "btn-brand"}`}>
                  Download PNG
                </a>
              ) : (
                <button type="button" disabled className={`btn ${dim} max-sm:flex-1 ${sharing ? "" : "btn-brand"}`}>
                  Download PNG
                </button>
              )}
              {copying && (
                <button type="button" className={`btn ${dim} max-sm:flex-1`} disabled={!ready} onClick={() => void copy()}>
                  Copy image
                </button>
              )}
            </div>
            <p role="status" className="mt-3 min-h-[1.5em] max-w-prose text-[15px] leading-normal text-fg2">
              {said}
            </p>
          </div>
          <fieldset className="min-w-0">
            <legend className="text-[15px] font-[650]">On the picture</legend>
            <ul className="mt-1.5">
              {parts.map((part) => (
                <li key={part.id}>
                  <label className={styles.part}>
                    <input type="checkbox" checked={!without.has(part.id)} onChange={() => toggle(part.id)} />
                    <span className="min-w-0 wrap-anywhere">
                      <span className="font-[650]">{part.label}</span> <bdi className="text-subtle tabular-nums">{part.text}</bdi>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </div>
      )}
    </section>
  );
}
