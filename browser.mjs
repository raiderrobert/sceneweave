import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";
import { impactFlare, sphereShadow } from "./dist/webgl.js";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const instrumented = (
  await build({
    stdin: {
      contents: readFileSync("demo/main.ts", "utf8").replace(
        "function update()",
        "Object.assign(window,{sim:s,surface,mount,scene});function update()",
      ),
      loader: "ts",
      resolveDir: process.cwd() + "/demo",
    },
    bundle: true,
    write: false,
  })
).outputFiles[0].text;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone
        ? { width: 390, height: 844 }
        : { width: 1280, height: 900 },
      deviceScaleFactor: phone ? 2 : 1,
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto(pathToFileURL("preview/eclipse.html").href);
    await page.waitForTimeout(300);
    assert.deepEqual(errors, []);
    const canvas = page.locator("canvas"),
      { x, y, width: w, height: h } = await canvas.boundingBox();
    const id = phone ? "phone" : "desktop";
    const shot = (label) =>
      page.screenshot({ path: `preview/${id}-${label}.png` });
    const still = await shot("still");
    await page.waitForTimeout(250);
    assert.deepEqual(await shot("rest"), still);
    const click = async (name) => {
      const l = page.getByRole("button", { name, exact: true });
      await (phone ? l.tap() : l.click());
    };
    await click("Play");
    await page.waitForTimeout(250);
    await click("Pause");
    assert(!still.equals(await shot("play")));
    await click("Reset");
    assert(await page.getByText("Play", { exact: true }).isVisible());
    await click("Play");
    await click("Cut thread");
    await page.waitForTimeout(650);
    await shot("cut");
    await click("Reset");
    await click("Play");
    const client = await page.context().newCDPSession(page);
    for (let i = 0; i <= 10; i++) {
      const a = x + w * (0.5 + i * 0.026),
        b = y + h * (0.49 - i * 0.017);
      if (phone)
        await client.send("Input.dispatchTouchEvent", {
          type: i ? "touchMove" : "touchStart",
          touchPoints: [{ x: a, y: b }],
        });
      else {
        await page.mouse.move(a, b);
        if (!i) await page.mouse.down();
      }
      await page.waitForTimeout(20);
    }
    await shot("drag");
    if (phone)
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    else await page.mouse.up();
    await shot("throw");
    assert.deepEqual(errors, []);
    console.log(
      id,
      await page.evaluate(async () => {
        let times = [];
        for (let i = 0; i < 65; i++)
          times.push(await new Promise(requestAnimationFrame.bind(window)));
        return {
          fps: 64000 / (times.at(-1) - times[0]),
          gpu: document
            .querySelector("canvas")
            .getContext("webgl2")
            .getParameter(7937),
        };
      }),
    );
    await page.goto("about:blank");
    await page.setContent(
      readFileSync("demo/index.html", "utf8").replace("APP", ""),
    );
    await page.addScriptTag({ content: instrumented });
    await click("Play");
    await page.waitForTimeout(90);
    const stats = await page.evaluate(async () => {
      surface.pause(true);
      const canvas = document.querySelector("canvas"),
        g = canvas.getContext("webgl2"),
        ext = g.getExtension("WEBGL_debug_renderer_info");
      const renderer = ext
        ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : "unknown";
      let cpu = [],
        step = [];
      for (let i = 0; i < 90; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        let t = performance.now();
        sim.step();
        step.push(performance.now() - t);
        t = performance.now();
        surface.draw();
        cpu.push(performance.now() - t);
      }
      const report = (xs) => ({
        mean: xs.reduce((a, b) => a + b) / xs.length,
        p95: xs.sort((a, b) => a - b)[85],
      });
      return {
        renderer,
        step: report(step),
        drawSubmission: report(cpu),
        resolution: [canvas.width, canvas.height],
      };
    });
    console.log(id, stats);
    const settled = await page.evaluate(() => {
      for (let i = 0; i < 3600 && sim.active; i++) sim.step();
      surface.pause(false);
      return [sim.tick, sim.active, sim.pieces.map((p) => [p.id, p.speed])];
    });
    console.log("rest", settled[0]);
    assert.equal(settled[1], false, JSON.stringify(settled));
    await page.waitForTimeout(160);
    const idle = await page.evaluate(() => {
      window.draws = 0;
      const g = document.querySelector("canvas").getContext("webgl2"),
        draw = g.drawArrays.bind(g);
      g.drawArrays = (...args) => {
        draws++;
        draw(...args);
      };
      return sim.tick;
    });
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => sim.tick), idle);
    assert.equal(await page.evaluate(() => draws), 0);
    await click("Reset");
    await click("Play");
    await page.waitForTimeout(40);
    const [sx, sy] = await page.evaluate(() => {
      const p = sim.get("tile2"),
        r = document.querySelector("canvas").getBoundingClientRect();
      return [r.x + (p.x * r.width) / 640, r.y + (p.y * r.height) / 700];
    });
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => sim.held), "tile2");
    for (let i = 1; i <= 5; i++) {
      await page.mouse.move(sx + i * w * 0.032, sy - i * h * 0.018);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    assert.equal(await page.evaluate(() => sim.held), undefined);
    await page.waitForTimeout(100);

    assert(await page.evaluate(() => !sim.held && sim.get("tile2").x > 370));
    await page.waitForTimeout(800);
    assert(await page.evaluate(() => sim.get("tile2").accumulation > 0));
    await shot("impact");
    await click("Reset");
    await click("Play");
    await page.waitForTimeout(60);
    await page.evaluate(() => {
      window.releases = [];
      sim.onRelease((e) => releases.push(e.id));
    });
    for (const type of [
      "pointercancel",
      "lostpointercapture",
      "blur",
      "Escape",
      "destroy",
    ]) {
      const { a, b } = await page.evaluate(() => {
        const p = sim.get("5"),
          r = document.querySelector("canvas").getBoundingClientRect();
        return {
          a: r.x + (p.x * r.width) / 640,
          b: r.y + (p.y * r.height) / 700,
        };
      });
      await page.mouse.move(a, b);
      await page.mouse.down();
      assert.equal(await page.evaluate(() => sim.held), "5");
      await page.evaluate((type) => {
        const c = document.querySelector("canvas");
        if (type === "destroy") surface.destroy();
        else if (type === "blur") window.dispatchEvent(new Event("blur"));
        else if (type === "Escape")
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        else c.dispatchEvent(new PointerEvent(type, { pointerId: 1 }));
      }, type);
      assert.equal(await page.evaluate(() => sim.held), undefined, type);
      await page.mouse.up();
    }
    assert.deepEqual(await page.evaluate(() => releases), []);
    const tick = await page.evaluate(() => sim.tick);
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => sim.tick), tick);
    await page.evaluate(() => {
      document.body.replaceChildren();
      document.querySelector("style").remove();
      const c = document.createElement("canvas");
      document.body.append(c);
      const s = scene([{ id: "bead", x: 35, y: 75, r: 15 }], {
        gravity: 0,
        bounds: { left: 0, top: 0, right: 300, bottom: 150 },
      });
      Object.assign(window, {
        sim: s,
        surface: mount(c, s, {
          width: 300,
          height: 150,
          materials: {},
          paused: false,
        }),
      });
    });
    await page.waitForTimeout(100);
    const r = await canvas.boundingBox();
    assert.equal(r.width, 300);
    await page.mouse.move(r.x + 35, r.y + 75);
    await page.mouse.down();
    await page.mouse.move(r.x + 244, r.y + 75);
    await page.waitForTimeout(600);
    assert(Math.abs((await page.evaluate(() => sim.get("bead").x)) - 244) < 8);
    await page.mouse.move(r.x + 335, r.y + 190);
    await page.waitForTimeout(600);
    const corner = await page.evaluate(() => sim.get("bead"));
    assert(corner.x > 284 && corner.x <= 285);
    assert(corner.y > 134 && corner.y <= 135);
    await page.mouse.up();
    await page.waitForTimeout(100);
    assert((await page.evaluate(() => sim.get("bead").speed)) < 0.1);
    await page.evaluate(() => surface.pause(true));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForTimeout(100);
    assert(await page.evaluate(() => surface.paused));
    await page.evaluate(() => surface.destroy());
    assert.deepEqual(errors, []);
    const effects = await page.evaluate(
      ([flare, shadow]) => {
        const c = document.querySelector("canvas");
        const s = scene([
          { id: "sample", x: 150, y: 75, r: 50, material: "sample" },
        ]);
        const v = mount(c, s, {
          width: 300,
          height: 150,
          paused: true,
          materials: {
            sample: {
              padding: 30,
              shader:
                flare +
                shadow +
                `
            void main(){
              color=vec4(swImpactFlare(uv,1.),swImpactFlare(uv,0.),swSphereShadow(uv,vec2(1.,0.)),1.);
            }`,
            },
          },
        });
        v.draw();
        const g = c.getContext("webgl2");
        function sample(x) {
          const rgba = new Uint8Array(4);
          g.readPixels(
            (x * c.width) / 300,
            c.height / 2,
            1,
            1,
            g.RGBA,
            g.UNSIGNED_BYTE,
            rgba,
          );
          return [...rgba];
        }
        const pixels = [sample(150), sample(94), sample(206)];
        v.destroy();
        return pixels;
      },
      [impactFlare, sphereShadow],
    );
    assert(effects[0][0] > 128);
    assert.equal(effects[0][1], 0);
    assert(effects[1][2] > effects[2][2]);
    const pixel = await page.evaluate(() => {
      const c = document.querySelector("canvas");
      const s = scene(
        [
          { id: "ring", x: 50, y: 75, r: 10, material: "halo" },
          { id: "wall", x: 69, y: 75, w: 4, h: 30, mode: "static" },
        ],
        { gravity: 0 },
      );
      window.contacts = 0;
      s.onContact(() => contacts++);
      s.onRelease(({ id, x, y, vx, vy, preventDefault }) => {
        preventDefault();
        releases.push({ id, x, y, vx, vy });
      });
      const v = mount(c, s, {
        width: 300,
        height: 150,
        paused: false,
        pickTolerance: 0,
        materials: {
          halo: {
            padding: 10,
            shader: "void main(){color=vec4(uv.x>1.?1.:0.,0.,0.,1.);}",
          },
        },
      });
      Object.assign(window, { sim: s, surface: v });
      s.step(5);
      v.draw();
      const g = c.getContext("webgl2"),
        rgba = new Uint8Array(4);
      g.readPixels(
        (65 * c.width) / 300,
        c.height / 2,
        1,
        1,
        g.RGBA,
        g.UNSIGNED_BYTE,
        rgba,
      );
      return [Array.from(rgba), contacts, s.get("ring").x];
    });
    assert.deepEqual(pixel, [[255, 0, 0, 255], 0, 50]);
    const restored = await page.evaluate(async () => {
      const c = document.querySelector("canvas");
      const g = c.getContext("webgl2");
      const ext = g.getExtension("WEBGL_lose_context");
      const once = (event) =>
        new Promise((resolve) =>
          c.addEventListener(event, resolve, { once: true }),
        );
      const lost = once("webglcontextlost");
      ext.loseContext();
      await lost;
      const tick = sim.tick;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const elapsed = sim.tick - tick;
      const ready = once("webglcontextrestored");
      ext.restoreContext();
      await ready;
      surface.draw();
      const rgba = new Uint8Array(4);
      g.readPixels(
        (65 * c.width) / 300,
        c.height / 2,
        1,
        1,
        g.RGBA,
        g.UNSIGNED_BYTE,
        rgba,
      );
      return [elapsed, ...rgba];
    });
    assert.deepEqual(restored, [0, 255, 0, 0, 255]);
    const box = await canvas.boundingBox();
    const point = (x, id) => ({ x: box.x + x, y: box.y + 75, id });
    const touch = (type, ...touchPoints) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints });
    await page.mouse.move(box.x + 65, box.y + 75);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => sim.held), undefined);
    await page.mouse.up();
    if (phone) {
      await page.evaluate(() => {
        window.lifts = [];
        window.addEventListener("pointerup", (e) => lifts.push(e.isPrimary));
      });
      await touch("touchStart", point(50, 1));
      await touch("touchStart", point(50, 1), point(100, 2));
      await touch("touchEnd", point(100, 2));
      assert.deepEqual(await page.evaluate(() => lifts), [false]);
      assert.equal(await page.evaluate(() => sim.held), "ring");
      await touch("touchEnd");
    } else {
      await page.mouse.move(box.x + 50, box.y + 75);
      await page.mouse.down();
      await page.mouse.move(box.x + 55, box.y + 75);
      await page.waitForTimeout(120);
      await page.mouse.up();
    }
    const events = await page.evaluate(() => releases);
    assert.equal(events.length, 1);
    assert.equal(events[0].id, "ring");
    assert(Math.abs(events[0].x - (phone ? 50 : 55)) < 0.1);
    assert.equal(events[0].vx, 0);
    await page.evaluate(() => surface.destroy());
    assert.deepEqual(errors, []);
    if (phone) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const measure = async () =>
        page.evaluate(async () => {
          const c = document.querySelector("canvas");
          c.style.width = "300px";
          c.style.height = "150px";
          const result = [];
          for (const maxPixelRatio of [undefined, 1, 1.5, 2]) {
            const world = scene([]);
            const v = mount(c, world, {
              width: 300,
              height: 150,
              materials: {},
              maxPixelRatio,
            });
            result.push([c.width, c.height, c.clientWidth, v.paused]);
            v.pause(false);
            await new Promise(requestAnimationFrame);
            result.push(c.width);
            v.destroy();
          }
          for (const maxPixelRatio of [0, NaN, Infinity, 3]) {
            try {
              mount(c, scene([]), {
                width: 300,
                height: 150,
                materials: {},
                maxPixelRatio,
              });
              throw Error("Invalid limit accepted");
            } catch (error) {
              if (!error.message.includes("pixel ratio")) throw error;
            }
          }
          return result;
        });
      const sharp = [[600, 300, 300, true], 600];
      assert.deepEqual(await measure(), [
        ...sharp,
        ...sharp,
        ...sharp,
        ...sharp,
      ]);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      assert.deepEqual(await measure(), [
        [600, 300, 300, false],
        600,
        [300, 150, 300, false],
        300,
        [450, 225, 300, false],
        450,
        [600, 300, 300, false],
        600,
      ]);
      await page.evaluate(() => {
        const c = document.querySelector("canvas");
        window.surface = mount(c, scene([]), {
          width: 300,
          height: 150,
          materials: {},
          maxPixelRatio: 1,
        });
      });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.waitForFunction(
        () => surface.paused && document.querySelector("canvas").width === 600,
      );
      await page.evaluate(() => surface.destroy());
    }
    await page.close();
  }
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.goto(pathToFileURL("preview/guides.html").href);
  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  for (const [name, status] of [
    ["Resume", "arrived"],
    ["Drop", "dropped"],
  ]) {
    await page.getByRole("button", { name }).click();
    await page.waitForTimeout(1950);
    await page.mouse.move(box.x + 215, box.y + 55);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + 100, { steps: 6 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    if (status === "arrived")
      await page
        .getByText("Released", { exact: true })
        .waitFor({ timeout: 1000 });
    await page.getByText(status, { exact: true }).waitFor({ timeout: 6000 });
  }
  await page.close();
} finally {
  await browser.close();
}
