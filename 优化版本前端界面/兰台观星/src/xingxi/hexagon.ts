import {
  PALACE_NAME,
  PALACE_ORDER,
  type PalaceKey,
  type PalaceLink,
  type PalaceWeights,
} from "../../../../src/bazi/palaces";

export type HexagonHandle = {
  readonly open: boolean;
  /** "choose": after the 序章, pick the first palace. "view": look again, nothing to decide. */
  show(mode: "choose" | "view"): void;
  hide(): Promise<void>;
  /** The model's reading of the numbers. Null: it did not answer, fall back to the rule's own sentence. */
  setTheme(text: string | null): void;
};

const SVG = "http://www.w3.org/2000/svg";
const R = 100;
const TINT: Record<PalaceLink["kind"], string> = { 生: "sheng", 克: "ke", 同: "tong" };

/** What each palace is called when asking a person, not a chart. */
const ASK: Record<PalaceKey, string> = {
  wealth: "钱",
  spouse: "感情",
  career: "事业",
  health: "身体",
  child: "孩子与作品",
  ming: "我是什么样的人",
};
/** Shown when the model has not answered: the heaviest palace in plain words, written here, not generated. */
const PLAIN: Record<PalaceKey, string> = {
  ming: "这一生的力气，多半花在弄清自己是谁、往哪里去。",
  child: "这一生最要紧的，是你做出来的东西，和你带大的人。",
  wealth: "这一生绕不开的，是钱从哪里来、留不留得住。",
  spouse: "这一生最牵动你的，是身边那个人。",
  career: "这一生压在肩上的，是位置和责任。",
  health: "这一生最该先顾的，是身体这本账。",
};
const ASK_ORDER: Record<"male" | "female", PalaceKey[]> = {
  female: ["spouse", "wealth", "career", "health", "child", "ming"],
  male: ["career", "wealth", "spouse", "health", "child", "ming"],
};

const el = <K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number> = {}) => {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};

/** Axis i of six, starting at the top and going clockwise. */
const at = (i: number, r: number) => {
  const angle = ((-90 + i * 60) * Math.PI) / 180;
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
};
const pt = (p: { x: number; y: number }) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
const ring = (r: number) => PALACE_ORDER.map((_, i) => pt(at(i, r))).join(" ");

