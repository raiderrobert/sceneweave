# Sceneweave

Build a little physical scene in TypeScript. Run the rules without a browser, or attach a WebGL 2 canvas to light and move the pieces.

**Try it:** open `eclipse.html` from the private preview in a browser. No server or network connection is needed. Drag the sun across the tower, flick a block, or cut the thread. Reset puts the pieces back. With reduced motion, the picture stays still until you choose Play or Cut thread.

## Embed a scene

Install the private tarball with `pnpm add ./sceneweave-0.3.0.tgz`. Bundlers that select the `browser` export get ESM with Matter.js bundled. Node uses the installed Matter.js dependency. Set the canvas size in CSS, for example `canvas { width: min(100%, 320px); aspect-ratio: 4 / 3; }`. Match that ratio to the world. Only the canvas handles drags.

```ts
import { scene } from 'sceneweave'
import { mount } from 'sceneweave/webgl'

const make = () => scene([
  { id: 'floor', x: 160, y: 230, w: 320, h: 20, mode: 'static' },
  { id: 'mobile', x: 160, y: 30, children: [
    { id: 'bead', x: 0, y: 90, r: 28, material: 'glass' }
  ] }
], { seed: 42, record: true })

const world = make()
world.rope('cord', { x: 160, y: 30 }, 'mobile/bead', 90)
world.velocity('mobile/bead', 5, 0)
const view = mount(document.querySelector('canvas')!, world, {
  width: 320, height: 240,
  materials: { glass: { shader: `void main() {
    if (length(uv) > 1.) discard;
    float glint = max(0., 1. - length(uv + .35));
    color = vec4(.15 + state.z, .4 + glint, .7 + .02 * state.x, 1.);
  }` } }
})
```

Call `world.detach('cord')` to drop the bead. Call `view.destroy()` when removing the canvas. `view.pause(true)` stops animation and cancels a grab. `view.pause(false)` resumes. Offer a Play button for people who prefer reduced motion. The view sleeps when the scene settles and pauses when hidden. Use one view per world. No browser? Call `world.step(60)` for one second instead.

## Handle a release

Set `pickTolerance: 0` in `mount` to require a hit on the piece. The default reach is 24 CSS pixels beyond the shape. Set `padding: 12` alongside a material’s `shader` to draw 12 world units farther on each side. Padding rotates with the piece and never changes picking or collisions. The original edges still have UV coordinates ±1. Draw outside that range for a glow or an overhang. Remove any shader discard that would clip it.

Register release rules when you create the world, including on a fresh world for replay. For example, guide a slow drop for half a second, then let gravity take over:

```ts
const guides = new Map<string, () => void>()
world.onRelease(({ id, x, y, vx, vy, preventDefault }) => {
  guides.get(id)?.()
  if (Math.hypot(vx, vy) > 1) return
  preventDefault()
  world.mode(id, 'kinematic')
  let frame = 0
  const stop = () => {
    unsubscribe()
    guides.delete(id)
    world.mode(id, 'dynamic')
  }
  const unsubscribe = world.onStep(() => {
    if (world.held === id) return stop()
    world.move(id, x, y - ++frame)
    if (frame === 30) {
      stop()
      world.velocity(id, 0, 0)
    }
  })
  guides.set(id, stop)
})
```

The hook runs synchronously after the grip ends and the prior mode returns, before the throw. It returns an unsubscribe function. The point is the pointer-up location in world coordinates, not the body center. Velocity is the proposed throw in world units per tick, zero after a 90 ms pause. Call `preventDefault()` to suppress the throw and set your own motion. For custom input use `world.release(vx, vy, { x, y })`; omit the point to use the last grab or drag target. Use `world.cancel()` to drop without running release rules or throwing. The view cancels on lost capture, pointer cancellation, Escape, blur, pause, hiding or teardown.

