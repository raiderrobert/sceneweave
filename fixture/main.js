import label from "./label.cjs";
document.title = label;
window.start = () => import("./scene.js").then(({ run }) => run());
