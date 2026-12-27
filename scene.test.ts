import { it, expect } from "vitest";
import { scene, type Piece } from "./src/index.js";
const ball: Piece = { id: "orb", x: 0, y: 0, r: 15 };
const floor: Piece = {
  id: "floor",
  x: 100,
  y: 200,
  w: 400,
  h: 30,
  mode: "static",
};
it("lets a slack rope fall, sleeps on a taut tether and wakes when cut", () => {
  const s = scene([{ ...ball, y: 10 }]);
  s.rope("r", { x: 0, y: 0 }, "orb", 80, 0.9, true);
  s.step(2);
  expect(s.get("orb").y).toBeLessThan(15);
  s.step(1200);
  expect(s.active).toBe(false);
  s.detach("r");
  expect(s.active).toBe(true);
});
it("does not project a kinematic anchor twice when checking slack", () => {
  const s = scene(
    [
      { id: "pin", x: 0, y: 0, r: 1, mode: "kinematic" },
      { ...ball, x: 72 },
    ],
    { gravity: 0 },
  );
  s.rope("cord", "pin", "orb", 80);
  s.move("pin", -5, 0);
  s.step();
  expect(s.get("orb").x).toBeCloseTo(72);
});
it("does not consume a fresh world or wake sleepers on rejected input", () => {
  const s = make();
  expect(() => s.mode("missing", "static")).toThrow();
  s.replay(make().record());
  s.step(300);
  expect(() => s.grab("missing", 0, 0)).toThrow();
  expect(s.active).toBe(false);
});
it("wakes sleepers above a released support", () => {
  const s = make();
  s.step(300);
  s.mode("floor", "dynamic");
  s.step(30);
  expect(s.get("arm/orb").y).toBeGreaterThan(210);
});
it("honors a bouncy fixed surface across mode changes", () => {
  const s = scene([
    { ...floor, bounce: 1 },
    { ...ball, bounce: 0, x: 100, y: 35 },
  ]);
  s.mode("floor", "dynamic");
  s.mode("floor", "static");
  s.step(47);
  expect(s.get("orb").y).toBeLessThan(130);
});
it("keeps a rule clock awake only until unsubscribed", () => {
  const s = scene([floor]);
  const off = s.onStep(() => s.move("floor", s.tick, 100));
  s.step(3);
  expect(s.active).toBe(true);
  off();
  expect(s.active).toBe(false);
});
it("hands a grab off to a requested authority", () => {
  const s = make();
  s.grab("arm/orb", 100, 40);
  s.mode("arm/orb", "kinematic");
  s.release(10, 0);
  s.step();
  expect(s.get("arm/orb").mode).toBe("kinematic");
});
it("requires a pristine world before replay", () => {
  const s = make();
  s.move("floor", 123, 123);
  expect(() => s.replay(make().record())).toThrow(/fresh/);
});
it("wakes a stack when its support moves", () => {
  const s = make();
  s.step(300);
  s.move("floor", 700, 200);
  s.step(30);
  expect(s.get("arm/orb").y).toBeGreaterThan(210);
});
it("tips a tower and leaves an impact in local coordinates on repeated throws", () => {
  const run = () => {
    const s = scene([
      floor,
      { ...ball, x: 5, y: 74 },
      ...[0, 1, 2].map((i) => ({
        id: `tile${i}`,
        x: 100,
        y: 165 - i * 40,
        w: 35,
        h: 40,
      })),
    ]);
    s.velocity("orb", 11, 0);
    s.step(50);
    const p = s.get("tile2");
    expect(p.accumulation).toBeGreaterThan(0);
    expect(Math.abs(p.angle)).toBeGreaterThan(0.4);
    return s.pieces;
  };
  const first = run();
  for (let i = 1; i < 20; i++) expect(run()).toEqual(first);
});
const make = (seed = 23) =>
  scene(
    [
      {
        id: "arm",
        x: 100,
        y: 20,
        angle: Math.PI / 2,
        children: [{ ...ball, x: 20 }],
      },
      floor,
    ],
    { seed, record: true },
  );
