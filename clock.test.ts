import { expect, test, vi, afterEach } from "vitest";
import { scene } from "./src/index.js";
import { mount } from "./src/webgl.js";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const queue = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    queue.set(++id, fn);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => queue.delete(key));
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { hidden: false }),
  );
  vi.stubGlobal("matchMedia", () => new EventTarget());
  class Observer {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("IntersectionObserver", Observer);
  const gl = { enable() {}, blendFuncSeparate() {}, viewport() {}, clear() {} };
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    width: 100,
    height: 100,
    clientWidth: 100,
    clientHeight: 100,
    getContext: () => gl,
  }) as unknown as HTMLCanvasElement;
  const s = scene([]);
  const off = s.onStep(() => {});
  const view = mount(canvas, s, {
    width: 100,
    height: 100,
    materials: {},
    paused: false,
  });
  function frame(t: number) {
    const callbacks = [...queue.values()];
    queue.clear();
    for (const fn of callbacks) fn(t);
  }
  return { s, canvas, view, frame, off, queue };
}

test.each(
  [30, 60, 120].flatMap((hz) =>
    [0.1, 1].map((precision) => ({ hz, precision })),
  ),
)(
  "keeps a steady cadence at $hz Hz with $precision ms timestamps",
  ({ hz, precision }) => {
    const { s, frame, view } = setup();
    frame(0);
    for (let i = 1; i <= hz; i++) {
      frame(Math.floor((i * 1000) / hz / precision) * precision);
      expect(s.tick).toBe(1 + Math.floor((i * 60) / hz));
    }
    view.destroy();
  },
);

test.each([100, 200])("keeps drawing at %i ms per frame", (ms) => {
  const { s, frame, view } = setup();
  frame(0);
  for (let i = 1; i <= 60; i++) {
    frame(i * ms);
    expect(s.tick).toBe(1 + Math.floor(i * 4.8));
  }
  view.destroy();
});

test.each(["visibility", "context"])(
  "freezes the clock during %s loss and resumes without catch-up",
  (kind) => {
    const { s, canvas, frame, view, off, queue } = setup();
    function hidden(value: boolean) {
      if (kind === "context")
        canvas.dispatchEvent(
          new Event(value ? "webglcontextlost" : "webglcontextrestored", {
            cancelable: true,
          }),
        );
      else {
        Object.assign(document, { hidden: value });
        document.dispatchEvent(new Event("visibilitychange"));
      }
    }
    frame(100);
    frame(114);
    hidden(true);
    frame(5000);
    expect(s.tick).toBe(1);
    hidden(false);
    frame(9000);
    frame(9005);
    expect(s.tick).toBe(2);
    off();
    frame(9020);
    expect(queue.size).toBe(0);
    view.destroy();
  },
);
