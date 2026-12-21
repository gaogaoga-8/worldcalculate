import "./birth.css";
import { bindGate, clearBooting } from "./gate";
import { readBirth, writeBirth, natalFromApi, type BirthRecord } from "./birth-store";
import { ensureAccount, login, readSession, saveMbti, saveNatal, type LantaiNatal } from "./lantai-api";
import { normalizeMbti } from "../../../src/mbti";
import provinces from "../../../src/data/china-cities.json";

const gate = bindGate(document.querySelector("#gate"));
gate.set(0.22);

type City = { code: string; name: string; longitude: number; latitude: number };
type Province = { code: string; name: string; cities: City[] };

const PROVINCES = provinces as Province[];
const MBTI = [
  "INTJ", "INTP", "ENTJ", "ENTP",
  "INFJ", "INFP", "ENFJ", "ENFP",
  "ISTJ", "ISFJ", "ESTJ", "ESFJ",
  "ISTP", "ISFP", "ESTP", "ESFP",
] as const;

const form = document.querySelector<HTMLFormElement>("#birth-form")!;
const yearEl = document.querySelector<HTMLSelectElement>("#year")!;
const monthEl = document.querySelector<HTMLSelectElement>("#month")!;
const dayEl = document.querySelector<HTMLSelectElement>("#day")!;
const hourEl = document.querySelector<HTMLSelectElement>("#hour")!;
const minuteEl = document.querySelector<HTMLSelectElement>("#minute")!;
const unknownEl = document.querySelector<HTMLInputElement>("#unknown")!;
const countryEl = document.querySelector<HTMLSelectElement>("#country")!;
const provinceEl = document.querySelector<HTMLSelectElement>("#province")!;
const cityEl = document.querySelector<HTMLSelectElement>("#city")!;
const mbtiEl = document.querySelector<HTMLSelectElement>("#mbti")!;
const loginNameEl = document.querySelector<HTMLInputElement>("#login-name")!;
const loginSecretEl = document.querySelector<HTMLInputElement>("#login-secret")!;
const sessionEl = document.querySelector<HTMLElement>("#birth-session")!;
const savedEl = document.querySelector<HTMLElement>("#saved-natals")!;
const returnEl = document.querySelector<HTMLButtonElement>("#birth-return")!;
const errorEl = document.querySelector<HTMLElement>("#birth-error")!;

function fill(select: HTMLSelectElement, items: { value: string; label: string }[], blank: string) {
  select.replaceChildren();
  const first = document.createElement("option");
  first.value = "";
  first.textContent = blank;
  select.append(first);
  for (const item of items) {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    select.append(option);
  }
}

function daysInMonth(year: string, month: string) {
  if (!year || !month) return 31;
  return new Date(Number(year), Number(month), 0).getDate();
}

function fillDays() {
  const keep = dayEl.value;
  const days = daysInMonth(yearEl.value, monthEl.value);
  fill(
    dayEl,
    Array.from({ length: days }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 日` })),
    "日",
  );
  if (Number(keep) <= days) dayEl.value = keep;
}

const nowYear = new Date().getFullYear();
fill(
  yearEl,
  Array.from({ length: nowYear - 1900 }, (_, i) => {
    const year = nowYear - i;
    return { value: String(year), label: `${year} 年` };
  }),
  "年",
);
fill(
  monthEl,
  Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 月` })),
  "月",
);
fillDays();
fill(
  hourEl,
  Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: `${String(i).padStart(2, "0")} 时` })),
  "时",
);
fill(
  minuteEl,
  Array.from({ length: 60 }, (_, i) => ({ value: String(i), label: `${String(i).padStart(2, "0")} 分` })),
  "分",
);
fill(
  provinceEl,
  PROVINCES.map((item) => ({ value: item.code, label: item.name })),
  "省",
);
fill(cityEl, [], "市");
/** Production leaves the 本命灵 out until the animals are redesigned. Local dev still shows them. */
const skipSpirit = import.meta.env.VITE_SKIP_SPIRIT === "1";
const spirit = skipSpirit
  ? null
  : (await import("./spirit-nebula")).bindSpirit(document.querySelector("#spirit")!);