it("places nested instances and changes authority without teleporting", () => {
  const s = make(),
    p = s.get("arm/orb");
  expect(p.x).toBeCloseTo(100);
  expect(p.y).toBeCloseTo(40);
  for (const mode of ["static", "kinematic", "character", "dynamic"] as const) {
    const before = [p.x, p.y, p.angle];
    s.mode(p.id, mode);
    expect([p.x, p.y, p.angle]).toEqual(before);
  }
  s.mode(p.id, "kinematic");
  s.move(p.id, 120, 60);
  s.step();
  expect(p.x).toBe(120);
  s.mode(p.id, "character");
  s.velocity(p.id, 2, 0);
  s.step();
  expect(p.x).toBeGreaterThan(120);
  expect(p.y).toBeGreaterThan(60);
});
it("emits start and end with a world impact, rests and wakes", () => {
  const s = make(),
    hits: string[] = [],
    p = s.get("arm/orb");
  s.onContact((e) => {
    hits.push(e.phase);
    if (e.phase === "start") expect(e.y).toBeCloseTo(185, -1);
  });
  s.step(300);
  expect(hits).toContain("start");
  expect(p.accumulation).toBeGreaterThan(0);
  expect(s.active).toBe(false);
  s.velocity(p.id, 3, -5);
  s.step(5);
  expect(hits).toContain("end");
  expect(p.x).toBeGreaterThan(100);
});
it("replays seeded rules, grab handoff and throw at identical ticks", () => {
  const s = make(),
    p = s.get("arm/orb");
  s.step(5);
  s.grab(p.id, p.x, p.y);
  s.drag(140, 40);
  s.step(8);
  s.release(4, -1);
  s.step(20);
  expect(p.x).toBeGreaterThan(140);
  const t = make();
  t.replay(JSON.parse(JSON.stringify(s.record())));
  expect(t.pieces).toEqual(s.pieces);
  expect(t.random()).toEqual(s.random());
  expect(make(1).random()).not.toEqual(make(2).random());
});
it("replays seeded contact responses without duplicating internal commands", () => {
  const setup = () => {
    const s = make();
    s.onContact((e) => {
      if (e.phase === "start") s.velocity("arm/orb", s.random() * 4, -3);
    });
    s.onStep(() => {
      if (s.tick === 8) s.velocity("arm/orb", s.random(), 3);
    });
    return s;
  };
  const a = setup(),
    b = setup();
  a.step(110);
  expect(a.record().commands).toHaveLength(0);
  b.replay(a.record());
  expect(b.pieces).toEqual(a.pieces);
  expect(a.random()).toBe(b.random());
});
it("rolls on a ramp and slides a low friction box", () => {
  const ramp = { ...floor, angle: 0.25 };
  const s = scene([
    ramp,
    { ...ball, x: 36, y: 135 },
    { id: "slider", x: 138, y: 154, w: 30, h: 25, friction: 0, angle: 0.25 },
  ]);
  s.step(42);
  expect(s.get("orb").x).toBeGreaterThan(48);
  expect(s.get("orb").angle).toBeGreaterThan(0.2);
  expect(s.get("slider").x).toBeGreaterThan(150);
});
it("detaches a tether and stacks boxes", () => {
  const s = scene([
    floor,
    { ...ball, x: 80, y: 50 },
    ...[0, 1].map((i) => ({
      id: String(i),
      x: 160,
      y: 150 - 32 * i,
      w: 30,
      h: 30,
    })),
  ]);
  s.rope("string", { x: 80, y: 0 }, "orb", 50);
  s.step(160);
  expect(s.get("orb").y).toBeLessThan(52);
  s.detach("string");
  s.step(200);
  expect(s.get("orb").y).toBeGreaterThan(160);
  expect(s.get("0").y - s.get("1").y).toBeCloseTo(30, 0);
});
