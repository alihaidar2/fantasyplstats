// The expected-points model, end to end: for each player, a minutes forecast,
// his rates, his team's expectation in each fixture of the next gameweeks,
// and FPL's scoring rules applied to those. Pure: the snapshot is turned into
// this file's input by from-snapshot.ts.

import { HORIZON, HORIZON_WEIGHTS, ratePriors, type Position, type RatePriors } from "./constants";
import {
  forecastMinutes,
  minutesInputs,
  scaleMinutes,
  type CrowdInputs,
  type MatchRow,
  type MinutesForecast,
  type MinutesInputs,
  type MinutesModel,
} from "./minutes";
import { playerRates, type PlayerRates } from "./rates";
import { expectedPoints, POINTS_PARTS, type ExpectedPoints, type PointsParts } from "./scoring";
import { fitTeamModel, fixtureExpectation, type PlayedMatch, type TeamModel } from "./team-model";

export interface ProjectionPlayer {
  id: number;
  position: Position;
  /** The club whose fixtures he is projected for. */
  team: number;
  /** Price now, tenths of £1m: picks the priors his rates are pulled towards. */
  price: number;
  crowd: CrowdInputs;
  /** His club's earlier matches while he was in the game, oldest first. */
  rows: readonly MatchRow[];
  /** FPL's chance of playing in the next gameweek, percent; null when FPL hasn't flagged him. */
  chance?: number | null;
  /** FPL's status letter ("a" available, "d" doubt, "i" injured, "s" suspended, "u" unavailable, "n" not eligible). */
  status?: string | null;
}

export interface UpcomingFixture {
  id: number;
  gameweek: number;
  home: number;
  away: number;
}

export interface ProjectionInput {
  /** The gameweek projected first; the two after it follow. */
  gameweek: number;
  /** The moment the projection is for (the gameweek's deadline): older results count less from here. */
  now: number;
  players: readonly ProjectionPlayer[];
  /** Finished matches to rate the clubs from. */
  matches: readonly PlayedMatch[];
  /** Fixtures of this gameweek and the two after. A club with none in a gameweek has a blank. */
  fixtures: readonly UpcomingFixture[];
}

export interface GameweekProjection {
  gameweek: number;
  /** How many matches his club has: 0 in a blank, 2 in a double. */
  fixtures: number;
  /** Chance he starts (the first match of a double); null in a blank. */
  startChance: number | null;
  /** Expected minutes over the gameweek's matches. */
  minutes: number;
  /** Expected points over the gameweek's matches. */
  points: number;
  parts: PointsParts;
}

export interface PlayerProjection {
  id: number;
  /** The next gameweek. */
  next: GameweekProjection;
  /** The next gameweek and the two after it, in order. */
  gameweeks: GameweekProjection[];
  /** The three gameweeks' expected points, each weighted by HORIZON_WEIGHTS. */
  weighted: number;
  /** The inputs and rates behind it, for anyone checking the sums. */
  inputs: MinutesInputs;
  forecast: MinutesForecast;
  rates: PlayerRates;
}

export interface Projections {
  gameweek: number;
  /** The gameweeks covered, in order (fewer than three at the end of a season). */
  gameweeks: number[];
  team: TeamModel;
  players: PlayerProjection[];
}

export interface ProjectionOptions {
  /** Priors for a player's rates; the default looks them up by position and price. */
  priorsFor?: (player: ProjectionPlayer) => RatePriors;
  /** Other minutes coefficients than the published ones, to try them out. */
  minutesModel?: MinutesModel;
}

/**
 * How much of FPL's flag applies `ahead` gameweeks on (0 = the next one).
 * FPL's "chance of playing" is about the next gameweek only. A player who has
 * left his club or the league (status "u") stays out. For anyone else the
 * doubt is halved with each further gameweek: an untested rule of thumb, as
 * no history of flags exists to measure it on (docs/projections.md).
 */
export function availabilityFactor(player: Pick<ProjectionPlayer, "chance" | "status">, ahead: number): number {
  const chance = player.chance == null ? 1 : Math.min(1, Math.max(0, player.chance / 100));
  if (ahead <= 0 || player.status === "u") return chance;
  return 1 - (1 - chance) * 0.5 ** ahead;
}

const zeroParts = (): PointsParts => ({
  appearance: 0,
  goals: 0,
  assists: 0,
  cleanSheet: 0,
  goalsConceded: 0,
  saves: 0,
  bonus: 0,
  cards: 0,
  defensive: 0,
});

/** One player's expected points for the fixtures of one gameweek. */
function projectGameweek(
  player: ProjectionPlayer,
  gameweek: number,
  fixtures: readonly UpcomingFixture[],
  forecast: MinutesForecast,
  rates: PlayerRates,
  team: TeamModel,
): GameweekProjection {
  const parts = zeroParts();
  let points = 0;
  let minutes = 0;
  for (const fixture of fixtures) {
    const expectation = fixtureExpectation(team, fixture.home, fixture.away);
    const isHome = fixture.home === player.team;
    const match: ExpectedPoints = expectedPoints(player.position, forecast, rates, {
      goalsFor: isHome ? expectation.homeGoals : expectation.awayGoals,
      goalsAgainst: isHome ? expectation.awayGoals : expectation.homeGoals,
      cleanSheet: isHome ? expectation.homeCleanSheet : expectation.awayCleanSheet,
    });
    for (const part of POINTS_PARTS) parts[part] += match[part];
    points += match.total;
    minutes += forecast.minutes;
  }
  return { gameweek, fixtures: fixtures.length, startChance: fixtures.length ? forecast.start : null, minutes, points, parts };
}

/** Projects every player for `input.gameweek` and the two gameweeks after it. */
export function project(input: ProjectionInput, options: ProjectionOptions = {}): Projections {
  const team = fitTeamModel(input.matches, { now: input.now });
  const priorsFor = options.priorsFor ?? ((p: ProjectionPlayer) => ratePriors(p.position, p.price));
  const last = Math.max(input.gameweek, ...input.fixtures.map((f) => f.gameweek));
  const gameweeks: number[] = [];
  for (let gw = input.gameweek; gw < input.gameweek + HORIZON && gw <= last; gw++) gameweeks.push(gw);

  const byTeam = new Map<string, UpcomingFixture[]>();
  for (const fixture of input.fixtures) {
    for (const club of [fixture.home, fixture.away]) {
      const key = `${fixture.gameweek}:${club}`;
      byTeam.set(key, [...(byTeam.get(key) ?? []), fixture]);
    }
  }

  const players = input.players.map((player): PlayerProjection => {
    const inputs = minutesInputs(player.rows, player.crowd);
    const forecast = forecastMinutes(inputs, options.minutesModel);
    const rates = playerRates(player.rows, player.position, priorsFor(player));
    const weeks = gameweeks.map((gw, ahead) =>
      projectGameweek(
        player,
        gw,
        byTeam.get(`${gw}:${player.team}`) ?? [],
        scaleMinutes(forecast, availabilityFactor(player, ahead)),
        rates,
        team,
      ),
    );
    return {
      id: player.id,
      next: weeks[0],
      gameweeks: weeks,
      weighted: weeks.reduce((sum, week, ahead) => sum + HORIZON_WEIGHTS[ahead] * week.points, 0),
      inputs,
      forecast,
      rates,
    };
  });
  return { gameweek: input.gameweek, gameweeks, team, players };
}
