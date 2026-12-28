import assert from "node:assert/strict";
import { clock, scene } from "sceneweave";

const make = () => scene([{ id: "ball", x: 0, y: 0, r: 5 }]);
const even = make();
even.step(120);
for (const hz of [60, 120, 144]) {
  const frames = Array.from({ length: hz }, (_, i) =>
    Math.round(((i + 1) * 1000) / hz),
  );
  const times = [...frames, ...frames.map((t) => 1000 + t)];
  const world = make();
  const timer = clock(world);
  let last = 0;
  for (const now of times) {
    timer.advance(now - last);
    last = now;
  }
  assert.equal(world.tick, even.tick);
  assert.deepEqual(world.pieces, even.pieces);
  console.log(hz, world.tick, world.get("ball").y);
  timer.advance(5000);
  assert.equal(world.tick, even.tick + 4);
  timer.advance(1000 / 60);
  assert.equal(world.tick, even.tick + 5);
}
