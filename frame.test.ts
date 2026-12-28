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
function advance(timer: ReturnType<typeof clock>, ms: number) {
  const alpha = timer.advance(ms);
  expect(alpha).toBeGreaterThanOrEqual(0);
  expect(alpha).toBeLessThan(1);
}

test.each([79, 80, 81, 100, 200])("keeps moving at %i ms per frame", (ms) => {
  const s = make();
  const timer = clock(s);
  for (let i = 1; i <= 60; i++) {
    const before = s.tick;
    advance(timer, ms);
    expect([4, 5]).toContain(s.tick - before);
  }
  expect(s.tick).toBe(ms === 79 ? 284 : 288);
});

test.each([[5000], [100, 200]])(
  "limits elapsed time starting with %i ms",
  (...gaps) => {
    const s = make();
    const timer = clock(s);
    for (const ms of gaps) advance(timer, ms);
    const ticks = gaps.length === 1 ? 4 : 9;
    expect(s.tick).toBe(ticks);
    for (let i = 1; i <= 60; i++) {
      advance(timer, 1000 / 60);
      expect(s.tick).toBe(ticks + i);
    }
    timer.reset();
    expect(timer.advance(0)).toBe(0);
  },
);

test.each([60, 120, 144])("rounded %i Hz with tick-indexed input", (hz) => {
  const run = (rate: number) => {
    const s = make(),
      c = clock(s, () => {
        if (s.tick === 18) s.velocity("a", 4, 2);
      });
    let last = 0;
    for (let i = 1; i <= rate * 2; i++) {
      const now = Math.round((i * 1000) / rate);
      advance(c, now - last);
      last = now;
      expect(s.tick).toBe(Math.floor((i * 60) / rate));
    }
    return [s.pieces, s.record()];
  };
  const even = make();
  even.step(18);
  even.velocity("a", 4, 2);
  even.step(102);
  expect(run(hz)).toEqual([even.pieces, even.record()]);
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
