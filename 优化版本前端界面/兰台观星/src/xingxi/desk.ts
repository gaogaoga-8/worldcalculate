import { buildChart, type Chart } from "../../../../src/bazi/chart";
import { STEMS, BRANCHES, ELEMENTS, stemElement } from "../../../../src/bazi/ganzhi";
import { REST_BOND } from "../../../../src/moli/emotion";
import { detectEmotion } from "../../../../src/moli/rules";
import { moliVoice } from "../../../../src/moli/voice";
import { TYPE_BLURB, MBTI_TYPES, normalizeMbti } from "../../../../src/mbti";
import {
  oracleMessages,
  palaceMessages,
  plainReading,
  themeMessages,
  type OracleTurn,
} from "../../../../src/oracle/prompt";
import type { PalaceWeights } from "../../../../src/bazi/palaces";
import type { PalaceId } from "../../../../src/galaxy";
import type { Person } from "../../../../src/types";
import { readBirth, writeBirth, type BirthRecord } from "../birth-store";
import { loadMessages, loadReadings, saveMbti, saveMessage, saveReading } from "../lantai-api";
import type { BodyDef, InnerKind } from "./bodies";

type ChatLine = { role: "user" | "guide"; text: string };

type Trail = Array<{ name: string; why: string }>;

const PALACE_KINDS: PalaceId[] = ["ming", "spouse", "child", "health", "career", "wealth"];
/** Same switch as the birth page: the live site does not name the animals yet. */
const spiritOf =
  import.meta.env.VITE_SKIP_SPIRIT === "1" ? null : (await import("../spirit")).spiritOf;
/** Stored beside the six readings, under its own name. */
const THEME = "theme";

function readRelay() {
  try {
    const raw = localStorage.getItem("shijie-suanfa/model");
    if (!raw) return undefined;
    const data = JSON.parse(raw) as { baseUrl?: string; model?: string; apiKey?: string };
    const baseUrl = data.baseUrl?.trim() ?? "";
    const model = data.model?.trim() ?? "";
    const apiKey = data.apiKey?.trim() ?? "";
    if (!baseUrl || !model || !apiKey) return undefined;
    return { baseUrl, model, apiKey };
  } catch {
    return undefined;
  }
}

function askOracle(messages: OracleTurn[], signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(120000);
  const joined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return fetch("/api/oracle", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: joined,
    body: JSON.stringify({ messages, relay: readRelay() }),
  }).then(async (response) => {
    const data = (await response.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!response.ok) throw new Error(data.error || "模型没有答上来。");
    if (!data.text?.trim()) throw new Error("模型没有给出正文。");
    return data.text.trim();
  });
}

function personFrom(birth: BirthRecord): Person {
  return {
    id: "self",
    name: birth.name,
    gender: birth.gender,
    time: {
      year: birth.year,
      month: birth.month,
      day: birth.day,
      hour: birth.hourUnknown ? null : birth.hour,
      minute: birth.minute,
    },
    place: birth.place,
    hourUnknown: birth.hourUnknown,
    mbti: birth.mbti,
  };
}

function chartKey(chart: Chart) {
  const person = chart.person;
  return [
    person.name,
    person.gender,
    person.time.year,
    person.time.month,
    person.time.day,
    person.time.hour ?? "x",
    person.hourUnknown ? "u" : person.time.minute,
    person.place.name,
    person.mbti ?? "",
  ].join("|");
}

function prose(el: HTMLElement, text: string) {
  el.replaceChildren();
  const parts = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) {
    const p = document.createElement("p");
    p.textContent = text.trim();
    el.append(p);
    return;
  }
  for (const part of parts) {
    const p = document.createElement("p");
    p.textContent = part;
    el.append(p);
  }
}

