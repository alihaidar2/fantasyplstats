import type { ReactNode } from "react";

/**
 * The green band every page starts with: the page's one <h1>, an optional lead
 * line, actions and a slot on the right. Render it as the page's first element.
 * Its grass spans the window behind the centred column (`.band` in globals.css),
 * and everything in it is white on green.
 *
 * - `crumb`: a line over the title, a way back or where the page sits.
 * - `lead`: one or two sentences. Links in it are underlined in white, so give
 *   them no colour classes.
 * - `actions`: `btn` links. `btn-brand` is the white main button (one per
 *   page); the others are quiet.
 * - `aside`: the page's "one main thing" on the right (a search field, the
 *   next fixtures, a pitch). It drops under the title on narrow screens.
 * - `after`: more for the left column that belongs after the main thing on a
 *   narrow screen (the planner's rules and share buttons go under its pitch).
 *   Beside the slot on wide screens, under it on narrow ones.
 * - `children`: anything else under the lead (chips, a status line).
 * - `overlap`: the element after the band (the figure strip, `<Strip>`) starts
 *   on the grass and straddles the band's lower edge.
 *
 * A white card on the grass is a `panel`: inside one, text, buttons, chips and
 * focus rings are a card's, not the band's.
 *
 * A title of more than 30 characters is set a size smaller; `long` forces
 * that either way.
 */
export function Band({
  title,
  lead,
  crumb,
  actions,
  aside,
  after,
  long,
  overlap,
  children,
}: Readonly<{
  title: ReactNode;
  lead?: ReactNode;
  crumb?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  after?: ReactNode;
  long?: boolean;
  overlap?: boolean;
  children?: ReactNode;
}>) {
  const isLong = long ?? (typeof title === "string" && title.length > 30);
  return (
    <div className={overlap ? "band band-overlap" : "band"}>
      <div>
        {crumb && <div className="crumb">{crumb}</div>}
        <h1 className={isLong ? "long" : undefined}>{title}</h1>
        {lead && (typeof lead === "string" ? <p className="lead">{lead}</p> : <div className="lead">{lead}</div>)}
        {children}
        {actions && <div className="actions">{actions}</div>}
      </div>
      {aside && <div className="band-aside">{aside}</div>}
      {after && <div className="band-after">{after}</div>}
    </div>
  );
}
