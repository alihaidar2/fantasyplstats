"use client";

// The planner's "Your view": the form in which a visitor puts his own start
// chance or expected points for a player in place of the site's, and the list
// of every player he has done it for. What the figures do is worked out in
// src/lib/stats/your-view.ts.

import * as React from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { playerPath } from "@/lib/site";
import { positionRule, type ToolPlayer, type ToolsData } from "@/lib/stats/tools";
import { MAX_POINTS, viewWeeks, type PlayerView } from "@/lib/stats/your-view";
import { cn } from "@/lib/utils";
import { PlannerShirt } from "./planner-shirt";

const percent = (chance: number) => Math.round(chance * 100);

/** "85" to 0.85; null when it isn't a whole percentage. */
const parsePercent = (text: string): number | null =>
  /^\d{1,3}$/.test(text.trim()) && Number(text) <= 100 ? Number(text) / 100 : null;

/** "5.2" to 5.2; null when it isn't a number of points from 0 to MAX_POINTS. */
const parsePoints = (text: string): number | null => {
  const clean = text.trim().replace(",", ".");
  return /^\d{1,2}(\.\d{1,2})?$/.test(clean) && Number(clean) <= MAX_POINTS ? Number(clean) : null;
};

const span = (gameweeks: readonly number[]) =>
  gameweeks.length > 1 ? `Gameweeks ${gameweeks[0]} to ${gameweeks.at(-1)}` : `Gameweek ${gameweeks[0]}`;

/** What the points beside a changed start chance rest on. */
function method(player: ToolPlayer, start: number | undefined): string | null {
  if (start === undefined) return null;
  const site = player.startChance ?? 0;
  if (start > 0 && site === 0) {
    return `The site gives him no chance, so there is nothing to scale from: this is roughly what a typical starting ${positionRule(player.position).plural.toLowerCase().replace(/s$/, "")} is expected to score. Type your own figure if you know better.`;
  }
  return start <= site
    ? "Cut in proportion to the start chance, as the site does for an injury doubt."
    : "An approximation: moved towards what he, or a typical starter in his position, is expected to score when certain to start.";
}

