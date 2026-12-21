import type { Chart } from "../../../../src/bazi/chart";
import { nextPalaces, weighPalaces, type PalaceKey, type PalaceWeights } from "../../../../src/bazi/palaces";
import { BODIES, type InnerKind } from "./bodies";

/** One star coming alight, and the palace whose reading led to it. */
/** `tied` false: nothing led here, it is simply the heaviest palace still dark. */
export type Unlock = { kind: InnerKind; from: PalaceKey | null; tied: boolean; why: string };

type Saved = {
  sig: string;
  first: PalaceKey | null;
  open: PalaceKey[];
  read: PalaceKey[];
  led: Partial<Record<PalaceKey, Unlock[]>>;
  /** Unlocked, but the star has not been shown lighting up yet. */
  fresh: Unlock[];
  theme: string;
};

/** How bright a locked world stays: enough to see it is there, not enough to enter. */
const LOCKED = 0.13;
const REST = "这一宫没有牵到别的，它是盘里余下最重的一宫。";
const SUN: Unlock = { kind: "benming", from: null, tied: false, why: "有想追问的，点日，跟它说。" };

const blank = (sig: string): Saved => ({ sig, first: null, open: [], read: [], led: {}, fresh: [], theme: "" });

/**
 * Which of the seven may be entered. One palace is chosen first; every other one opens
 * only when a palace already read is tied to it. 日 wakes after the first reading.
 */
export class Journey {
  readonly weights: PalaceWeights;
  private readonly key: string;
  private state: Saved;

  constructor(chart: Chart, natalId?: string) {
    this.weights = weighPalaces(chart);
    this.key = `shijie-suanfa/xingxi-journey/${natalId || "local"}`;
    const sig = `${chart.pillars.map((pillar) => (pillar.missing ? "?" : pillar.text)).join("")}${chart.person.gender}`;
    this.state = blank(sig);
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? "null") as Saved | null;
      if (saved?.sig === sig) this.state = { ...blank(sig), ...saved };
    } catch {
      /* unreadable store: the journey starts over */
    }
  }

  get first() {
    return this.state.first;
  }

  get begun() {
    return this.state.read.length > 0;
  }

  get open(): readonly PalaceKey[] {
    return this.state.open;
  }

  get fresh(): readonly Unlock[] {
    return this.state.fresh;
  }

  get theme() {
    return this.state.theme;
  }

  set theme(text: string) {
    this.state.theme = text;
    this.save();
  }

  canEnter(kind: InnerKind) {
    // Still waiting to be shown lighting up: not enterable yet, so the rail and the sky agree.
    if (this.state.fresh.some((item) => item.kind === kind)) return false;
    return kind === "benming" ? this.begun : this.state.open.includes(kind);
  }

  wasRead(kind: InnerKind) {
    return kind !== "benming" && this.state.read.includes(kind);
  }

  /** Brightness for every world. Only an open star is lit; 日 stays dark until the first palace is read. */
  levels(): Record<string, number> {
    return Object.fromEntries(BODIES.map((body) => [body.id, this.canEnter(body.kind) ? 1 : LOCKED]));
  }

  choose(first: PalaceKey) {
    if (this.state.first) return;
    this.state.first = first;
    this.state.open = [first];
    this.save();
  }

  /** Opening a palace's reading. Returns what it leads to; the same answer every time after. */
  visit(kind: InnerKind): Unlock[] {
    if (kind === "benming" || !this.state.open.includes(kind)) return [];
    const known = this.state.led[kind];
    if (known) return known;
    const led = nextPalaces(this.weights, kind, this.state.open).map(
      (pick): Unlock => ({ kind: pick.palace, from: kind, tied: pick.link !== null, why: pick.link?.why ?? REST }),
    );
    const wakesSun = !this.begun;
    this.state.read.push(kind);
    this.state.led[kind] = led;
    this.state.open.push(...led.map((item) => item.kind as PalaceKey));
    this.state.fresh.push(...led, ...(wakesSun ? [SUN] : []));
    this.save();
    return led;
  }

  /** The star has been shown lighting up. Without a kind: all of them. */
  settle(kind?: InnerKind) {
    this.state.fresh = kind ? this.state.fresh.filter((item) => item.kind !== kind) : [];
    this.save();
  }

  private save() {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.state));
    } catch {
      /* private mode: locks hold for this visit only */
    }
  }
}
