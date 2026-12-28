import { scene } from "sceneweave";
import { mount } from "sceneweave/webgl";

const canvas = document.querySelector("canvas");
const output = document.querySelector("output");
const world = scene(
  [
    { id: "bead", x: 30, y: 80, r: 18, material: "gold" },
    { id: "target", x: 440, y: 40, r: 24, decorative: true, material: "ring" },
  ],
  { gravity: 0, bounds: { left: 0, top: 0, right: 480, bottom: 160 } },
);
const view = mount(canvas, world, {
  width: 480,
  height: 160,
  paused: true,
  grab: (p) => p.id === "bead",
  materials: {
    gold: {
      shader:
        "void main(){if(length(uv)>1.)discard;color=vec4(1.,.66,.18,1.);}",
    },
    ring: {
      shader:
        "void main(){if(abs(length(uv)-.9)>.09)discard;color=vec4(.3,.86,.8,1.);}",
    },
  },
});
world.onGuide(({ id, status }) => {
  if (id === "bead") output.value = status;
});
world.onRelease(() => {
  output.value = "Released";
});
for (const button of document.querySelectorAll("button")) {
  button.onclick = () => {
    view.pause(true);
    world.move("bead", 30, 80);
    world.move("target", 440, 40);
    world.guide("target", { x: 400, y: 120 }, 240);
    world.guide("bead", "target", 240, {
      via: { x: 220, y: 10 },
      resume: button.value === "resume",
    });
    output.value = "Catch the gold bead";
    view.pause(false);
  };
}
