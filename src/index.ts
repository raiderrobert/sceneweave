import M from "matter-js";
import { narrow } from "./axes.js";
export { clock } from "./clock.js";
import {
  contain,
  limits,
  project,
  resetContacts,
  resetGroup,
  recover,
  type Bounds,
} from "./physics.js";
export type { Bounds } from "./physics.js";
const {
  Body,
  Bodies,
  Engine,
  Composite,
  Constraint,
  Sleeping,
  Events,
  Vector,
} = M;
export type Point = { x: number; y: number };
export type Mode = "static" | "kinematic" | "character" | "dynamic";
type Base = Point & { id: string; angle?: number };
export type Piece = Base &
  (
    | { children: Piece[] }
    | (({ r: number } | { w: number; h: number }) & {
        mode?: Mode;
        material?: string;
        decorative?: boolean;
        bounce?: number;
        friction?: number;
      })
  );
export type Pose = Point & {
  id: string;
  angle: number;
  mode: Mode;
  material: string;
  w: number;
  h: number;
  r: number;
  speed: number;
  impact: number;
  heat: number;
  accumulation: number;
  mark: Point;
};
export type Contact = Point & {
  a: string;
  b: string;
  phase: "start" | "end";
  speed: number;
};
export type Release = Point & {
  id: string;
  vx: number;
  vy: number;
  preventDefault(): void;
};
type Anchor = Point | string;
export type GuideEvent = { id: string; status: "arrived" | "dropped" };
export type GuideOptions = { via?: Point; resume?: boolean };
type Trip = GuideOptions & {
  from: Point;
  to: Anchor;
  mode: Mode;
  elapsed: number;
  duration: number;
};
type Command =
  | ["guide", string, Anchor, number, GuideOptions]
  | ["cancelGuide", string]
  | ["remove", string]
  | ["mode", string, Mode]
  | ["move", string, number, number, number]
  | ["velocity", string, number, number, number]
  | ["rope", string, Anchor, string, number, number, boolean]
  | ["detach", string]
  | ["grab", string, number, number]
  | ["drag", number, number]
  | ["release", number, number, Point?]
  | ["cancel"];