The tape stores the input, not the callback or its effects. Replay runs your release rule once, including any temporary step or contact rules it installs. A tape ending mid-animation can continue with `step()`. Registering a temporary rule outside a replayed callback does **not** record it. Keep decisions synchronous and based on scene state, event fields and seeded randomness. If a rule throws, discard the world and its tape: a partially applied command cannot be replayed reliably. Old two-velocity release commands still work.

## Keep pieces inside a rectangle

```ts
const world = scene(pieces, {
  bounds: { left: 0, top: 0, right: 640, bottom: 480 },
  record: true,
})
```

Bounds are optional. They keep circles and rotated boxes inside the rectangle at creation, on `move`, and at each tick, including while dragging. They apply to dynamic, character and kinematic pieces. Static scenery and decorative pieces can extend past the edges. Use the same bounds for replay.

An edge stops outward motion but allows sliding. Bounds don’t generate contacts or bounce. Keep physical walls if you need those effects. If a rotation would make a box too large to fit, the simulation keeps its previous angle and stops the spin. Creating a movable piece or requesting a pose that cannot fit throws. A fast pusher or crowded scene can still leave pieces overlapping for several ticks. Bounded circles use a 32-sided collision hull around the specified radius so they can touch a wall flush with an edge. Bounds don’t prevent tunneling through interior obstacles.

To hand control back, call `mode(id, 'dynamic')` then `velocity(id, vx, vy, spin)` before the next step. Gravity and contacts still affect that step. Sceneweave discards the old contact impulses and spreads large overlap corrections over several ticks without limiting throw speed. Replays across solver versions can differ.

## Authoring notes

- Positions are centers, positive y points down, and angles are radians. Velocity and spin are per 1/60 s tick. A group applies its transform once. Reuse a function returning `Piece` under distinct IDs. `rope(key, anchorOrId, id, length)` sets an approximate maximum length. Pass `0.85, false` after length for a fixed distance. Joints connect centers. Slack uses a small tolerance; this is not a continuous solver. Use thick barriers and moderate speeds.
- `mode(id, mode)` keeps the pose. `static` stays put; `kinematic` follows `move`; `character` falls but stays upright relative to its initial angle; `dynamic` can roll. A grip temporarily gives the pointer control. Use `grab`, `drag` and `release(vx, vy)` for custom input. Pointer cancellation stops the throw, not gravity.
- `get(id)` gives a live pose. Treat it as read-only. `onStep` runs before physics. `onContact` reports `start` and `end` after the solver with IDs, a world point and relative speed. Both return unsubscribe functions. Run seeded rules here with `world.random()`. A registered step rule keeps the clock running. Unsubscribe it when the animation ends so the view can rest.
- Materials draw in creation order. Unmatched pieces are invisible. Set `decorative: true` on noncolliding art. Write a GLSL ES 3 fragment `main` assigning `color`. Inputs: local `uv` from −1 to 1 across the physical box, `world` coordinates, `state` (speed, impact, heat, accumulated impact), `mark` (latest impact in local UV) and optional `data` from a four-number callback. See `demo/main.ts` for moving light and surface marks.
- With `record: true`, `const tape = world.record()` copies external commands and tick count. Run `make().replay(tape)` with the same starting pieces, seed, registered rules, runtime and pinned solver. Set up joints and motion only once: those commands are already on the tape. Don't depend on wall time or random calls outside the rules. Cross-engine bit equality isn't guaranteed. Recording consumes memory until the scene is discarded.

## Develop

Use Node 24+ and pnpm 12. Run `pnpm install`, `pnpm exec tsc --noEmit`, `pnpm build`, `pnpm test`, then `pnpm stress` and `pnpm browser` (installed Chrome). Build writes `preview/eclipse.html`; the browser checks save stills there. `pnpm pack --pack-destination preview` packages the built library without the demo. Run `pnpm check:package preview/sceneweave-0.3.0.tgz` to install the tarball in a temporary project, check Node imports, and load a lazy scene in a Vite production build in Chrome. See [PLAN.md](PLAN.md) for solver measurements.
