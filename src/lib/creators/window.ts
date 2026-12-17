// Which gameweek to capture, and the window its team episodes fall in.

export interface DeadlineEvent {
  id: number;
  deadline_time: string | null;
  is_next: boolean;
}

export interface CaptureWindow {
  gameweek: number;
  /** Episodes must be published after this (the previous gameweek's deadline, or the season's start)... */
  from: Date;
  /** ...and before this gameweek's deadline. */
  to: Date;
}

/**
 * The window for `gameweek`, or for the next gameweek whose deadline hasn't
 * passed. Null when there's none (end of season) or it has no deadline yet.
 */
export function captureWindow(events: readonly DeadlineEvent[], now: Date, gameweek?: number): CaptureWindow | null {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const target =
    gameweek !== undefined
      ? sorted.find((e) => e.id === gameweek)
      : (sorted.find((e) => e.is_next) ?? sorted.find((e) => e.deadline_time && new Date(e.deadline_time) > now));
  if (!target?.deadline_time) return null;
  const previous = sorted.filter((e) => e.id < target.id && e.deadline_time).at(-1);
  const to = new Date(target.deadline_time);
  const from = previous?.deadline_time ? new Date(previous.deadline_time) : new Date(to.getTime() - 14 * 24 * 3600 * 1000);
  return { gameweek: target.id, from, to };
}
