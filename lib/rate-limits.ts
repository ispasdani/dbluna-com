// Per-user fixed-window rate limits, stored on the Convex `users` row and
// checked inside one mutation so two tabs can't both slip through.
//
// Each limit protects our servers from being used against someone else, not
// a plan allowance: AI turns (lib/ai-credits.ts), live database imports, and
// own-key checks.

export interface FixedWindowState {
  /** Epoch ms the current window opened. */
  start?: number;
  /** Requests counted in the current window. */
  count?: number;
}

/**
 * The window after counting one more request, or null when the limit is
 * already reached. A window older than `windowMs` starts over.
 */
export function nextFixedWindow(
  state: FixedWindowState,
  now: number,
  limit: number,
  windowMs: number
): { start: number; count: number } | null {
  const start = state.start ?? 0;
  const withinWindow = now - start < windowMs;
  const countSoFar = withinWindow ? (state.count ?? 0) : 0;

  if (countSoFar >= limit) return null;

  return { start: withinWindow ? start : now, count: countSoFar + 1 };
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * Live PostgreSQL / SQL Server imports (`/api/import-schema`). The route
 * connects to any public host and port the caller names and reports whether
 * it answered, so without a limit it works as a port scanner run from our IP.
 * Twenty an hour leaves plenty of room for typos in a connection string while
 * making scanning pointless.
 */
export const DB_IMPORTS_PER_HOUR = 20;
export const DB_IMPORT_WINDOW_MS = HOUR_MS;

/**
 * "Test" on an own AI key (`/api/ai-chat/verify`). The route says whether a
 * key works, so without a tight limit anyone with a free account could check
 * a list of stolen keys through our server and hide their own IP. Thirty an
 * hour covers someone setting up all four providers several times over.
 */
export const KEY_CHECKS_PER_HOUR = 30;
export const KEY_CHECK_WINDOW_MS = HOUR_MS;