const spiritNames = skipSpirit ? null : (await import("./spirit")).SPIRIT_OF;
if (skipSpirit) {
  const submit = form.querySelector("button[type=submit]");
  if (submit) submit.textContent = "进入七政";
}
fill(
  mbtiEl,
  MBTI.map((item) => ({
    value: item,
    label: spiritNames ? `${item} · ${spiritNames[item].label}` : item,
  })),
  "请选择",
);

yearEl.addEventListener("change", fillDays);
monthEl.addEventListener("change", fillDays);

unknownEl.addEventListener("change", () => {
  hourEl.disabled = unknownEl.checked;
  minuteEl.disabled = unknownEl.checked;
  if (unknownEl.checked) {
    hourEl.value = "";
    minuteEl.value = "";
  }
});

countryEl.addEventListener("change", () => {
  const on = countryEl.value === "CN";
  provinceEl.disabled = !on;
  cityEl.disabled = true;
  provinceEl.value = "";
  fill(cityEl, [], "市");
});

provinceEl.addEventListener("change", () => {
  const province = PROVINCES.find((item) => item.code === provinceEl.value);
  cityEl.disabled = !province;
  fill(
    cityEl,
    (province?.cities ?? []).map((item) => ({ value: item.code, label: item.name })),
    "市",
  );
});

function show(message: string) {
  errorEl.hidden = false;
  errorEl.textContent = message;
}

function clearError() {
  errorEl.hidden = true;
  errorEl.textContent = "";
}

function findCity(placeName: string) {
  const name = placeName.trim();
  for (const province of PROVINCES) {
    const city = province.cities.find((item) => name === item.name || name.endsWith(item.name));
    if (city) return { province, city };
  }
  return null;
}

function applyBirth(record: BirthRecord) {
  const nameEl = form.elements.namedItem("name") as HTMLInputElement;
  nameEl.value = record.name;
  const gender = form.querySelector<HTMLInputElement>(`input[name=gender][value=${record.gender}]`);
  if (gender) gender.checked = true;
  yearEl.value = String(record.year);
  monthEl.value = String(record.month);
  fillDays();
  dayEl.value = String(record.day);
  unknownEl.checked = record.hourUnknown;
  hourEl.disabled = record.hourUnknown;
  minuteEl.disabled = record.hourUnknown;
  hourEl.value = record.hourUnknown || record.hour == null ? "" : String(record.hour);
  minuteEl.value = record.hourUnknown ? "" : String(record.minute);
  countryEl.value = "CN";
  provinceEl.disabled = false;
  const located = findCity(record.place.name);
  if (located) {
    provinceEl.disabled = false;
    provinceEl.value = located.province.code;
    fill(
      cityEl,
      located.province.cities.map((item) => ({ value: item.code, label: item.name })),
      "市",
    );
    cityEl.disabled = false;
    cityEl.value = located.city.code;
  }
  mbtiEl.value = record.mbti || "";
}

function sameNatal(natal: LantaiNatal, record: BirthRecord) {
  return (
    natal.name === record.name &&
    natal.gender === record.gender &&
    natal.year === record.year &&
    natal.month === record.month &&
    natal.day === record.day &&
    natal.hourUnknown === record.hourUnknown &&
    (natal.hourUnknown || natal.hour === record.hour) &&
    natal.place.name === record.place.name
  );
}

let pending: BirthRecord | null = null;

function enterNatal(natal: LantaiNatal) {
  pending = natalFromApi(natal);
  if (!spirit || !pending.mbti) {
    writeBirth(pending);
    location.href = "./xingxi.html";
    return;
  }
  spirit.show(pending.mbti);
}

