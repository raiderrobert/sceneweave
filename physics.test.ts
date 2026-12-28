import { expect, it } from "vitest";
import { scene, type Pose } from "./src/index.js";

it("rejects invalid bounds and impossible requests without moving the piece", () => {
  const tree = [{ id: "bar", x: 100, y: 60, w: 150, h: 10 }];
  expect(() => scene(tree, { bounds: { ...bounds, right: 0 } })).toThrow(
    /bounds/,
  );
  expect(() => scene(tree, { bounds: { ...bounds, right: 100 } })).toThrow(
    /fit/,
  );
  const s = scene(tree, { bounds, gravity: 0 });
  expect(() => s.move("bar", 40, 70, Math.PI / 2)).toThrow(/fit/);
  expect(s.get("bar")).toMatchObject({ x: 100, y: 60, angle: 0 });
  s.velocity("bar", 0, 0, Math.PI / 2);
  s.step(2);
  expect(s.get("bar").angle).toBe(0);
});
it("clips kinematic motion before solving and leaves decorative art outside", () => {
  const s = scene(
    [
      { id: "arm", x: 20, y: 40, w: 20, h: 40, mode: "kinematic" },
      { id: "art", x: 300, y: 500, r: 200, decorative: true },
    ],
    { bounds, gravity: 0 },
  );
  s.move("arm", -1000, 1e5, Math.PI / 4);
  contained(s.get("arm"));
  s.step();
  contained(s.get("arm"));
  expect(s.get("art").x).toBe(300);
});
it("reports the raw release point and never stores pressure from an unreachable target", () => {
  const s = scene([{ id: "orb", x: 180, y: 40, r: 10 }], {
    gravity: 0,
    bounds,
  });
  const p = s.get("orb");
  let x = 0;
  s.onRelease((e) => {
    x = e.x;
  });
  s.grab("orb", 184, 40);
  s.drag(1e6, 40);
  s.step(80);
  s.release(-4, 0);
  s.step();
  expect(x).toBe(1e6);
  expect(p.speed).toBeCloseTo(3.96);
  expect(p.x).toBeCloseTo(186.04, 1);
});
const bounds = { left: 0, right: 200, top: 0, bottom: 120 };
it("keeps contact friction at a flush floor and bounces at a flush side", () => {
  const s = scene(
    [
      { id: "orb", x: 30, y: 108, r: 12 },
      { id: "floor", x: 100, y: 130, w: 200, h: 20, mode: "static" },
    ],
    { bounds, gravity: 0.3 },
  );
  let contacts = 0;
  s.onContact((e) => {
    if (e.phase === "start") contacts++;
  });
  s.step(120);
  expect(contacts).toBeGreaterThan(0);
  s.velocity("orb", 5, 0);
  s.step(30);
  expect(s.get("orb").speed).toBeLessThan(3.5);
  expect(Math.abs(s.get("orb").angle)).toBeGreaterThan(0.5);
  for (let i = 0; i < 40; i++) {
    const w = scene(
      [
        { id: "orb", x: 164 + i / 10, y: 60, r: 12, bounce: 0.8 },
        { id: "wall", x: 210, y: 60, w: 20, h: 120, mode: "static" },
      ],
      { bounds, gravity: 0 },
    );
    w.velocity("orb", 4, 0);
    w.step(12);
    expect(w.get("orb").x).toBeLessThan(182);
  }
});
it("does not drop a grip when a second grab cannot fit", () => {
  const make = () =>
    scene(
      [
        { id: "ball", x: 60, y: 40, r: 10 },
        { id: "floor", x: 100, y: 130, w: 300, h: 20, mode: "static" },
      ],
      { bounds, record: true },
    );
  const s = make();
  s.grab("ball", 60, 40);
  s.drag(90, 40);
  s.step(2);
  expect(() => s.grab("floor", 100, 130)).toThrow(/fit/);
  expect(s.held).toBe("ball");
  s.step(10);
  const copy = make();
  copy.replay(s.record());
  expect(copy.pieces).toEqual(s.pieces);
});
it("carries a resting stack without losing static friction on each move", () => {
  for (const bounds of [
    undefined,
    { left: 0, right: 500, top: 0, bottom: 300 },
  ]) {
    const s = scene(
      [
        { id: "lift", x: 100, y: 200, w: 200, h: 20, mode: "kinematic" },
        ...[0, 1, 2].map((i) => ({
          id: String(i),
          x: 100,
          y: 180 - i * 20,
          w: 20,
          h: 20,
        })),
      ],
      { bounds },
    );
    s.step(120);
    for (let i = 1; i <= 500; i++) {
      s.move("lift", 100 + 0.5 * i, 200);
      s.step();
    }
    expect(s.get("2").y).toBeLessThan(142);
    expect(Math.abs(s.get("2").x - 350)).toBeLessThan(10);
  }
});
function contained(p: Pose) {
  const c = Math.abs(Math.cos(p.angle)),
    s = Math.abs(Math.sin(p.angle));
  const dx = p.r || (p.w * c + p.h * s) / 2,
    dy = p.r || (p.w * s + p.h * c) / 2;
  expect(
    Math.min(p.x - dx, p.y - dy, 200 - p.x - dx, 120 - p.y - dy),
  ).toBeGreaterThanOrEqual(-1e-8);
}