export type Tape = { ticks: number; commands: [number, Command][] };
export type Scene = ReturnType<typeof scene>;
export function scene(
  tree: Piece[],
  options: {
    seed?: number;
    record?: boolean;
    gravity?: number;
    bounds?: Bounds;
  } = {},
) {
  const engine = Engine.create({ enableSleeping: true });
  engine.gravity.y = options.gravity ?? 1;
  const bounds = options.bounds && { ...options.bounds };
  if (
    bounds &&
    (![bounds.left, bounds.right, bounds.top, bounds.bottom].every(
      Number.isFinite,
    ) ||
      bounds.left >= bounds.right ||
      bounds.top >= bounds.bottom)
  )
    throw Error("Invalid scene bounds");
  const recovering = new Map<M.Body, Point>();
  const bounded = (b: M.Body) =>
    b.collisionFilter.mask !== 0 && get(b.label).mode !== "static";
  const pieces: Pose[] = [],
    bodies = new Map<string, M.Body>(),
    poses = new Map<string, Pose>(),
    links = new Map<string, M.Constraint>(),
    releases = new Set<(e: Release) => void>(),
    listeners = new Set<(e: Contact) => void>(),
    wakes = new Set<() => void>();
  const body = (id: string) => {
    const b = bodies.get(id);
    if (!b) throw Error(`Unknown piece: ${id}`);
    return b;
  };
  const get = (id: string) => {
    body(id);
    return poses.get(id)!;
  };
  function place(
    nodes: Piece[],
    origin: Point,
    rotation: number,
    prefix: string,
  ) {
    for (const n of nodes) {
      const id = prefix + n.id,
        angle = rotation + (n.angle ?? 0),
        { x, y } = Vector.add(origin, Vector.rotate(n, rotation));
      if ("children" in n) {
        place(n.children, { x, y }, angle, id + "/");
        continue;
      }
      if (bodies.has(id)) throw Error(`Duplicate piece: ${id}`);
      const mode = n.mode ?? "dynamic",
        r = "r" in n ? n.r : 0,
        w = "w" in n ? n.w : 2 * r,
        h = "h" in n ? n.h : 2 * r;
      const b = !r
        ? Bodies.rectangle(x, y, w, h)
        : bounds && !n.decorative
          ? Bodies.polygon(x, y, 32, r / Math.cos(Math.PI / 32))
          : Bodies.circle(x, y, r);
      inertia.set(id, b.inertia);
      if (n.decorative) b.collisionFilter.mask = 0;
      b.label = id;
      b.friction = n.friction ?? 0.35;
      b.restitution = n.bounce ?? 0.1;
      Body.setAngle(b, angle);
      bodies.set(id, b);
      Composite.add(engine.world, b);
      const p = {
        id,
        x,
        y,
        w,
        h,
        r,
        angle,
        mode,
        material: n.material ?? "",
        speed: 0,
        impact: 0,
        heat: 0,
        accumulation: 0,
        mark: { x: 0, y: 0 },
      };
      pieces.push(p);
      poses.set(id, p);
      switchMode(p, mode);
    }
  }
  function requireFit(p: Pose) {
    const b = body(p.id);
    if (bounds && b.collisionFilter.mask !== 0 && !limits(bounds, p, b.angle))
      throw Error(`Piece does not fit bounds: ${p.id}`);
  }
  function switchMode(p: Pose, mode: Mode) {
    const b = body(p.id),
      fixed = mode === "static" || mode === "kinematic";
    if (mode !== "static") requireFit(p);
    Sleeping.set(b, false);
    if (p.mode !== mode) {
      resetContacts(engine, b);
      if (b.isStatic && !fixed) recovering.set(b, { ...b.position });
      else recovering.delete(b);
    }
    if (b.isStatic !== fixed) {
      const { friction, restitution } = b;
      Body.setStatic(b, fixed);
      Object.assign(b, { friction, restitution });
    }
    Body.setInertia(
      b,
      mode === "character" || fixed ? Infinity : inertia.get(p.id)!,
    );
    if (fixed) Body.setVelocity(b, { x: 0, y: 0 });
    if (mode !== "dynamic") Body.setAngularVelocity(b, 0);
    p.mode = mode;
    if (bounds && bounded(b)) {
      contain(bounds, p, b);
      sync(p);
    }
  }
  const inertia = new Map<string, number>();
  place(tree, { x: 0, y: 0 }, 0, "");
  let seed = options.seed ?? 1,
    ticks = 0,
    held: M.Constraint | undefined,
    pointer: Point = { x: 0, y: 0 },
    prior: Mode = "dynamic",
    inside = false,
    used = false;
  const slack = new Map<M.Constraint, number>(),
    pending: Contact[] = [];
  let quiet = 0;
  const commands: Tape["commands"] = [],
    rules = new Set<() => void>();
  function sync(p: Pose, b = body(p.id)) {
    p.x = b.position.x;
    p.y = b.position.y;
    p.angle = b.angle;
    p.speed = b.isSleeping ? 0 : Body.getSpeed(b);
  }
  const contact = (e: M.IEventCollision<M.Engine>) => {
    const phase = e.name === "collisionStart" ? "start" : "end";
    for (const pair of e.pairs) {
      const { bodyA: a, bodyB: b, collision: c } = pair;
      if (!bodies.has(a.label) || !bodies.has(b.label)) continue;
      const { x, y } = c.supports[0] ?? a.position,
        speed = Vector.magnitude(Vector.sub(a.velocity, b.velocity));
      if (phase === "start" && speed > 0.5)
        for (const v of [a, b]) {
          const p = get(v.label);
          p.mark = Vector.rotate(Vector.sub({ x, y }, v.position), -v.angle);
          p.impact = Math.min(1, speed / 9);
          p.heat = Math.min(1, p.heat + p.impact);
          p.accumulation += p.impact;
        }
      pending.push({ a: a.label, b: b.label, phase, x, y, speed });
    }
  };
  Events.on(engine, "collisionStart", contact);
  Events.on(engine, "collisionEnd", contact);
  const trips = new Map<string, Trip>(),
    guideListeners = new Set<(event: GuideEvent) => void>(),
    outcomes: GuideEvent[] = [];
  function finish(id: string, status: GuideEvent["status"] = "dropped") {
    const trip = trips.get(id);
    if (!trip) return;
    trips.delete(id);
    quiet = 0;
    const p = get(id);
    if (held?.bodyB?.label === id) prior = trip.mode;
    else {
      switchMode(p, trip.mode);
      const b = body(id);
      Body.setVelocity(b, { x: 0, y: 0 });
      Body.setAngularVelocity(b, 0);
      sync(p, b);
    }
    outcomes.push({ id, status });
  }
  function notify() {
    const nested = inside;
    inside = true;
    try {
      for (const event of outcomes.splice(0))
        guideListeners.forEach((fn) => fn(event));
    } finally {
      inside = nested;
    }
  }
  function move(id: string, tx: number, ty: number, angle: number) {
    const b = body(id);
    let target = { x: tx, y: ty };
    if (bounds && bounded(b)) {
      const l = limits(bounds, get(id), angle);
      if (!l) throw Error(`Piece does not fit bounds: ${id}`);
      target = project(l, target);
    }
    const { x, y } = target;
    Sleeping.set(b, false);
    if (b.isStatic) {
      if (
        (x !== b.position.x || y !== b.position.y || angle !== b.angle) &&
        engine.pairs.list.some(
          (pair: M.Pair) =>
            (pair.bodyA === b || pair.bodyB === b) &&
            pair.separation > pair.slop + 0.5,
        )
      ) {
        for (const neighbor of resetContacts(engine, b))
          if (!neighbor.isStatic)
            recovering.set(neighbor, { ...neighbor.position });
      }
      Body.setVelocity(b, Vector.sub({ x, y }, b.position));
      Body.setAngularVelocity(b, angle - b.angle);
    }
    Body.setPosition(b, { x, y });
    Body.setAngle(b, angle);
    if (!bounds && b.isStatic && b.collisionFilter.mask !== 0) {
      for (const other of bodies.values())
        if (
          !other.isStatic &&
          other.collisionFilter.mask !== 0 &&
          M.Bounds.overlaps(b.bounds, other.bounds)
        )
          recovering.set(other, { ...other.position });
    }
    sync(get(id));
  }
  function advanceGuides() {
    const visited = new Set<string>();
    function advance(id: string) {
      const trip = trips.get(id);
      if (!trip || held?.bodyB?.label === id || visited.has(id)) return;
      visited.add(id);
      const { from, to, via, duration } = trip;
      if (typeof to === "string") advance(to);
      const dest = typeof to === "string" ? get(to) : to;
      const t = ++trip.elapsed / duration,
        u = 1 - t;
      function at(k: keyof Point) {
        return via
          ? u * u * from[k] + 2 * u * t * via[k] + t * t * dest[k]
          : u * from[k] + t * dest[k];
      }
      move(id, at("x"), at("y"), get(id).angle);
      for (const other of bodies.values())
        if (other.isSleeping) Sleeping.set(other, false);
      if (t === 1) finish(id, "arrived");
    }
    for (const id of trips.keys()) advance(id);
  }
  function apply(c: Command) {
    switch (c[0]) {
      case "guide": {
        const [, id, to, duration, options] = c,
          p = get(id);
        if (!Number.isSafeInteger(duration) || duration < 1)
          throw Error("Expected a positive guide tick count");
        if (held?.bodyB?.label === id) throw Error("Cannot guide a held piece");
        for (const point of [to, options.via])
          if (
            point !== undefined &&
            typeof point !== "string" &&
            (!Number.isFinite(point.x) || !Number.isFinite(point.y))
          )
            throw Error("Invalid guide point");
        if (typeof to === "string") {
          get(to);
          let target: Anchor | undefined = to;
          while (typeof target === "string") {
            if (target === id) throw Error("Circular guide");
            target = trips.get(target)?.to;
          }
        }
        requireFit(p);
        finish(id);
        const mode = p.mode;
        switchMode(p, "kinematic");
        sync(p);
        trips.set(id, {
          ...options,
          from: { x: p.x, y: p.y },
          to,
          mode,
          duration,
          elapsed: 0,
        });
        break;
      }
      case "cancelGuide":
        finish(c[1]);
        break;
      case "remove": {
        const id = c[1],
          b = body(id);
        if (held?.bodyB === b) drop();
        finish(id);
        for (const [other, trip] of trips) if (trip.to === id) finish(other);
        for (const [key, joint] of links)
          if (joint.bodyA === b || joint.bodyB === b) detach(key);
        resetContacts(engine, b);
        Composite.remove(engine.world, b);
        recovering.delete(b);
        pieces.splice(pieces.indexOf(get(id)), 1);
        poses.delete(id);
        bodies.delete(id);
        inertia.delete(id);
        break;
      }
      case "mode":
        finish(c[1]);
        if (held?.bodyB?.label === c[1]) prior = c[2];
        else switchMode(get(c[1]), c[2]);
        break;
      case "move":
        move(c[1], c[2], c[3], c[4]);
        break;
      case "velocity": {
        const [, id, x, y, spin] = c,
          b = body(id);
        Sleeping.set(b, false);
        Body.setVelocity(b, { x, y });
        Body.setAngularVelocity(b, get(id).mode === "character" ? 0 : spin);
        break;
      }
      case "rope": {
        const [, key, a, id, length, stiffness] = c;
        if (links.has(key)) throw Error(`Duplicate joint: ${key}`);
        const joint = Constraint.create({
          ...(typeof a === "string"
            ? { bodyA: body(a) }
            : { pointA: { ...a } }),
          bodyB: body(id),
          length,
          stiffness,
          damping: 0.07,
        });
        if (c[6]) slack.set(joint, stiffness);
        links.set(key, joint);
        Composite.add(engine.world, joint);
        Sleeping.set(body(id), false);
        break;
      }
      case "detach": {
        detach(c[1]);
        break;
      }
      case "grab": {
        const [, id, x, y] = c,
          b = body(id);
        if (held) {
          requireFit(get(id));
          drop();
        }
        prior = get(id).mode;
        const trip = trips.get(id),
          mode = trip?.mode ?? prior;
        switchMode(get(id), mode === "character" ? mode : "dynamic");
        if (trip) {
          Body.setVelocity(b, { x: 0, y: 0 });
          sync(get(id), b);
        }
        pointer = { x, y };
        recovering.delete(b);
        held = Constraint.create({
          pointA: { x, y },
          bodyB: b,
          pointB: Vector.sub({ x, y }, b.position),
          length: 0,
          stiffness: 0.18,
          damping: 0.25,
        });
        Composite.add(engine.world, held);
        break;
      }
      case "drag":
        if (held) {
          pointer = { x: c[1], y: c[2] };
          Sleeping.set(held.bodyB!, false);
        }
        break;
      case "cancel":
        if (held) Body.setAngularVelocity(drop()!, 0);
        break;
      case "release": {
        if (!held) break;
        const [, vx, vy, point = pointer] = c;
        const guided = trips.has(held.bodyB!.label);
        const b = drop(true)!;
        const spin = Body.getAngularVelocity(b);
        Body.setAngularVelocity(b, 0);
        let prevented = false;
        const event: Release = {
          id: b.label,
          x: point.x,
          y: point.y,
          vx,
          vy,
          preventDefault() {
            prevented = true;
          },
        };
        const nested = inside;
        inside = true;
        try {
          releases.forEach((fn) => fn(event));
        } finally {
          inside = nested;
        }
        if (!guided && !prevented && !b.isStatic && bodies.has(b.label)) {
          Body.setVelocity(b, { x: vx, y: vy });
          if (get(b.label).mode === "dynamic") Body.setAngularVelocity(b, spin);
        }
        break;
      }
    }
    if (outcomes.length) notify();
    used = true;
    quiet = 0;
    if (c[0] !== "drag")
      for (const other of bodies.values())
        if (other.isSleeping) Sleeping.set(other, false);
    if (!inside) {
      if (options.record) commands.push([ticks, c]);
      wakes.forEach((fn) => fn());
    }
  }
  function detach(key: string) {
    const j = links.get(key);
    if (!j) return;
    Composite.remove(engine.world, j);
    slack.delete(j);
    links.delete(key);
    for (const b of [j.bodyA, j.bodyB]) if (b) Sleeping.set(b, false);
  }
  function drop(released = false) {
    if (!held) return;
    const b = held.bodyB!;
    Composite.remove(engine.world, held);
    held = undefined;
    const p = get(b.label);
    if (p.mode === prior) resetContacts(engine, b);
    switchMode(p, prior);
    if (!b.isStatic) {
      recovering.set(b, { ...b.position });
      Body.setVelocity(b, { x: 0, y: 0 });
    }
    const trip = trips.get(p.id);
    if (trip) {
      if (released && trip.resume) {
        sync(p);
        trip.from = { x: p.x, y: p.y };
        trip.duration -= trip.elapsed;
        trip.elapsed = 0;
      } else finish(p.id);
    }
    return b;
  }
  const hasHulls =
    bounds && pieces.some((p) => p.r && body(p.id).collisionFilter.mask !== 0);
  let hulls: ReturnType<typeof narrow>;
  Events.on(engine, "beforeSolve", () => {
    if (hasHulls && !held && !links.size) hulls = narrow(engine.world.bodies);
    if (bounds)
      for (const b of bodies.values()) {
        if (!b.isStatic && bounded(b)) recovering.set(b, { ...b.position });
      }
    else for (const [b, point] of recovering) Object.assign(point, b.position);
    if (!recovering.size) return;
    if (held) recovering.delete(held.bodyB!);
    for (const joint of links.values()) {
      if (joint.bodyA) recovering.delete(joint.bodyA);
      recovering.delete(joint.bodyB!);
    }
  });
  function step(count = 1) {
    for (let i = 0; i < count; i++) {
      inside = true;
      try {
        rules.forEach((fn) => fn());
        for (const [joint, k] of slack) {
          const next = (b: M.Body) =>
            b.isStatic ? b.position : Vector.add(b.position, b.velocity);
          const taut =
            Vector.magnitude(
              Vector.sub(
                joint.bodyA ? next(joint.bodyA) : joint.pointA,
                next(joint.bodyB!),
              ),
            ) >=
            joint.length - 0.35;
          joint.stiffness = taut ? k : 0;
          joint.damping = taut ? 0.07 : 0;
        }
        if (held) {
          const b = held.bodyB!;
          held.pointA = pointer;
          if (bounds && bounded(b)) {
            const l = limits(bounds, get(b.label), b.angle)!;
            held.pointA = Vector.add(
              project(l, Vector.sub(pointer, held.pointB)),
              held.pointB,
            );
          }
        }
        Engine.update(engine, 1000 / 60);
        if (hulls) {
          for (const { body, axes } of hulls.values()) body.axes = axes;
          hulls = undefined;
        }
        let corrected: Set<M.Body> | undefined;
        for (const [b, start] of recovering)
          if (recover(b, start, get(b.label))) (corrected ??= new Set()).add(b);
          else recovering.delete(b);
        if (corrected) resetGroup(engine, corrected);
        if (bounds) recovering.clear();
        ticks++;
        quiet++;
        for (const p of pieces) {
          const b = body(p.id);
          if (bounds && p.mode !== "static" && b.collisionFilter.mask !== 0)
            contain(bounds, p, b);
          if (
            Math.hypot(p.x - b.position.x, p.y - b.position.y) > 0.015 ||
            Math.abs(p.angle - b.angle) > 0.0005
          )
            quiet = 0;
          sync(p, b);
          if (b.isStatic) {
            Body.setVelocity(b, { x: 0, y: 0 });
            Body.setAngularVelocity(b, 0);
          }
          p.heat = Math.max(0, p.heat - 0.012);
          p.impact = Math.max(0, p.impact - 0.05);
        }
        if (trips.size) advanceGuides();
        if (outcomes.length) notify();
        if (pending.length)
          for (const e of pending.splice(0))
            if (bodies.has(e.a) && bodies.has(e.b))
              listeners.forEach((fn) => fn(e));
      } finally {
        inside = false;
      }
    }
  }
  function listen<T>(set: Set<T>, fn: T) {
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }
  return {
    pieces,
    get,
    step,
    get tick() {
      return ticks;
    },
    get held() {
      return held?.bodyB?.label;
    },
    get active() {
      return (
        trips.size > 0 ||
        rules.size > 0 ||
        !!held ||
        pieces.some(
          (p) =>
            p.heat > 0 ||
            (quiet < 90 && !body(p.id).isStatic && !body(p.id).isSleeping),
        )
      );
    },
    random: () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    onStep: (fn: () => void) => {
      const off = listen(rules, fn);
      wakes.forEach((wake) => wake());
      return off;
    },
    onWake: (fn: () => void) => listen(wakes, fn),
    onRelease: (fn: (e: Release) => void) => listen(releases, fn),
    onGuide: (fn: (e: GuideEvent) => void) => listen(guideListeners, fn),
    guide: (
      id: string,
      to: Anchor,
      ticks: number,
      { via, resume }: GuideOptions = {},
    ) =>
      apply([
        "guide",
        id,
        typeof to === "string" ? to : { x: to.x, y: to.y },
        ticks,
        { via: via && { x: via.x, y: via.y }, resume },
      ]),
    cancelGuide: (id: string) => apply(["cancelGuide", id]),
    remove: (id: string) => apply(["remove", id]),
    onContact: (fn: (e: Contact) => void) => listen(listeners, fn),
    mode: (id: string, m: Mode) => apply(["mode", id, m]),
    move: (id: string, x: number, y: number, angle = get(id).angle) =>
      apply(["move", id, x, y, angle]),
    velocity: (id: string, x: number, y: number, spin = 0) =>
      apply(["velocity", id, x, y, spin]),
    rope: (
      key: string,
      a: Anchor,
      id: string,
      length: number,
      stiffness = 0.85,
      loose = true,
    ) =>
      apply([
        "rope",
        key,
        typeof a === "string" ? a : { ...a },
        id,
        length,
        stiffness,
        loose,
      ]),
    detach: (key: string) => apply(["detach", key]),
    grab: (id: string, x: number, y: number) => apply(["grab", id, x, y]),
    drag: (x: number, y: number) => apply(["drag", x, y]),
    release: (vx = 0, vy = 0, point?: Point) =>
      apply(
        point
          ? ["release", vx, vy, { x: point.x, y: point.y }]
          : ["release", vx, vy],
      ),
    cancel: () => apply(["cancel"]),
    record: (): Tape => ({ ticks, commands: structuredClone(commands) }),
    replay(t: Tape) {
      if (ticks || used)
        throw Error("Replay needs a fresh scene without setup commands");
      for (const [at, c] of t.commands) {
        step(at - ticks);
        apply(c);
      }
      step(t.ticks - ticks);
    },
  };
}
