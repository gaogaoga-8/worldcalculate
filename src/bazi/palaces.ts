import type { Chart, PillarView } from "./chart";
import { HIDDEN_WEIGHT } from "./ganzhi";

/**
 * 六宫轻重：同一张盘永远得到同一组数。
 * 十神之力沿用盘上五行得分的权重（天干 1，藏干 1 / 0.6 / 0.3，月支再乘 1.5），
 * 方向取自生克旧说，系数是产品校准，不是统计结论。
 */
export type PalaceKey = "ming" | "child" | "wealth" | "spouse" | "career" | "health";

/** 六边形的轴序顺着相生走：自身生食伤，食伤生财，财生官，官杀压身。相邻的两宫本来就相关。 */
export const PALACE_ORDER: PalaceKey[] = ["ming", "child", "wealth", "spouse", "career", "health"];

export const PALACE_NAME: Record<PalaceKey, string> = {
  ming: "命宫",
  child: "子女",
  wealth: "财帛",
  spouse: "夫妻",
  career: "官禄",
  health: "疾厄",
};

type Group = "比劫" | "食伤" | "财" | "官杀" | "印";

const GROUP_OF: Record<string, Group> = {
  比肩: "比劫",
  劫财: "比劫",
  食神: "食伤",
  伤官: "食伤",
  偏财: "财",
  正财: "财",
  七杀: "官杀",
  正官: "官杀",
  偏印: "印",
  正印: "印",
};

export type PalaceLink = {
  /** 起因的一宫。 */
  from: PalaceKey;
  /** 被牵动的一宫。 */
  to: PalaceKey;
  kind: "生" | "克" | "同";
  rule: string;
  why: string;
  /** 0–1，两头里较弱的那一头有多少力。 */
  weight: number;
};

export type PalaceWeights = {
  /** 0–100。50 相当于这一路的力正好占五分之一。 */
  scores: Record<PalaceKey, number>;
  /** 每一轴的数是怎么来的，给人看也给模型看。 */
  because: Record<PalaceKey, string[]>;
  links: PalaceLink[];
  /** 分量最重的一宫，此生的课题。 */
  top: PalaceKey;
};

/** 一路十神占到多少算「有力」「重」。 */
const PRESENT = 0.12;
const STRONG = 0.25;
const HEAVY = 0.3;
/** 占到四成就封顶。 */
const FULL = 0.4;

/** 夫妻、疾厄没有单独一路十神可看，各项加多少是校准出来的：让六宫都有机会成为最重的一宫。 */
const SPOUSE = { star: 0.75, seated: 0.09, clash: 0.1, combine: 0.05, absent: 0.1 };
const HEALTH = { base: 0.1, even: 0.28, lopsided: 1, lacking: 0.07, monthClash: 0.07, dayClash: 0.05, pressed: 0.08 };

const pct = (share: number) => `${Math.round(share * 100)}%`;

function forces(chart: Chart) {
  const group: Record<Group, number> = { 比劫: 0, 食伤: 0, 财: 0, 官杀: 0, 印: 0 };
  const god = new Map<string, number>();
  const add = (name: string, weight: number) => {
    const key = GROUP_OF[name];
    if (!key) return;
    group[key] += weight;
    god.set(name, (god.get(name) ?? 0) + weight);
  };
  for (const pillar of chart.pillars) {
    if (pillar.missing) continue;
    if (pillar.key !== "day") add(pillar.stemGod, 1);
    pillar.hidden.forEach((hidden, i) => {
      const weight = (HIDDEN_WEIGHT[i] ?? 0.3) * (pillar.key === "month" ? 1.5 : 1);
      add(hidden.god, weight);
    });
  }
  const total = Object.values(group).reduce((sum, value) => sum + value, 0) || 1;
  const share = (name: Group) => group[name] / total;
  const godShare = (name: string) => (god.get(name) ?? 0) / total;
  return { share, godShare };
}

const clashes = (a: number, b: number) => (a + 6) % 12 === b;
const COMBINE: Record<number, number> = { 0: 1, 1: 0, 2: 11, 11: 2, 3: 10, 10: 3, 4: 9, 9: 4, 5: 8, 8: 5, 6: 7, 7: 6 };

