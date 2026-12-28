import { expect, test } from "vitest";
import { scene, type GuideEvent } from "./src/index.js";
function setup() {
  const s = scene(
    [
      { id: "a", x: 10, y: 10, r: 4 },
      { id: "b", x: 70, y: 50, r: 3, decorative: true },
    ],
    {
      gravity: 0,
      record: true,
      bounds: { left: 0, right: 100, top: 0, bottom: 100 },
    },
  );
  const events: GuideEvent[] = [];
  s.onGuide((e) => events.push(e));
  return { s, events };
}
const end = { x: 90, y: 10 };
test("curves and straight lines hand back at rest and respect bounds", () => {
  const { s, events } = setup();
  s.mode("a", "character");
  s.velocity("a", 5, 0);
  s.guide("a", end, 4, { via: { x: 50, y: 50 } });
  s.step(2);
  expect(s.get("a")).toMatchObject({ x: 50, y: 30, mode: "kinematic" });
  s.step(2);
  expect(s.get("a")).toMatchObject({ ...end, mode: "character", speed: 0 });
  s.step();
  expect(s.get("a")).toMatchObject(end);
  expect(events).toEqual([{ id: "a", status: "arrived" }]);
  s.guide("a", { x: 120, y: 10 }, 1);
  s.step();
  expect(s.get("a").x).toBe(96);
});
test.each([true, false])(
  "catch halfway, resume=%s, replay through the catch",
  (resume) => {
    const { s, events } = setup();
    s.guide("a", end, 10, { resume });
    s.step(5);
    expect(s.get("a").x).toBe(50);
    s.grab("a", 50, 10);
    s.drag(30, 30);
    s.step(10);
    const mid = setup();
    mid.s.replay(s.record());
    const { x, y } = s.get("a");
    for (const w of [s, mid.s]) {
      w.release(15, 8);
      expect(w.get("a")).toMatchObject({ x, y, speed: 0 });
      w.step();
      expect(w.get("a").x).toBeCloseTo(resume ? x + (90 - x) / 5 : x);
      w.step(4);
    }
    expect(mid.s.pieces).toEqual(s.pieces);
    expect(s.get("a")).toMatchObject({
      ...(resume ? end : { x, y }),
      mode: "dynamic",
      speed: 0,
    });
    expect(events).toEqual([
      { id: "a", status: resume ? "arrived" : "dropped" },
    ]);
    const copy = setup();
    copy.s.replay(JSON.parse(JSON.stringify(s.record())));
    expect(copy.s.pieces).toEqual(s.pieces);
    expect(copy.events).toEqual(events);
  },
);
test("samples the target after physics, including chains", () => {
  const { s } = setup();
  s.velocity("b", 1, 1);
  s.guide("a", "b", 5);
  s.step(5);
  const { x, y } = s.get("b");
  expect(x).toBeGreaterThan(70);
  expect(s.get("a")).toMatchObject({ x, y });
  s.guide("a", "b", 3);
  s.guide("b", end, 3);
  expect(() => s.guide("b", "a", 3)).toThrow();
  s.step(3);
  expect(s.get("a")).toMatchObject(end);
});
test.each(["a", "b"])("remove %s while held with a joint", (id) => {
  const { s, events } = setup();
  s.rope("rope", "a", "b", 80);
  s.guide("a", "b", 6, { resume: true });
  s.step(3);
  s.grab("a", 40, 30);
  s.remove(id);
  expect(() => s.get(id)).toThrow();
  s.cancel();
  s.step(5);
  expect(events).toEqual([{ id: "a", status: "dropped" }]);
  const copy = setup();
  copy.s.replay(s.record());
  expect(copy.s.pieces).toEqual(s.pieces);
});
test("replacement, explicit cancellation, mode takeover and pointer cancellation", () => {
  const { s, events } = setup();
  s.guide("a", end, 6);
  s.step(2);
  const x = s.get("a").x;
  s.guide("a", "b", 5);
  s.cancelGuide("a");
  s.cancelGuide("a");
  s.step();
  expect(s.get("a")).toMatchObject({ x, speed: 0, mode: "dynamic" });
  s.guide("a", end, 6);
  s.mode("a", "character");
  s.guide("a", end, 6, { resume: true });
  s.grab("a", x, 10);
  s.cancel();
  expect(s.get("a").mode).toBe("character");
  expect(events.map((e) => e.status)).toEqual(Array(4).fill("dropped"));
  s.step(120);
  expect(s.active).toBe(false);
});
test("release and arrival rules run once, not as extra commands", () => {
  const make = () => {
    const { s } = setup();
    s.onRelease(({ id }) => s.guide(id, end, 3));
    s.onGuide(({ id }) => s.velocity(id, -2, 0));
    return s;
  };
  const s = make();
  s.grab("a", 10, 10);
  s.release(10, 0);
  s.step(4);
  expect(s.get("a").x).toBeLessThan(90);
  expect(s.record().commands).toHaveLength(2);
  const copy = make();
  copy.replay(s.record());
  expect(copy.pieces).toEqual(s.pieces);
});
test("a long guide wakes physics on arrival, then lets the world sleep", () => {
  const s = scene([{ id: "a", x: 0, y: 0, r: 5 }], {
    bounds: { left: -10, top: -10, right: 150, bottom: 80 },
  });
  s.guide("a", { x: 120, y: 0 }, 120);
  s.step(120);
  expect(s.active).toBe(true);
  s.step();
  expect(s.get("a").y).toBeGreaterThan(0);
  s.step(300);
  expect(s.active).toBe(false);
});
test("remove a contact during a guide and keep stepping", () => {
  const s = scene([
    { id: "a", x: 0, y: 0, r: 10 },
    { id: "b", x: 5, y: 0, r: 10 },
  ]);
  s.guide("a", "b", 30);
  s.onContact(() => s.remove("b"));
  s.step(5);
  expect(s.pieces.map((p) => p.id)).toEqual(["a"]);
  expect(s.get("a").mode).toBe("dynamic");
});
test.each([true, false])(
  "a caught character stays upright, resume=%s",
  (resume) => {
    const s = scene(
      [{ id: "c", x: 0, y: 0, w: 40, h: 20, mode: "character" }],
      { gravity: 0 },
    );
    s.guide("c", end, 10, { resume });
    s.step(5);
    s.grab("c", 60, 10);
    s.drag(20, 70);
    s.step(20);
    s.release();
    s.step(5);
    expect(s.get("c")).toMatchObject({ mode: "character", angle: 0 });
  },
);
test("a guide carries velocity into contacts but not into a catch", () => {
  const s = scene(
    [
      { id: "a", x: 0, y: 0, r: 6 },
      { id: "b", x: 25, y: 0, r: 6 },
    ],
    { gravity: 0 },
  );
  const speeds: number[] = [];
  s.onContact((e) => speeds.push(e.speed));
  s.guide("a", { x: 50, y: 0 }, 10);
  s.step(4);
  expect(speeds[0]).toBeCloseTo(5);
  const w = setup().s;
  w.guide("a", end, 4);
  w.step(2);
  w.grab("a", 50, 10);
  w.step();
  expect(w.get("a").x).toBeCloseTo(50);
});
test("rejects invalid trips and snapshots points", () => {
  const { s } = setup();
  for (const n of [0, -1, 1.1, NaN])
    expect(() => s.guide("a", end, n)).toThrow();
  expect(() => s.guide("a", "missing", 1)).toThrow();
  const p = { ...end };
  s.guide("a", p, 2);
  p.x = 1;
  s.step(2);
  expect(s.get("a")).toMatchObject(end);
});
