// The sample deadline record in test/fixtures/deadline-archive/: what a
// capture before Gameweek 2's deadline would have held, made from the recorded
// snapshot (test/fixture-client.ts) so CI's second build has a gameweek to
// grade on /projections/. It is a sample, not a real capture: FPL's own
// expected points weren't recorded, so each player's points per game stands
// in for `ep_next`.
//
// test/projections-record.test.ts checks the committed file is what this
// builds; UPDATE_FIXTURES=1 npx vitest run test/projections-record.test.ts
// rewrites it.

import {
  buildDeadlineArchive,
  serializeDeadlineArchive,
  type ArchiveBootstrap,
  type ArchivedProjection,
  type DeadlineArchive,
  type Snapshot,
} from "../src/lib/fpl";
import { asOfInput, project, PROJECTION_MODEL, publish } from "../src/lib/stats/projections";

export const SAMPLE_SEASON = "2026-27";
export const SAMPLE_GAMEWEEK = 2;
export const SAMPLE_ARCHIVE_DIR = "test/fixtures/deadline-archive";

export function buildSampleRecord(snapshot: Snapshot): DeadlineArchive {
  const event = snapshot.bootstrap.events.find((e) => e.id === SAMPLE_GAMEWEEK)!;
  const deadline = new Date(event.deadline_time!);
  const now = new Date(deadline.getTime() - 4 * 60_000);
  const bootstrap: ArchiveBootstrap = {
    ...snapshot.bootstrap,
    events: snapshot.bootstrap.events.map((e) => ({
      ...e,
      is_previous: false,
      is_current: e.id === SAMPLE_GAMEWEEK - 1,
      is_next: e.id === SAMPLE_GAMEWEEK,
    })),
    elements: snapshot.bootstrap.elements.map((e) => ({ ...e, ep_next: e.points_per_game })),
  };
  const fixtures = snapshot.fixtures.map((f) =>
    f.event !== null && f.event >= SAMPLE_GAMEWEEK ? { ...f, started: false, finished: false, finished_provisional: false } : f,
  );
  const asOf = asOfInput(snapshot, SAMPLE_GAMEWEEK)!;
  const players = new Map<number, ArchivedProjection>(
    project(asOf.input).players.map((p) => {
      const out = publish(p);
      return [p.id, { startChance: out.startChance, xMins: out.minutes, xPts: out.points, xPts3: out.points3 }];
    }),
  );
  return buildDeadlineArchive({
    bootstrap,
    fixtures,
    now,
    slot: null,
    previous: null,
    projections: { info: { model: PROJECTION_MODEL, historyAt: now.toISOString() }, players },
  });
}

export const sampleRecordText = (snapshot: Snapshot) => serializeDeadlineArchive(buildSampleRecord(snapshot));
