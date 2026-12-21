const KEY = "shijie-suanfa/xingxi-prologue";

/** A star and the lines spoken while it lights up. */
export type Waking = { star: string; palace: string; lines: string[] };

export type PrologueHandle = {
  /** True while the 序章 owns the scroll, the rail and the keyboard. */
  readonly active: boolean;
  start(replay?: boolean): void;
  tick(): void;
  /** Whether a world may be entered right now. */
  allows(id: string): boolean;
  notify(event: "opening" | "opened" | "closed" | "failed"): void;
  /** The first palace has been picked on the 六边形. */
  chosen(): void;
  /** Stars a reading has just unlocked come up one at a time, each with its reason. */
  announce(items: Waking[], light: (index: number) => void, end: () => void): void;
};

type Stop = { scene: number; star?: string; palace?: string; word?: string; lines: string[] };

/** One stop per station, in rail order: 系, then 日 月 辰星 太白 荧惑 岁星 填星. */
const SCRIPT: Stop[] = [
  {
    scene: 0,
    lines: ["古人说，天上会走的只有七颗：日、月，和五星。", "这里借它们，安放你一生的七件事。"],
  },
  {
    scene: 1,
    star: "日",
    palace: "本命",
    word: "我",
    lines: ["日居其中。万象绕着它转，它不绕着谁。", "这是你自己。"],
  },
  {
    scene: 2,
    star: "月",
    palace: "夫妻",
    word: "所爱",
    lines: ["月借日而明。", "两个人相对，才有圆缺。"],
  },
  {
    scene: 3,
    star: "辰星",
    palace: "命宫",
    word: "所向",
    lines: ["辰星离日最近，走得最快。", "它是你的格局：这一生往哪里去。"],
  },
  {
    scene: 4,
    star: "太白",
    palace: "子女",
    word: "所生",
    lines: ["太白晨见为启明，昏见为长庚。", "它是你之后的光。"],
  },
  {
    scene: 5,
    star: "荧惑",
    palace: "疾厄",
    word: "所受",
    lines: ["荧惑行无常处，古人最提防它。", "它是身体的账。"],
  },
  {
    scene: 6,
    star: "岁星",
    palace: "官禄",
    word: "所任",
    lines: ["岁星十二年一周天，慢，而且大。", "它是你在世间担起来的事。"],
  },
  {
    scene: 7,
    star: "填星",
    palace: "财帛",
    word: "所守",
    lines: ["填星一年只守一宿。", "它是留得住的东西。"],
  },
];

const BRIDGE: Stop = { scene: 0, lines: ["七件事，不必一次看完。", "在你的盘里，它们轻重不同。"] };
const WORLDS = ["sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn"];
/** While one world is being spoken of, the rest step back this far. */
const ASIDE = 0.3;
/** Behind the 六边形 the whole sky steps back. */
const BEHIND = 0.12;

/**
 * play: the seven stations, all lit. chart: the 六边形 is up. one: a single star is lit and waits.
 * inside: that first star's reading is open. wake: unlocked stars are coming alight.
 */
type State = "idle" | "play" | "chart" | "one" | "inside" | "wake";

const recall = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

const remember = () => {
  try {
    localStorage.setItem(KEY, "done");
  } catch {
    /* private mode: the 序章 simply plays again next time */
  }
};

const NOOP: PrologueHandle = {
  active: false,
  start() {},
  tick() {},
  allows: () => true,
  notify() {},
  chosen() {},
  announce(_items, _light, end) {
    end();
  },
};