function showSession(loginName: string, natals: LantaiNatal[]) {
  sessionEl.hidden = false;
  sessionEl.textContent = `记下了：${loginName}`;
  if (!loginNameEl.value) loginNameEl.value = loginName;
  savedEl.hidden = !natals.length;
  savedEl.replaceChildren();
  for (const natal of natals) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${natal.name} · ${natal.year}年${natal.month}月${natal.day}日`;
    button.addEventListener("click", () => enterNatal(natal));
    savedEl.append(button);
  }
}

function readForm(): BirthRecord | null {
  const name = (form.elements.namedItem("name") as HTMLInputElement).value.trim();
  const gender = (form.querySelector("input[name=gender]:checked") as HTMLInputElement | null)?.value;
  const city = PROVINCES.find((item) => item.code === provinceEl.value)?.cities.find((item) => item.code === cityEl.value);
  if (!name) {
    show("请写下昵称。");
    return null;
  }
  if (gender !== "female" && gender !== "male") {
    show("请选择性别。");
    return null;
  }
  if (!yearEl.value || !monthEl.value || !dayEl.value) {
    show("请选完整的出生日期。");
    return null;
  }
  if (!unknownEl.checked && hourEl.value === "") {
    show("请选择出生小时，或勾选时间不详。");
    return null;
  }
  if (countryEl.value !== "CN" || !city) {
    show("请选择出生的国家、省、市。");
    return null;
  }
  const mbti = normalizeMbti(mbtiEl.value);
  if (!mbti) {
    show("请选择 MBTI。");
    return null;
  }
  const loginName = loginNameEl.value.trim();
  const secret = loginSecretEl.value;
  if (!loginName) {
    show("请写下用户名。");
    return null;
  }
  if (secret.length < 4) {
    show("暗号再写长一点。");
    return null;
  }
  return {
    name,
    gender,
    year: Number(yearEl.value),
    month: Number(monthEl.value),
    day: Number(dayEl.value),
    hour: unknownEl.checked ? null : Number(hourEl.value),
    minute: unknownEl.checked ? 0 : minuteEl.value === "" ? 0 : Number(minuteEl.value),
    hourUnknown: unknownEl.checked,
    place: {
      name: city.name,
      longitude: city.longitude,
      latitude: city.latitude,
      timezone: 8,
    },
    mbti,
  };
}

const saved = readBirth();
if (saved) applyBirth(saved);

void (async () => {
  gate.set(0.45);
  const fonts = document.fonts?.ready ?? Promise.resolve();
  const sessionWait = readSession()
    .then((session) => {
      if (session.user) showSession(session.user.loginName, session.natals);
    })
    .catch(() => {});
  await Promise.all([
    fonts,
    Promise.race([sessionWait, new Promise<void>((resolve) => window.setTimeout(resolve, 1200))]),
  ]);
  gate.set(1);
  clearBooting();
  await gate.done();
})();

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void enterChart();
});

returnEl.addEventListener("click", () => {
  void comeBack();
});

async function enterChart() {
  clearError();
  const record = readForm();
  if (!record) return;
  pending = record;
  if (!spirit) {
    void commitPending();
    return;
  }
  spirit.show(record.mbti);
}

async function commitPending() {
  const record = pending;
  if (!record) return;
  if (record.natalId) {
    writeBirth(record);
    location.href = "./xingxi.html";
    return;
  }
  const loginName = loginNameEl.value.trim();
  const secret = loginSecretEl.value;
  try {
    const session = await ensureAccount(loginName, secret);
    const natals = session.natals ?? [];
    showSession(session.user?.loginName || loginName, natals);
    const match = natals.find((natal) => sameNatal(natal, record));
    if (match) {
      writeBirth(natalFromApi({ ...match, mbti: record.mbti }));
      if (match.mbti !== record.mbti) await saveMbti(match.id, record.mbti);
    } else {
      const { natal } = await saveNatal(record);
      writeBirth(natalFromApi(natal));
    }
    location.href = "./xingxi.html";
  } catch (error) {
    spirit?.hide();
    show(error instanceof Error ? error.message : "这一步没有走通。");
  }
}

spirit?.onConfirm(() => {
  void commitPending();
});

async function comeBack() {
  clearError();
  const loginName = loginNameEl.value.trim();
  const secret = loginSecretEl.value;
  try {
    const session =
      loginName && secret ? await login("return", loginName, secret) : await readSession();
    if (!session.user) {
      show("请写下用户名和暗号。");
      return;
    }
    showSession(session.user.loginName, session.natals);
    if (!session.natals.length) {
      show("这份星还没有生辰。请先写下生辰。");
      return;
    }
    enterNatal(session.natals[0]);
  } catch (error) {
    show(error instanceof Error ? error.message : "这一步没有走通。");
  }
}
