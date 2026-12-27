import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { build, preview } from "vite";

const root = mkdtempSync(join(tmpdir(), "sceneweave-"));
try {
  cpSync("fixture", root, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  execFileSync("pnpm", ["add", "--ignore-scripts", resolve(process.argv[2])], {
    cwd: root,
    stdio: "inherit",
  });
  execFileSync(process.execPath, ["node.js"], { cwd: root });
  const config = { root, configFile: false };
  const { output } = await build(config);
  const chunks = output.filter((file) => file.type === "chunk");
  const main = chunks.find((file) => file.isEntry);
  const lazy = chunks.find((file) => file.isDynamicEntry);
  assert(main && lazy);
  console.table(
    chunks.map(({ fileName, imports, code }) => ({
      fileName,
      imports: imports.join(),
      bytes: Buffer.byteLength(code),
    })),
  );
  function reachable(entry, includeDynamic = false) {
    const seen = new Set([entry]);
    for (const chunk of seen) {
      const imports = includeDynamic
        ? chunk.imports.concat(chunk.dynamicImports)
        : chunk.imports;
      for (const name of imports) {
        const next = chunks.find((file) => file.fileName === name);
        assert(next, `External import: ${name}`);
        seen.add(next);
      }
    }
    return seen;
  }
  assert(main.dynamicImports.includes(lazy.fileName));
  assert(!reachable(lazy, true).has(main), "Lazy scene imports main");
  const physics = chunks.filter((chunk) =>
    chunk.moduleIds.some((id) => /\/(matter-js|sceneweave)\//.test(id)),
  );
  const ids = chunks.flatMap((chunk) => chunk.moduleIds);
  for (const entry of ["index", "webgl"]) {
    assert(
      ids.some((id) =>
        id.endsWith("/sceneweave/dist/browser/" + entry + ".js"),
      ),
    );
  }
  assert(!ids.some((id) => id.includes("/matter-js/")));
  assert(physics.length);
  for (const chunk of physics)
    assert(!reachable(main).has(chunk), "Eager physics");
  const server = await preview({
    ...config,
    preview: { host: "127.0.0.1", port: 0 },
  });
  try {
    const browser = await chromium.launch({
      channel: "chrome",
      args: ["--enable-unsafe-swiftshader"],
    });
    try {
      const page = await browser.newPage();
      const requests = new Set();
      page.on("request", (request) =>
        requests.add(new URL(request.url()).pathname),
      );
      await page.goto(server.resolvedUrls.local[0]);
      assert.equal(await page.title(), "Ready");
      for (const chunk of physics)
        assert(!requests.has("/" + chunk.fileName), "Eager download");
      assert.equal(await page.evaluate(() => window.start()), true);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