export function bindPrologue(opts: {
  root: HTMLElement | null;
  goTo: (scene: number) => void;
  morph: () => number;
  setLit: (ids: string[] | null, floor?: number) => void;
  /** Put every world back to what the journey allows: open ones lit, locked ones dark. */
  relight: () => void;
  /** Film each world from its sunward side, so 日 never sits behind the star or the lines. */
  setSunward: (on: boolean) => void;
  screenOf: (id: string) => { x: number; y: number; r: number } | null;
  /** The palace to read first, once it has been picked. */
  first: () => { id: string; scene: number; star: string; palace: string } | null;
  /** Whether any palace has been read yet. */
  begun: () => boolean;
  showChart: () => void;
  enter: (id: string) => void;
  onHold: () => void;
  onDone: () => void;
}): PrologueHandle {
  const root = opts.root;
  if (!root) return NOOP;

  const copy = root.querySelector<HTMLElement>(".pro-copy")!;
  const kicker = root.querySelector<HTMLElement>(".pro-kicker")!;
  const word = root.querySelector<HTMLElement>(".pro-word")!;
  const lines = root.querySelector<HTMLElement>(".pro-lines")!;
  const ring = root.querySelector<HTMLButtonElement>(".pro-ring")!;
  const skip = root.querySelector<HTMLButtonElement>(".pro-skip")!;
  const hint = root.querySelector<HTMLElement>(".pro-hint")!;

  let state: State = "idle";
  let at = 0;
  let turnedAt = 0;
  let wokeAt = 0;
  let flush: (() => void) | null = null;
  let timers: number[] = [];

  const later = (run: () => void, ms: number) => {
    timers.push(window.setTimeout(run, ms));
  };
  const clear = () => {
    for (const id of timers) window.clearTimeout(id);
    timers = [];
  };

  /** Long enough to read twice over; a tap moves on sooner. */
  const hold = (stop: Stop) =>
    Math.min(7400, 2000 + stop.lines.length * 900 + stop.lines.join("").length * 95);

  const say = (stop: Stop, then?: () => void, lead = 0, dwell?: number) => {
    const wait = (copy.classList.contains("is-out") ? 60 : 480) + lead;
    copy.classList.add("is-out");
    later(() => {
      // While one star is on screen its lines go to whichever side the star is not on; tick() places them.
      if (state !== "one") {
        root.classList.toggle("is-side", stop.scene > 0);
        root.classList.remove("is-left");
      }
      root.classList.toggle("is-first", state === "play" && at === 0);
      kicker.textContent = stop.star ? `${stop.star} · ${stop.palace}` : "";
      word.textContent = stop.word ?? "";
      lines.replaceChildren(
        ...stop.lines.map((text, i) => {
          const p = document.createElement("p");
          p.textContent = text;
          p.style.setProperty("--i", String(i));
          return p;
        }),
      );
      void copy.offsetWidth;
      copy.classList.remove("is-out");
      if (then) later(then, dwell ?? hold(stop));
    }, wait);
  };

  const show = (held: boolean) => {
    root.hidden = false;
    root.classList.toggle("is-loose", !held);
    copy.classList.add("is-out");
    ring.classList.remove("is-on");
    hint.hidden = true;
    skip.hidden = !held;
    document.body.classList.toggle("is-prologue", true);
    document.body.classList.toggle("is-held", true);
    opts.onHold();
  };

  const play = (index: number) => {
    clear();
    at = index;
    turnedAt = performance.now();
    const stop = SCRIPT[index];
    opts.goTo(stop.scene);
    // 日 never steps back: it is the light the other six are seen by.
    opts.setLit(stop.scene > 0 ? ["sun", WORLDS[stop.scene - 1]] : null, ASIDE);
    say(stop, next);
  };

  const next = () => {
    if (state !== "play") return;
    if (at < SCRIPT.length - 1) play(at + 1);
    else after();
  };

  /** The narration is over (or was skipped): what comes next depends on how far this natal has gone. */
  const after = () => {
    remember();
    if (!opts.first()) bridge();
    else if (!opts.begun()) point();
    else finish();
  };

  /** All seven lit once more, then the sky steps back and the 六边形 comes up. */
  const bridge = () => {
    clear();
    state = "chart";
    root.classList.add("is-loose");
    skip.hidden = true;
    opts.goTo(0);
    const lead = opts.morph() > 0.5 ? 1500 : 0;
    later(() => opts.setSunward(false), lead + 1200);
    opts.setLit(null);
    say(
      BRIDGE,
      () => {
        copy.classList.add("is-out");
        opts.setLit([], BEHIND);
        later(opts.showChart, 500);
      },
      lead,
    );
  };

  /** Six go dark and one stays lit; then the camera goes to it, and a ring waits on it. */
  const point = () => {
    const first = opts.first();
    if (!first) return;
    clear();
    state = "one";
    root.classList.add("is-loose");
    skip.hidden = true;
    // From its sunward side: 日 stays out of the frame, so this star is the only thing to touch.
    opts.setSunward(true);
    opts.relight();
    ring.setAttribute("aria-label", `进入${first.palace}`);
    const arrive = () => {
      opts.goTo(first.scene);
      // Let the camera arrive before the lines fade in, so they land beside the star and not on it.
      say(
        {
          scene: first.scene,
          star: first.star,
          palace: first.palace,
          word: SCRIPT[first.scene]?.word,
          lines: ["先看这一颗。", "读完它，才有下一颗。"],
        },
        undefined,
        1600,
      );
    };
    if (opts.morph() > 0.5) {
      arrive();
    } else {
      opts.goTo(0);
      say({ scene: 0, lines: ["七颗里，先亮这一颗。"] }, arrive, 0, 7600);
    }
  };

  const rest = () => {
    clear();
    state = "idle";
    flush = null;
    copy.classList.add("is-out");
    ring.classList.remove("is-on");
    hint.hidden = true;
    root.hidden = true;
    document.body.classList.remove("is-prologue", "is-held");
    opts.relight();
    opts.setSunward(false);
  };

  const finish = () => {
    rest();
    opts.onDone();
  };

  root.addEventListener("click", (event) => {
    if (state !== "play" || event.target === skip) return;
    if (performance.now() - turnedAt < 520) return;
    next();
  });

  skip.addEventListener("click", () => {
    if (state === "play") after();
  });

  ring.addEventListener("click", () => {
    const first = opts.first();
    if (state === "one" && first) opts.enter(first.id);
  });

  window.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (state === "play") {
      if (event.key === "Escape") {
        event.preventDefault();
        after();
      } else if ([" ", "Enter", "ArrowRight", "ArrowDown", "PageDown"].includes(event.key)) {
        event.preventDefault();
        if (!event.repeat) next();
      }
    } else if (state === "one" && event.key === "Enter" && document.activeElement !== ring) {
      const first = opts.first();
      if (!first) return;
      event.preventDefault();
      opts.enter(first.id);
    }
  });

  return {
    get active() {
      return state === "play" || state === "chart" || state === "one" || state === "inside";
    },
    start(replay = false) {
      const told = recall() !== null;
      if (!replay && opts.first() && opts.begun()) return;
      clear();
      show(replay || !told);
      if (replay || !told) {
        state = "play";
        opts.setSunward(true);
        play(0);
      } else if (opts.first()) {
        point();
      } else {
        bridge();
      }
    },
    tick() {
      if (state === "wake") {
        // Scrolled off to a station: stop narrating, leave everything lit.
        if (performance.now() - wokeAt > 2600 && opts.morph() > 0.35) flush?.();
        return;
      }
      if (state !== "one") return;
      const first = opts.first();
      const near = first !== null && Math.abs(opts.morph() - first.scene) < 0.12;
      const spot = near ? opts.screenOf(first.id) : null;
      if (spot) {
        // Keep the lines on the open side of the frame. The star drifts as it orbits.
        const left = spot.x < window.innerWidth * 0.5;
        root.classList.toggle("is-side", left);
        root.classList.toggle("is-left", !left);
      }
      const show = spot !== null && !copy.classList.contains("is-out");
      ring.classList.toggle("is-on", show);
      if (!show || !spot) return;
      const size = Math.min(Math.min(window.innerWidth, window.innerHeight) * 0.9, Math.max(84, spot.r * 2.5));
      ring.style.width = `${size.toFixed(1)}px`;
      ring.style.height = `${size.toFixed(1)}px`;
      ring.style.transform = `translate3d(${(spot.x - size / 2).toFixed(1)}px, ${(spot.y - size / 2).toFixed(1)}px, 0)`;
    },
    allows(id) {
      if (state === "play" || state === "chart") return false;
      return state !== "one" || id === opts.first()?.id;
    },
    notify(event) {
      if (event === "opening") {
        if (state === "one") {
          clear();
          copy.classList.add("is-out");
          ring.classList.remove("is-on");
        } else if (state === "wake") {
          flush?.();
        }
      } else if (event === "opened" && state === "one") {
        state = "inside";
        hint.hidden = false;
        later(() => {
          hint.hidden = true;
        }, 9000);
      } else if (event === "failed" && state === "one") {
        point();
      } else if (event === "closed" && state === "inside") {
        finish();
      }
    },
    chosen() {
      if (state === "chart") point();
    },
    announce(items, light, end) {
      if (state !== "idle" || !items.length) {
        end();
        return;
      }
      clear();
      state = "wake";
      wokeAt = performance.now();
      root.hidden = false;
      root.classList.add("is-loose");
      copy.classList.add("is-out");
      skip.hidden = true;
      document.body.classList.add("is-prologue");
      flush = () => {
        end();
        rest();
      };
      opts.goTo(0);
      const beat = 6400;
      items.forEach((item, i) => {
        later(() => {
          light(i);
          say({ scene: 0, star: item.star, palace: item.palace, lines: item.lines });
        }, 1100 + i * beat);
      });
      later(() => copy.classList.add("is-out"), 1100 + items.length * beat);
      later(() => flush?.(), 1100 + items.length * beat + 700);
    },
  };
}
