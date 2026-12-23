import { Shirt } from "@/components/common/shirt";
import type { FormationView } from "@/lib/stats/matches";
import { md } from "./md";

/**
 * FPL's team of the week as shirts on a pitch, for the gameweek page's band:
 * the goalkeeper at the top, under the goal, as on the squad planner. Each
 * line is a list under its own visually hidden heading. A player is a shirt,
 * a white name plate and their points; the players take their styles from the
 * pitch (`pitch` in md.module.css) to keep the markup of each page small.
 */
export default function TeamOfTheWeek({ team }: Readonly<{ team: FormationView }>) {
  const hasTop = team.lines.some((l) => l.players.some((p) => p.top));
  return (
    <section aria-labelledby="team-of-the-week">
      <div className={md.pitchnote}>
        <h2 id="team-of-the-week" className="text-[19px] font-[750] tracking-[-0.02em]">
          Team of the week
        </h2>
        <p>
          {team.formation} · {team.totalPoints} points{hasTop && " · ★ player of the week"}
        </p>
      </div>
      <div className={md.pitch}>
        {team.lines.map((line) => (
          <div key={line.line}>
            <h3 className="sr-only">{line.label}</h3>
            <ul>
              {line.players.map((p) => (
                <li key={p.id}>
                  <a href={p.path}>
                    <Shirt club={p.team} size={46} />
                    <span>
                      {p.top && (
                        <>
                          <span aria-hidden>★ </span>
                          <span className="sr-only">Player of the week: </span>
                        </>
                      )}
                      {p.name}
                    </span>
                    <b>
                      <small>{p.team}</small> {p.points}
                      <span className="sr-only"> points</span>
                    </b>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