function ViewForm({
  player,
  data,
  view,
  onSave,
}: Readonly<{
  /** The player and the data as the site has them. */
  player: ToolPlayer;
  data: ToolsData;
  view: PlayerView | undefined;
  onSave: (view: PlayerView | null) => void;
}>) {
  const siteStart = player.startChance ?? 0;
  const gameweeks = data.projections!.gameweeks;
  const [startText, setStartText] = React.useState(String(percent(view?.start ?? siteStart)));
  /** Null while the points follow the start chance. */
  const [pointsText, setPointsText] = React.useState<string | null>(view?.points === undefined ? null : String(view.points));
  const [all, setAll] = React.useState(view?.all ?? false);
  const id = React.useId();

  const typedStart = startText.trim() === "" ? siteStart : parsePercent(startText);
  const start = typedStart === null || percent(typedStart) === percent(siteStart) ? undefined : typedStart;
  const followed = viewWeeks(player, data, { start, all })[0].yours;
  const typedPoints = pointsText === null || pointsText.trim() === "" ? undefined : parsePoints(pointsText);
  // The figure already there, typed again, isn't a figure of his own.
  const points = typedPoints === null || typedPoints === undefined || typedPoints.toFixed(2) === followed.toFixed(1) + "0" ? undefined : typedPoints;
  const wrongStart = typedStart === null;
  const wrongPoints = typedPoints === null;
  const next: PlayerView = { start, points, all };
  const weeks = viewWeeks(player, data, next);
  const label = "text-[15px] font-[650] text-fg";
  const hint = "text-sm leading-snug text-subtle";

  return (
    <form
      noValidate
      className="flex flex-col gap-5 px-4 pt-4 pb-5 md:px-6 md:pb-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (wrongStart || wrongPoints) {
          event.currentTarget.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
          return;
        }
        onSave(start === undefined && points === undefined ? null : next);
      }}
    >
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-start`} className={label}>
            Start chance, %
          </label>
          <input
            id={`${id}-start`}
            className={cn("field tabular-nums", wrongStart && "border-danger!")}
            inputMode="numeric"
            autoComplete="off"
            value={startText}
            aria-invalid={wrongStart}
            aria-describedby={`${id}-start-hint`}
            onChange={(e) => setStartText(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
          <p id={`${id}-start-hint`} className={hint}>
            {wrongStart ? <span className="text-danger">A whole number from 0 to 100.</span> : `Site: ${percent(siteStart)}%`}
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-points`} className={label}>
            Expected points
          </label>
          <input
            id={`${id}-points`}
            className={cn("field tabular-nums", wrongPoints && "border-danger!")}
            inputMode="decimal"
            autoComplete="off"
            value={pointsText ?? followed.toFixed(1)}
            placeholder={followed.toFixed(1)}
            aria-invalid={wrongPoints}
            aria-describedby={`${id}-points-hint ${id}-method`}
            onChange={(e) => setPointsText(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => pointsText?.trim() === "" && setPointsText(null)}
          />
          <p id={`${id}-points-hint`} className={hint}>
            {wrongPoints ? <span className="text-danger">A number from 0 to {MAX_POINTS}.</span> : `Site: ${(player.xp ?? 0).toFixed(1)}`}
          </p>
        </div>
        <p id={`${id}-method`} aria-live="polite" className={cn(hint, "col-span-full")}>
          {points !== undefined ? "Your own figure, used as it is." : method(player, start)}
          {points !== undefined && start !== undefined && (
            <>
              {" "}
              <button type="button" className="more text-sm! whitespace-normal!" onClick={() => setPointsText(null)}>
                Work it out from the start chance
              </button>
            </>
          )}
        </p>
      </div>

      {gameweeks.length > 1 && (
        <fieldset className="flex flex-col gap-1">
          <legend className={cn(label, "mb-1")}>For</legend>
          {(
            [
              [false, `Gameweek ${gameweeks[0]} only`],
              [true, span(gameweeks)],
            ] as const
          ).map(([value, text]) => (
            <label key={text} className="flex min-h-9 w-fit items-center gap-2.5 text-[15px] text-fg">
              <input type="radio" name={`${id}-for`} className="size-4 accent-brand" checked={all === value} onChange={() => setAll(value)} />
              {text}
            </label>
          ))}
        </fieldset>
      )}

      <table className="w-full text-[15px] tabular-nums">
        <caption className="sr-only">Expected points for {player.name}, the site&apos;s and yours</caption>
        <thead>
          <tr className="text-sm text-subtle">
            <th scope="col" className="pb-1 text-left font-medium">
              Expected points
            </th>
            <th scope="col" className="w-20 pb-1 text-right font-medium">
              Site
            </th>
            <th scope="col" className="w-20 pb-1 text-right font-medium">
              Yours
            </th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.gameweek} className="border-t border-row-line">
              <th scope="row" className="py-2 text-left font-medium text-fg2">
                Gameweek {week.gameweek}
                {week.matches !== 1 && <span className="text-subtle">, {week.matches === 0 ? "no match" : `${week.matches} matches`}</span>}
              </th>
              <td className="py-2 text-right text-fg2">{week.site.toFixed(1)}</td>
              <td className={cn("py-2 text-right", week.yours === week.site ? "text-subtle" : "font-bold text-brand")}>
                {week.yours === week.site ? "same" : week.yours.toFixed(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-brand">
          Use my figures
        </button>
        {view && (
          <button type="button" className="btn" onClick={() => onSave(null)}>
            Back to the site&apos;s
          </button>
        )}
        <Dialog.Close className="btn">Cancel</Dialog.Close>
      </div>
      <p className={hint}>
        Used in this planner only and kept in this browser until the Gameweek {gameweeks[0]} deadline. The site&apos;s
        published figures don&apos;t change.
      </p>
    </form>
  );
}

