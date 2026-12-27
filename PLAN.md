# Sceneweave Implementation Plan

Goal: let an author build and replay a small physical scene without a browser, then add light and input to one canvas. The first audience is web developers trying a private, offline kinetic sculpture. Use engraved metal and mineral textures, deep ink and amber, large touch targets and a still composition by default for reduced motion.

- [x] Measure browser entries before picking a solver.
- [x] Test transforms, contacts, handoffs, ropes and replay, then implement a fixed-step world. Groups place pieces; constraints bind them after placement.
- [x] Test an offline example and build a separate WebGL surface with scoped pointer capture and a sleeping clock.
- [x] Inspect desktop and narrow screenshots, measure frames, pack and install, review and retest before PR.

## Decision

Measured with esbuild 0.28.2, browser ESM, bundle + minify, gzip level 9. Registry dates below are package creation and selected release, not project inception. Links give version history and upstream source.

| npm entry | Dates | License | Min / gzip bytes |
|---|---|---|---:|
| [matter-js 0.20.0 Engine](https://www.npmjs.com/package/matter-js/v/0.20.0) | Jun 2014 / Jun 2024 | MIT | 86369 / 27720 |
| [planck 1.5.1 World](https://www.npmjs.com/package/planck/v/1.5.1) | May 2021 / Oct 2026 | MIT | 209942 / 46086 |
| [@dimforge/rapier2d-compat 0.21.0 all](https://www.npmjs.com/package/@dimforge/rapier2d-compat/v/0.21.0) | Jan 2021 / Sep 2026 | Apache 2 | 3406973 / 1281653 |
| [pixi.js 8.24.0 Application](https://www.npmjs.com/package/pixi.js/v/8.24.0) | Jan 2014 / Dec 2026 | MIT | 547912 / 158988 |

Matter is older and lacks native kinematics and continuous collision detection. It leaves roughly 10 KB for everything else. Planck has stronger joint and kinematic support but exceeds the budget alone. Rapier bundles WASM; Pixi would add a renderer without solving physics. These are entry costs, not feature-equivalent benchmarks. All can run locally without a service, runtime network calls, accounts or license fees. Keep the renderer optional and expose poses, not solver objects. Defer a second solver adapter until a real need justifies testing two sets of contact semantics.

## Measurements on an M2 Pro

In Node 26.8.1, 30 unit boxes dropped in a six-column grid onto a floor under gravity 10, with 50 scene units per meter in Matter. Across the first 120 ticks of 20 fresh worlds after five warmups, Matter averaged 0.013 ms per tick (p95 0.021); Planck averaged 0.091 ms (p95 0.138). These are local solver timings, not a comparison of collision quality.

`pnpm build` measured the complete offline page at 102,668 bytes, 35,403 gzip or 30,859 Brotli. `pnpm browser` sampled about 60 animation callbacks/s in Chrome on Metal at 693 × 758 and 780 × 854 backing pixels. The second is a 390 × 844 emulated touch viewport at 2×, not a phone. Over 90 frames, mean CPU time for physics was 0.07 / 0.08 ms and WebGL submission 0.03 / 0.02 ms. This does not measure GPU completion, power or physical phone performance. Both scenes reached rest by tick 480 and stopped ticking. Reduced-motion captures stayed identical until input.

The same scene shows moving reflections, local impact marks and changed material heat. A sprite comparison would require a second art pass; it is not included in the size or performance claims.
