import assert from "node:assert/strict";
import { scene } from "sceneweave";
import { mount } from "sceneweave/webgl";

assert.equal(typeof mount, "function");
assert.equal(scene([]).tick, 0);
assert(import.meta.resolve("sceneweave").endsWith("/dist/index.js"));
assert(import.meta.resolve("sceneweave/webgl").endsWith("/dist/webgl.js"));
