import Lenis from "lenis";
import "lenis/dist/lenis.css";
import "./style.css";
import { bindGate, clearBooting } from "../gate";
import { BODIES, SCENE_COUNT } from "./bodies";
import { InnerDesk } from "./desk";
import { InnerSky } from "./inner";
import { StarSystem } from "./system";
import { bindPrologue, type PrologueHandle, type Waking } from "./prologue";
import { bindHexagon } from "./hexagon";
import { Journey } from "./journey";
import { PALACE_NAME, type PalaceKey } from "../../../../src/bazi/palaces";
import { natalFromApi, readBirth, writeBirth } from "../birth-store";
import { readSession } from "../lantai-api";

void boot();

async function boot() {
  let birth = readBirth();
  if (!birth) {
    try {
      const session = await readSession();
      const natal = [...(session.natals ?? [])].reverse().find((item) => item.name);
      if (natal) {
        birth = natalFromApi(natal);
        writeBirth(birth);
      }
    } catch {
      /* not signed in */
    }
  }
  if (!birth) {
    location.replace("./birth.html");
    return;
  }

const gate = bindGate(document.querySelector("#gate"));
const innerGate = bindGate(document.querySelector("#veil"), "bar");
gate.set(0.16);

/**
 * Independent 七政 tour. Opening: 兰台 film → birth.html → this page.
 * Click a world: the scene dims to black, then the inner plate lights up.
 */
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (matchMedia("(hover: none)").matches) document.documentElement.classList.add("is-touch");
const canvas = document.querySelector<HTMLCanvasElement>("#stage")!;
const track = document.querySelector<HTMLElement>("#track")!;
const cards = [...document.querySelectorAll<HTMLElement>(".card")];
const rails = [...document.querySelectorAll<HTMLButtonElement>(".rail [data-go]")];
const fallback = document.querySelector<HTMLElement>("#fallback")!;
const labelRoot = document.querySelector<HTMLElement>("#world-labels")!;
const worldLabels = BODIES.map((body) => {
  const el = document.createElement("span");
  el.className = "world-label";
  el.textContent = body.name;
  labelRoot.append(el);
  return el;
});
const veil = document.querySelector<HTMLElement>("#veil")!;
const innerRoot = document.querySelector<HTMLElement>("#inner")!;
const inner = new InnerSky(innerRoot, reduced);
const desk = new InnerDesk(innerRoot);
const chart = desk.loadChart();
/** Which stars are open: one palace first, the rest only through what a reading is tied to. */
const journey = chart ? new Journey(chart, birth.natalId ?? undefined) : null;
if (!journey) {
  location.replace("./birth.html");
  return;
}
desk.warm(journey.first ? journey.open : [journey.weights.top]);

let system: StarSystem | null = null;
let transiting = false;
let tour: PrologueHandle = {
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

const note = document.querySelector<HTMLElement>("#note")!;
let noteTimer = 0;

function tell(text: string) {
  window.clearTimeout(noteTimer);
  note.textContent = text;
  note.hidden = false;
  note.classList.remove("is-on");
  void note.offsetWidth;
  note.classList.add("is-on");
  noteTimer = window.setTimeout(() => {
    note.hidden = true;
  }, 3600);
}

const LOCK_NOTE = "还没有牵到这一宫。读完亮着的星，它才会亮。";
const SUN_NOTE = "读完第一宫，本命就醒。";
for (const card of cards) {
  const body = BODIES[Number(card.dataset.scene) - 1];
  if (!body) continue;
  const lock = document.createElement("p");
  lock.className = "card-lock";
  lock.textContent = body.kind === "benming" ? SUN_NOTE : LOCK_NOTE;
  card.append(lock);
}

/** Lit stars can be entered; the rest stay dark until a reading leads to them. */
function applyLocks() {
  if (!journey) return;
  system?.setLevels(journey.levels());
  const shut = (scene: number) => {
    const body = BODIES[scene - 1];
    return body !== undefined && !journey.canEnter(body.kind);
  };
  for (const button of rails) button.classList.toggle("is-locked", shut(Number(button.dataset.go)));
  for (const card of cards) card.classList.toggle("is-locked", shut(Number(card.dataset.scene)));
}

/** Worlds this natal has already opened keep a gold ring on the rail. */
const seenKey = `shijie-suanfa/xingxi-seen/${birth?.natalId ?? "local"}`;
const seen = new Set<string>();
try {
  for (const id of JSON.parse(localStorage.getItem(seenKey) ?? "[]") as string[]) seen.add(id);
} catch {
  /* unreadable store: start with nothing marked */
}

function markSeen(id?: string) {
  if (id && !seen.has(id)) {
    seen.add(id);
    try {
      localStorage.setItem(seenKey, JSON.stringify([...seen]));
    } catch {
      /* the ring still shows for this visit */
    }
  }
  for (const button of rails) {
    const body = BODIES[Number(button.dataset.go) - 1];
    button.classList.toggle(
      "is-seen",
      body !== undefined && seen.has(body.id) && (journey?.canEnter(body.kind) ?? true),
    );
  }
}

markSeen();
applyLocks();

void StarSystem.create(canvas)
  .then((created) => {
    gate.set(0.72);
    system = created;
    applyLocks();
    resize();
    system.setMorph(0);
    system.render();
    gate.set(1);
  })
  .catch((error) => {
    console.error(error);
    document.documentElement.classList.add("no-webgl");
    fallback.hidden = false;
  })
  .finally(() => {
    clearBooting();
    void gate.done().then(() => {
      goTo(0, true);
      if (system) tour.start();
      if (!tour.active && !document.body.classList.contains("inner-open")) {
        lenis?.start();
        reveal();
      }
    });
  });

history.scrollRestoration = "manual";
const lenis = reduced
  ? null
  : new Lenis({
      lerp: 0.09,
      wheelMultiplier: 0.88,
      autoRaf: false,
      allowNestedScroll: true,
    });
lenis?.stop();

const span = () => Math.max(1, (track.offsetHeight - window.innerHeight) / (SCENE_COUNT - 1));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (Math.pow(-2 * t + 2, 2) / 2));

function tween(from: number, to: number, ms: number, apply: (value: number) => void) {
  if (reduced || ms <= 0) {
    apply(to);
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      apply(from + (to - from) * easeInOut(t));
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

function setVeil(opacity: number) {
  veil.style.opacity = String(opacity);
  veil.classList.toggle("is-live", opacity > 0.02);
}

function morphFromScroll() {
  const position = Math.max(0, Math.min(SCENE_COUNT - 1, window.scrollY / span()));
  const index = Math.min(Math.floor(position), SCENE_COUNT - 2);
  const within = position - index;
  return index + Math.max(0, Math.min(1, (within - 0.22) / 0.56));
}

function goTo(scene: number, immediate = false) {
  const top = Math.max(0, Math.min(SCENE_COUNT - 1, scene)) * span();
  if (lenis) {
    lenis.scrollTo(top, immediate ? { immediate: true, force: true } : { duration: 1.65, force: true });
  } else {
    window.scrollTo({ top, behavior: immediate ? "auto" : "smooth" });
  }
}

for (const button of rails) {
  button.addEventListener("click", () => {
    if (!tour.active && !hexagon.open) goTo(Number(button.dataset.go));
  });
}

let press: { x: number; y: number; lastX: number; lastY: number; moved: boolean; touch: boolean } | null =
  null;

canvas.addEventListener("pointerdown", (event) => {
  if (inner.open || transiting || event.button !== 0) return;
  press = {
    x: event.clientX,
    y: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    moved: false,
    touch: event.pointerType === "touch",
  };
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    /* some synthetic pointers cannot capture */
  }
});

window.addEventListener(
  "pointermove",
  (event) => {
    if (!event.isPrimary) return;
    if (inner.open) {
      inner.setPointer(event.clientX, event.clientY);
      return;
    }
    if (transiting) return;
    system?.setPointer(event.clientX, event.clientY, event.pointerType !== "touch" || press !== null);
    if (!press) return;
    const dx = event.clientX - press.lastX;
    const dy = event.clientY - press.lastY;
    if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) {
      press.moved = true;
      canvas.classList.add("is-dragging");
    }
    if (press.moved) system?.drag(dx, press.touch ? 0 : dy);
    press.lastX = event.clientX;
    press.lastY = event.clientY;
  },
  { passive: true },
);

function tryEnter(x: number, y: number) {
  let hit: string | null = null;
  try {
    hit = system?.pick(x, y) ?? null;
  } catch (error) {
    console.error(error);
  }
  if (hit) {
    void openInner(hit);
    return;
  }
  if (tour.active) return;
  const scene = Math.round(window.scrollY / Math.max(1, span()));
  const body = scene >= 1 ? BODIES[scene - 1] : undefined;
  if (body?.layers) void openInner(body.id);
}

async function openInner(id: string) {
  const body = BODIES.find((item) => item.id === id);
  if (!body?.layers || inner.open || transiting || hexagon.open) return;
  if (!tour.allows(id)) return;
  if (journey && !journey.canEnter(body.kind)) {
    // About to light up on its own: the line on screen is already explaining it.
    if (!journey.fresh.some((item) => item.kind === body.kind)) {
      tell(body.kind === "benming" ? SUN_NOTE : LOCK_NOTE);
    }
    return;
  }
  transiting = true;
  tour.notify("opening");
  const mark = veil.querySelector(".gate-mark");
  if (mark) mark.textContent = body.palace;
  innerGate.reveal();
  try {
    await tween(0, 1, 700, setVeil);
    document.body.classList.add("inner-open");
    innerRoot.scrollTop = 0;
    lenis?.stop();
    innerGate.set(0.28);
    await inner.show(body.layers, body.palace);
    inner.resize();
    innerGate.set(1);
    await innerGate.done();
    setVeil(0);
    await tween(0, 1, 1700, (value) => inner.setReveal(value));
    // Reading a palace is what unlocks the ones tied to it; they are written while this one is read.
    const led = journey?.visit(body.kind) ?? [];
    desk.warm(led.map((item) => item.kind as PalaceKey));
    void desk.open(
      body,
      journey?.wasRead(body.kind)
        ? led.map((item) => ({ name: PALACE_NAME[item.kind as PalaceKey], why: item.why }))
        : undefined,
    );
    markSeen(body.id);
    tour.notify("opened");
  } catch (error) {
    console.error(error);
    inner.hide();
    document.body.classList.remove("inner-open");
    veil.classList.remove("is-loading");
    setVeil(0);
    tour.notify("failed");
    if (!tour.active) lenis?.start();
  } finally {
    transiting = false;
  }
}

async function closeInner() {
  if (!inner.open || transiting) return;
  transiting = true;
  await tween(0, 1, 800, setVeil);
  desk.close();
  inner.hide();
  innerRoot.scrollTop = 0;
  document.body.classList.remove("inner-open");
  if (!tour.active) lenis?.start();
  await tween(1, 0, 900, setVeil);
  transiting = false;
  tour.notify("closed");
  reveal();
}

/** Stars the last reading unlocked come alight one by one, each with the reason it was tied in. */
function reveal() {
  if (!journey || !journey.fresh.length || tour.active || inner.open) return;
  const fresh = [...journey.fresh];
  const items: Waking[] = fresh.map((item) => {
    const body = BODIES.find((entry) => entry.kind === item.kind)!;
    const lines = !item.from
      ? ["本命也醒了。", item.why]
      : item.tied
        ? [`${PALACE_NAME[item.from]}牵出了${body.palace}。`, item.why]
        : [`接着亮起${body.palace}。`, item.why];
    return { star: body.name, palace: body.palace, lines };
  });
  tour.announce(
    items,
    (index) => {
      journey.settle(fresh[index].kind);
      applyLocks();
      markSeen();
    },
    () => {
      journey.settle();
      applyLocks();
      markSeen();
    },
  );
}

let skipClick = false;

function endPress() {
  if (!press) return;
  const wasClick = !press.moved;
  const x = press.x;
  const y = press.y;
  press = null;
  skipClick = !wasClick;
  canvas.classList.remove("is-dragging");
  system?.release();
  if (wasClick && !inner.open && !transiting) tryEnter(x, y);
}

window.addEventListener("pointerup", endPress);
window.addEventListener("pointercancel", endPress);
canvas.addEventListener("click", (event) => {
  if (skipClick) {
    skipClick = false;
    return;
  }
  if (inner.open || transiting || event.button !== 0) return;
  tryEnter(event.clientX, event.clientY);
});

document.querySelector("#inner-back")?.addEventListener("click", () => void closeInner());

const hexagon = bindHexagon(
  journey ? document.querySelector<HTMLElement>("#weights") : null,
  {
    weights: journey?.weights as Journey["weights"],
    gender: birth?.gender === "male" ? "male" : "female",
    onPick: (palace) => {
      if (!journey) return;
      journey.choose(palace);
      desk.warm([palace]);
      void hexagon.hide().then(() => tour.chosen());
    },
    onClose: () => {
      void hexagon.hide().then(() => {
        applyLocks();
        if (!inner.open && !tour.active) lenis?.start();
      });
    },
  },
);

/** The numbers are fixed by the chart; only this paragraph is the model's. */
function readTheme() {
  if (!journey) return;
  if (journey.theme) {
    hexagon.setTheme(journey.theme);
    return;
  }
  desk
    .theme(journey.weights)
    .then((text) => {
      journey.theme = text;
      hexagon.setTheme(text);
    })
    .catch(() => hexagon.setTheme(null));
}

readTheme();

tour = bindPrologue({
  root: document.querySelector("#prologue"),
  goTo: (scene) => goTo(scene),
  morph: () => system?.morph ?? 0,
  setLit: (ids, floor) => system?.setLit(ids, floor),
  relight: applyLocks,
  setSunward: (on) => system?.setSunward(on),
  screenOf: (id) => system?.screenOf(id) ?? null,
  first: () => {
    const index = journey?.first ? BODIES.findIndex((item) => item.kind === journey.first) : -1;
    const body = BODIES[index];
    return body ? { id: body.id, scene: index + 1, star: body.name, palace: body.palace } : null;
  },
  begun: () => journey?.begun ?? true,
  showChart: () => hexagon.show("choose"),
  enter: (id) => void openInner(id),
  onHold: () => lenis?.stop(),
  onDone: () => {
    if (!inner.open) lenis?.start();
  },
});

document.querySelector("#replay")?.addEventListener("click", () => {
  if (system && !inner.open && !transiting && !hexagon.open) tour.start(true);
});

document.querySelector("#weights-open")?.addEventListener("click", () => {
  if (!journey || inner.open || transiting || tour.active || hexagon.open) return;
  lenis?.stop();
  system?.setLit([], 0.12);
  hexagon.show("view");
});

window.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (transiting) return;
  if ((tour.active || hexagon.open) && !inner.open) return;
  const tag = (event.target as HTMLElement | null)?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    if (inner.open && event.key === "Escape") {
      event.preventDefault();
      void closeInner();
    }
    return;
  }
  if (inner.open) {
    if (event.key === "Escape" || event.key === "Backspace") {
      event.preventDefault();
      void closeInner();
    }
    return;
  }
  const current = Math.round(system?.morph ?? window.scrollY / span());
  if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === " ") {
    event.preventDefault();
    goTo(current + 1);
  } else if (event.key === "ArrowUp" || event.key === "PageUp") {
    event.preventDefault();
    goTo(current - 1);
  } else if (event.key >= "1" && event.key <= String(SCENE_COUNT)) {
    goTo(Number(event.key) - 1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    tryEnter(window.innerWidth * 0.28, window.innerHeight * 0.18);
  }
});

