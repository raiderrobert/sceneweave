# Sceneweave

Build a little physical scene in TypeScript. Run the rules without a browser, or attach a WebGL 2 canvas to light and move the pieces.

**Try it:** open `eclipse.html` from the private preview in a browser. No server or network connection is needed. Drag the sun across the tower, flick a block, or cut the thread. Reset puts the pieces back. With reduced motion, the picture stays still until you choose Play or Cut thread.

## Embed a scene

Install the private tarball with `pnpm add ./sceneweave-0.1.0.tgz`. Use a bundler that handles ESM and CommonJS. Set the canvas size in CSS, for example `canvas { width: min(100%, 320px); aspect-ratio: 4 / 3; }`. Match that ratio to the world. Only the canvas handles drags.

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

## Authoring notes

- Positions are centers, positive y points down, and angles are radians. Velocity and spin are per 1/60 s tick. A group applies its transform once. Reuse a function returning `Piece` under distinct IDs. `rope(key, anchorOrId, id, length)` sets an approximate maximum length. Pass `0.85, false` after length for a fixed distance. Joints connect centers. Slack uses a small tolerance; this is not a continuous solver. Use thick barriers and moderate speeds.
- `mode(id, mode)` keeps the pose. `static` stays put; `kinematic` follows `move`; `character` falls but stays upright relative to its initial angle; `dynamic` can roll. A grip temporarily gives the pointer control. Use `grab`, `drag` and `release(vx, vy)` for custom input. Pointer cancellation stops the throw, not gravity.
- `get(id)` gives a live pose. Treat it as read-only. `onStep` runs before physics. `onContact` reports `start` and `end` after the solver with IDs, a world point and relative speed. Both return unsubscribe functions. Run seeded rules here with `world.random()`. A registered step rule keeps the clock running. Unsubscribe it when the animation ends so the view can rest.
- Materials draw in creation order. Unmatched pieces are invisible. Set `decorative: true` on noncolliding art. Write a GLSL ES 3 fragment `main` assigning `color`. Inputs: local `uv` from −1 to 1, `world` coordinates, `state` (speed, impact, heat, accumulated impact), `mark` (latest impact in local UV) and optional `data` from a four-number callback. See `demo/main.ts` for moving light and surface marks.
- With `record: true`, `const tape = world.record()` copies external commands and tick count. Run `make().replay(tape)` with the same starting pieces, seed, registered rules, runtime and pinned solver. Set up joints and motion only once: those commands are already on the tape. Don't depend on wall time or random calls outside the rules. Cross-engine bit equality isn't guaranteed. Recording consumes memory until the scene is discarded.

## Develop

Use Node 24+ and pnpm 12. Run `pnpm install`, `pnpm exec tsc --noEmit`, `pnpm build`, `pnpm test`, then `pnpm browser` (installed Chrome). Build writes `preview/eclipse.html`; the browser checks save stills there. `pnpm pack --pack-destination preview` packages the built library without the demo. See [PLAN.md](PLAN.md) for solver measurements.