function draw(svg: SVGSVGElement, weights: PalaceWeights) {
  svg.setAttribute("viewBox", "-150 -150 300 300");
  svg.replaceChildren();

  const defs = el("defs");
  for (const tint of Object.values(TINT)) {
    const marker = el("marker", {
      id: `wt-tip-${tint}`,
      viewBox: "0 0 8 8",
      refX: 6.4,
      refY: 4,
      markerWidth: 7,
      markerHeight: 7,
      markerUnits: "userSpaceOnUse",
      orient: "auto",
    });
    marker.append(el("path", { d: "M0.6 0.8 L7 4 L0.6 7.2 Z", class: `wt-tip wt-${tint}` }));
    defs.append(marker);
  }
  svg.append(defs);

  const grid = el("g", { class: "wt-grid" });
  for (const share of [0.25, 0.5, 0.75, 1]) grid.append(el("polygon", { points: ring(R * share) }));
  PALACE_ORDER.forEach((_, i) => {
    const tip = at(i, R);
    grid.append(el("line", { x1: 0, y1: 0, x2: tip.x.toFixed(1), y2: tip.y.toFixed(1) }));
  });
  svg.append(grid);

  // The area means nothing on a radar chart (it changes with the order of the axes); only each axis' length does.
  const reach = (key: PalaceKey) => R * Math.max(0.06, weights.scores[key] / 100);
  const shape = el("polygon", {
    class: "wt-shape",
    points: PALACE_ORDER.map((key, i) => pt(at(i, reach(key)))).join(" "),
  });
  svg.append(shape);

  const links = el("g", { class: "wt-ties" });
  const drawn = new Map<string, number>();
  weights.links.forEach((link, n) => {
    const a = PALACE_ORDER.indexOf(link.from);
    const b = PALACE_ORDER.indexOf(link.to);
    const from = at(a, R - 5);
    const to = at(b, R - 9);
    const pair = [a, b].sort().join("-");
    const twin = drawn.get(pair) ?? 0;
    drawn.set(pair, twin + 1);
    // Bow toward the centre so a tie between neighbours does not lie on the grid's edge.
    const mid = { x: ((from.x + to.x) / 2) * 0.5, y: ((from.y + to.y) / 2) * 0.5 };
    const span = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const side = twin ? 14 * (twin % 2 ? 1 : -1) : 0;
    mid.x += (-(to.y - from.y) / span) * side;
    mid.y += ((to.x - from.x) / span) * side;
    const tint = TINT[link.kind];
    const path = el("path", {
      d: `M${pt(from)} Q${pt(mid)} ${pt(to)}`,
      class: `wt-tie wt-${tint}`,
      "stroke-width": (0.7 + link.weight * 2.1).toFixed(2),
      "marker-end": `url(#wt-tip-${tint})`,
    });
    path.style.setProperty("--n", String(n));
    const title = el("title");
    title.textContent = `${link.rule}：${link.why}`;
    path.append(title);
    links.append(path);
  });
  svg.append(links);

  const names = el("g", { class: "wt-names" });
  PALACE_ORDER.forEach((key, i) => {
    const p = at(i, R + 14);
    const anchor = Math.abs(p.x) < 1 ? "middle" : p.x > 0 ? "start" : "end";
    const lift = i === 0 ? -12 : i === 3 ? 10 : p.y < 0 ? -2 : 8;
    const group = el("g", { class: key === weights.top ? "wt-name is-top" : "wt-name" });
    const name = el("text", { x: p.x.toFixed(1), y: (p.y + lift).toFixed(1), "text-anchor": anchor });
    name.textContent = PALACE_NAME[key];
    const score = el("text", {
      x: p.x.toFixed(1),
      y: (p.y + lift + 13).toFixed(1),
      "text-anchor": anchor,
      class: "wt-score",
    });
    score.textContent = String(weights.scores[key]);
    group.append(name, score);
    names.append(group);
  });
  svg.append(names);

  const peak = at(PALACE_ORDER.indexOf(weights.top), reach(weights.top));
  const mark = el("g", { class: "wt-peak", transform: `translate(${peak.x.toFixed(1)} ${peak.y.toFixed(1)})` });
  mark.append(el("circle", { r: 7, class: "wt-pulse" }), el("circle", { r: 2.6 }));
  svg.append(mark);
}