function natalChart(chart: Chart) {
  const wrap = document.createElement("div");
  wrap.className = "natal";
  const pillars = document.createElement("div");
  pillars.className = "natal-pillars";
  for (const pillar of chart.pillars) {
    const card = document.createElement("article");
    const role = document.createElement("span");
    role.textContent = pillar.label;
    card.append(role);
    if (pillar.missing) {
      const miss = document.createElement("b");
      miss.textContent = "未知";
      card.append(miss);
    } else {
      const stem = document.createElement("b");
      stem.textContent = STEMS[pillar.stem];
      const branch = document.createElement("b");
      branch.textContent = BRANCHES[pillar.branch];
      const nayin = document.createElement("small");
      nayin.textContent = pillar.nayin;
      card.append(stem, branch, nayin);
    }
    pillars.append(card);
  }
  wrap.append(pillars);

  const meta = document.createElement("p");
  meta.className = "natal-meta";
  meta.textContent = `${STEMS[chart.dayMaster]}${ELEMENTS[stemElement(chart.dayMaster)]} · ${chart.person.gender === "female" ? "女" : "男"} · 今年${chart.flowYear}`;
  wrap.append(meta);

  const yun = document.createElement("p");
  yun.className = "natal-yun";
  const child = chart.dayun.childhood;
  const steps = [`童限 ${child.startYear}年至${child.endYear}年`, ...chart.dayun.steps.map((step) => `${step.text} ${step.startYear}年`)];
  yun.textContent = steps.join(" · ");
  wrap.append(yun);
  return wrap;
}

export class InnerDesk {
  private readonly tabs: HTMLElement;
  private readonly reading: HTMLElement;
  private readonly chartBox: HTMLElement;
  private readonly persona: HTMLElement;
  private readonly chat: HTMLFormElement;
  private readonly log: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly send: HTMLButtonElement;
  private chart: Chart | null = null;
  private kind: InnerKind | null = null;
  private lines: ChatLine[] = [];
  private abort: AbortController | null = null;
  private busy = false;
  private readonly cache = new Map<string, string>();
  private readonly pending = new Map<PalaceId, Promise<string>>();
  private trail: Trail | null = null;
  private running = 0;
  private readonly waiting: Array<() => void> = [];
  private hydrating: Promise<void> | null = null;

