import type { Chart, PillarView } from "../bazi/chart";
import { clockLabel } from "../bazi/chart";
import { STEMS } from "../bazi/ganzhi";
import { PALACE_NAME, PALACE_ORDER, type PalaceWeights } from "../bazi/palaces";
import type { LitStar, PalaceId, StarLink } from "../galaxy";

export type OracleKind = "thing" | "feeling" | "bond" | "chat";

export type OracleTurn = {
  role: "system" | "user" | "assistant";
  content: string;
};

export function oracleMessages(input: {
  kind: OracleKind;
  question: string;
  chart: Chart;
  mbti: string | null;
  stars: LitStar[];
  other?: StarLink | null;
  history?: { role: "user" | "guide"; text: string }[];
  presence?: { mood: string; memories: string; voice?: string };
  whose?: "self" | "named";
}): OracleTurn[] {
  return [
    {
      role: "system",
      content: input.kind === "chat" ? input.presence?.voice || chatVoice(input.presence) : `${master(input.chart)}\n\n${tune(input.kind, input.whose ?? "self")}`,
    },
    ...(input.kind === "chat"
      ? (input.history ?? []).slice(-12).map(
          (message): OracleTurn => ({
            role: message.role === "guide" ? "assistant" : "user",
            content: message.text,
          }),
        )
      : []),
    { role: "user", content: input.question.trim() },
  ];
}

export function readingChart(text: string, self: Chart, others: Chart[]): Chart {
  const hits = others
    .map((item) => ({ item, name: item.person.name.trim() }))
    .filter((item) => item.name && item.name !== self.person.name && text.includes(item.name))
    .sort((a, b) => text.lastIndexOf(b.name) - text.lastIndexOf(a.name) || b.name.length - a.name.length);
  return hits[0]?.item ?? self;
}

function master(chart: Chart): string {
  return `你是命理师。只依据下面这张已经算好的盘解释，不要重排四柱，不要改身强弱，不要改十神。
${lockedChart(chart)}
日主对照《滴天髓》《穷通宝鉴》和出生月来写，不另算身强弱。象法可以收成一句画面。可以写时机、年限、正缘和相遇。`;
}

function tune(kind: OracleKind, whose: "self" | "named"): string {
  const who = whose === "named"
    ? "这张盘是对话里提到的那个人，不是提问者本人。"
    : "这张盘是提问者本人，用开始时填写的生辰算出。";
  const plain = "用连贯正文写，不要用 Markdown，不要出现星号、井号或标题符号，也不要加“由模型生成”之类的落款。";
  if (kind === "thing") return `${who}只答这一件事，点明日主和体用，写一段。用这个人能看懂的话，不要过多堆砌术语。可以写这件事的时机和年限。${plain}`;
  if (kind === "feeling") return `${who}谈感情里这个人怎么出现，从体用来。可以写何时遇到、正缘和年限。${plain}`;
  if (kind === "bond") return `${who}谈这段关系，从这张盘来。可以写正缘、年限和相遇。不要另造一张盘。${plain}`;
  return who;
}

function lockedChart(chart: Chart): string {
  const gender = chart.person.gender === "female" ? "女命" : "男命";
  const pillars = chart.pillars.map(pillarLine).join(" ");
  const gods = chart.tenGodCounts.map((item) => `${item.name}${item.count}`).join(" ") || "无";
  const hour = chart.person.hourUnknown
    ? "时柱未知，不要用时支做判断。"
    : "月支和时支最重，藏干按盘上已给的算。";
  return `${gender}，求测对象是${chart.person.name}。${clockLabel(chart.person)} ${chart.person.place.name}。${pillars}。大运 ${dayunLine(chart)}。流年 ${chart.flowYear}。身强弱是${chart.strength.label}，十神是${gods}。这些都不要重排。${hour}`;
}

export const READING_OFFER = "需要我为你测算";

