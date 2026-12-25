"use client";

import * as Slider from "@radix-ui/react-slider";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useEarlyChoice } from "@/hooks/use-early-choice";
import { AvailabilityFlag } from "@/components/common/availability-flag";
import { Fx, FxKey } from "@/components/common/fx";
import { Shirt } from "@/components/common/shirt";
import { Band } from "@/components/layout/band";
import { playerPath } from "@/lib/site";
import { bestAlone, GOOD_CLEAN_SHEET, HARD_CLEAN_SHEET, type Rotation, type RotationFigures, type RotationFixture, type RotationMeasure } from "@/lib/stats/rotation";
import {
  buildRotationView,
  decodeRotation,
  defaultCap,
  defaultState,
  encodeRotation,
  lastGameweek,
  PRICE_CAPS,
  unpackWeeks,
  type RotationData,
  type RotationPlayerRow,
  type RotationState,
  type RotationView,
} from "@/lib/stats/rotation-view";
import { Club, md } from "@/components/features/matches/md";
import css from "./rotation.module.css";

/** Rows shown at first, and at most: past these the fixtures no longer stand out. */
const FIRST_ROWS = 8;
const MOST_ROWS = 40;

const span = (from: number, to: number) => (from === to ? `GW${from}` : `GW${from}–${to}`);
const money = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Clean sheets to expect: percent added up, as a number of clean sheets. */
const sheets = (f: RotationFigures) => (f.cleanSheets === null ? "–" : (f.cleanSheets / 100).toFixed(2));
const average = (f: RotationFigures) => f.difficulty?.toFixed(1) ?? "–";

const POSITION_WORD = { 1: ["goalkeeper", "goalkeepers"], 2: ["defender", "defenders"] } as const;
const GOOD_WORD: Record<RotationMeasure, string> = { cs: "good", fdr: "easy" };

