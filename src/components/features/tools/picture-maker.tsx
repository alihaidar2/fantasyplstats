"use client";

// A picture to post in a group chat, made in the browser and only when asked
// for: its frame, the list of what is on it, and the buttons that share,
// download or copy it. Nothing is uploaded, and it goes nowhere unless the
// visitor sends it. "Your season" and the Mini-league hub each say what their
// picture holds and how it is drawn; this is the one way either is made.

import * as React from "react";
import styles from "./season-card.module.css";

/** One drawing of the card: which card, and the picture. */
interface Picture {
  key: string;
  file: File;
  url: string;
}

export interface PicturePart<Id extends string> {
  id: Id;
  label: string;
  text: string;
}

const never = () => () => {};
const no = () => false;
let shares: boolean | null = null;
/** Whether the device's share sheet takes a picture. Asked once: it doesn't change. */
const canShareFiles = () => (shares ??= typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] }));
const canCopyImages = () => typeof ClipboardItem === "function" && typeof navigator.clipboard?.write === "function";

const BY_HAND = "Press and hold the picture (right-click on a computer) to save or copy it, or download it.";

export function PictureMaker<Id extends string>({
  id,
  title,
  lead,
  startLabel,
  cardKey,
  alt,
  enough,
  nothing = "Tick at least one figure.",
  draw,
  fileName,
  parts,
  without,
  onToggle,
  narrow = false,
}: Readonly<{
  /** The heading's id. */
  id: string;
  title: string;
  lead: string;
  /** The button that makes the first picture. */
  startLabel: string;
  /** Changes whenever the picture would: a new one is drawn then. */
  cardKey: string;
  alt: string;
  /** False when everything worth drawing has been left out. */
  enough: boolean;
  /** What the frame says then. */
  nothing?: string;
  /** Draws the card as it is now; null when the browser can't. */
  draw: () => Promise<Blob | null>;
  fileName: string;
  parts: readonly PicturePart<Id>[];
  without: ReadonlySet<Id>;
  onToggle: (id: Id) => void;
  /** The card is a narrow column: the list goes under the picture at every width. */
  narrow?: boolean;
}>) {
  const maker = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [picture, setPicture] = React.useState<Picture | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [said, setSaid] = React.useState("");
  const sharing = React.useSyncExternalStore(never, canShareFiles, no);
  const copying = React.useSyncExternalStore(never, canCopyImages, no);
  // The newest way to draw, for the drawing that `cardKey` starts.
  const latest = React.useRef({ draw, fileName });
  React.useEffect(() => {
    latest.current = { draw, fileName };
  });

  // Draws the card as it is now; a drawing that finishes after a newer one was asked for is dropped.
  React.useEffect(() => {
    if (!open || !enough) return;
    let current = true;
    void (async () => {
      let blob: Blob | null = null;
      try {
        blob = await latest.current.draw();
      } catch {
        // Said below.
      }
      if (!current) return;
      setFailed(!blob);
      if (!blob) return;
      const file = new File([blob], latest.current.fileName, { type: "image/png" });
      setPicture({ key: cardKey, file, url: URL.createObjectURL(blob) });
    })();
    return () => {
      current = false;
    };
  }, [open, enough, cardKey]);

  // Each picture is let go once another has taken its place.
  const url = picture?.url;
  React.useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const ready = picture !== null && picture.key === cardKey && enough && !failed;
  // Between two drawings the buttons wait without fading, so a tick doesn't make them blink.
  const dim = picture && enough && !failed ? "" : "opacity-60";
  const start = () => {
    setOpen(true);
    // The button goes, so focus moves to what takes its place.
    requestAnimationFrame(() => maker.current?.focus({ preventScroll: true }));
  };
  const toggle = (part: Id) => {
    setSaid("");
    onToggle(part);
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
    <section aria-labelledby={id} className="panel min-w-0 p-[18px] md:p-6">
      <h3 id={id} className="kicker">
        {title}
      </h3>
      <p className="mt-1.5 max-w-prose text-[15px] leading-normal text-fg2">{lead}</p>
      {!open ? (
        <button type="button" className="btn btn-brand mt-4" onClick={start}>
          {startLabel}
        </button>
      ) : (
        <div ref={maker} role="group" aria-label="Your picture" tabIndex={-1} className={`mt-4 grid items-start gap-5 outline-none ${narrow ? "" : "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-7"}`}>
          <div className="mx-auto w-full max-w-[440px]">
            <div className={styles.frame} aria-busy={!ready && enough && !failed}>
              {picture && enough && !failed ? (
                // A picture made a moment ago in this browser: there is nothing for next/image to do.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={picture.url} alt={alt} width={1080} height={1350} />
              ) : (
                <p className="max-w-[28ch] text-center text-[15px] text-fg2">
                  {!enough ? nothing : failed ? "Your browser couldn't make the picture. Reload the page to try again." : "Making the picture…"}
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
