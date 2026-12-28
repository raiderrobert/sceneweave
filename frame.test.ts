import { test, expect } from "vitest";
import { scene, clock } from "./src/index.js";
test("reset inside a tick stops catch-up without skipping the next frame", () => {
  const s = scene([]);
  const timer = clock(s);
  s.onStep(() => timer.reset());
  timer.advance(70);
  expect(s.tick).toBe(1);
  timer.advance(17);
  expect(s.tick).toBe(2);
});
const make = () => scene([{ id: "a", x: 0, y: 0, r: 4 }], { record: true });
test.each([60, 120, 144])("rounded %i Hz with tick-indexed input", (hz) => {
  const run = (rate: number) => {
    const s = make(),
      c = clock(s, () => {
        if (s.tick === 18) s.velocity("a", 4, 2);
      });
    let last = 0;
    for (let i = 1; i <= rate * 2; i++) {
      const now = Math.round((i * 1000) / rate);
      c.advance(now - last);
      last = now;
      expect(s.tick).toBe(Math.floor((i * 60) / rate));
      if (i === 31) c.advance(5000);
    }
    return [s.pieces, s.record()];
  };
  expect(run(hz)).toEqual(run(60));
});
test("returns interpolation phase and snapshots every step, even in slow frames", () => {
  const s = make(),
    samples: number[] = [],
    c = clock(s, () => samples.push(s.tick));
  expect(c.advance(42)).toBeCloseTo(0.52);
  expect(samples).toEqual([0, 1]);
  expect(c.advance(8)).toBeCloseTo(0);
  expect(c.advance(16)).toBe(0);
  c.reset();
  expect(c.advance(0)).toBe(0);
  expect(() => c.advance(NaN)).toThrow();
  expect(() => c.advance(-1)).toThrow();
});
