import "./birth.css";
import { SPIRIT_OF } from "./spirit";
import { bindSpirit } from "./spirit-nebula";

const types = Object.keys(SPIRIT_OF);
const start = new URLSearchParams(location.search).get("spirit")?.toUpperCase();
let index = Math.max(0, types.indexOf(start && start in SPIRIT_OF ? start : "INFJ"));

const stage = document.querySelector<HTMLElement>("#spirit")!;
const spirit = bindSpirit(stage);
stage.hidden = false;

function show() {
  const id = types[index];
  spirit.show(id, "左右切换形象。拖动可以绕着转。");
  history.replaceState(null, "", `?spirit=${id}`);
}

spirit.onBack(() => {
  index = (index + types.length - 1) % types.length;
  show();
});
spirit.onConfirm(() => {
  index = (index + 1) % types.length;
  show();
});
window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") {
    index = (index + types.length - 1) % types.length;
    show();
  }
  if (event.key === "ArrowRight") {
    index = (index + 1) % types.length;
    show();
  }
});

show();
