export type LantaiNatal = {
  id: string;
  name: string;
  gender: "male" | "female";
  year: number;
  month: number;
  day: number;
  hour: number | null;
  minute: number;
  hourUnknown: boolean;
  place: { name: string; longitude: number; latitude: number; timezone: number };
  mbti: string | null;
};

export type LantaiSession = {
  user: { id: string; loginName: string } | null;
  natals: LantaiNatal[];
};

const PROMPT_REV = "lantai-palace-v1";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/lantai${path}`, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "这一步没有走通。");
  return data;
}

export function readSession() {
  return request<LantaiSession>("/session");
}

export function login(intent: "open" | "return", name: string, secret: string) {
  return request<LantaiSession>("/login", {
    method: "POST",
    body: JSON.stringify({ intent, name, secret }),
  });
}

export function saveNatal(record: {
  name: string;
  gender: "male" | "female";
  year: number;
  month: number;
  day: number;
  hour: number | null;
  minute: number;
  hourUnknown: boolean;
  place: LantaiNatal["place"];
  mbti: string;
}) {
  return request<{ natal: LantaiNatal }>("/natals", {
    method: "POST",
    body: JSON.stringify(record),
  });
}

export function loadReadings(natalId: string) {
  return request<{ readings: Record<string, string> }>(`/readings?natalId=${encodeURIComponent(natalId)}`);
}

export function saveReading(natalId: string, palace: string, body: string) {
  return request<{ ok: true }>("/readings", {
    method: "POST",
    body: JSON.stringify({ natalId, palace, body, model: "deepseek-flash", promptRev: PROMPT_REV }),
  });
}

export function loadMessages(natalId: string, palace: string) {
  return request<{ messages: Array<{ role: "user" | "guide"; text: string }> }>(
    `/messages?natalId=${encodeURIComponent(natalId)}&palace=${encodeURIComponent(palace)}`,
  );
}

export function saveMessage(natalId: string, palace: string, role: "user" | "guide", body: string) {
  return request<{ ok: true }>("/messages", {
    method: "POST",
    body: JSON.stringify({ natalId, palace, role, body }),
  });
}

export function saveMbti(natalId: string, mbti: string) {
  return request<{ ok: true }>("/natals/mbti", {
    method: "POST",
    body: JSON.stringify({ natalId, mbti }),
  });
}

export async function ensureAccount(name: string, secret: string) {
  try {
    return await login("return", name, secret);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.includes("对不上")) throw error;
    try {
      return await login("open", name, secret);
    } catch (next) {
      const taken = next instanceof Error ? next.message : "";
      if (taken.includes("已经留下")) throw new Error("对不上这颗星。");
      throw next;
    }
  }
}