/** The form, over the page: a sheet from the bottom on a phone, a card in the middle otherwise. `player` null is closed. */
export function YourViewDialog({
  player,
  data,
  view,
  onSave,
  onClose,
  onClosed,
}: Readonly<{
  player: ToolPlayer | null;
  data: ToolsData;
  view: PlayerView | undefined;
  onSave: (player: ToolPlayer, view: PlayerView | null) => void;
  onClose: () => void;
  /** After it has closed: put the keyboard's focus back. */
  onClosed: () => void;
}>) {
  return (
    <Dialog.Root open={player !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#000]/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="panel fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto overscroll-contain rounded-b-none outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[30rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-b-[22px]"
          tabIndex={-1}
          // On a phone the first field would open the keyboard over the form.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
          // The planner puts lost focus back on a heading after a click (keepFocus); here onClosed does it.
          onClick={(event) => event.stopPropagation()}
        >
          {player && (
            <>
              <div className="flex items-center gap-3 border-b border-row-line px-4 py-3 md:px-6 md:py-4">
                <PlannerShirt team={player.team} position={player.position} tile="md" />
                <div className="min-w-0">
                  <Dialog.Title className="truncate text-[19px] leading-tight font-[750] tracking-[-0.02em] text-fg">
                    Your view of {player.name}
                  </Dialog.Title>
                  <p className="text-sm text-subtle">Know better than the model? Put in your own figures.</p>
                </div>
              </div>
              <ViewForm key={player.id} player={player} data={data} view={view} onSave={(next) => onSave(player, next)} />
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** One of a player's figures in the list: the visitor's (or the site's, when he left it alone), then the site's. */
function Figure({ label, yours, site, note }: Readonly<{ label: string; yours: string | null; site: string; note?: string }>) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-subtle">{label}</dt>
      <dd className="text-[15px] leading-snug text-fg2 tabular-nums">
        {yours === null ? (
          `${site}, the site's`
        ) : (
          <>
            <b className="font-bold text-fg">{yours}</b> yours, {site} the site&apos;s
          </>
        )}
        {note && <span className="block text-sm text-subtle">{note}</span>}
      </dd>
    </div>
  );
}

/** Every player the visitor has overruled the site on, with a way back for one or all. */
export function YourViews({
  data,
  kept,
  onEdit,
  onReset,
}: Readonly<{
  /** The data with the visitor's figures in it (applyViews). */
  data: ToolsData;
  /** Whether the browser kept them. */
  kept: boolean;
  onEdit: (player: ToolPlayer) => void;
  /** Back to the site's figures: one player's, or everyone's. */
  onReset: (player: ToolPlayer | null) => void;
}>) {
  const players = data.players.filter((p) => p.own);
  if (players.length === 0 || !data.projections) return null;
  const { gameweek, gameweeks } = data.projections;
  return (
    <section id="your-view" aria-labelledby="your-view-heading" className="panel mt-4 px-4 pt-4 pb-3 md:mt-[18px] md:px-6 md:pt-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="your-view-heading" tabIndex={-1} className="kicker">
          Your view
        </h2>
        <button type="button" className="btn" onClick={() => onReset(null)}>
          Reset {players.length === 1 ? "it" : `all ${players.length}`}
        </button>
      </div>
      <p className="mt-1 max-w-prose text-[15px] leading-normal text-subtle">
        Your figures replace the site&apos;s everywhere in this planner.{" "}
        {kept
          ? `They are kept in this browser only, until the Gameweek ${gameweek} deadline, and aren't in the share link.`
          : "This browser won't save them, so they go when you leave the page. They aren't in the share link."}
      </p>
      <ul className="mt-2 divide-y divide-row-line">
        {players.map((p) => {
          const own = p.own!;
          return (
            <li key={p.id} className="grid items-center gap-x-5 gap-y-2 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
              <div className="flex min-w-0 items-center gap-2.5">
                <PlannerShirt team={p.team} position={p.position} tile="md" />
                <div className="min-w-0">
                  <Link
                    href={playerPath(p.id)}
                    prefetch={false}
                    className="block truncate text-base leading-snug font-[650] text-fg hover:underline"
                    title={p.fullName}
                  >
                    {p.name}
                  </Link>
                  <p className="text-sm leading-tight text-subtle">{own.all ? span(gameweeks) : `Gameweek ${gameweek} only`}</p>
                </div>
              </div>
              <dl className="grid min-w-0 grid-cols-2 gap-x-4 sm:contents">
                <Figure label="Start chance" yours={own.start ? `${percent(p.startChance ?? 0)}%` : null} site={`${percent(own.site.startChance)}%`} />
                <Figure
                  label={`Expected points, GW${gameweek}`}
                  yours={(p.xp ?? 0).toFixed(1)}
                  site={own.site.xp.toFixed(1)}
                  note={own.points ? undefined : "from your start chance"}
                />
              </dl>
              <div className="flex gap-1.5">
                <button type="button" className="btn" aria-label={`Change your view of ${p.name}`} onClick={() => onEdit(p)}>
                  Change
                </button>
                <button type="button" className="btn" aria-label={`Reset ${p.name} to the site's figures`} onClick={() => onReset(p)}>
                  Reset
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