function branchTies(pillars: PillarView[], key: PillarView["key"]) {
  const self = pillars.find((pillar) => pillar.key === key);
  if (!self || self.missing) return { clash: false, combine: false };
  const others = pillars.filter((pillar) => pillar.key !== key && !pillar.missing);
  return {
    clash: others.some((pillar) => clashes(self.branch, pillar.branch)),
    combine: others.some((pillar) => COMBINE[self.branch] === pillar.branch),
  };
}

export function weighPalaces(chart: Chart): PalaceWeights {
  const { share, godShare } = forces(chart);
  const male = chart.person.gender === "male";
  const weak = chart.strength.label === "偏弱";
  const day = chart.pillars.find((pillar) => pillar.key === "day")!;
  const hour = chart.pillars.find((pillar) => pillar.key === "hour");
  const dayTies = branchTies(chart.pillars, "day");
  const monthTies = branchTies(chart.pillars, "month");

  const raw = {} as Record<PalaceKey, number>;
  const because = { ming: [], child: [], wealth: [], spouse: [], career: [], health: [] } as Record<PalaceKey, string[]>;

  // 命宫：自身与根基，比劫和印各算一半。
  raw.ming = (share("比劫") + share("印")) / 2;
  because.ming.push(`比劫 ${pct(share("比劫"))}、印 ${pct(share("印"))}，身${chart.strength.label}`);

  // 子女：食伤是所生所出；时柱是子女宫，见食伤再添一分。
  raw.child = share("食伤");
  because.child.push(`食伤 ${pct(share("食伤"))}`);
  if (hour && !hour.missing) {
    const seated = GROUP_OF[hour.stemGod] === "食伤" || GROUP_OF[hour.hidden[0]?.god ?? ""] === "食伤";
    if (seated) {
      raw.child += 0.04;
      because.child.push("时柱见食伤");
    }
  }

  // 财帛、官禄：各看本星。
  raw.wealth = share("财");
  because.wealth.push(`财星 ${pct(share("财"))}`);
  raw.career = share("官杀");
  because.career.push(`官杀 ${pct(share("官杀"))}`);

  // 夫妻：男看财，女看官杀，只取一半多；另一半看日支这个夫妻宫坐着什么、动没动。
  const mate: Group = male ? "财" : "官杀";
  raw.spouse = share(mate) * SPOUSE.star;
  because.spouse.push(`${male ? "妻星（财）" : "夫星（官杀）"} ${pct(share(mate))}`);
  if (GROUP_OF[day.hidden[0]?.god ?? ""] === mate) {
    raw.spouse += SPOUSE.seated;
    because.spouse.push("日支坐配偶星");
  }
  if (dayTies.clash) {
    raw.spouse += SPOUSE.clash;
    because.spouse.push("日支逢冲");
  }
  if (dayTies.combine) {
    raw.spouse += SPOUSE.combine;
    because.spouse.push("日支逢合");
  }
  if (share(mate) < 0.04) {
    raw.spouse += SPOUSE.absent;
    because.spouse.push("配偶星不见");
  }

  // 疾厄：五行偏枯、所缺、根基受冲、身弱受克。
  const sorted = [...chart.elements].sort((a, b) => b.ratio - a.ratio);
  const lacking = chart.elements.filter((item) => item.ratio < 0.04);
  raw.health = HEALTH.base + Math.max(0, sorted[0].ratio - HEALTH.even) * HEALTH.lopsided + lacking.length * HEALTH.lacking;
  because.health.push(`${sorted[0].name}最旺 ${pct(sorted[0].ratio)}`);
  if (lacking.length) because.health.push(`缺${lacking.map((item) => item.name).join("")}`);
  if (monthTies.clash) {
    raw.health += HEALTH.monthClash;
    because.health.push("月支逢冲");
  }
  if (dayTies.clash) {
    raw.health += HEALTH.dayClash;
    because.health.push("日支逢冲");
  }
  if (weak && share("官杀") >= STRONG) {
    raw.health += HEALTH.pressed;
    because.health.push("身弱而官杀重");
  }

  const scores = {} as Record<PalaceKey, number>;
  for (const key of PALACE_ORDER) scores[key] = Math.round(Math.min(1, raw[key] / FULL) * 100);

  const links: PalaceLink[] = [];
  const link = (
    when: boolean,
    from: PalaceKey,
    to: PalaceKey,
    kind: PalaceLink["kind"],
    rule: string,
    why: string,
    weight: number,
  ) => {
    if (when) links.push({ from, to, kind, rule, why, weight: Math.min(1, weight / FULL) });
  };
  const both = (a: Group, b: Group) => Math.min(share(a), share(b));
  const has = (name: Group, floor = PRESENT) => share(name) >= floor;

  link(has("食伤", 0.15) && has("财"), "child", "wealth", "生", "食伤生财", "你的财，多半从自己的本事和做出来的东西里来。", both("食伤", "财"));
  link(has("财", 0.15) && has("官杀"), "wealth", "career", "生", "财生官", "手里的资源，会把你托到一个位置上。", both("财", "官杀"));
  link(has("官杀", 0.15) && has("印"), "career", "ming", "生", "官印相生", "担起来的责任，反过来养你的底气。", both("官杀", "印"));
  link(has("比劫", STRONG) && has("财", 0.08), "ming", "wealth", "克", "比劫夺财", "同路的人多，到手的钱容易被分走。", both("比劫", "财"));
  link(godShare("伤官") >= 0.1 && godShare("正官") >= 0.08, "child", "career", "克", "伤官见官", "你的锋芒和规矩容易顶上。", Math.min(godShare("伤官"), godShare("正官")));
  link(has("印", HEAVY) && has("食伤", 0.08), "ming", "child", "克", "印重夺食", "想得多、护得紧，做出来的反而少。", both("印", "食伤"));
  link(weak && has("财", HEAVY) && has("印", 0.08), "wealth", "ming", "克", "财多坏印", "求财太用力，会耗掉自己的根基。", both("财", "印"));

  link(male && has("财", 0.08), "wealth", "spouse", "同", "男命以财为妻", "你的财和你的伴侣，走的是同一路。", share("财"));
  link(!male && has("官杀", 0.08), "career", "spouse", "同", "女命以官为夫", "你的位置和你的伴侣，走的是同一路。", share("官杀"));
  link(male && has("比劫", STRONG), "ming", "spouse", "克", "比劫争财", "身边同路的人，会分走伴侣的心思。", share("比劫"));
  link(!male && godShare("伤官") >= 0.15, "child", "spouse", "克", "伤官克官", "你的锋芒，对方不一定接得住。", godShare("伤官"));

  link(weak && has("官杀", STRONG), "career", "health", "克", "杀重身轻", "担子压过了身体。", share("官杀"));
  link(weak && has("财", HEAVY), "wealth", "health", "克", "财多身弱", "追着钱跑，身体先垮。", share("财"));
  link(weak && has("食伤", HEAVY), "child", "health", "克", "食伤泄身", "给出去的太多，掏空了自己。", share("食伤"));

  links.sort((a, b) => b.weight - a.weight);

  const top = PALACE_ORDER.reduce((best, key) => (scores[key] > scores[best] ? key : best), PALACE_ORDER[0]);
  return { scores, because, links, top };
}

