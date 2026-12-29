# Sceneweave

Build small, replayable 2D physical scenes in TypeScript. Run the simulation without a browser, or mount a WebGL 2 canvas to light, shade, and drag the pieces.

[![The Orrery demo built with Sceneweave](docs/eclipse.png)](https://github.com/raiderrobert/sceneweave/releases/download/v0.6.0/eclipse.html)

**Try the demo:** download [`eclipse.html`](https://github.com/raiderrobert/sceneweave/releases/download/v0.6.0/eclipse.html) from the [v0.6.0 release](https://github.com/raiderrobert/sceneweave/releases/tag/v0.6.0) and open it in a browser. It is a single self-contained file (~112 KB) that runs offline with no server or build step. Drag the sun across the tower, flick a block or planet, or cut the thread. Reset puts the pieces back. Under reduced motion, the scene stays still until you choose Play or Cut thread.

## Installation

Sceneweave is distributed as a tarball on [GitHub Releases](https://github.com/raiderrobert/sceneweave/releases/tag/v0.6.0) rather than the npm registry.

```sh
pnpm add https://github.com/raiderrobert/sceneweave/releases/download/v0.6.0/sceneweave-0.6.0.tgz
```

Or with npm:

```sh
npm install https://github.com/raiderrobert/sceneweave/releases/download/v0.6.0/sceneweave-0.6.0.tgz
```

You can also download `sceneweave-0.6.0.tgz` from the release page and install the local file (`pnpm add ./sceneweave-0.6.0.tgz`).

The package exposes two entry points: `sceneweave` for the physics world and `sceneweave/webgl` for the canvas renderer. Bundlers that select the `browser` export condition get ESM with Matter.js bundled; Node uses the installed `matter-js` dependency.

## Quickstart

Set the canvas size in CSS so its aspect ratio matches the world, for example:

```css
canvas {
  width: min(100%, 320px);
  aspect-ratio: 4 / 3;
}
```

Then create a world and mount it on the canvas:

```ts
import { scene } from "sceneweave";
import { mount } from "sceneweave/webgl";

const make = () =>
  scene(
    [
      { id: "floor", x: 160, y: 230, w: 320, h: 20, mode: "static" },
      {
        id: "mobile",
        x: 160,
        y: 30,
        children: [{ id: "bead", x: 0, y: 90, r: 28, material: "glass" }],
      },
    ],
    { seed: 42, record: true },
  );

const world = make();
world.rope("cord", { x: 160, y: 30 }, "mobile/bead", 90);
world.velocity("mobile/bead", 5, 0);

const view = mount(document.querySelector("canvas")!, world, {
  width: 320,
  height: 240,
  materials: {
    glass: {
      shader: `void main() {
        if (length(uv) > 1.) discard;
        float glint = max(0., 1. - length(uv + .35));
        color = vec4(.15 + state.z, .4 + glint, .7 + .02 * state.x, 1.);
      }`,
    },
  },
});
```

Running without a browser? Skip `mount` and call `world.step(60)` to advance one second.

- Call `world.detach("cord")` to drop the bead.
- Call `view.pause(true)` to stop animation and cancel an active grab, and `view.pause(false)` to resume.
- Call `view.destroy()` when removing the canvas.
- The view sleeps when the scene settles, pauses when hidden or scrolled off-screen, and starts paused when `prefers-reduced-motion: reduce` is active. Offer a Play button for reduced-motion users.
- Pass `maxPixelRatio` (`1` to `2`, including fractions; default `2`) to `mount` to cap the canvas backing resolution without changing its CSS size. Set it to `1` for fewer pixels on dense screens. Sceneweave does not change the limit automatically during play. If reduced motion is active at mount or enabled later, the view keeps the default `2` limit until remount, even after Play.
- Only the canvas handles drags. Use one view per world.

## Pieces, coordinates, and joints

- **Coordinates:** positions are centers, positive `y` points down, and angles are in radians. Velocity and spin are in world units and radians per 1/60 s tick.
- **Groups:** a piece with `children` applies its transform once and prefixes child IDs with `<group>/<child>` (such as `"mobile/bead"` above). To stamp repeated structures, reuse a function that returns a `Piece` with distinct IDs.
- **Modes:** `mode(id, mode)` switches behavior while keeping the piece's pose. `static` stays put; `kinematic` follows `move(id, x, y, angle?)`; `character` falls under gravity while staying upright relative to its initial angle; `dynamic` falls and rolls.
- **Ropes:** `rope(key, anchorOrId, id, length, stiffness?, loose?)` connects piece centers (or a fixed world point to a piece center) with an approximate maximum length (`stiffness = 0.85`, `loose = true` by default). Pass `0.85, false` after `length` for a fixed-distance joint. Call `detach(key)` to remove it.
- **State and events:** `get(id)` returns a live `Pose` object (treat it as read-only). `onStep(fn)` runs before each physics tick; `onContact(fn)` reports `"start"` and `"end"` events after the solver with piece IDs, a world contact point, and relative speed. Both return unsubscribe functions. Use `world.random()` inside rules for seeded randomness. A registered `onStep` rule keeps the simulation active, so unsubscribe it when an animation finishes to let the view sleep.

## Materials and shaders

Materials draw in piece creation order. Pieces without a matching material are invisible; set `decorative: true` on non-colliding art.

Each material defines a GLSL ES 3 fragment `void main()` that assigns `color`:

| Input   | Type   | Description                                                |
| ------- | ------ | ---------------------------------------------------------- |
| `uv`    | `vec2` | Local coordinates from `-1` to `1` across the physical box |
| `world` | `vec2` | Position in world coordinates                              |
| `state` | `vec4` | `(speed, impact, heat, accumulation)`                      |
| `mark`  | `vec2` | Latest impact point in local `uv` coordinates              |
| `data`  | `vec4` | Optional per-piece values returned by `data(pose)`         |

Set `padding` (in world units) alongside `shader` to expand the drawn quad on each side without changing picking or collisions. Padding rotates with the piece, and the physical edges remain at `uv` `±1`. Draw outside `±1` for glows or overhangs, and remove any `discard` that would clip them.

`sceneweave/webgl` also exports two optional GLSL helper strings, `sphereShadow` and `impactFlare`. Neither changes the renderer by default; prepend each string you use once to a fragment shader before `main`:

- `swSphereShadow(vec2 p, vec2 toLight)` returns a soft shadow mask. Measure `p` from the sphere center in radii, using the same axes for both vectors so rotating the sphere does not turn a fixed light. Set `padding` to at least `0.45` times the radius to draw the full shadow.
- `swImpactFlare(vec2 delta, float impact)` returns brightness that can exceed `1` near a hit. Pass `uv - mark` and `state.y` for a circle; for a rectangle, multiply the `x` offset by `width / height` to keep the flash round. Set `padding` so the flash can extend past the piece.

For example, a radius-40 disk whose `data` callback passes the center and a light position in world coordinates:

```ts
import { sphereShadow, impactFlare, type Material } from "sceneweave/webgl";

const planet: Material = {
  padding: 18,
  data: (p) => [p.x, p.y, 200, 80],
  shader:
    sphereShadow +
    impactFlare +
    `
    void main() {
      vec2 p = (world - data.xy) / 40.;
      float shadow = swSphereShadow(p, data.zw - data.xy);
      float flash = swImpactFlare(uv - mark, state.y);
      float disk = 1. - smoothstep(.97, 1., length(p));
      color = vec4(vec3(.04,.5,.6) * disk + flash,
                   max(max(disk, .65 * shadow), min(flash, 1.)));
    }`,
};
```

See [`demo/main.ts`](demo/main.ts) for an example with moving light, surface marks, and custom `data`.

## Pointer input and release rules

By default, `mount` picks grabbable pieces within `24` CSS pixels of the pointer. Set `pickTolerance: 0` in `mount` to require a direct hit on the shape, or pass `grab: (pose) => boolean` to restrict which pieces can be grabbed.

A grip temporarily hands control of the piece to the pointer. For custom input, call `world.grab(id, x, y)`, `world.drag(x, y)`, and `world.release(vx, vy, { x, y })` (omit the point to use the last grab or drag target). Call `world.cancel()` to drop without running release rules or throwing. The view cancels automatically on lost pointer capture, pointer cancellation, Escape, window blur, pause, hiding, or teardown. Pointer cancellation stops the throw, not gravity.

Register `world.onRelease` when you create the world (including on a fresh world for replay) to intercept throws. For example, guide a slow drop upward for half a second before handing it back to gravity:

```ts
world.onRelease(({ id, x, y, vx, vy, preventDefault }) => {
  if (Math.hypot(vx, vy) > 1) return;
  preventDefault();
  world.guide(id, { x, y: y - 30 }, 30);
});
```

`onRelease` runs synchronously after the grip ends and the prior mode is restored, before any throw velocity is applied, and returns an unsubscribe function. `x` and `y` are the pointer-up location in world coordinates (not the body center). `vx` and `vy` are the proposed throw velocity in world units per tick, or zero after a 90 ms pause. Call `preventDefault()` to suppress the throw and set your own motion.

To hand control back to physics after moving a piece kinematically, call `world.mode(id, "dynamic")` followed by `world.velocity(id, vx, vy, spin)` before the next step. Gravity and contacts still affect that step. Sceneweave discards stale contact impulses and spreads large overlap corrections across several ticks without capping throw speed.

## Guided paths

Use `world.guide(id, to, ticks, { via?, resume? })` to steer a piece to a `{ x, y }` point or another piece ID over a positive integer tick count:

```ts
import { scene } from "sceneweave";

const world = scene(
  [
    { id: "bead", x: 30, y: 80, r: 18 },
    { id: "target", x: 440, y: 40, r: 24, decorative: true },
  ],
  { gravity: 0, bounds: { left: 0, top: 0, right: 480, bottom: 160 } },
);

world.onGuide(({ id, status }) => {
  if (id === "bead") console.log(status);
});

world.guide("target", { x: 400, y: 120 }, 240);
world.guide("bead", "target", 240, {
  via: { x: 220, y: 10 },
  resume: true,
});
world.step(240);
```

- Omit `via` for a straight line. For a quadratic Bézier curve, pass its control point as `via`. Sceneweave copies point coordinates when the trip starts. It samples a moving target after each physics step, advancing chained targets first. Cycles throw. Bounds still apply, so a larger piece may stop short of its target.
- A guide temporarily switches the piece to `kinematic`. On arrival or drop, the piece returns to its original mode with zero velocity and spin. Gravity and contacts can move it on the next tick. `onGuide` reports `"arrived"` or `"dropped"` and returns an unsubscribe function.
- Catching pauses the trip. Releasing drops it by default. With `resume: true`, the trip restarts from the release position for the remaining ticks. Both run `onRelease` without the default throw. Cancelling the grip drops the trip without running `onRelease`.
- `cancelGuide(id)`, a mode change, or a replacement trip drops the old trip. You can't start a trip while holding the piece. `remove(id)` deletes the piece, detaches its ropes, cancels its grip and drops trips to or from it.

See [`examples/guides.js`](examples/guides.js) for an interactive catch-and-resume demo.

## Scene bounds

Pass `bounds` to `scene()` to keep movable pieces inside a rectangle:

```ts
const world = scene(pieces, {
  bounds: { left: 0, top: 0, right: 640, bottom: 480 },
  record: true,
});
```

Bounds are optional and apply to `dynamic`, `character`, and `kinematic` pieces at creation, on `move`, and on every tick (including while dragging). Static scenery and decorative pieces can extend past the edges.

- Edges stop outward motion while allowing sliding. They do not generate contact events or bounce; keep physical walls if you need those effects.
- Creating a movable piece or requesting a pose that cannot fit inside the bounds throws an error.
- If rotating a box would make it too large to fit, the simulation keeps its previous angle and stops its spin.
- Bounded circles use a 32-sided polygon collision hull around the specified radius so they can rest flush against an edge.

## Frame clock

`clock(world, beforeStep?)` is exported from `sceneweave` and runs without WebGL or a DOM. Use it to step a world in fixed 1/60 s ticks from elapsed milliseconds in Node, Canvas 2D, SVG, or custom animation loops (`sceneweave/webgl` uses it internally).

```ts
import { clock, scene } from "sceneweave";

const world = scene([{ id: "ball", x: 0, y: 0, r: 5 }]);
const prev = new Map<string, { x: number; y: number }>();

const timer = clock(world, () => {
  for (const p of world.pieces) prev.set(p.id, { x: p.x, y: p.y });
  if (world.tick === 18) world.velocity("ball", 4, 2);
});

const alpha = timer.advance(42);
const ball = world.get("ball");
const from = prev.get("ball") ?? ball;
const drawX = from.x + (ball.x - from.x) * alpha;
const drawY = from.y + (ball.y - from.y) * alpha;
```

Pass the difference between successive frame timestamps to `advance`, not the timestamp itself. It allows 1 ms for clock rounding. Each call counts up to 80 ms and discards the excess, so below 12.5 fps the scene runs in slow motion, and pauses leave no backlog. Call `timer.reset()` to discard any leftover fraction.

`beforeStep` runs before each tick, even if one frame spans several ticks. Save the previous pose there. Use the fraction returned by `advance` (0 to less than 1) to draw between that pose and the current one. Don't feed the interpolated pose back into physics.

For identical results at 60, 120 and 144 Hz, apply the same inputs in the same order at the same `world.tick`, not by frame or wall time. Use `beforeStep` for recorded inputs or register the same `onStep` rules for replay.

See [`examples/clock.mjs`](examples/clock.mjs) for a Node example comparing 60, 120, and 144 Hz schedules.

## Recording and replay

Create the world with `{ record: true }` to record external commands (`guide`, `cancelGuide`, `remove`, pointer commands, joints, and pose changes) and tick counts. Call `const tape = world.record()` to snapshot the tape, then run `make().replay(tape)` on a fresh world created with the same starting pieces, `seed`, `bounds`, registered rules, runtime, and pinned solver.

- The tape stores input commands, not callbacks or their side effects. Register `onStep`, `onContact`, `onRelease`, and `onGuide` rules on the fresh world before calling `replay(tape)`, and set up initial joints and velocities only once (those commands are already on the tape).
- Replay runs your `onRelease` and `onGuide` rules once, including any commands or temporary `onStep` or `onContact` rules they trigger. Commands issued inside those callbacks are not recorded as duplicate tape entries, and a temporary rule registered outside a replayed callback is not recorded.
- A tape that ends mid-animation can continue with `step()`.
- Keep rules synchronous and driven by scene state, event fields, and `world.random()` rather than wall time or external randomness.
- If a rule throws, discard the world and its tape; a partially applied command cannot be replayed reliably.
- Recording holds commands in memory until the scene is discarded.

## Limitations

- **Discrete solver:** Sceneweave wraps Matter.js (`0.20.0`), which is not a continuous collision solver. Slack ropes use a small tolerance, and fast-moving pieces can tunnel through thin interior obstacles. Use thick barriers and moderate speeds.
- **Bounds and crowding:** Scene bounds do not prevent tunneling through interior obstacles, and a fast pusher or crowded scene can leave pieces overlapping for several ticks.
- **Replay portability:** Cross-engine bit equality is not guaranteed, and replays across solver versions can follow different paths.
- **Renderer:** `sceneweave/webgl` requires WebGL 2 and supports one view per world.

## Development

Requires Node 24+ and pnpm 12.

```sh
pnpm install
pnpm exec tsc --noEmit
pnpm build
pnpm test
pnpm stress
pnpm browser
```

`pnpm build` writes the library to `dist/`, the standalone demo to `preview/eclipse.html`, and the guide example to `preview/guides.html`. `pnpm browser` runs Chrome verification checks and saves stills under `preview/`.

To run the two examples after `pnpm build`:

- Open `preview/guides.html` in a browser for the interactive guide-and-catch demo (`examples/guides.js`, `examples/guides.html`).
- Run `node examples/clock.mjs` for the headless fixed-step clock example (no browser or WebGL needed).

To package the library (without the demo) and verify it in a fresh temporary project with both Node imports and a lazy Vite production build in Chrome:

```sh
pnpm pack --pack-destination preview
pnpm check:package preview/sceneweave-0.6.0.tgz
```

## License

[MIT](LICENSE)