function Segment<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: Readonly<{ label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }>) {
  return (
    <div className={css.control}>
      <span aria-hidden>{label}</span>
      <div role="group" aria-label={label} className="seg">
        {options.map(([option, text]) => (
          <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The clubs' fixtures one above the other, the match to start in colour, with the club to start named under each gameweek. */
function StartGrid({ rotation, view, data, by }: Readonly<{ rotation: Rotation; view: RotationView; data: RotationData; by: RotationMeasure }>) {
  const chance = (f: RotationFixture) => (f.cleanSheet === null ? null : `${f.cleanSheet}%`);
  return (
    <div className="scroll-x" role="group" tabIndex={0} aria-label="Fixtures by club and gameweek, with who to start">
      <table className={`${md.grid} ${md.matrix} ${css.grid} fx-tight`} style={{ "--weeks": view.gameweeks.length } as CSSProperties}>
        <caption className="sr-only">
          The clubs&apos; fixtures, and which club has the {by === "cs" ? "better chance of a clean sheet" : "easier match"} each gameweek
        </caption>
        <thead>
          <tr>
            <th scope="col">Club</th>
            {view.gameweeks.map((gw) => (
              <th key={gw} scope="col">
                <span className="sr-only">Gameweek </span>
                <span aria-hidden className="max-md:hidden">
                  GW
                </span>
                {gw}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rotation.clubs.map((club, place) => {
            const [short, name, path] = data.clubs[club];
            return (
              <tr key={club}>
                <th scope="row">
                  <Club code={short} name={name} short={short} href={path} size={24} />
                </th>
                {view.weeks[club].map((week, i) => (
                  <td key={view.gameweeks[i]}>
                    <Fx week={week} muted={rotation.starts[i] !== place} />
                    {week.some((f) => f.cleanSheet !== null) && (
                      <span className={css.chance}>
                        <span className="sr-only">clean sheet chance </span>
                        {week.map(chance).join(" + ")}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Start</th>
            {rotation.starts.map((place, i) => (
              <td key={view.gameweeks[i]}>
                {place === null ? (
                  <>
                    <span aria-hidden>—</span>
                    <span className="sr-only">nobody has a match</span>
                  </>
                ) : (
                  data.clubs[rotation.clubs[place]][0]
                )}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Rotating beside each club started every week. */
function Against({ rotation, data, by }: Readonly<{ rotation: Rotation; data: RotationData; by: RotationMeasure }>) {
  const rows: [ReactNode, RotationFigures][] = [
    ["Rotating", rotation.figures],
    ...rotation.clubs.map((c, i): [ReactNode, RotationFigures] => [
      <>
        Only <abbr title={data.clubs[c][1]}>{data.clubs[c][0]}</abbr>
      </>,
      rotation.alone[i],
    ]),
  ];
  return (
    <table className={css.figures}>
      <caption>Against starting one club every week</caption>
      <thead>
        <tr>
          <td />
          {data.cleanSheets && <th scope="col">Clean sheets</th>}
          <th scope="col">
            {by === "cs" ? "Good" : "Easy"} <span className={css.wide}>matches</span>
          </th>
          <th scope="col">Hard weeks</th>
          <th scope="col">
            Avg <span className={css.wide}>difficulty</span>
          </th>
          <th scope="col">Home–away</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, f], i) => (
          <tr key={i}>
            <th scope="row">{label}</th>
            {data.cleanSheets && <td>{sheets(f)}</td>}
            <td>{f.good}</td>
            <td>{f.hardWeeks}</td>
            <td>{average(f)}</td>
            <td>
              {f.home}
              <span className="sr-only"> home, </span>
              <span aria-hidden>–</span>
              {f.away}
              <span className="sr-only"> away</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Players({ rotation, view, data, state }: Readonly<{ rotation: Rotation; view: RotationView; data: RotationData; state: RotationState }>) {
  const groups = rotation.clubs.map((club) => view.playersOf(club));
  const [, many] = POSITION_WORD[state.position];
  if (groups.every((g) => g.length === 0)) return null;
  const cheapest = groups.every((g) => g.length > 0) ? groups.reduce((sum, g) => sum + Math.min(...g.map((p) => p[4])), 0) : null;
  const row = (p: RotationPlayerRow) => (
    <tr key={p[0]}>
      <th scope="row">
        <span>
          <Shirt club={data.clubs[p[2]][0]} size={22} />
          <a href={playerPath({ code: p[0] })}>{p[1]}</a>
          {p[7] !== 0 && <AvailabilityFlag availability={p[7]} />}
          <small>{data.clubs[p[2]][0]}</small>
        </span>
      </th>
      <td>{money(p[4])}</td>
      {data.projected.length > 0 && <td>{p[5] === null ? "–" : `${p[5]}%`}</td>}
      {data.projected.map((gw, i) => (
        <td key={gw}>{p[6][i] === undefined ? "–" : (p[6][i] / 10).toFixed(1)}</td>
      ))}
    </tr>
  );
  return (
    <div>
      <table className={`${css.figures} ${css.players}`}>
        <caption>
          Regular {many}
          {state.max !== null && ` at ${money(state.max)} or less`}
          {data.projected.length > 0 && ", with their expected points by gameweek"}
        </caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Price</th>
            {data.projected.length > 0 && <th scope="col">Start <span className={css.wide}>chance</span></th>}
            {data.projected.map((gw) => (
              <th key={gw} scope="col">
                <span className="sr-only">Expected points, gameweek </span>
                <span aria-hidden className="max-md:hidden">
                  GW
                </span>
                {gw}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{groups.flat().map(row)}</tbody>
      </table>
      {groups.some((g) => g.length === 0) && (
        <p className={md.note}>
          No regular at this price from {rotation.clubs.filter((_, i) => groups[i].length === 0).map((c) => data.clubs[c][1]).join(" or ")}.
        </p>
      )}
      {cheapest !== null && (
        <p className={md.note}>
          The cheapest from each club cost {money(cheapest)} together.
        </p>
      )}
    </div>
  );
}

function RotationRow({
  rotation,
  view,
  data,
  state,
  open,
  onToggle,
}: Readonly<{ rotation: Rotation; view: RotationView; data: RotationData; state: RotationState; open: boolean; onToggle: () => void }>) {
  const { figures } = rotation;
  const id = `rotation-${view.key(rotation)}`;
  const main = state.by === "cs" ? sheets(figures) : average(figures);
  const gain = state.by === "cs" ? (figures.cleanSheets! - bestAlone(rotation, "cs").cleanSheets!) / 100 : null;
  return (
    <li className={css.row}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <span className={css.names}>
            {rotation.clubs.map((c) => (
              <span key={c}>
                <Shirt club={data.clubs[c][0]} size={26} />
                <span className={css.full}>{data.clubs[c][1]}</span>
                <abbr title={data.clubs[c][1]}>{data.clubs[c][0]}</abbr>
              </span>
            ))}
          </span>
          <span className={css.sums}>
            <span>
              <b>{main}</b> {state.by === "cs" ? "clean sheets" : "average difficulty"}
            </span>
            <span>
              {figures.good} of {count(figures.matches, "match", "matches")} {GOOD_WORD[state.by]}
            </span>
          </span>
          <span className={css.chevron} aria-hidden />
        </button>
      </h3>
      {open && (
        <div id={id} className={css.open}>
          <StartGrid rotation={rotation} view={view} data={data} by={state.by} />
          <p className="max-w-prose text-[15px] text-fg2">
            {gain !== null && (
              <>
                {gain > 0
                  ? `${gain.toFixed(2)} more expected clean sheets than the better club alone. `
                  : "No more expected clean sheets than the better club alone. "}
              </>
            )}
            {figures.hardWeeks === 0
              ? "No gameweek with only hard matches."
              : `${count(figures.hardWeeks, "gameweek")} with only hard matches${view.weeks[rotation.clubs[0]].some((w) => !w.length) ? " or no match" : ""}.`}
          </p>
          <div className={css.tables}>
            <Against rotation={rotation} data={data} by={state.by} />
            <Players rotation={rotation} view={view} data={data} state={state} />
          </div>
        </div>
      )}
    </li>
  );
}

/** The gameweek range on the band. */
function Range({ data, state, onChange }: Readonly<{ data: RotationData; state: RotationState; onChange: (change: Partial<RotationState>) => void }>) {
  const last = lastGameweek(data);
  const left = last - data.next! + 1;
  return (
    <div className={md.turf}>
      <p className={md.range}>
        <b>{state.from === state.to ? `Gameweek ${state.from}` : `Gameweeks ${state.from} to ${state.to}`}</b>
        {left > 1 && <span>Drag to change the range</span>}
      </p>
      {left > 1 ? (
        <Slider.Root
          className={`radix-slider ${md.slider}`}
          min={data.next!}
          max={last}
          step={1}
          value={[state.from, state.to]}
          onValueChange={([from, to]) => onChange({ from, to })}
          aria-label="Gameweek range"
        >
          <Slider.Track className="radix-slider-track">
            <Slider.Range className="radix-slider-range" />
          </Slider.Track>
          <Slider.Thumb className="radix-slider-thumb" aria-label="First gameweek" />
          <Slider.Thumb className="radix-slider-thumb" aria-label="Last gameweek" />
        </Slider.Root>
      ) : (
        <p>The last gameweek of the season, so there is one match to choose.</p>
      )}
    </div>
  );
}

/** The club or player he already has: every club, with its regulars in the position under it. */
function OwnSelect({ data, state, onChange, onEarly }: Readonly<{ data: RotationData; state: RotationState; onChange: (own: RotationState["own"]) => void; onEarly: (own: RotationState["own"]) => void }>) {
  const value = state.own === null ? "" : `${state.own.club}:${state.own.code ?? ""}`;
  const read = (choice: string): RotationState["own"] => {
    if (choice === "") return null;
    const [club, code] = choice.split(":");
    return { club: Number(club), code: code === "" ? null : Number(code) };
  };
  const control = useEarlyChoice<HTMLSelectElement>(value, (choice) => onEarly(read(choice)));
  return (
    <label className={`${css.control} ${css.own}`}>
      I already have
      <select ref={control} className="field" value={value} onChange={(e) => onChange(read(e.target.value))}>
        <option value="">Nobody yet</option>
        {data.clubs.map(([short, name], club) => (
          <optgroup key={short} label={name}>
            <option value={`${club}:`}>
              Any {name} {POSITION_WORD[state.position][0]}
            </option>
            {data.players
              .filter((p) => p[2] === club && p[3] === state.position)
              .map((p) => (
                <option key={p[0]} value={`${club}:${p[0]}`}>
                  {p[1]}, {money(p[4])}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export default function RotationPlanner({ data, lead, children }: Readonly<{ data: RotationData; lead: ReactNode; children: ReactNode }>) {
  const [state, setState] = useState(() => defaultState(data));
  const [stale, setStale] = useState(false);
  const [all, setAll] = useState(false);

  // The page is exported with its usual choices; a shared address is read once it is in the browser.
  useEffect(() => {
    if (!window.location.search) return;
    const read = decodeRotation(window.location.search, data);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address isn't known when the page is exported
    setState(read.state);
    setStale(read.stale);
  }, [data]);

  const change = (part: Partial<RotationState>) => {
    const next = { ...state, ...part };
    setState(next);
    setStale(false);
    const search = encodeRotation(next, data);
    const { pathname, hash } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search ? `?${search}` : ""}${hash}`);
  };

  // A choice made before the page was ready goes on top of what the address asks for, which `state` hasn't got yet.
  const changeEarly = (part: Partial<RotationState>) => {
    const asked = { ...decodeRotation(window.location.search, data).state, ...part, open: null };
    change(decodeRotation(encodeRotation(asked, data), data).state);
  };
  const readMax = (choice: string) => (choice === "" ? null : Number(choice));
  const maxRef = useEarlyChoice<HTMLSelectElement>(String(state.max ?? ""), (choice) => changeEarly({ max: readMax(choice) }));

  const weeks = useMemo(() => data.weeks.map((w) => unpackWeeks(w, data.clubs.map((c) => c[0]))), [data]);
  const view = useMemo(() => buildRotationView(data, weeks, state), [data, weeks, state]);
  const { rotations } = view;
  const [one, many] = POSITION_WORD[state.position];
  const sets = state.size === 2 ? "pairs" : "threes";
  // A shared or opened set stays in the list even when it ranks below what is shown.
  const wanted = state.open ? rotations.find((r) => view.key(r) === state.open) : undefined;
  const openKey = state.open === "" ? null : wanted ? state.open : rotations[0] ? view.key(rotations[0]) : null;
  const top = rotations.slice(0, all ? MOST_ROWS : FIRST_ROWS);
  const listed = wanted && !top.includes(wanted) ? [...top, wanted] : top;
  const most = Math.min(rotations.length, MOST_ROWS);

  return (
    <div className={md.stack}>
      <Band title="Rotation planner" lead={lead} aside={<Range data={data} state={state} onChange={change} />} />

      <section aria-label="Your choices" className={`panel ${md.card} ${css.controls}`}>
        <Segment
          label="Position"
          value={state.position}
          options={[
            [1, "Goalkeepers"],
            [2, "Defenders"],
          ]}
          onChange={(position) =>
            change({
              position,
              max: state.max === defaultCap(state.position) ? defaultCap(position) : state.max,
              own: state.own && { club: state.own.club, code: null },
              open: null,
            })
          }
        />
        <label className={css.control}>
          Price
          <select ref={maxRef} className="field" value={state.max ?? ""} onChange={(e) => change({ max: readMax(e.target.value), open: null })}>
            {PRICE_CAPS.map((cap) => (
              <option key={cap} value={cap}>
                {money(cap)} or less
              </option>
            ))}
            <option value="">Any price</option>
          </select>
        </label>
        <OwnSelect data={data} state={state} onChange={(own) => change({ own, open: null })} onEarly={(own) => changeEarly({ own })} />
        {data.cleanSheets && (
          <Segment
            label="Choose by"
            value={state.by}
            options={[
              ["cs", "Clean sheets"],
              ["fdr", "Difficulty"],
            ]}
            onChange={(by) => change({ by, open: null })}
          />
        )}
        <Segment
          label="Clubs"
          value={state.size}
          options={[
            [2, "Two"],
            [3, "Three"],
          ]}
          onChange={(size) => change({ size, open: null })}
        />
        {stale && <p className={css.message}>That link is from another season, so its gameweeks and clubs were left out.</p>}
      </section>

      <section aria-labelledby="rotations" className={`panel ${md.card}`}>
        <header>
          <h2 id="rotations" className="kicker">
            {state.own ? `Best with ${ownName(data, state.own)}` : `Best ${sets}`}, {span(state.from, state.to)}
          </h2>
          <p>
            {state.by === "cs"
              ? `Ranked by the clean sheets to expect when you start the club with the better chance each week. Good is ${GOOD_CLEAN_SHEET}% or better, hard is under ${HARD_CLEAN_SHEET}%.`
              : "Ranked by the number of easy matches when you start the club with the easier one each week, then by average difficulty."}{" "}
            {view.hasPlayers
              ? `Only clubs with a regular ${one}${state.max === null ? "" : ` at ${money(state.max)} or less`} are in it.`
              : `No ${one} has played enough yet to call a regular, so every club is in it.`}
          </p>
        </header>
        {/* What changed, for a screen reader: the list itself is too long to announce. */}
        <p role="status" className="sr-only">
          {rotations.length === 0
            ? "No clubs to pair."
            : `${rotations.length} ${sets}. Best: ${rotations[0].clubs.map((c) => data.clubs[c][1]).join(" and ")}.`}
        </p>
        {rotations.length === 0 ? (
          <p className="text-base text-fg2">
            {state.own ? "No other club has" : view.among.length === 0 ? "No club has" : `Only ${count(view.among.length, "club")} ${view.among.length === 1 ? "has" : "have"}`} a
            regular {one}
            {state.max !== null && ` at ${money(state.max)} or less`}
            {state.own || view.among.length === 0 ? "." : `, too few to rotate ${state.size === 2 ? "two" : "three"}.`} A higher price brings in more {many}.
          </p>
        ) : (
          <>
            <ol className={css.list}>
              {listed.map((r) => {
                const key = view.key(r);
                return (
                  <RotationRow key={key} rotation={r} view={view} data={data} state={state} open={key === openKey} onToggle={() => change({ open: key === openKey ? "" : key })} />
                );
              })}
            </ol>
            {most > FIRST_ROWS && (
              <button type="button" className="btn mt-3" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? `Show fewer ${sets}` : `Show ${most === rotations.length ? "all" : "the best"} ${most} ${sets}`}
              </button>
            )}
          </>
        )}
        <div className="mt-4 grid gap-1.5">
          <FxKey>
            <span>colours are FPL&apos;s difficulty</span>
            <span>no fill: not started</span>
            <span>— no match</span>
          </FxKey>
          {data.unscheduled.length > 0 && (
            <p className={md.note}>
              Not counted, because {data.unscheduled.length === 1 ? "it has" : "they have"} no new date yet:{" "}
              {data.unscheduled.map(([h, a]) => `${data.clubs[h][1]} v ${data.clubs[a][1]}`).join(", ")}.
            </p>
          )}
        </div>
      </section>

      {children}
    </div>
  );
}

function ownName(data: RotationData, own: NonNullable<RotationState["own"]>): string {
  return data.players.find((p) => p[0] === own.code)?.[1] ?? data.clubs[own.club][1];
}
