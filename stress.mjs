import assert from "node:assert/strict";
const { scene } = await import(process.argv[2] ?? "./dist/index.js");
const bounds = { left: 0, right: 240, top: 0, bottom: 180 };
const tree = [
  { id: "floor", mode: "static", x: 120, y: 204, w: 336, h: 48 },
  { id: "roof", mode: "static", x: 120, y: -24, w: 336, h: 48 },
  ...[-24, 264].map((x) => ({
    id: `side${x}`,
    mode: "static",
    x,
    y: 90,
    w: 48,
    h: 180,
  })),
  ...Array.from({ length: 8 }, (_, i) => ({
    id: `piece${i}`,
    x: 35 + 24 * i,
    y: 140,
    bounce: 0.3,
    ...(i % 2 ? { r: 11 } : { w: 20, h: 24, angle: i * 0.2 }),
  })),
];
function measure(pile, bounded = true) {
  const stats = {
    ticks: 0,
    escaped: 0,
    centerEscapes: 0,
    surges: 0,
    jumps: 0,
    peakSpeed: 0,
    peakTravel: 0,
    peakSurge: 0,
    peakExcess: 0,
    peakRelease: 0,
  };
  const start = performance.now();
  for (let seed = 1; seed <= 12; seed++) {
    const make = () =>
      scene(tree, {
        seed,
        gravity: 0.7,
        bounds: bounded ? bounds : undefined,
        record: true,
      });
    const s = make(),
      bodies = s.pieces.slice(4),
      trace = [];
    function capture(world) {
      for (const p of world.pieces.slice(4))
        trace.push(p.x, p.y, p.angle, p.speed);
    }
    s.onStep(() => capture(s));
    function tick(request = 0, commanded) {
      const prior = bodies.map(({ x, y, speed }) => ({ x, y, speed }));
      if (commanded) prior[bodies.indexOf(commanded)].speed = request;
      const incoming = Math.max(...prior.map((p) => p.speed));
      s.step();
      stats.ticks++;
      for (const [i, p] of bodies.entries()) {
        const c = Math.abs(Math.cos(p.angle)),
          d = Math.abs(Math.sin(p.angle));
        const rx = p.r || (p.w * c + p.h * d) / 2,
          ry = p.r || (p.h * c + p.w * d) / 2;
        const edge = Math.min(
          p.x - rx,
          p.y - ry,
          bounds.right - p.x - rx,
          bounds.bottom - p.y - ry,
        );
        const travel = Math.hypot(p.x - prior[i].x, p.y - prior[i].y);
        const excess = travel - prior[i].speed,
          surge = p.speed - incoming;
        assert(Number.isFinite(edge + travel + p.speed));
        if (edge < -1e-7) stats.escaped++;
        if (Math.min(p.x, p.y, bounds.right - p.x, bounds.bottom - p.y) < 0)
          stats.centerEscapes++;
        if (surge > 3) stats.surges++;
        if (excess > 4) stats.jumps++;
        stats.peakSpeed = Math.max(stats.peakSpeed, p.speed);
        stats.peakTravel = Math.max(stats.peakTravel, travel);
        stats.peakSurge = Math.max(stats.peakSurge, surge);
        stats.peakExcess = Math.max(stats.peakExcess, excess);
        if (pile && commanded === p)
          stats.peakRelease = Math.max(stats.peakRelease, p.speed);
      }
    }
    for (let i = 0; i < 90; i++) tick();
    for (let i = 0; i < (pile ? 80 : 400); i++) {
      if (pile) {
        const p = bodies[7],
          { x, y, angle } = p;
        const tx = 180 + 49 * s.random(),
          ty = 150 + 19 * s.random();
        s.mode(p.id, "kinematic");
        for (let j = 1; j <= 60; j++) {
          const t = j / 60;
          s.move(
            p.id,
            x + (tx - x) * t,
            y + (ty - y) * t - 34 * Math.sin(t * Math.PI),
            angle + t * 3,
          );
          if (j === 60) {
            s.mode(p.id, "dynamic");
            s.velocity(p.id, 0, 0.3);
          }
          tick(j === 60 ? 0.3 : 0, j === 60 ? p : undefined);
        }
      } else {
        const p = bodies[Math.floor(s.random() * bodies.length)],
          vx = s.random() * 16 - 8,
          vy = -4 - 6 * s.random();
        s.grab(p.id, p.x, p.y);
        s.release(vx, vy);
        tick(Math.hypot(vx, vy), p);
      }
      for (let j = 0; j < 39; j++) tick();
    }
    const copy = make();
    let offset = 0;
    copy.onStep(() => {
      for (const p of copy.pieces.slice(4))
        for (const n of [p.x, p.y, p.angle, p.speed])
          assert.equal(n, trace[offset++]);
    });
    copy.replay(s.record());
    assert.equal(offset, trace.length);
    assert.deepEqual(copy.pieces, s.pieces);
  }
  console.log({ pile, bounded, ...stats, ms: performance.now() - start });
  return { bounded, ...stats };
}
const results = [measure(false), measure(true), measure(true, false)];
if (!process.argv[2])
  for (const r of results) {
    assert.equal(r.surges + r.jumps + r.centerEscapes, 0);
    if (r.bounded) assert.equal(r.escaped, 0);
    assert(r.peakRelease < 2);
  }
