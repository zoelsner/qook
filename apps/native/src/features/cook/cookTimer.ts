// Wall-clock step timer: a running timer stores its end time, never a
// decrementing counter, so pauses, missed intervals and backgrounding can't
// drift it. Pure so the transitions unit-test without React.
export type CookTimer =
  | { status: 'idle'; durationMs: number; remainingMs: number }
  | { status: 'running'; durationMs: number; remainingMs: number; endTimeMs: number }
  | { status: 'paused'; durationMs: number; remainingMs: number }
  | { status: 'done'; durationMs: number; remainingMs: 0 };

export function idleTimer(durationMin: number): CookTimer {
  const durationMs = Math.max(0, durationMin) * 60_000;
  return { status: 'idle', durationMs, remainingMs: durationMs };
}

export function startTimer(t: CookTimer, now: number): CookTimer {
  if (t.status === 'running' || t.remainingMs <= 0) return t;
  return { status: 'running', durationMs: t.durationMs, remainingMs: t.remainingMs, endTimeMs: now + t.remainingMs };
}

export function pauseTimer(t: CookTimer, now: number): CookTimer {
  if (t.status !== 'running') return t;
  const remainingMs = Math.max(0, t.endTimeMs - now);
  return remainingMs === 0
    ? { status: 'done', durationMs: t.durationMs, remainingMs: 0 }
    : { status: 'paused', durationMs: t.durationMs, remainingMs };
}

export function tickTimer(t: CookTimer, now: number): CookTimer {
  if (t.status !== 'running') return t;
  const remainingMs = Math.max(0, t.endTimeMs - now);
  if (remainingMs === 0) return { status: 'done', durationMs: t.durationMs, remainingMs: 0 };
  return remainingMs === t.remainingMs ? t : { ...t, remainingMs };
}

/** +1 minute; a finished timer starts running again for that minute. */
export function addMinute(t: CookTimer, now: number): CookTimer {
  const add = 60_000;
  if (t.status === 'running') return { ...t, remainingMs: t.remainingMs + add, endTimeMs: t.endTimeMs + add };
  if (t.status === 'done') return { status: 'running', durationMs: t.durationMs, remainingMs: add, endTimeMs: now + add };
  return { ...t, remainingMs: t.remainingMs + add };
}

export function resetTimer(t: CookTimer): CookTimer {
  return { status: 'idle', durationMs: t.durationMs, remainingMs: t.durationMs };
}

/**
 * 1-based step number for "Resume cooking · Step N", or null when no cook is
 * under way. A running, paused, or finished timer on Step 1 counts as active
 * progress even though `savedStep` is still 0.
 */
export function resumeStepNumber(
  savedStep: number,
  timers?: Record<number, CookTimer>,
): number | null {
  if (savedStep > 0) return savedStep + 1;
  if (timers && Object.values(timers).some((t) => t.status !== 'idle')) {
    return 1;
  }
  return null;
}
