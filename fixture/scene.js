import { scene, clock } from "sceneweave";
import { mount } from "sceneweave/webgl";

export function run() {
  const world = scene([{ id: "ball", x: 10, y: 10, r: 2, mode: "dynamic" }]);
  clock(world).advance(33);
  if (world.tick !== 2) return false;
  const view = mount(document.querySelector("canvas"), world, {
    width: 20,
    height: 20,
    materials: {},
    paused: true,
  });
  view.destroy();
  return world.get("ball").y > 10;
}
