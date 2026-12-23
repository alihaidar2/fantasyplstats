import type { ReactNode } from "react";

export interface Figure {
  label: ReactNode;
  value: ReactNode;
  /** A line under the figure. */
  note?: ReactNode;
  /** The figure is a name, set smaller than a number. */
  word?: boolean;
}

/**
 * A page's key figures as one divided card (`.strip` in globals.css): three
 * across on phones (two when there are two or four), one line from lg. Render
 * it straight after `<Band overlap>` and it straddles the band's lower edge,
 * as on the home page. No hooks, so server and client components can use it.
 *
 * For cells that aren't a plain figure (a form field, a link), write the
 * markup yourself: `<dl className="strip"><div><dt/><dd/><dd/></div>...</dl>`.
 */
export function Strip({
  label,
  figures,
  className,
}: Readonly<{ label: string; figures: readonly Figure[]; className?: string }>) {
  return (
    <dl aria-label={label} className={className ? `strip ${className}` : "strip"}>
      {figures.map((f, i) => (
        <div key={i}>
          <dt>{f.label}</dt>
          <dd className={f.word ? "word" : undefined}>{f.value}</dd>
          {f.note && <dd>{f.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