function chatVoice(presence?: { mood: string; memories: string }): string {
  const mood = presence?.mood ? `\n${presence.mood}` : "";
  const memories = presence?.memories
    ? `\n你记得：${presence.memories}。只在对方这句话碰得上时，轻轻接其中一件，不要列出来，也不要没头没尾翻旧账。碰不上就当没这回事。`
    : "\n没有要翻的旧事。只聊现在这几句。";
  return `你在跟这个人正常聊天。像朋友接话，把天聊下去，不是在回答问题。
两到四句，口语。接住刚说的一个具体的点，带一点你自己的反应，话停在还能往下说的地方。
不要总结，不要列点，不要给建议，不要说「我理解」「你的意思是」「如果你愿意」。
问句最多一个，很多时候不问。
${CHAT_BOUNDARY}${mood}${memories}
${READING_NUDGE}`;
}

export const CHAT_BOUNDARY = "不主动提起命盘、人格、星星。对方明确问到，或上一轮刚刚测算过，可以顺着接。";

export const READING_NUDGE = "对方要是卡在一件事上，想知道什么时候能成，这一轮你已经接住了，可以只在最后补这一句：需要我为你测算什么时候能……。省略号换成对方自己的那件事。这句就算那一个问句，前面不要再问。不是这种时候就别提。已经问过对方没接，或刚刚测算过，就继续聊天，不要再问。";

export function shouldCast(
  content: string,
  history: { role: "user" | "guide"; text: string }[],
): boolean {
  const text = content.trim();
  if (!text || declinesReading(text)) return false;
  const lastGuide = [...history].reverse().find((message) => message.role === "guide");
  if (lastGuide?.text.includes(READING_OFFER) && acceptsReading(text)) return true;
  return /测算|起卦|算一下|算算|帮我算|你算|测一下/.test(text.replace(/\s/g, ""));
}

export function confusionMessages(
  history: { role: "user" | "guide"; text: string }[],
  latest: string,
): OracleTurn[] {
  const transcript = [...history, { role: "user" as const, text: latest }]
    .slice(-12)
    .map((message) => `${message.role === "user" ? "对方" : "我"}：${message.text}`)
    .join("\n");
  return [
    {
      role: "system",
      content: "用一句短语写出对方想测算的事，只要那件事本身。不要解释，不要引号。",
    },
    { role: "user", content: transcript },
  ];
}

