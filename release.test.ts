import { expect, it } from "vitest";
import { scene, type Release } from "./src/index.js";

const make = () =>
  scene([{ id: "orb", x: 10, y: 10, r: 5 }], { record: true, gravity: 0 });

it("replays a temporary release rule once, including its return to dynamics", () => {
  function setup() {
    const s = make(),
      events: Release[] = [];
    s.onRelease((e) => {
      events.push(e);
      expect(s.held).toBeUndefined();
      e.preventDefault();
      s.mode(e.id, "kinematic");
      const offset = s.random();
      let remaining = 54;
      const off = s.onStep(() => {
        s.move(e.id, e.x + offset, e.y + remaining);
        if (!--remaining) {
          off();
          s.mode(e.id, "dynamic");
          s.velocity(e.id, 2, 0);
        }
      });
    });
    return { s, events };
  }
  const { s, events } = setup();
  s.grab("orb", 10, 10);
  s.drag(12, 15);
  s.step(3);
  s.release(8, -3, { x: 40, y: 50 });
  expect(events).toMatchObject([{ id: "orb", x: 40, y: 50, vx: 8, vy: -3 }]);
  s.step(27);
  const mid = setup();
  mid.s.replay(s.record());
  expect(mid.s.pieces).toEqual(s.pieces);
  s.step(40);
  mid.s.step(40);
  expect(mid.s.pieces).toEqual(s.pieces);
  expect(s.get("orb")).toMatchObject({ mode: "dynamic", y: 51 });
  expect(s.get("orb").x).toBeGreaterThan(50);
  const tape = s.record();
  expect(tape.commands.map(([, c]) => c[0])).toEqual([
    "grab",
    "drag",
    "release",
  ]);
  const fresh = setup();
  fresh.s.replay(JSON.parse(JSON.stringify(tape)));
  expect(fresh.events).toHaveLength(1);
  expect(fresh.s.pieces).toEqual(s.pieces);
  expect(fresh.s.random()).toBe(s.random());
});

it("allows a replacement impulse and keeps cancellation separate from release", () => {
  const s = make();
  let calls = 0;
  const off = s.onRelease((e) => {
    calls++;
    expect([e.x, e.y]).toEqual([15, 12]);
    e.preventDefault();
    s.velocity(e.id, -2, 0);
  });
  s.grab("orb", 10, 10);
  s.cancel();
  expect(calls).toBe(0);
  s.grab("orb", 10, 10);
  s.drag(15, 12);
  s.release(12, 0);
  s.step();
  expect(s.get("orb").x).toBeLessThan(10);
  expect(calls).toBe(1);
  off();
  s.grab("orb", 8, 10);
  s.release(12, 0);
  s.step();
  expect(s.get("orb").x).toBeGreaterThan(18);
});

it("cancels or consumes a moving grip without residual motion", () => {
  for (const cancel of [true, false]) {
    const s = make();
    s.onRelease((e) => e.preventDefault());
    s.grab("orb", 10, 14);
    s.drag(22, 14);
    s.step(3);
    const { x, y, angle } = s.get("orb");
    expect(Math.abs(angle)).toBeGreaterThan(0);
    if (cancel) s.cancel();
    else s.release(10, 2);
    s.step(10);
    expect(s.get("orb")).toMatchObject({ x, y, angle });
    const fresh = make();
    fresh.onRelease((e) => e.preventDefault());
    fresh.replay(s.record());
    expect(fresh.pieces).toEqual(s.pieces);
  }
});

it("replays a contact reaction after a release exactly once", () => {
  function setup() {
    const s = scene(
      [
        { id: "orb", x: 0, y: 0, r: 5 },
        { id: "wall", x: 25, y: 0, w: 8, h: 40, mode: "static" },
      ],
      { record: true, gravity: 0 },
    );
    let hits = 0;
    s.onRelease((e) => {
      e.preventDefault();
      s.velocity(e.id, 3, 0);
    });
    s.onContact((e) => {
      if (e.phase === "start") {
        hits++;
        s.velocity("orb", -2, s.random());
      }
    });
    return { s, hits: () => hits };
  }
  const a = setup(),
    b = setup();
  a.s.grab("orb", 0, 0);
  a.s.release();
  a.s.step(20);
  b.s.replay(a.s.record());
  expect([a.hits(), b.hits()]).toEqual([1, 1]);
  expect(b.s.pieces).toEqual(a.s.pieces);
});

it("clears grip impulses when a release rule switches to a fixed mode", () => {
  const s = make();
  s.onRelease((e) => s.mode(e.id, "kinematic"));
  s.grab("orb", 10, 10);
  s.drag(25, 10);
  s.step(3);
  s.release(12, 0);
  const { x } = s.get("orb");
  s.step(5);
  s.mode("orb", "dynamic");
  s.step(5);
  expect(s.get("orb").x).toBe(x);
});

it("accepts legacy release tuples and keeps the default throw for observers", () => {
  const s = make();
  s.onRelease((e) => expect(e.vx).toBe(4));
  s.replay({
    ticks: 1,
    commands: [
      [0, ["grab", "orb", 10, 10]],
      [0, ["release", 4, 0]],
    ],
  });
  expect(s.get("orb").x).toBeCloseTo(13.96);
});
