export type GateHandle = {
  set(progress: number): void;
  reveal(): void;
  done(): Promise<void>;
};

export function bindGate(root: HTMLElement | null, mode: "cover" | "bar" = "cover"): GateHandle {
  if (!root) {
    return {
      set() {},
      reveal() {},
      done: async () => {},
    };
  }

  const fill = root.querySelector<HTMLElement>(".gate-fill");
  let target = 0.08;
  let shown = 0.08;
  let closing = false;
  let ticking = false;
  let finish: (() => void) | null = null;
  let closed = Promise.resolve();

  const paint = () => {
    if (fill) fill.style.width = `${(shown * 100).toFixed(2)}%`;
  };

  const tick = () => {
    shown += (target - shown) * (closing ? 0.2 : 0.1);
    if (closing) shown = Math.min(1, shown + 0.012);
    paint();
    if (closing && shown >= 0.995) {
      ticking = false;
      shown = 1;
      paint();
      if (mode === "cover") root.classList.add("is-done");
      else root.classList.remove("is-loading");
      window.setTimeout(() => finish?.(), mode === "cover" ? 420 : 80);
      return;
    }
    requestAnimationFrame(tick);
  };

  const arm = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(tick);
  };

  paint();
  arm();

  return {
    set(progress: number) {
      target = Math.max(target, Math.min(0.96, progress));
      arm();
    },
    reveal() {
      closing = false;
      target = 0.08;
      shown = 0.08;
      finish = null;
      closed = new Promise<void>((resolve) => {
        finish = resolve;
      });
      root.classList.remove("is-done");
      if (mode === "bar") root.classList.add("is-loading");
      paint();
      arm();
    },
    done() {
      if (!finish) {
        closed = new Promise<void>((resolve) => {
          finish = resolve;
        });
      }
      target = 1;
      closing = true;
      arm();
      return closed;
    },
  };
}

export function clearBooting() {
  document.documentElement.classList.remove("is-booting");
}
