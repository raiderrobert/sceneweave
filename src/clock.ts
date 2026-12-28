import type { Scene } from "./index.js";

export const tickMs = 1000 / 60;
export const maxFrameMs = 80;

/**
 * Advance fixed ticks, counting at most 80 ms per call and dropping the rest.
 * Below 12.5 frames per second the scene runs in slow motion.
 * Returns the drawing fraction from the previous pose to the current one.
 */
export function clock(world: Pick<Scene, "step">, beforeStep?: () => void) {
  let debt = 0;
  return {
    advance(ms: number) {
      if (!Number.isFinite(ms) || ms < 0)
        throw Error("Expected nonnegative elapsed milliseconds");
      debt += Math.min(ms, maxFrameMs);
      while (debt + 1 >= tickMs) {
        debt -= tickMs;
        beforeStep?.();
        world.step();
      }
      return Math.max(0, debt / tickMs);
    },
    reset() {
      debt = 0;
    },
  };
}