it("releases a slow piston without unloading the compressed contact chain", () => {
  const s = scene(
    [
      { id: "pin", x: 0, y: 0, r: 10, mode: "kinematic" },
      { id: "block", w: 120, h: 40, x: 0, y: 30, mode: "character" },
      { id: "base", x: 0, y: 60, w: 200, h: 20, mode: "static" },
    ],
    { gravity: 0 },
  );
  for (let i = 1; i <= 60; i++) {
    s.move("pin", 0, 0.2 * i);
    s.step();
  }
  const p = s.get("pin");
  s.mode("pin", "dynamic");
  s.velocity("pin", 0.3, 0);
  for (let i = 0; i < 40; i++) {
    const { x, y } = p;
    s.step();
    expect(p.speed).toBeLessThan(0.31);
    expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(2.4);
  }
  expect(p.y).toBeLessThan(1);
});
it("eases out of a deep overlap but preserves fast commanded motion", () => {
  const s = scene(
    [
      { id: "pin", x: 0, y: 0, r: 20, mode: "kinematic" },
      { id: "base", x: 0, y: 12, w: 200, h: 20, mode: "static" },
    ],
    { gravity: 0 },
  );
  s.mode("pin", "dynamic");
  const p = s.get("pin");
  for (let i = 0; i < 15; i++) {
    const y = p.y;
    s.step();
    expect(Math.abs(p.y - y)).toBeLessThanOrEqual(2.01);
    expect(p.speed).toBeCloseTo(0);
  }
  expect(p.y).toBeLessThan(-17);
  s.mode("pin", "kinematic");
  s.mode("pin", "dynamic");
  s.velocity("pin", 100, -20);
  s.step();
  expect(p.x).toBeCloseTo(99);
  expect(p.speed).toBeGreaterThan(100);
});
it("eases simultaneous overlaps in separate groups without stored impulses", () => {
  const offsets = Array.from({ length: 36 }, (_, i) => 100 * i);
  const make = () =>
    scene(
      offsets.flatMap((offset) =>
        [0, 1, 2].map((i) => ({
          id: offset + "-" + i,
          x: offset + 25 + 12 * i,
          y: 60,
          w: 25,
          h: 25,
        })),
      ),
      { bounds: { ...bounds, right: 3600 }, gravity: 0, record: true },
    );
  const s = make();
  for (let i = 1; i <= 6; i++) {
    s.step();
    for (const offset of offsets) {
      expect(s.get(offset + "-0").x).toBeCloseTo(offset + 25 - 2 * i);
      expect(s.get(offset + "-1").x).toBeCloseTo(offset + 37);
      expect(s.get(offset + "-2").x).toBeCloseTo(offset + 49 + 2 * i);
    }
  }
  s.step(60);
  const replay = make();
  replay.replay(s.record());
  expect(replay.pieces).toEqual(s.pieces);
});

