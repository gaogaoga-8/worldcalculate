import type { StarSystem } from "./xingxi/system";

export function bindStarPeek(hot: HTMLElement, canvas: HTMLCanvasElement) {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;

  const peek = document.querySelector<HTMLElement>("#star-peek");
  if (!peek) return;
  const pane = peek;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let system: StarSystem | null = null;
  let running = false;
  let shown = false;
  let leaveTimer = 0;
  let booting: Promise<StarSystem | null> | null = null;

  function size() {
    if (!system) return;
    const box = canvas.getBoundingClientRect();
    system.resize(Math.max(1, box.width), Math.max(1, box.height), Math.min(devicePixelRatio || 1, 2));
  }

  async function ensure() {
    if (system) return system;
    if (booting) return booting;
    booting = import("./xingxi/system")
      .then(({ StarSystem }) => StarSystem.create(canvas, true))
      .then((created) => {
        system = created;
        created.setMorph(0);
        size();
        return created;
      })
      .catch((error) => {
        console.error(error);
        return null;
      });
    return booting;
  }

  function loop() {
    if (!running || !system) return;
    if (!reduced) system.spin(0.0042);
    system.render();
    requestAnimationFrame(loop);
  }

  async function show() {
    shown = true;
    pane.hidden = false;
    hot.classList.add("is-peeking");
    const created = await ensure();
    if (!shown || !created) return;
    size();
    if (!running) {
      running = true;
      requestAnimationFrame(loop);
    }
  }

  function hide() {
    shown = false;
    running = false;
    hot.classList.remove("is-peeking");
    pane.hidden = true;
  }

  hot.addEventListener("pointerenter", () => {
    if (leaveTimer) window.clearTimeout(leaveTimer);
    void show();
  });
  hot.addEventListener("pointerleave", () => {
    leaveTimer = window.setTimeout(hide, 60);
  });

  window.setTimeout(() => {
    void ensure();
  }, 1200);
}