function resize() {
  system?.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
  if (inner.open) inner.resize();
}

new ResizeObserver(resize).observe(canvas);
window.addEventListener("resize", resize);
resize();

const cardState = cards.map(() => ({ weight: -1 }));
let activeScene = -1;

function updateCards(morph: number) {
  for (let i = 0; i < cards.length; i++) {
    const distance = Math.max(-1, Math.min(1, i - morph));
    const t = Math.max(0, 1 - Math.abs(distance) * 2.4);
    const weight = t * t * (3 - 2 * t);
    const state = cardState[i];
    if (Math.abs(weight - state.weight) > 0.002) {
      state.weight = weight;
      const card = cards[i];
      card.style.opacity = weight.toFixed(3);
      card.style.visibility = weight > 0.01 ? "visible" : "hidden";
      card.style.setProperty("--shift", `${(distance * 8).toFixed(2)}%`);
      card.classList.toggle("is-active", weight > 0.55);
    }
  }
  const scene = Math.round(morph);
  if (scene !== activeScene) {
    activeScene = scene;
    rails.forEach((button, index) => button.classList.toggle("is-current", index === scene));
  }
}

function frame(time: number) {
  if (!inner.open) {
    lenis?.raf(time);
    const morph = morphFromScroll();
    system?.setMorph(reduced ? Math.round(morph) : morph);
    system?.render();
    system?.placeLabels(worldLabels);
    updateCards(system?.morph ?? morph);
  }
  tour.tick();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
goTo(0, true);
}
