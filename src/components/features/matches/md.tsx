// Shared pieces of the fixtures, gameweek, match, club, live and points pages
// in the Matchday design. No hooks and no Next.js imports, so server and
// client components can both use them and they ship no JavaScript of their
// own. Their styles are in md.module.css.

import type { ReactNode } from "react";
import { Shirt } from "@/components/common/shirt";
import s from "./md.module.css";

export { s as md };
// The fixture cells and the figure strip are the whole site's (src/components/common).
export { Fx, FxKey, fdr, type FxFixture } from "@/components/common/fx";
export { Strip, type Figure } from "@/components/common/strip";

/**
 * A club as its shirt and its name. The shirt is decoration, so the name (or
 * the code, on phones, when `short` is given too) is always beside it. With
 * `href` the name is a plain link (club pages have no prefetch files).
 */
export function Club({
  code,
  name,
  short,
  href,
  size,
  reverse,
  codeOnly,
}: Readonly<{
  /** The club's FPL short name, for its shirt ("ARS"). */
  code: string;
  /** The text beside the shirt. */
  name: string;
  /** Show this on phones instead of `name` (which becomes its tooltip there). */
  short?: string;
  href?: string;
  size?: number;
  /** Name first, then the shirt (the home side of a score). */
  reverse?: boolean;
  /** Show `short` at every width, where there is no room for the name. */
  codeOnly?: boolean;
}>) {
  const text = short && codeOnly ? (
    <abbr title={name}>{short}</abbr>
  ) : short ? (
    <>
      <span className={s.full}>{name}</span>
      <abbr title={name}>{short}</abbr>
    </>
  ) : (
    name
  );
  const shirt = <Shirt club={code} size={size} />;
  const label = href ? <a href={href}>{text}</a> : <span>{text}</span>;
  return (
    <span className={s.club}>
      {reverse ? label : shirt}
      {reverse ? shirt : label}
    </span>
  );
}

/** A card with its title, an optional note under it and something in its corner. */
export function Card({
  id,
  title,
  note,
  corner,
  className = "",
  children,
}: Readonly<{
  id: string;
  title: ReactNode;
  note?: ReactNode;
  corner?: ReactNode;
  className?: string;
  children: ReactNode;
}>) {
  return (
    <section aria-labelledby={id} className={`panel ${s.card} ${className}`}>
      <header>
        <h2 id={id} className="kicker">
          {title}
        </h2>
        {corner}
        {note && <p>{note}</p>}
      </header>
      {children}
    </section>
  );
}

/** A titled group of cards, on the page itself. */
export function Group({
  id,
  title,
  note,
  children,
}: Readonly<{ id: string; title: ReactNode; note?: ReactNode; children: ReactNode }>) {
  return (
    <section aria-labelledby={id} className={s.group}>
      <header>
        <h2 id={id} className="sec-title">
          {title}
        </h2>
        {note && <p>{note}</p>}
      </header>
      {children}
    </section>
  );
}

/** A plain message in a card: an empty state. */
export function Message({ title, children }: Readonly<{ title: string; children?: ReactNode }>) {
  return (
    <div className={`panel ${s.card}`}>
      <p className="text-[19px] leading-tight font-[750] tracking-[-0.02em]">{title}</p>
      {children && <div className="mt-2 max-w-prose text-base leading-normal text-fg2">{children}</div>}
    </div>
  );
}

const OUTCOME = { W: "fdr-2", D: "fdr-3", L: "fdr-4" } as const;
const OUTCOME_WORD = { W: "won", D: "drew", L: "lost" } as const;

/** One W, D or L square. The letter carries the meaning; the tint only helps. */
export function Wdl({ outcome }: Readonly<{ outcome: keyof typeof OUTCOME }>) {
  return (
    <span className={`${s.wdl} ${OUTCOME[outcome]}`}>
      <span aria-hidden>{outcome}</span>
      <span className="sr-only">{OUTCOME_WORD[outcome]}</span>
    </span>
  );
}

/** The last results, oldest first (the newest is ringed), read out whole to screen readers. */
export function Form({
  form,
  label,
  onBand,
}: Readonly<{ form: readonly (keyof typeof OUTCOME)[]; label: string; onBand?: boolean }>) {
  if (form.length === 0) return <span className={s.muted0}>—</span>;
  return (
    <span role="img" aria-label={label} title={label} className={onBand ? `${s.form} ${s.onband}` : s.form}>
      {form.map((o, i) => (
        <span key={i} className={OUTCOME[o]}>
          {o}
        </span>
      ))}
    </span>
  );
}
