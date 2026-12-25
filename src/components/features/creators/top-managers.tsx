// The Top managers page's cards: what two large groups own, captain and buy.
// Server components with no hooks: no client JavaScript. The rows, cards and
// tables are the Creators section's (creators.css); top-managers.module.css
// holds only the wide table and the evidence card.

import type { GroupView, ShareRow, TopManagersPage, TopTableRow } from "@/lib/top-managers";
import { cn } from "@/lib/utils";
import { Arrow, Player, posClass, signClass, Tile } from "./creators-ui";
import css from "./top-managers.module.css";

/** A share as text: "41%", and "under 1%" rather than a misleading 0. */
export const percentText = (value: number) => (value > 0 && value < 1 ? "<1%" : `${Math.round(value)}%`);

function ShareList({ group, id, title, rows, of, sign = 0, empty }: { group: string; id: string; title: string; rows: ShareRow[]; of: number; sign?: -1 | 0 | 1; empty: string }) {
  return (
    <section aria-labelledby={`${id} ${group}`} className="panel cr-card">
      <h4 id={id} className="kicker">
        <span className={signClass[sign]}>
          <Arrow sign={sign} />
        </span>
        {title}
      </h4>
      {rows.length ? (
        <ul className={cn("cr-rows", css.rows)}>
          {rows.map((p) => (
            <li key={p.name + p.club} className={posClass(p)}>
              <Tile player={p} />
              <span>
                <Player player={p} /> <small>{p.club}</small>
                <span className="bar">
                  <span style={{ width: `${p.percent}%` }} />
                </span>
              </span>
              <span>
                {percentText((100 * p.count) / of)}
                <small>{p.count === 1 ? "1 team" : `${p.count} teams`}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="cr-note mt-2">{empty}</p>
      )}
    </section>
  );
}

/** One group's captains and transfers. */
export function GroupWeek({ group }: { group: GroupView }) {
  return (
    <section aria-labelledby={`${group.id}-week`} className={css.group}>
      <h3 id={`${group.id}-week`}>
        {group.title} <small>{`${group.teams.toLocaleString("en-GB")} teams`}</small>
      </h3>
      <div className="cr-three">
        <ShareList group={`${group.id}-week`} id={`${group.id}-captains`} title="Captains" rows={group.captains} of={group.teams} empty="No captains counted." />
        {group.bought && group.sold && (
          <>
            <ShareList group={`${group.id}-week`} id={`${group.id}-bought`} title="Most bought" sign={1} rows={group.bought} of={group.movers} empty="Nobody made a transfer." />
            <ShareList group={`${group.id}-week`} id={`${group.id}-sold`} title="Most sold" sign={-1} rows={group.sold} of={group.movers} empty="Nobody made a transfer." />
          </>
        )}
      </div>
      {!group.bought && <p className="cr-note">Their transfers weren&apos;t counted for this gameweek.</p>}
    </section>
  );
}

/** The band's card: the players who matter most to the first group, by effective ownership. */
export function EffectiveCard({ top, of }: { top: TopManagersPage["top"]; of: string }) {
  const most = Math.max(100, ...top.map((t) => t.effective));
  return (
    <section aria-labelledby="most-effective" className="panel cr-card">
      <h2 id="most-effective" className="kicker">
        Highest effective ownership
      </h2>
      <p className="cr-note">{`Started plus captained, by ${of}`}</p>
      <ul className="cr-rows">
        {top.map(({ player, effective, overall }) => (
          <li key={player.name + player.club} className={posClass(player)}>
            <Tile player={player} />
            <span>
              <Player player={player} /> <small>{player.club}</small>
              <span className="bar">
                <span style={{ width: `${(100 * effective) / most}%` }} />
              </span>
            </span>
            <span>
              {`${effective}%`}
              <small>{`owned by ${Math.round(overall)}% overall`}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every widely owned player: everyone's ownership, then each group's, with effective ownership. */
export function GroupTable({ rows, groups }: { rows: TopTableRow[]; groups: GroupView[] }) {
  return (
    <div className="panel cr-card">
      <div className="scroll-x" tabIndex={0} role="group" aria-label="Ownership by group">
        <table aria-label="Ownership by group" className={cn("tbl", css.table)}>
          <thead>
            <tr>
              <th scope="col" rowSpan={2}>
                Player
              </th>
              <th scope="col" rowSpan={2} className="num">
                <span className={css.long}>Everyone</span>
                <span className={css.short}>All</span>
              </th>
              {groups.map((g) => (
                <th key={g.id} scope="colgroup" colSpan={2}>
                  {g.title}
                </th>
              ))}
            </tr>
            <tr>
              {groups.flatMap((g) => [
                <th key={`${g.id}-own`} scope="col" className="num">
                  Own<span className={css.long}>ed</span>
                </th>,
                <th key={`${g.id}-eo`} scope="col" className="num">
                  Eff<span className={css.long}>ective</span>
                </th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name + row.club}>
                <th scope="row">
                  <Player player={row} />
                  <small>{`${row.position} ${row.club}`}</small>
                </th>
                <td>{`${row.overall}%`}</td>
                {row.groups.map((g, i) => [<td key={`${i}o`}>{`${g.owned}%`}</td>, <td key={`${i}e`}>{`${g.effective}%`}</td>])}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Chips played this gameweek: each group's share beside everyone's. */
export function GroupChips({ chips, groups }: { chips: TopManagersPage["chips"]; groups: GroupView[] }) {
  return (
    <div className="panel cr-card">
      <div className="scroll-x" tabIndex={0} role="group" aria-label="Chips played by group">
        <table aria-label="Chips played by group" className={cn("tbl", css.table)}>
          <thead>
            <tr>
              <th scope="col">Chip</th>
              {groups.map((g) => (
                <th key={g.id} scope="col" className="num">
                  {g.title}
                </th>
              ))}
              <th scope="col" className="num">
                Everyone
              </th>
            </tr>
          </thead>
          <tbody>
            {chips.map((c) => (
              <tr key={c.chip}>
                <th scope="row">{c.chip}</th>
                {c.shares.map((s, i) => (
                  <td key={i}>{percentText(s)}</td>
                ))}
                <td>{c.everyone === null ? "—" : percentText(c.everyone)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
