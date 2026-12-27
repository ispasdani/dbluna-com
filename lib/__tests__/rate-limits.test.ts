import { describe, expect, it } from "vitest";
import { DB_IMPORT_WINDOW_MS, DB_IMPORTS_PER_HOUR, nextFixedWindow } from "@/lib/rate-limits";

const now = 1_000_000_000;

describe("nextFixedWindow", () => {
  it("opens a window on the first request", () => {
    expect(nextFixedWindow({}, now, 3, 60_000)).toEqual({ start: now, count: 1 });
  });

  it("counts within the window and refuses at the limit", () => {
    expect(nextFixedWindow({ start: now - 10, count: 2 }, now, 3, 60_000)).toEqual({
      start: now - 10,
      count: 3,
    });
    expect(nextFixedWindow({ start: now - 10, count: 3 }, now, 3, 60_000)).toBeNull();
  });

  it("starts over once the window has passed", () => {
    expect(nextFixedWindow({ start: now - 60_000, count: 99 }, now, 3, 60_000)).toEqual({
      start: now,
      count: 1,
    });
  });
});

describe("database import limit", () => {
  // Scanning needs thousands of probes; a person fixing a typo needs a few.
  it("allows a handful of attempts an hour and no more", () => {
    let state: { start?: number; count?: number } = {};
    for (let i = 0; i < DB_IMPORTS_PER_HOUR; i++) {
      const next = nextFixedWindow(state, now + i, DB_IMPORTS_PER_HOUR, DB_IMPORT_WINDOW_MS);
      expect(next).not.toBeNull();
      state = next!;
    }
    expect(nextFixedWindow(state, now + 60_000, DB_IMPORTS_PER_HOUR, DB_IMPORT_WINDOW_MS)).toBeNull();
    expect(DB_IMPORTS_PER_HOUR).toBeLessThanOrEqual(30);
  });
});
