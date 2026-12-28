import type { Scene } from "./index.js";

export const tickMs = 1000 / 60;
export const maxFrameMs = 80;

/** Advance fixed ticks from elapsed milliseconds. The result is the drawing fraction from previous to current pose. */
export function clock(world: Pick<Scene, "step">, beforeStep?: () => void) {
  let debt = 0;
  return {
    advance(ms: number) {
      if (!Number.isFinite(ms) || ms < 0)
        throw Error("Expected nonnegative elapsed milliseconds");
      if (ms <= maxFrameMs) debt += ms;
      while (debt + 1 >= tickMs) {
        beforeStep?.();
        world.step();
        debt -= tickMs;
      }
      return Math.max(0, debt / tickMs);
    },
    reset() {
      debt = 0;
    },
  };
}
