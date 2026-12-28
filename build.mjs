import { build } from "esbuild";
import {
  copyFileSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";
const outdir = "dist/browser";
rmSync(outdir, { recursive: true, force: true });
await build({
  entryPoints: ["src/index.ts", "src/webgl.ts"],
  outdir,
  platform: "browser",
  target: "es2022",
  format: "esm",
  splitting: true,
  bundle: true,
  minify: true,
  legalComments: "inline",
});
copyFileSync("node_modules/matter-js/LICENSE", outdir + "/matter-js.LICENSE");

const result = await build({
  entryPoints: ["demo/main.ts"],
  bundle: true,
  minify: true,
  write: false,
  legalComments: "inline",
});
const page = readFileSync("demo/index.html", "utf8").replace(
  "APP",
  () => result.outputFiles[0].text,
);
mkdirSync("preview", { recursive: true });
writeFileSync("preview/eclipse.html", page);
const guides = await build({
  entryPoints: ["examples/guides.js"],
  bundle: true,
  minify: true,
  write: false,
  legalComments: "inline",
});
writeFileSync(
  "preview/guides.html",
  readFileSync("examples/guides.html", "utf8").replace(
    "APP",
    () => guides.outputFiles[0].text,
  ),
);
console.log({
  bytes: Buffer.byteLength(page),
  gzip: gzipSync(page, { level: 9 }).length,
  brotli: brotliCompressSync(page).length,
});