/**
 * 读完一宫之后往哪里去：先看是谁在牵动它，再看它牵动了谁；
 * 都看过了，就给盘里剩下最重的一宫，所以六宫总能走完。
 */
export function nextPalaces(
  weights: PalaceWeights,
  read: PalaceKey,
  opened: readonly PalaceKey[],
  limit = 2,
): Array<{ palace: PalaceKey; link: PalaceLink | null }> {
  const closed = (key: PalaceKey) => key !== read && !opened.includes(key);
  const picks: Array<{ palace: PalaceKey; link: PalaceLink | null }> = [];
  const take = (palace: PalaceKey, link: PalaceLink | null) => {
    if (picks.length < limit && closed(palace) && !picks.some((pick) => pick.palace === palace)) {
      picks.push({ palace, link });
    }
  };
  for (const link of weights.links) if (link.to === read) take(link.from, link);
  for (const link of weights.links) if (link.from === read) take(link.to, link);
  if (!picks.length) {
    // 这一宫自己没有牵出新的，就接着看过的几宫往外找。
    const seen = (key: PalaceKey) => key === read || opened.includes(key);
    for (const link of weights.links) {
      if (seen(link.to)) take(link.from, link);
      else if (seen(link.from)) take(link.to, link);
    }
  }
  if (!picks.length) {
    const rest = PALACE_ORDER.filter(closed).sort((a, b) => weights.scores[b] - weights.scores[a]);
    if (rest[0]) take(rest[0], null);
  }
  return picks;
}