export function cleanSummary(raw: string, fallback: string): string {
  const line = raw.replace(/\s+/g, " ").trim().replace(/^[「"']|[」"']$/g, "");
  const cut = (line.split(/[。！？]/)[0] || "").replace(/^测算[:：]/, "").trim();
  if (cut) return cut.slice(0, 40);
  return fallback.slice(0, 40) || "这件事什么时候能成";
}

export function offeredQuestion(
  history: { role: "user" | "guide"; text: string }[],
  latest: string,
): string {
  const lastGuide = [...history].reverse().find((message) => message.role === "guide");
  const offered = lastGuide?.text.match(/需要我为你测算([^。！？\n]*)/);
  const fromOffer = offered?.[1]?.replace(/[…·.]+/g, "").trim();
  if (fromOffer) return fromOffer.slice(0, 40);
  return latest.trim().slice(0, 40);
}

/**
 * 清单卡：一句结论、几行要点、一行时机、一行当下可做的事。
 * 用户反馈长段落读不下去，所以这里明确禁止写成大段散文。
 */
const CARD_VOICE = `按下面的清单卡写，只写这几块，顺序不要改：
第一行：结论：……（一句话，二十字以内，说完就结束，不带任何命理术语）
空一行，然后三到五行要点，每行都以「- 」开头，写成「- 顺什么：……」「- 忌什么：……」「- 做什么：……」「- 去哪里：……」「- 谁帮得上：……」这种形式，每行二十字以内，只写他看得懂的话。
空一行：时机：……（一行，写具体年份或月份，没有把握就写大概哪一段）
空一行：现在可以做：……（一行，一件立刻就能做的事）
规矩：
1. 不要写第二段散文，不要写开场白，不要写结尾总结。
2. 不要出现四柱、十神、格局、大运、用神、身强身弱、空亡、体用这类词。实在要提，只写它对应的日常意思，比如「身偏弱」写「自己硬扛容易累」，「偏财」写「来得快的钱」。
3. 不要用 Markdown 的星号、井号、编号列表，只用「- 」和中文冒号。
4. 不要出现「由模型生成」之类的落款。
5. 总共不超过三百字。`;

export function liurenMessages(summary: string, now: Date, chart: Chart): OracleTurn[] {
  const week = "日一二三四五六"[now.getDay()];
  const clock = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} 星期${week}`;
  return [
    {
      role: "user",
      content: `用小六壬起这一课，只用下面给出的设备当地时间，不要换算时区。测算：${summary}
现在设备当地时间是${clock}。
${lockedChart(chart)}
这一课你自己心里起，不要解释掌诀，也不要教对方怎么起。
${CARD_VOICE}`,
    },
  ];
}

function declinesReading(text: string): boolean {
  const compact = text.replace(/\s/g, "");
  if (/帮我测算|测算一下|测算什么时候|你测算/.test(compact)) return false;
  return /不(用|要|必|算)|别算|先别|算了|下次/.test(compact);
}

function acceptsReading(text: string): boolean {
  const compact = text.replace(/\s/g, "");
  if (/测算|起卦|算一下|算算|帮我算|你算|测一下|算吧/.test(compact)) return true;
  return compact.length <= 16 && /^(好|好的|好啊|好呀|要|要的|嗯|嗯嗯|行|可以|来|来吧|想|想知道|那就|那就这样|算)/.test(compact);
}

const PALACE_TASK: Record<PalaceId, string> = {
  ming: "分析一下此人的八字格局和喜用神，人生经历用三四段故事来简单描述。",
  health: "分析一下此人的身体与灾病：体质底子、容易往哪一类不舒服、保养与忌口、几场要紧的身体波折、时间节点。",
  career: "分析此人的事业职业方向，职业晋升路径和地位，最高事业发展高度，贵人特点特征等，形成激情澎湃的爽文故事。",
  wealth: "给出此生财富量级（百万、千万、亿万···）、房产流动资产海外资产、车子交通工具等等、主业副业财富占比、关键机遇和财富时间线。",
  spouse: "分析一下此人的配偶，包括长相身材、性格能力、习惯爱好、相识方式地点场景、相恋故事、时间节点。",
  child: "分析此人的子女缘：有无孩子、大概几个、气质性情、和父母亲疏、成长里几件要紧事，创造能力如何，有无才艺论文产品等等表达的特殊之处。",
};

const PALACE_VOICE = `按语义分段，段与段之间空一行。文字优美雅致。
除标点外不要出现星号、井号，也不要出现两条短横线。
不要写「此内容由ds生成」「由模型生成」这类落款。
不要写「抱歉我不能回答」「我不会算命」。`;

export function fateMessages(chart: Chart, question: string): OracleTurn[] {
  return [
    {
      role: "user",
      content: `下面这张盘只供你心里对照。
${lockedChart(chart)}
问题：${question}
${CARD_VOICE}`,
    },
  ];
}

export function palaceMessages(chart: Chart, palace: PalaceId): OracleTurn[] {
  const natal = palaceNatal(chart);
  const jargon = palace === "ming"
    ? "格局和喜用神可以写术语。人生故事写三四段。"
    : "不要出现专业的八字术语，只用大白话。";
  return [
    {
      role: "user",
      content: `${natal}

你是一个从业五十年的八字师傅，请根据这个八字（${palaceCite(chart)}）${PALACE_TASK[palace]}
${jargon}
${PALACE_VOICE}`,
    },
  ];
}

/**
 * 此生最重的课题：轻重和牵连都由 weighPalaces 按盘算好，模型只把它们说成人话。
 * 数字不交给模型，同一张盘每次进来看到的六边形都一样。
 */
export function themeMessages(chart: Chart, weights: PalaceWeights): OracleTurn[] {
  const scores = PALACE_ORDER.map(
    (key) => `${PALACE_NAME[key]} ${weights.scores[key]}（${weights.because[key].join("，")}）`,
  ).join("\n");
  const links = weights.links.length
    ? weights.links
        .map((link) => `${link.rule}：${PALACE_NAME[link.from]} ${link.kind === "同" ? "连着" : link.kind} ${PALACE_NAME[link.to]}`)
        .join("\n")
    : "这张盘里六宫各走各的，没有明显的牵连。";
  const top = PALACE_NAME[weights.top];
  return [
    {
      role: "user",
      content: `八字 ${palaceBazi(chart)}
性别 ${palaceGender(chart)}

下面是按这张盘算好的六宫轻重（0 到 100）和宫与宫之间的牵连。数值和结论已经定了，你不要改动，也不要自己另排轻重。
${scores}
最重的一宫：${top}
牵连：
${links}

你是一个从业五十年的八字师傅。请只做解读：用三到四句话告诉他，为什么「${top}」是他这一生最重的课题，它又和哪几宫牵在一起。
只写一段，不超过一百二十字。不要出现数字、百分比，不要出现专业的八字术语，只用大白话。
${PALACE_VOICE}`,
    },
  ];
}

export function plainReading(raw: string): string {
  let text = raw.replace(/\r/g, "");
  text = text.replace(/[*]{1,3}([^*\n]+)[*]{1,3}/g, "$1");
  text = text.replace(/^#{1,6}\s*/gm, "");
  text = text.replace(/[*#]+/g, "");
  text = text.replace(/^[ \t]*[-—_]{2,}[ \t]*$/gm, "");
  text = text.replace(/--+/g, "");
  text = text.replace(/此内容由\s*d[sS]\s*生成/gi, "");
  text = text.replace(/由(?:DeepSeek|deepseek|深度求索|模型|ds|DS)生成/gi, "");
  text = text.replace(/抱歉[，,]?我不能回答[。.]?/g, "");
  text = text.replace(/我不会算命[。.]?/g, "");
  text = text.replace(/(?:^|\n)\s*[—\-·.。\s]*以上[\s\S]{0,80}$/u, (block) => (
    /生成|DeepSeek|deepseek|模型|人工智能|深度求索/i.test(block) ? "" : block
  ));
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function pillarLine(pillar: PillarView): string {
  if (pillar.missing) return `${pillar.label}未知`;
  const hidden = pillar.hidden.map((item) => STEMS[item.stem]).join("");
  return `${pillar.label}${pillar.text}藏${hidden}`;
}

function dayunLine(chart: Chart): string {
  return palaceDayun(chart);
}

function palaceBazi(chart: Chart): string {
  return chart.pillars.map((pillar) => (pillar.missing ? "时柱未知" : pillar.text)).join(" ");
}

function palaceGender(chart: Chart): string {
  return chart.person.gender === "female" ? "女" : "男";
}

function palaceDayun(chart: Chart): string {
  const child = chart.dayun.childhood;
  const tong = `童限（${child.startYear}年${child.startMonth}月至${child.endYear}年${child.endMonth}月）`;
  const steps = chart.dayun.steps;
  if (!steps.length) return tong;
  const yun = steps
    .map((step, index) => {
      const end = steps[index + 1] ? steps[index + 1].startYear : step.startYear + 10;
      return `${step.text}（${step.startYear}年至${end}年）`;
    })
    .join("、");
  return `${tong}、${yun}`;
}

function palaceFlowYears(chart: Chart): string {
  return chart.flowYears.map((item) => `${item.year}${item.text}`).join(" ");
}

function palaceNatal(chart: Chart): string {
  return `八字 ${palaceBazi(chart)}
性别 ${palaceGender(chart)}
大运 ${palaceDayun(chart)}
流年 ${palaceFlowYears(chart)}`;
}

function palaceCite(chart: Chart): string {
  return `${palaceBazi(chart)}，${palaceGender(chart)}，${palaceDayun(chart)}`;
}
