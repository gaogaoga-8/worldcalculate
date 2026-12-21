export const BIRTH_KEY = "lantai-birth";
export const NATAL_KEY = "lantai-natal-id";

export type BirthRecord = {
  natalId?: string | null;
  name: string;
  gender: "male" | "female";
  year: number;
  month: number;
  day: number;
  hour: number | null;
  minute: number;
  hourUnknown: boolean;
  place: {
    name: string;
    longitude: number;
    latitude: number;
    timezone: number;
  };
  mbti: string;
};

export function readBirth(): BirthRecord | null {
  try {
    const raw = sessionStorage.getItem(BIRTH_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<BirthRecord>;
    if (!data.name || (data.gender !== "male" && data.gender !== "female")) return null;
    if (!data.year || !data.month || !data.day || !data.place?.name) return null;
    return {
      natalId: data.natalId || sessionStorage.getItem(NATAL_KEY),
      name: data.name,
      gender: data.gender,
      year: data.year,
      month: data.month,
      day: data.day,
      hour: data.hour ?? null,
      minute: data.minute ?? 0,
      hourUnknown: Boolean(data.hourUnknown),
      place: {
        name: data.place.name,
        longitude: data.place.longitude,
        latitude: data.place.latitude,
        timezone: data.place.timezone ?? 8,
      },
      mbti: data.mbti || "",
    };
  } catch {
    return null;
  }
}

export function writeBirth(record: BirthRecord) {
  sessionStorage.setItem(BIRTH_KEY, JSON.stringify(record));
  if (record.natalId) sessionStorage.setItem(NATAL_KEY, record.natalId);
  else sessionStorage.removeItem(NATAL_KEY);
}

export function natalFromApi(row: {
  id: string;
  name: string;
  gender: "male" | "female";
  year: number;
  month: number;
  day: number;
  hour: number | null;
  minute: number;
  hourUnknown: boolean;
  place: BirthRecord["place"];
  mbti: string | null;
}): BirthRecord {
  return {
    natalId: row.id,
    name: row.name,
    gender: row.gender,
    year: row.year,
    month: row.month,
    day: row.day,
    hour: row.hourUnknown ? null : row.hour,
    minute: row.minute,
    hourUnknown: row.hourUnknown,
    place: row.place,
    mbti: row.mbti || "",
  };
}
