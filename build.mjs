import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";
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
console.log({
  bytes: Buffer.byteLength(page),
  gzip: gzipSync(page, { level: 9 }).length,
  brotli: brotliCompressSync(page).length,
});
