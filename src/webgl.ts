import type { Pose, Scene } from "./index.js";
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
    onPause?: (value: boolean) => void;
    pickTolerance?: number;
    grab?: (p: Pose) => boolean;
  },
) {
  const { width: w, height: h, materials } = options,
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
    });
  if (!gl) throw Error("WebGL 2 is unavailable");
  const g = gl,
    programs = new Map<string, WebGLProgram>(),
    uniforms = new Map<
      WebGLProgram,
      Map<string, WebGLUniformLocation | null>
    >();
  function compile(kind: number, source: string) {
    const shader = g.createShader(kind)!;
    g.shaderSource(
      shader,
      "#version 300 es\nprecision highp float;\n" + source,
    );
    g.compileShader(shader);
    if (!g.getShaderParameter(shader, g.COMPILE_STATUS)) {
      const message = g.getShaderInfoLog(shader);
      g.deleteShader(shader);
      throw Error(message ?? "Shader failed");
    }
    return shader;
  }
  function init() {
    for (const { shader } of Object.values(materials)) {
      if (programs.has(shader)) continue;
      const v = compile(
        g.VERTEX_SHADER,
        `uniform float swPadding;uniform vec4 box;uniform vec3 view;out vec2 uv,world;
 void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;uv*=1.+2.*swPadding/box.zw;float a=cos(view.z),b=sin(view.z);world=box.xy+mat2(a,b,-b,a)*(uv*box.zw*.5);gl_Position=vec4((world/view.xy*2.-1.)*vec2(1,-1),0,1);}`,
      );
      const f = compile(
        g.FRAGMENT_SHADER,
        `in vec2 uv,world;uniform vec4 state,data;uniform vec2 mark;out vec4 color;\n${shader}`,
      );
      const program = g.createProgram()!;
      g.attachShader(program, v);
      g.attachShader(program, f);
      g.linkProgram(program);
      g.deleteShader(v);
      g.deleteShader(f);
      if (!g.getProgramParameter(program, g.LINK_STATUS))
        throw Error(g.getProgramInfoLog(program) ?? "Link failed");
      programs.set(shader, program);
      uniforms.set(
        program,
        new Map(
          ["swPadding", "box", "view", "state", "mark", "data"].map((key) => [
            key,
            g.getUniformLocation(program, key),
          ]),
        ),
      );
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
    g.viewport(0, 0, canvas.width, canvas.height);
    g.clear(g.COLOR_BUFFER_BIT);
    for (const p of s.pieces) {
      const m = materials[p.material];
      if (!m) continue;
      const program = programs.get(m.shader)!;
      g.useProgram(program);
      const loc = (key: string) => uniforms.get(program)!.get(key)!;
      g.uniform1f(loc("swPadding"), m.padding ?? 0);
      g.uniform4f(loc("box"), p.x, p.y, p.w, p.h);
      g.uniform3f(loc("view"), w, h, p.angle);
      g.uniform4f(loc("state"), p.speed, p.impact, p.heat, p.accumulation);
      g.uniform2f(loc("mark"), (2 * p.mark.x) / p.w, (2 * p.mark.y) / p.h);
      if (m.data) g.uniform4f(loc("data"), ...m.data(p));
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
    last = 0,
    debt = 0,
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
  function run(now: number) {
    frame = 0;
    if (!paused && s.active) {
      debt += last ? Math.min(now - last, 80) : 1000 / 60;
      last = now;
      while (debt >= 1000 / 60) {
        if (pointer !== undefined) follow();
        s.step();
        debt -= 1000 / 60;
      }
    }
    draw();
    if (!paused && s.active) schedule();
    else last = 0;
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
    last = 0;
    if (value) end();
    options.onPause?.(value);
    schedule();
  }
  motion.addEventListener(
    "change",
    () => {
      if (motion.matches) pause(true);
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      lost = true;
      end();
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      programs.clear();
      uniforms.clear();
      init();
      lost = false;
      schedule();
    },
    { signal },
  );
  function visibility() {
    if (document.hidden || !visible) {
      end();
      cancelAnimationFrame(frame);
      frame = last = 0;
    } else schedule();
  }
  document.addEventListener("visibilitychange", visibility, { signal });
  const io = new IntersectionObserver(([e]) => {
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
  function resize() {
    const scale = Math.min(2, devicePixelRatio);
    canvas.width = Math.round(canvas.clientWidth * scale);
    canvas.height = Math.round(canvas.clientHeight * scale);
    schedule();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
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
      uniforms.clear();
      programs.forEach((p) => g.deleteProgram(p));
      programs.clear();
    },
  };
}
