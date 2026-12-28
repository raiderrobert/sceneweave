import M from "matter-js";
import type { Point, Pose } from "./index.js";
const { Body, Vector } = M;
export type Bounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type SolverBody = M.Body & {
  positionImpulse: Point;
  constraintImpulse: Point & { angle: number };
};
function clearCorrections(body: M.Body) {
  const b = body as SolverBody;
  b.positionImpulse.x = b.positionImpulse.y = 0;
  b.constraintImpulse.x = b.constraintImpulse.y = b.constraintImpulse.angle = 0;
}

export function resetContacts(engine: M.Engine, body: M.Body) {
  return resetGroup(engine, new Set([body]));
}

export function resetGroup(engine: M.Engine, group: Set<M.Body>) {
  const pairs: M.Pair[] = engine.pairs.list;
  const byBody =
    group.size > 1 && pairs.length > 64
      ? new Map<M.Body, M.Pair[]>()
      : undefined;
  if (byBody) {
    for (const pair of pairs)
      for (const b of [pair.bodyA, pair.bodyB]) {
        const list = byBody.get(b);
        if (list) list.push(pair);
        else byBody.set(b, [pair]);
      }
  }
  for (const b of group) {
    clearCorrections(b);
    for (const pair of byBody ? (byBody.get(b) ?? []) : pairs) {
      const { bodyA, bodyB } = pair;
      if (bodyA !== b && bodyB !== b) continue;
      for (const contact of pair.contacts)
        contact.normalImpulse = contact.tangentImpulse = 0;
      const other = bodyA === b ? bodyB : bodyA;
      if (!other.isStatic) group.add(other);
    }
  }
  return group;
}

export function recover(b: M.Body, integrated: Point, prior: Point) {
  const travel = Vector.magnitude(Vector.sub(b.position, prior));
  const inertial = Vector.magnitude(Vector.sub(integrated, prior));
  if (travel <= inertial + 2) return false;
  const correction = Vector.sub(b.position, integrated),
    length = Vector.magnitude(correction);
  Body.setPosition(
    b,
    Vector.add(integrated, Vector.mult(correction, 2 / length)),
  );
  return true;
}

export function limits(bounds: Bounds, p: Pose, angle: number) {
  const c = p.r ? 0 : Math.abs(Math.cos(angle)),
    s = p.r ? 0 : Math.abs(Math.sin(angle));
  const dx = p.r || (p.w * c + p.h * s) / 2,
    dy = p.r || (p.w * s + p.h * c) / 2;
  const left = bounds.left + dx,
    right = bounds.right - dx,
    top = bounds.top + dy,
    bottom = bounds.bottom - dy;
  if (left > right + 1e-9 || top > bottom + 1e-9) return;
  return { left, right, top, bottom };
}
export function project(l: Bounds, { x, y }: Point) {
  return {
    x: Math.max(l.left, Math.min(l.right, x)),
    y: Math.max(l.top, Math.min(l.bottom, y)),
  };
}
export function contain(bounds: Bounds, p: Pose, b: M.Body) {
  let l = limits(bounds, p, b.angle);
  if (!l) {
    l = limits(bounds, p, p.angle);
    if (!l) throw Error(`Piece does not fit bounds: ${p.id}`);
    Body.setAngle(b, p.angle);
    Body.setAngularVelocity(b, 0);
  }
  const { x, y } = project(l, b.position);
  if (x === b.position.x && y === b.position.y) return;
  const v = Body.getVelocity(b);
  if ((b.position.x - x) * v.x > 0) v.x = 0;
  if ((b.position.y - y) * v.y > 0) v.y = 0;
  Body.setPosition(b, { x, y });
  Body.setVelocity(b, v);
  clearCorrections(b);
}