  constructor(root: HTMLElement) {
    this.tabs = root.querySelector("#inner-tabs")!;
    this.reading = root.querySelector("#inner-reading")!;
    this.chartBox = root.querySelector("#inner-chart")!;
    this.persona = root.querySelector("#inner-persona")!;
    this.chat = root.querySelector("#inner-chat")!;
    this.log = root.querySelector("#chat-log")!;
    this.input = root.querySelector("#chat-input")!;
    this.send = root.querySelector("#chat-send")!;

    this.tabs.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest("button[data-tab]");
      if (!button) return;
      this.showTab(button.getAttribute("data-tab") as "chat" | "chart" | "persona");
    });
    this.chat.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.speak();
    });
  }

  loadChart() {
    const birth = readBirth();
    if (!birth) {
      this.chart = null;
      return null;
    }
    try {
      this.chart = buildChart(personFrom(birth), { ziHour: "early", now: new Date() });
    } catch (error) {
      console.error(error);
      this.chart = null;
    }
    return this.chart;
  }

  /**
   * Write these palaces ahead of time, so the reading is there when the star is opened.
   * Only palaces the journey has unlocked are asked for: one model call each, not six on entry.
   */
  warm(palaces: readonly string[]) {
    const wanted = PALACE_KINDS.filter((palace) => palaces.includes(palace));
    if (!wanted.length) return;
    void this.hydrate().then(() => {
      const chart = this.chart ?? this.loadChart();
      if (!chart) return;
      for (const palace of wanted) {
        if (!this.cache.has(palace)) this.request(chart, palace).catch(() => {});
      }
    });
  }

  /** 此生最重的课题, in the model's words. The numbers it is told are already fixed. */
  async theme(weights: PalaceWeights) {
    await this.hydrate();
    const saved = this.cache.get(THEME);
    if (saved) return saved;
    const chart = this.chart ?? this.loadChart();
    if (!chart) throw new Error("还没有生辰。");
    const text = plainReading(await this.enqueue(() => askOracle(themeMessages(chart, weights))));
    this.cache.set(THEME, text);
    this.persistReading(THEME, text);
    return text;
  }

  private hydrate() {
    this.hydrating ??= this.loadSaved();
    return this.hydrating.catch(() => {});
  }

  private async loadSaved() {
    const natalId = readBirth()?.natalId;
    if (!natalId) return;
    try {
      const { readings } = await loadReadings(natalId);
      for (const key of [...PALACE_KINDS, THEME]) {
        const text = readings[key];
        if (text) this.cache.set(key, text);
      }
    } catch {
      /* guest cache still works */
    }
  }

  /** `trail`: the palaces this one leads to, shown under its reading. */
  async open(body: BodyDef, trail?: Trail) {
    this.kind = body.kind;
    this.trail = trail ?? null;
    this.abort?.abort();
    this.abort = new AbortController();
    await this.hydrate();
    const chart = this.loadChart();
    const benming = body.kind === "benming";
    this.tabs.hidden = !benming;
    this.chat.hidden = !benming;
    this.chartBox.hidden = true;
    this.persona.hidden = true;
    this.reading.hidden = benming;
    if (!chart) {
      this.reading.hidden = false;
      this.tabs.hidden = true;
      this.chat.hidden = true;
      prose(this.reading, "先回台写下生辰，再来看这一颗。");
      return;
    }
    if (benming) {
      this.lines = this.readChat(chart);
      this.renderLog();
      this.renderChart(chart);
      this.renderPersona(chart);
      this.showTab("chat");
      void this.hydrateChat(chart);
      return;
    }
    await this.showPalace(chart, body.kind as PalaceId);
  }

  close() {
    this.abort?.abort();
    this.abort = null;
    this.kind = null;
    this.busy = false;
    this.input.disabled = false;
    this.send.disabled = false;
  }

  private showTab(tab: "chat" | "chart" | "persona") {
    this.tabs.querySelectorAll("button").forEach((button) => {
      button.classList.toggle("is-on", button.getAttribute("data-tab") === tab);
    });
    this.chat.hidden = tab !== "chat";
    this.chartBox.hidden = tab !== "chart";
    this.persona.hidden = tab !== "persona";
    this.reading.hidden = true;
    if (tab === "chat") this.log.scrollTop = this.log.scrollHeight;
  }

  private async showPalace(chart: Chart, palace: PalaceId) {
    const saved = this.cache.get(palace);
    if (saved) {
      prose(this.reading, saved);
      this.showTrail();
      return;
    }
    prose(this.reading, "正在看这颗星…");
    try {
      // Not tied to this visit: leaving early still lets the reading finish and be kept.
      const text = await this.request(chart, palace);
      if (this.kind !== palace) return;
      prose(this.reading, text);
      this.showTrail();
    } catch (error) {
      if (this.kind !== palace) return;
      const message = error instanceof Error ? error.message : "模型没有答上来。";
      if (message.includes("aborted") || message.includes("AbortError")) return;
      prose(this.reading, message.includes("还没接好") ? "这一宫的报告暂时读不出来。" : message);
      this.showTrail();
    }
  }

  /** One request per palace at a time: a reading being written ahead is waited for, not asked twice. */
  private request(chart: Chart, palace: PalaceId) {
    const known = this.pending.get(palace);
    if (known) return known;
    const task = this.enqueue(() => this.fetchPalace(chart, palace)).finally(() => {
      this.pending.delete(palace);
    });
    this.pending.set(palace, task);
    return task;
  }

  private async fetchPalace(chart: Chart, palace: PalaceId) {
    const text = plainReading(await askOracle(palaceMessages(chart, palace)));
    this.cache.set(palace, text);
    this.persistReading(palace, text);
    return text;
  }

  /** Under the reading: which palaces it is tied to, and so which stars are now lit. */
  private showTrail() {
    const trail = this.trail;
    if (!trail) return;
    const box = document.createElement("div");
    box.className = "trail";
    const head = document.createElement("p");
    head.className = "trail-head";
    head.textContent = trail.length ? "读完这一宫，亮起了" : "六宫都亮了，想看哪一颗都可以。";
    box.append(head);
    for (const item of trail) {
      const row = document.createElement("p");
      row.className = "trail-row";
      const name = document.createElement("b");
      name.textContent = item.name;
      const why = document.createElement("span");
      why.textContent = item.why;
      row.append(name, why);
      box.append(row);
    }
    if (trail.length) {
      const foot = document.createElement("p");
      foot.className = "trail-foot";
      foot.textContent = "回到星系，就能看见它亮起来。";
      box.append(foot);
    }
    this.reading.append(box);
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const start = () => {
        this.running += 1;
        task()
          .then(resolve, reject)
          .finally(() => {
            this.running -= 1;
            this.waiting.shift()?.();
          });
      };
      if (this.running < 2) start();
      else this.waiting.push(start);
    });
  }

  private renderChart(chart: Chart) {
    this.chartBox.replaceChildren(natalChart(chart));
  }

  private renderPersona(chart: Chart) {
    this.persona.replaceChildren();
    const type = normalizeMbti(chart.person.mbti ?? "") ?? "";
    const kind = type && spiritOf ? spiritOf(type) : null;
    const lead = document.createElement("p");
    lead.textContent = type
      ? kind
        ? `${kind.id} · ${kind.label}。${TYPE_BLURB[type] ?? ""}`
        : `${type}。${TYPE_BLURB[type] ?? ""}`
      : "生辰里还没有写下人格。";
    this.persona.append(lead);
    const label = document.createElement("label");
    label.className = "persona-pick";
    const span = document.createElement("span");
    span.textContent = "MBTI";
    const select = document.createElement("select");
    for (const item of MBTI_TYPES) {
      const option = document.createElement("option");
      option.value = item;
      option.textContent = spiritOf ? `${item} · ${spiritOf(item).label}` : item;
      if (item === type) option.selected = true;
      select.append(option);
    }
    select.addEventListener("change", () => {
      const birth = readBirth();
      if (!birth || !select.value) return;
      birth.mbti = select.value;
      writeBirth(birth);
      if (birth.natalId) void saveMbti(birth.natalId, birth.mbti).catch(() => {});
      this.chart = this.loadChart();
      if (this.chart) this.renderPersona(this.chart);
    });
    label.append(span, select);
    this.persona.append(label);
  }

  private renderLog() {
    this.log.replaceChildren();
    if (!this.lines.length) {
      const empty = document.createElement("p");
      empty.className = "chat-empty";
      empty.textContent = "跟本命说说话。";
      this.log.append(empty);
      return;
    }
    for (const line of this.lines) {
      const p = document.createElement("p");
      p.className = line.role === "guide" ? "chat-guide" : "chat-user";
      p.textContent = line.text;
      this.log.append(p);
    }
    this.log.scrollTop = this.log.scrollHeight;
  }

  private async speak() {
    const chart = this.chart;
    const text = this.input.value.trim();
    if (!chart || !text || this.busy) return;
    this.input.value = "";
    this.lines.push({ role: "user", text });
    this.writeChat(chart);
    this.persistLine("user", text);
    this.renderLog();
    this.busy = true;
    this.input.disabled = true;
    this.send.disabled = true;
    try {
      const reply = plainReading(
        await askOracle(
          oracleMessages({
            kind: "chat",
            question: text,
            chart,
            mbti: chart.person.mbti ?? null,
            stars: [],
            history: this.lines.slice(0, -1),
            presence: {
              mood: "",
              memories: "",
              voice: moliVoice({
                bond: REST_BOND,
                userEmotion: detectEmotion(text),
                memories: "",
                name: chart.person.name,
              }),
            },
          }),
          this.abort?.signal,
        ),
      );
      this.lines.push({ role: "guide", text: reply });
      this.writeChat(chart);
      this.persistLine("guide", reply);
      this.renderLog();
    } catch (error) {
      const message = error instanceof Error ? error.message : "模型没有答上来。";
      if (!message.includes("aborted") && !message.includes("AbortError")) {
        this.lines.push({ role: "guide", text: message });
        this.renderLog();
      }
    } finally {
      this.busy = false;
      this.input.disabled = false;
      this.send.disabled = false;
      this.input.focus();
    }
  }

  private readChat(chart: Chart): ChatLine[] {
    try {
      const raw = sessionStorage.getItem(`lantai-chat:${chartKey(chart)}`);
      if (!raw) return [];
      const data = JSON.parse(raw) as ChatLine[];
      return Array.isArray(data) ? data.slice(-40) : [];
    } catch {
      return [];
    }
  }

  private writeChat(chart: Chart) {
    sessionStorage.setItem(`lantai-chat:${chartKey(chart)}`, JSON.stringify(this.lines.slice(-40)));
  }

  private natalId() {
    return readBirth()?.natalId || "";
  }

  private persistReading(palace: string, text: string) {
    const natalId = this.natalId();
    if (!natalId) return;
    void saveReading(natalId, palace, text).catch(() => {});
  }

  private persistLine(role: "user" | "guide", text: string) {
    const natalId = this.natalId();
    if (!natalId) return;
    void saveMessage(natalId, "benming", role, text).catch(() => {});
  }

  private async hydrateChat(chart: Chart) {
    const natalId = this.natalId();
    if (!natalId) return;
    try {
      const { messages } = await loadMessages(natalId, "benming");
      if (this.kind !== "benming") return;
      if (!messages.length) return;
      this.lines = messages;
      this.writeChat(chart);
      this.renderLog();
    } catch {
      /* keep session chat */
    }
  }
}