it("keeps the same contacts with and without a slack rope on static scenery", () => {
  const make = () =>
    scene(
      [
        { id: "floor", x: 100, y: 130, w: 200, h: 20, mode: "static" },
        { id: "step", x: 120, y: 88, w: 60, h: 12, angle: 0.4, mode: "static" },
        ...Array.from({ length: 9 }, (_, i) => ({
          id: String(i),
          x: 60 + 23 * (i % 3),
          y: 40 + 20 * Math.floor(i / 3),
          r: 10 + (i % 3),
          angle: i * 0.123,
          mode: "static" as const,
        })),
      ],
      { bounds },
    );
  const run = (withRope: boolean) => {
    const s = make();
    if (withRope) s.rope("cord", "floor", "step", 200);
    for (let i = 0; i < 9; i++) s.mode(String(i), "dynamic");
    const events: unknown[] = [];
    s.onContact((e) => events.push([s.tick, e]));
    s.velocity("0", 6, -4, 0.23);
    s.step(75);
    s.remove("3");
    s.step(120);
    expect(events.length).toBeGreaterThan(10);
    return { events, pieces: s.pieces };
  };
  expect(run(false)).toEqual(run(true));
});

it.each([150, 300])("keeps rolling resistance on the ledge at %i", (top) => {
  const s = scene(
    [
      { id: "floor", mode: "static", x: 200, y: top + 10, w: 400, h: 20 },
      { id: "ball", x: 50, y: top - 12, r: 12, angle: 0.35 },
    ],
    { bounds: { left: 0, right: 400, top: 0, bottom: 300 } },
  );
  s.velocity("ball", 3, 0, 0.25);
  while (s.active && s.tick < 300) s.step();
  expect(s.tick).toBeLessThan(210);
  expect(s.get("ball").x).toBeGreaterThan(210);
  expect(s.get("ball").x).toBeLessThan(230);
});

it("contains the full shape when crowded against a wall", () => {
  const s = scene(
    [
      { id: "wall", x: 224, y: 60, w: 48, h: 120, mode: "static" },
      { id: "pin", x: 140, y: 60, w: 60, h: 120, mode: "kinematic" },
      { id: "orb", x: 185, y: 60, r: 15 },
    ],
    { gravity: 0, bounds },
  );
  for (let i = 0; i < 90; i++) {
    s.move("pin", 140 + i / 3, 60);
    s.step();
    contained(s.get("orb"));
    contained(s.get("pin"));
  }
  expect(s.get("wall").x).toBe(224);
});
it("contains rotations, corner throws, offset grips, and replay", () => {
  const make = () =>
    scene([{ id: "tile", x: 0, y: 0, w: 56, h: 20, angle: 0.6 }], {
      bounds,
      record: true,
    });
  const s = make(),
    p = s.get("tile");
  contained(p);
  s.velocity(p.id, 40, 30, 0.18);
  for (let i = 0; i < 90; i++) {
    s.step();
    contained(p);
  }
  s.grab(p.id, p.x + 4, p.y);
  s.drag(-1e5, 1e5);
  for (let i = 0; i < 80; i++) {
    s.step();
    contained(p);
    expect(p.speed).toBeLessThan(100);
  }
  s.release(7, -6);
  s.step();
  contained(p);
  expect(p.speed).toBeLessThan(12);
  s.step(400);
  expect(s.active).toBe(false);
  const replay = make();
  replay.replay(s.record());
  expect(replay.pieces).toEqual(s.pieces);
});
it("projects moves immediately, preserves tangent velocity and leaves free scenes alone", () => {
  const tree = [{ id: "ball", x: 100, y: 50, r: 12 }];
  const s = scene(tree, { bounds, gravity: 0 });
  s.move("ball", 300, 50);
  expect(s.get("ball").x).toBe(188);
  s.velocity("ball", 20, 3);
  s.step();
  expect(s.get("ball").speed).toBeCloseTo(2.97);
  const free = scene(tree);
  free.move("ball", 300, 50);
  free.step();
  expect(free.get("ball").x).toBe(300);
});