export function bindHexagon(
  root: HTMLElement | null,
  opts: {
    weights: PalaceWeights;
    gender: "male" | "female";
    onPick: (palace: PalaceKey) => void;
    onClose: () => void;
  },
): HexagonHandle {
  if (!root) return { open: false, show() {}, hide: () => Promise.resolve(), setTheme() {} };
  const { weights } = opts;
  const top = weights.top;
  const topName = PALACE_NAME[top];

  draw(root.querySelector<SVGSVGElement>(".wt-fig svg")!, weights);
  root.querySelector<HTMLElement>(".wt-top b")!.textContent = topName;
  const theme = root.querySelector<HTMLElement>(".wt-theme")!;
  const act = root.querySelector<HTMLElement>(".wt-act")!;
  const ask = root.querySelector<HTMLElement>(".wt-ask")!;
  const go = root.querySelector<HTMLButtonElement>(".wt-go")!;
  const other = root.querySelector<HTMLButtonElement>(".wt-other")!;
  const back = root.querySelector<HTMLButtonElement>(".wt-back")!;
  const close = root.querySelector<HTMLButtonElement>(".wt-close")!;
  const chips = root.querySelector<HTMLElement>(".wt-chips")!;
  go.textContent = `先看${topName}`;
  back.textContent = `还是先看${topName}`;

  // At most two ties, the heaviest that touch the top palace: enough to say why it does not stand alone.
  const list = root.querySelector<HTMLElement>(".wt-links")!;
  const near = weights.links.filter((link) => link.from === top || link.to === top).slice(0, 2);
  list.replaceChildren(
    ...near.map((link) => {
      const li = document.createElement("li");
      li.className = `wt-${TINT[link.kind]}`;
      const way = document.createElement("b");
      way.textContent = `${PALACE_NAME[link.from]} ${link.kind === "同" ? "—" : "→"} ${PALACE_NAME[link.to]}`;
      const why = document.createElement("span");
      why.textContent = link.why;
      li.append(way, why);
      return li;
    }),
  );
  if (!near.length && weights.links.length) {
    const note = document.createElement("li");
    note.className = "is-note";
    note.textContent = "这一宫还没有牵到别的。图上的线，是其余几宫之间的关系。";
    list.append(note);
  }
  list.hidden = list.childElementCount === 0;
  root.classList.toggle("no-ties", weights.links.length === 0);

  chips.replaceChildren(
    ...ASK_ORDER[opts.gender].map((key) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.dataset.palace = key;
      const plain = document.createElement("b");
      plain.textContent = ASK[key];
      const palace = document.createElement("span");
      palace.textContent = key === top ? `${PALACE_NAME[key]} · 最重` : PALACE_NAME[key];
      chip.append(plain, palace);
      return chip;
    }),
  );

  let open = false;
  let timers: number[] = [];
  let themeText: string | null | undefined;
  const later = (run: () => void, ms: number) => timers.push(window.setTimeout(run, ms));
  const clear = () => {
    for (const id of timers) window.clearTimeout(id);
    timers = [];
  };

  const fallback = () => `${PLAIN[top]}${near[0]?.why ?? ""}`;
  const paint = () => {
    theme.classList.toggle("is-waiting", themeText === undefined);
    theme.textContent = themeText === undefined ? "正在读这张盘…" : themeText ?? fallback();
  };
  paint();

  const pick = (palace: PalaceKey) => {
    if (!open || !root.classList.contains("is-named")) return;
    opts.onPick(palace);
  };
  go.addEventListener("click", () => pick(top));
  back.addEventListener("click", () => {
    ask.hidden = true;
    act.hidden = false;
  });
  other.addEventListener("click", () => {
    act.hidden = true;
    ask.hidden = false;
  });
  chips.addEventListener("click", (event) => {
    const chip = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-palace]");
    if (chip) pick(chip.dataset.palace as PalaceKey);
  });
  close.addEventListener("click", () => {
    if (open) opts.onClose();
  });
  window.addEventListener("keydown", (event) => {
    if (open && event.key === "Escape" && !close.hidden) opts.onClose();
  });

  return {
    get open() {
      return open;
    },
    show(mode) {
      clear();
      open = true;
      const choosing = mode === "choose";
      act.hidden = !choosing;
      ask.hidden = true;
      close.hidden = choosing;
      root.classList.remove("is-in", "is-drawn", "is-tied", "is-named", "is-quick");
      root.classList.toggle("is-quick", !choosing);
      root.hidden = false;
      document.body.classList.add("is-weights");
      root.scrollTop = 0;
      void root.offsetWidth;
      // Slowly the first time: the frame, the shape growing out of the centre, the ties, then the name.
      const beat = choosing ? [40, 1300, 3300, 4700] : [40, 220, 620, 900];
      later(() => root.classList.add("is-in"), beat[0]);
      later(() => root.classList.add("is-drawn"), beat[1]);
      later(() => root.classList.add("is-tied"), beat[2]);
      later(() => root.classList.add("is-named"), beat[3]);
    },
    hide() {
      clear();
      if (!open) return Promise.resolve();
      open = false;
      root.classList.remove("is-in", "is-named");
      return new Promise((resolve) => {
        later(() => {
          root.hidden = true;
          root.classList.remove("is-drawn", "is-tied");
          document.body.classList.remove("is-weights");
          resolve();
        }, 950);
      });
    },
    setTheme(text) {
      themeText = text;
      paint();
    },
  };
}
