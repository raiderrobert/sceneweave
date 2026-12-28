import { clock, tickMs, maxFrameMs } from "./clock.js";
import type { Pose, Scene } from "./index.js";
export const sphereShadow: string = `
float swSphereShadow(vec2 p,vec2 toLight){
  vec2 axis=toLight/max(.0001,length(toLight));
  float d=length(p+.22*axis);
  return (1.-smoothstep(.8,1.22,d))*(1.-smoothstep(1.2,1.45,length(p)));
}
`;

export const impactFlare: string = `
float swImpactFlare(vec2 delta,float impact){
  float t=clamp(impact,0.,1.);
  float d=length(delta);
  vec2 q=abs(delta);
  float axis=min(q.x,q.y),diagonal=abs(q.x-q.y);
  float rays=exp(-axis*62.)+exp(-diagonal*57.)*(1.-smoothstep(.18,.46,d));
  float ring=1.-smoothstep(0.,.032,abs(d-.26-.34*(1.-t)));
  return t*t*(1.-smoothstep(.38,.68,d))*(2.*exp(-d*6.)+rays+.75*ring);
}
`;

export type Material = {
  shader: string;
  padding?: number;
  data?: (p: Pose) => [number, number, number, number];
};
export function mount(
  canvas: HTMLCanvasElement,
  s: Scene,
  options: {
    width: number;
    height: number;
    materials: Record<string, Material>;
    paused?: boolean;
    /** Limit pixel density to 1–2. Reduced motion restores the 2× limit until remount. */
    maxPixelRatio?: number;
    onPause?: (value: boolean) => void;
    pickTolerance?: number;
    grab?: (p: Pose) => boolean;
  },
) {
  const cap = options.maxPixelRatio ?? 2;
  if (!(cap >= 1 && cap <= 2))
    throw Error("Expected a pixel ratio from 1 to 2");
  const { width: w, height: h, materials } = options,
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
    });
  if (!gl) throw Error("WebGL 2 is unavailable");
  type Location = WebGLUniformLocation | null;
  type Program = {
    program: WebGLProgram;
    swPadding: Location;
    box: Location;
    view: Location;
    state: Location;
    mark: Location;
    data: Location;
  };
  const g = gl,
    programs = new Map<string, Program>();
  function compile(kind: number, source: string) {
    const shader = g.createShader(kind)!;
    g.shaderSource(
      shader,
      "#version 300 es\nprecision highp float;\n" + source,
    );
    g.compileShader(shader);
    return shader;
  }
  function init() {
    const entries = Object.values(materials);
    if (!entries.length) return;
    const pending = new Map<
      string,
      { program: WebGLProgram; f: WebGLShader }
    >();
    const v = compile(
      g.VERTEX_SHADER,
      `uniform float swPadding;uniform vec4 box;uniform vec3 view;out vec2 uv,world;
 void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;uv*=1.+2.*swPadding/box.zw;float a=cos(view.z),b=sin(view.z);world=box.xy+mat2(a,b,-b,a)*(uv*box.zw*.5);gl_Position=vec4((world/view.xy*2.-1.)*vec2(1,-1),0,1);}`,
    );
    try {
      for (const { shader } of entries) {
        if (pending.has(shader)) continue;
        const f = compile(
          g.FRAGMENT_SHADER,
          `in vec2 uv,world;uniform vec4 state,data;uniform vec2 mark;out vec4 color;\n${shader}`,
        );
        const program = g.createProgram()!;
        g.attachShader(program, v);
        g.attachShader(program, f);
        g.linkProgram(program);
        pending.set(shader, { program, f });
      }
      for (const [shader, { program, f }] of pending) {
        if (!g.getProgramParameter(program, g.LINK_STATUS))
          throw Error(
            g.getShaderInfoLog(v) ||
              g.getShaderInfoLog(f) ||
              g.getProgramInfoLog(program) ||
              "Link failed",
          );
        const loc = (key: string) => g.getUniformLocation(program, key);
        programs.set(shader, {
          program,
          swPadding: loc("swPadding"),
          box: loc("box"),
          view: loc("view"),
          state: loc("state"),
          mark: loc("mark"),
          data: loc("data"),
        });
      }
    } catch (error) {
      for (const { program } of pending.values()) g.deleteProgram(program);
      throw error;
    } finally {
      g.deleteShader(v);
      for (const { f } of pending.values()) g.deleteShader(f);
    }
    g.enable(g.BLEND);
    g.blendFuncSeparate(
      g.SRC_ALPHA,
      g.ONE_MINUS_SRC_ALPHA,
      g.ONE,
      g.ONE_MINUS_SRC_ALPHA,
    );
  }
  init();
  let lost = false,
    dead = false;
  function draw() {
    if (lost || dead) return;
    let current: Program | undefined,
      padding: number | undefined,
      angle: number | undefined;
    g.viewport(0, 0, canvas.width, canvas.height);
    g.clear(g.COLOR_BUFFER_BIT);
    for (const p of s.pieces) {
      const m = materials[p.material];
      if (!m) continue;
      const u = programs.get(m.shader)!;
      if (current !== u) {
        g.useProgram(u.program);
        current = u;
        padding = angle = undefined;
      }
      const pad = m.padding ?? 0;
      if (padding !== pad) {
        g.uniform1f(u.swPadding, pad);
        padding = pad;
      }
      g.uniform4f(u.box, p.x, p.y, p.w, p.h);
      if (angle !== p.angle) {
        g.uniform3f(u.view, w, h, p.angle);
        angle = p.angle;
      }
      if (u.state)
        g.uniform4f(u.state, p.speed, p.impact, p.heat, p.accumulation);
      if (u.mark)
        g.uniform2f(u.mark, (2 * p.mark.x) / p.w, (2 * p.mark.y) / p.h);
      if (m.data) {
        const values = m.data(p);
        if (u.data) g.uniform4f(u.data, ...values);
      }
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    }
  }
  const motion = matchMedia("(prefers-reduced-motion: reduce)"),
    events = new AbortController(),
    { signal } = events,
    old = canvas.style.touchAction;
  canvas.style.touchAction = "none";
  let paused = options.paused ?? motion.matches,
    visible = true,
    frame = 0,
    last: number | undefined,
    pointer: number | undefined,
    px = 0,
    py = 0,
    time = 0,
    vx = 0,
    vy = 0;
  function schedule() {
    if (!dead && !lost && visible && !document.hidden && !frame)
      frame = requestAnimationFrame(run);
  }
  const timer = clock(s, () => {
    if (pointer !== undefined) follow();
  });
  function run(now: number) {
    frame = 0;
    if (!paused && s.active) {
      const elapsed =
        last === undefined
          ? tickMs
          : Math.min(Math.max(0, now - last), maxFrameMs);
      last = now;
      timer.advance(elapsed);
    }
    draw();
    if (!paused && s.active) schedule();
    else resetClock();
  }
  function resetClock() {
    last = undefined;
    timer.reset();
  }
  if (paused) canvas.style.touchAction = old;
  const unsubscribe = s.onWake(schedule);
  function position(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * w) / r.width,
      ((e.clientY - r.top) * h) / r.height,
    ];
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (paused || pointer !== undefined || e.button !== 0) return;
      const [x, y] = position(e);
      let best =
          ((options.pickTolerance ?? 24) * w) /
          canvas.getBoundingClientRect().width,
        chosen: Pose | undefined;
      for (const p of [...s.pieces].reverse()) {
        if (!(options.grab?.(p) ?? p.mode !== "static")) continue;
        const dx = x - p.x,
          dy = y - p.y,
          a = Math.cos(p.angle),
          b = Math.sin(p.angle),
          d = p.r
            ? Math.hypot(dx, dy) - p.r
            : Math.max(
                Math.abs(dx * a + dy * b) - p.w / 2,
                Math.abs(dy * a - dx * b) - p.h / 2,
              );
        if (d < best) {
          best = d;
          chosen = p;
        }
      }
      if (!chosen) return;
      canvas.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      px = x;
      py = y;
      vx = vy = 0;
      time = e.timeStamp;
      s.grab(chosen.id, x, y);
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (pointer !== e.pointerId) return;
      const [x, y] = position(e),
        dt = Math.max(8, e.timeStamp - time),
        speed = (d: number) => Math.min(15, Math.max(-15, (d * 16.667) / dt));
      vx = speed(x - px);
      vy = speed(y - py);
      px = x;
      py = y;
      time = e.timeStamp;
    },
    { signal },
  );
  function follow() {
    const x = px,
      y = py;
    const p = s.held && s.get(s.held);
    if (p) {
      const dx = Math.max(0, Math.min(w, x)) - p.x,
        dy = Math.max(0, Math.min(h, y)) - p.y,
        k = Math.max(1, Math.hypot(dx, dy) / Math.max(26, p.w));
      s.drag(p.x + dx / k, p.y + dy / k);
    }
  }
  function end(e?: PointerEvent) {
    if (pointer === undefined || (e && pointer !== e.pointerId)) return;
    const id = pointer;
    pointer = undefined;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    if (e?.type !== "pointerup") return s.cancel();
    const [x, y] = position(e),
      recent = e.timeStamp - time < 90;
    s.release(recent ? vx : 0, recent ? vy : 0, { x, y });
  }
  for (const name of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const)
    canvas.addEventListener(name, end, { signal });
  window.addEventListener("blur", () => end(), { signal });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") end();
    },
    { signal },
  );
  function pause(value: boolean) {
    paused = value;
    canvas.style.touchAction = value ? old : "none";
    resetClock();
    if (value) end();
    options.onPause?.(value);
    schedule();
  }
  motion.addEventListener(
    "change",
    () => {
      if (motion.matches) {
        pause(true);
        if (!dead && limit !== 2) {
          limit = 2;
          resize();
        }
      }
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      lost = true;
      visibility();
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      programs.clear();
      init();
      lost = false;
      schedule();
    },
    { signal },
  );
  function visibility() {
    if (lost || document.hidden || !visible) {
      end();
      cancelAnimationFrame(frame);
      frame = 0;
      resetClock();
    } else schedule();
  }
  document.addEventListener("visibilitychange", visibility, { signal });
  const io = new IntersectionObserver(([e]) => {
    if (visible === e.isIntersecting) return;
    visible = e.isIntersecting;
    visibility();
  });
  io.observe(canvas);
  const original = { width: canvas.style.width, height: canvas.style.height },
    attrs = [canvas.width, canvas.height];
  const initialWidth = canvas.clientWidth,
    initialHeight = canvas.clientHeight;
  canvas.width++;
  canvas.height++;
  const autoWidth = canvas.clientWidth !== initialWidth,
    autoHeight = canvas.clientHeight !== initialHeight;
  if (autoWidth) canvas.style.width = initialWidth + "px";
  if (autoHeight && autoWidth) canvas.style.height = initialHeight + "px";
  let limit = motion.matches ? 2 : cap;
  function resize() {
    const scale = Math.min(limit, devicePixelRatio);
    const width = Math.round(canvas.clientWidth * scale),
      height = Math.round(canvas.clientHeight * scale);
    if (width === canvas.width && height === canvas.height) return;
    canvas.width = width;
    canvas.height = height;
    schedule();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  schedule();
  return {
    draw,
    pause,
    get paused() {
      return paused;
    },
    destroy() {
      dead = true;
      end();
      events.abort();
      unsubscribe();
      ro.disconnect();
      io.disconnect();
      cancelAnimationFrame(frame);
      canvas.style.touchAction = old;
      if (autoWidth) canvas.style.width = original.width;
      if (autoHeight && autoWidth) canvas.style.height = original.height;
      [canvas.width, canvas.height] = attrs;
      programs.forEach(({ program }) => g.deleteProgram(program));
      programs.clear();
    },
  };
}
