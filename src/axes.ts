import type M from "matter-js";
import type { SolverBody } from "./physics.js";

const count = 16,
  all = (1 << count) - 1;

type Hull = {
  body: M.Body;
  axes: M.Vector[];
  keep: number;
  inner: number;
  outer: number;
};

/** The squared distance to any point on an edge is at least the smaller
 * squared endpoint radius minus one quarter of the squared edge length. */
function measure(body: M.Body): Hull {
  const { vertices, position, axes } = body;
  let min = Infinity,
    max = 0,
    chord = 0,
    prev = vertices[vertices.length - 1];
  for (const v of vertices) {
    const d = (v.x - position.x) ** 2 + (v.y - position.y) ** 2;
    min = Math.min(min, d);
    max = Math.max(max, d);
    chord = Math.max(chord, (v.x - prev.x) ** 2 + (v.y - prev.y) ** 2);
    prev = v;
  }
  return {
    body,
    axes,
    keep: 0,
    inner: Math.sqrt(min - chord / 4),
    outer: Math.sqrt(max),
  };
}

/** Keep every axis whose possible overlap includes the minimum, in Matter's tie order. */
function include(
  h: Hull,
  b: M.Body,
  other: Hull | undefined,
  low: Float64Array,
) {
  const { body, axes, inner, outer } = h;
  if (h.keep === all || axes.length !== count) return;
  const { x, y } = body.position;
  const dx = b.position.x - x,
    dy = b.position.y - y;
  const eps =
    1e-10 *
    (1 +
      Math.abs(x) +
      Math.abs(y) +
      outer +
      Math.abs(dx) +
      Math.abs(dy) +
      (b.bounds.max.x - b.bounds.min.x) +
      (b.bounds.max.y - b.bounds.min.y));
  let best = Infinity;
  for (let i = 0; i < count; i++) {
    const a = axes[i];
    const length = Math.sqrt(a.x * a.x + a.y * a.y);
    let lo, hi;
    if (other) {
      const d = Math.abs(a.x * dx + a.y * dy);
      lo = other.inner * length - d;
      hi = other.outer * length - d;
    } else {
      let min = Infinity,
        max = -Infinity;
      for (const v of b.vertices) {
        const t = (v.x - x) * a.x + (v.y - y) * a.y;
        min = Math.min(min, t);
        max = Math.max(max, t);
      }
      lo = hi = Math.min(-min, max);
    }
    low[i] = inner * length + lo;
    best = Math.min(best, outer * length + hi);
  }
  for (let i = 0; i < count; i++) if (!(low[i] > best + eps)) h.keep |= 1 << i;
}

/** Select axes after integration only when constraint solving cannot move the bodies. */
export function narrow(bodies: M.Body[]) {
  if (!bodies.some((b) => !b.isStatic && !b.isSleeping)) return;
  const hulls = new Map<M.Body, Hull>();
  for (const b of bodies) {
    const c = (b as SolverBody).constraintImpulse;
    if (c.x || c.y || c.angle) return;
    if (b.vertices.length === 32) hulls.set(b, measure(b));
  }
  if (!hulls.size) return;
  const low = new Float64Array(count);
  const sorted = bodies.slice().sort((a, b) => a.bounds.min.x - b.bounds.min.x);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i],
      first = hulls.get(a);
    if (!a.collisionFilter.mask) continue;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.bounds.min.x > a.bounds.max.x) break;
      if (
        !b.collisionFilter.mask ||
        b.bounds.min.y > a.bounds.max.y ||
        b.bounds.max.y < a.bounds.min.y ||
        ((a.isStatic || a.isSleeping) && (b.isStatic || b.isSleeping))
      )
        continue;
      const second = hulls.get(b);
      if (first) include(first, b, second, low);
      if (second) include(second, a, first, low);
    }
  }
  for (const { body, axes, keep } of hulls.values())
    if (keep && keep !== all)
      body.axes = axes.filter((_, i) => keep & (1 << i));
  return hulls;
}
