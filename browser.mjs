import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";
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
    const idle = await page.evaluate(() => sim.tick);
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => sim.tick), idle);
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
    const tick = await page.evaluate(() => sim.tick);
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => sim.tick), tick);
    await page.evaluate(() => {
      document.body.replaceChildren();
      document.querySelector("style").remove();
      const c = document.createElement("canvas");
      document.body.append(c);
      const s = scene([{ id: "bead", x: 35, y: 75, r: 15 }], { gravity: 0 });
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
    await page.mouse.up();
    await page.evaluate(() => surface.pause(true));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForTimeout(100);
    assert(await page.evaluate(() => surface.paused));
    await page.evaluate(() => surface.destroy());
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
