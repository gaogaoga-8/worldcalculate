import { normalizeMbti } from "../../../src/mbti";

export type SpiritKind = {
  id: string;
  animal: string;
  label: string;
};

export const SPIRIT_OF: Record<string, SpiritKind> = {
  ENTJ: { id: "ENTJ", animal: "cat", label: "小猫" },
  INFJ: { id: "INFJ", animal: "deer", label: "小鹿" },
  INTJ: { id: "INTJ", animal: "owl", label: "猫头鹰" },
  INTP: { id: "INTP", animal: "fox", label: "狐狸" },
  ENTP: { id: "ENTP", animal: "monkey", label: "猴子" },
  INFP: { id: "INFP", animal: "rabbit", label: "兔子" },
  ENFJ: { id: "ENFJ", animal: "swan", label: "天鹅" },
  ENFP: { id: "ENFP", animal: "dolphin", label: "海豚" },
  ISTJ: { id: "ISTJ", animal: "turtle", label: "乌龟" },
  ISFJ: { id: "ISFJ", animal: "dog", label: "小狗" },
  ESTJ: { id: "ESTJ", animal: "lion", label: "狮子" },
  ESFJ: { id: "ESFJ", animal: "panda", label: "熊猫" },
  ISTP: { id: "ISTP", animal: "wolf", label: "狼" },
  ISFP: { id: "ISFP", animal: "butterfly", label: "蝴蝶" },
  ESTP: { id: "ESTP", animal: "cheetah", label: "猎豹" },
  ESFP: { id: "ESFP", animal: "peacock", label: "孔雀" },
};

export function spiritOf(mbti: string): SpiritKind {
  return SPIRIT_OF[normalizeMbti(mbti) ?? ""] ?? SPIRIT_OF.ENTJ;
}

type Blob = {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  yaw?: number;
  roll?: number;
};

function b(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  extra?: { yaw?: number; roll?: number },
): Blob {
  return { x, y, z, rx, ry, rz, yaw: extra?.yaw, roll: extra?.roll };
}

function arc(start: Blob, n: number, step: (t: number, i: number) => Blob): Blob[] {
  return Array.from({ length: n }, (_, i) => (i === 0 ? start : step(i / (n - 1), i)));
}

function recipes(animal: string): Blob[] {
  if (animal === "cat") {
    const tail = arc(b(-0.52, 0.28, 0, 0.12, 0.12, 0.12), 9, (t) => {
      const a = t * 2.35;
      return b(-0.5 - Math.sin(a) * 0.62, 0.26 + (1 - Math.cos(a)) * 0.48, Math.sin(t * 1.4) * 0.08, 0.11 - t * 0.04, 0.11 - t * 0.04, 0.11 - t * 0.04);
    });
    return [
      b(0.02, 0.2, 0, 0.5, 0.24, 0.24),
      b(0.34, 0.22, 0, 0.24, 0.2, 0.2),
      b(-0.34, 0.22, 0, 0.28, 0.24, 0.24),
      b(0.58, 0.4, 0, 0.12, 0.12, 0.12),
      b(0.82, 0.56, 0, 0.2, 0.18, 0.18),
      b(1.02, 0.48, 0, 0.11, 0.08, 0.1),
      b(0.74, 0.86, 0.12, 0.055, 0.2, 0.05, { roll: 0.42 }),
      b(0.74, 0.86, -0.12, 0.055, 0.2, 0.05, { roll: -0.42 }),
      b(0.28, -0.12, 0.14, 0.08, 0.24, 0.08),
      b(0.28, -0.12, -0.14, 0.08, 0.24, 0.08),
      b(-0.28, -0.1, 0.14, 0.09, 0.26, 0.09),
      b(-0.28, -0.1, -0.14, 0.09, 0.26, 0.09),
      ...tail,
    ];
  }
  if (animal === "deer") {
    const antler = (side: number) => [
      b(0.72, 1.18, side * 0.08, 0.05, 0.22, 0.05, { roll: side * 0.35 }),
      b(0.62, 1.38, side * 0.18, 0.045, 0.16, 0.045, { roll: side * 0.8 }),
      b(0.82, 1.4, side * 0.16, 0.04, 0.14, 0.04, { yaw: side * 0.4, roll: -side * 0.2 }),
    ];
    return [
      b(0, 0.42, 0, 0.52, 0.22, 0.2),
      b(0.42, 0.48, 0, 0.22, 0.18, 0.16),
      b(-0.4, 0.46, 0, 0.24, 0.2, 0.18),
      b(0.58, 0.72, 0, 0.1, 0.22, 0.1),
      b(0.7, 0.96, 0, 0.16, 0.12, 0.12),
      b(0.86, 0.92, 0, 0.12, 0.08, 0.08),
      ...antler(1),
      ...antler(-1),
      b(0.28, -0.08, 0.1, 0.05, 0.42, 0.05),
      b(0.28, -0.08, -0.1, 0.05, 0.42, 0.05),
      b(-0.28, -0.06, 0.1, 0.055, 0.44, 0.055),
      b(-0.28, -0.06, -0.1, 0.055, 0.44, 0.055),
      b(-0.58, 0.5, 0, 0.08, 0.08, 0.08),
      b(-0.78, 0.62, 0.04, 0.12, 0.06, 0.06, { yaw: 0.4 }),
      b(-0.92, 0.78, 0.08, 0.1, 0.05, 0.05, { yaw: 0.7 }),
    ];
  }
  if (animal === "owl") {
    return [
      b(0, 0.18, 0, 0.42, 0.38, 0.36),
      b(0.02, 0.58, 0, 0.36, 0.32, 0.34),
      b(0.22, 0.62, 0.16, 0.12, 0.12, 0.08),
      b(0.22, 0.62, -0.16, 0.12, 0.12, 0.08),
      b(-0.12, 0.94, 0.16, 0.08, 0.16, 0.06, { roll: 0.5 }),
      b(-0.12, 0.94, -0.16, 0.08, 0.16, 0.06, { roll: -0.5 }),
      b(0.28, 0.48, 0, 0.12, 0.08, 0.1),
      b(-0.02, -0.18, 0.12, 0.1, 0.14, 0.08),
      b(-0.02, -0.18, -0.12, 0.1, 0.14, 0.08),
      b(-0.38, 0.12, 0, 0.16, 0.1, 0.18),
    ];
  }
  if (animal === "fox") {
    const tail = arc(b(-0.5, 0.16, 0, 0.16, 0.16, 0.16), 8, (t) =>
      b(-0.52 - t * 0.7, 0.18 + Math.sin(t * 1.6) * 0.22, 0, 0.18 - t * 0.04, 0.16 - t * 0.03, 0.16 - t * 0.03),
    );
    return [
      b(0, 0.2, 0, 0.5, 0.24, 0.22),
      b(0.42, 0.28, 0, 0.22, 0.2, 0.2),
      b(0.68, 0.34, 0, 0.2, 0.16, 0.16),
      b(0.9, 0.28, 0, 0.16, 0.1, 0.1),
      b(0.58, 0.56, 0.12, 0.06, 0.16, 0.05, { roll: 0.55 }),
      b(0.58, 0.56, -0.12, 0.06, 0.16, 0.05, { roll: -0.55 }),
      b(0.22, -0.12, 0.12, 0.07, 0.22, 0.07),
      b(0.22, -0.12, -0.12, 0.07, 0.22, 0.07),
      b(-0.22, -0.1, 0.12, 0.07, 0.24, 0.07),
      b(-0.22, -0.1, -0.12, 0.07, 0.24, 0.07),
      ...tail,
    ];
  }
  if (animal === "monkey") {
    const tail = arc(b(-0.38, 0.08, 0, 0.09, 0.09, 0.09), 10, (t) => {
      const a = t * 3.4;
      return b(-0.4 - Math.sin(a) * 0.42, 0.1 + Math.sin(a * 0.7) * 0.38, Math.cos(a) * 0.22, 0.08, 0.08, 0.08);
    });
    return [
      b(0, 0.12, 0, 0.32, 0.3, 0.28),
      b(0.08, 0.52, 0, 0.22, 0.22, 0.22),
      b(0.22, 0.46, 0, 0.12, 0.1, 0.12),
      b(0.28, 0.28, 0.28, 0.2, 0.08, 0.08, { yaw: 0.7 }),
      b(0.28, 0.28, -0.28, 0.2, 0.08, 0.08, { yaw: -0.7 }),
      b(0.12, -0.22, 0.12, 0.08, 0.2, 0.08),
      b(0.12, -0.22, -0.12, 0.08, 0.2, 0.08),
      ...tail,
    ];
  }
  if (animal === "rabbit") {
    return [
      b(0, 0.12, 0, 0.36, 0.3, 0.28),
      b(0.28, 0.34, 0, 0.22, 0.2, 0.2),
      b(0.46, 0.28, 0, 0.12, 0.08, 0.1),
      b(0.22, 0.72, 0.08, 0.07, 0.32, 0.06, { roll: 0.18 }),
      b(0.22, 0.72, -0.08, 0.07, 0.32, 0.06, { roll: -0.18 }),
      b(0.16, -0.18, 0.12, 0.07, 0.16, 0.07),
      b(0.16, -0.18, -0.12, 0.07, 0.16, 0.07),
      b(-0.28, -0.14, 0.1, 0.08, 0.18, 0.08),
      b(-0.28, -0.14, -0.1, 0.08, 0.18, 0.08),
      b(-0.38, 0.08, 0, 0.12, 0.12, 0.12),
    ];
  }
  if (animal === "swan") {
    const neck = arc(b(0.38, 0.28, 0, 0.09, 0.09, 0.09), 7, (t) => {
      const a = t * Math.PI;
      return b(0.38 + Math.sin(a) * 0.42, 0.28 + t * 0.7, 0, 0.08, 0.08, 0.08);
    });
    return [
      b(0, 0.1, 0, 0.52, 0.22, 0.2),
      ...neck,
      b(0.78, 0.98, 0, 0.12, 0.1, 0.1),
      b(0.92, 0.92, 0, 0.1, 0.06, 0.06),
      b(-0.08, 0.22, 0.16, 0.36, 0.08, 0.18, { yaw: 0.35 }),
      b(-0.08, 0.22, -0.16, 0.36, 0.08, 0.18, { yaw: -0.35 }),
      b(-0.52, 0.06, 0, 0.16, 0.08, 0.08),
    ];
  }
  if (animal === "dolphin") {
    return [
      b(0, 0.08, 0, 0.7, 0.22, 0.24),
      b(0.62, 0.02, 0, 0.28, 0.14, 0.14),
      b(0.92, -0.02, 0, 0.18, 0.08, 0.08),
      b(0.08, 0.34, 0, 0.12, 0.22, 0.06),
      b(-0.62, 0.04, 0, 0.22, 0.1, 0.16),
      b(-0.82, 0.02, 0.16, 0.16, 0.05, 0.12, { yaw: 0.4 }),
      b(-0.82, 0.02, -0.16, 0.16, 0.05, 0.12, { yaw: -0.4 }),
      b(0.12, -0.12, 0.22, 0.16, 0.05, 0.1, { roll: 0.5 }),
      b(0.12, -0.12, -0.22, 0.16, 0.05, 0.1, { roll: -0.5 }),
    ];
  }
  if (animal === "turtle") {
    return [
      b(0, 0.18, 0, 0.48, 0.22, 0.4),
      b(0, 0.32, 0, 0.42, 0.16, 0.34),
      b(0.52, 0.12, 0, 0.16, 0.1, 0.12),
      b(0.66, 0.16, 0, 0.1, 0.08, 0.08),
      b(0.28, -0.04, 0.28, 0.12, 0.06, 0.12),
      b(0.28, -0.04, -0.28, 0.12, 0.06, 0.12),
      b(-0.24, -0.04, 0.28, 0.12, 0.06, 0.12),
      b(-0.24, -0.04, -0.28, 0.12, 0.06, 0.12),
      b(-0.5, 0.08, 0, 0.1, 0.06, 0.08),
    ];
  }
  if (animal === "dog") {
    return [
      b(0, 0.2, 0, 0.52, 0.26, 0.24),
      b(0.42, 0.28, 0, 0.22, 0.2, 0.2),
      b(0.66, 0.22, 0, 0.16, 0.12, 0.12),
      b(0.46, 0.2, 0.2, 0.08, 0.18, 0.06, { roll: 0.9 }),
      b(0.46, 0.2, -0.2, 0.08, 0.18, 0.06, { roll: -0.9 }),
      b(0.24, -0.12, 0.12, 0.08, 0.22, 0.08),
      b(0.24, -0.12, -0.12, 0.08, 0.22, 0.08),
      b(-0.24, -0.1, 0.12, 0.08, 0.24, 0.08),
      b(-0.24, -0.1, -0.12, 0.08, 0.24, 0.08),
      ...arc(b(-0.5, 0.22, 0, 0.1, 0.1, 0.1), 6, (t) => b(-0.5 - t * 0.42, 0.22 + Math.sin(t * 2.2) * 0.16, 0, 0.09, 0.09, 0.09)),
    ];
  }
  if (animal === "lion") {
    return [
      b(-0.08, 0.22, 0, 0.55, 0.28, 0.28),
      b(0.52, 0.4, 0, 0.36, 0.36, 0.36),
      b(0.62, 0.4, 0, 0.22, 0.2, 0.2),
      b(0.84, 0.34, 0, 0.12, 0.1, 0.1),
      b(0.24, -0.1, 0.14, 0.09, 0.24, 0.09),
      b(0.24, -0.1, -0.14, 0.09, 0.24, 0.09),
      b(-0.28, -0.08, 0.14, 0.09, 0.26, 0.09),
      b(-0.28, -0.08, -0.14, 0.09, 0.26, 0.09),
      ...arc(b(-0.55, 0.2, 0, 0.08, 0.08, 0.08), 7, (t) => b(-0.55 - t * 0.55, 0.2 + t * 0.08, 0, 0.07, 0.07, 0.07)),
      b(-1.12, 0.32, 0, 0.1, 0.1, 0.1),
    ];
  }
  if (animal === "panda") {
    return [
      b(0, 0.16, 0, 0.42, 0.34, 0.32),
      b(0.12, 0.52, 0, 0.28, 0.26, 0.26),
      b(0.08, 0.74, 0.18, 0.12, 0.12, 0.1),
      b(0.08, 0.74, -0.18, 0.12, 0.12, 0.1),
      b(0.32, 0.48, 0, 0.1, 0.08, 0.1),
      b(0.18, -0.16, 0.16, 0.12, 0.14, 0.12),
      b(0.18, -0.16, -0.16, 0.12, 0.14, 0.12),
      b(-0.22, -0.14, 0.16, 0.12, 0.16, 0.12),
      b(-0.22, -0.14, -0.16, 0.12, 0.16, 0.12),
    ];
  }
  if (animal === "wolf") {
    const tail = arc(b(-0.5, 0.24, 0, 0.12, 0.12, 0.12), 7, (t) =>
      b(-0.52 - t * 0.55, 0.26 + t * 0.12, 0, 0.13 - t * 0.03, 0.12, 0.12),
    );
    return [
      b(0, 0.24, 0, 0.55, 0.24, 0.22),
      b(0.42, 0.32, 0, 0.22, 0.18, 0.18),
      b(0.7, 0.3, 0, 0.2, 0.14, 0.14),
      b(0.92, 0.24, 0, 0.14, 0.08, 0.08),
      b(0.58, 0.54, 0.1, 0.05, 0.14, 0.05, { roll: 0.4 }),
      b(0.58, 0.54, -0.1, 0.05, 0.14, 0.05, { roll: -0.4 }),
      b(0.24, -0.1, 0.12, 0.07, 0.26, 0.07),
      b(0.24, -0.1, -0.12, 0.07, 0.26, 0.07),
      b(-0.24, -0.08, 0.12, 0.07, 0.28, 0.07),
      b(-0.24, -0.08, -0.12, 0.07, 0.28, 0.07),
      ...tail,
    ];
  }
  if (animal === "butterfly") {
    return [
      b(0, 0.08, 0, 0.28, 0.08, 0.08),
      b(0.28, 0.1, 0, 0.12, 0.06, 0.06),
      b(-0.22, 0.16, 0, 0.1, 0.08, 0.08),
      b(0.08, 0.28, 0.42, 0.32, 0.28, 0.08, { yaw: 0.55 }),
      b(0.08, 0.28, -0.42, 0.32, 0.28, 0.08, { yaw: -0.55 }),
      b(-0.18, -0.06, 0.36, 0.22, 0.18, 0.07, { yaw: 0.7 }),
      b(-0.18, -0.06, -0.36, 0.22, 0.18, 0.07, { yaw: -0.7 }),
    ];
  }
  if (animal === "cheetah") {
    return [
      b(0, 0.22, 0, 0.68, 0.2, 0.2),
      b(0.55, 0.28, 0, 0.22, 0.16, 0.16),
      b(0.78, 0.26, 0, 0.16, 0.12, 0.12),
      b(0.96, 0.2, 0, 0.12, 0.08, 0.08),
      b(0.7, 0.44, 0.08, 0.04, 0.12, 0.04, { roll: 0.35 }),
      b(0.7, 0.44, -0.08, 0.04, 0.12, 0.04, { roll: -0.35 }),
      b(0.32, -0.08, 0.1, 0.06, 0.22, 0.06),
      b(0.32, -0.08, -0.1, 0.06, 0.22, 0.06),
      b(-0.32, -0.06, 0.1, 0.06, 0.24, 0.06),
      b(-0.32, -0.06, -0.1, 0.06, 0.24, 0.06),
      ...arc(b(-0.62, 0.22, 0, 0.08, 0.08, 0.08), 8, (t) => b(-0.62 - t * 0.7, 0.22 - Math.sin(t * 1.4) * 0.08, 0, 0.07, 0.07, 0.07)),
    ];
  }
  const fan = Array.from({ length: 11 }, (_, i) => {
    const t = (i / 10) * Math.PI - Math.PI / 2;
    return b(-0.18 + Math.cos(t) * 0.12, 0.35 + Math.sin(Math.abs(t)) * 0.55, Math.sin(t) * 0.72, 0.08, 0.42, 0.1, { yaw: t * 0.35 });
  });
  return [
    b(0.28, 0.16, 0, 0.32, 0.2, 0.18),
    b(0.52, 0.28, 0, 0.16, 0.14, 0.14),
    b(0.7, 0.24, 0, 0.1, 0.08, 0.08),
    b(0.22, -0.08, 0.1, 0.06, 0.16, 0.06),
    b(0.22, -0.08, -0.1, 0.06, 0.16, 0.06),
    ...fan,
  ];
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rotate(x: number, y: number, z: number, yaw = 0, roll = 0) {
  if (roll) {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const rx = x * c - y * s;
    const ry = x * s + y * c;
    x = rx;
    y = ry;
  }
  if (yaw) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const rx = x * c - z * s;
    const rz = x * s + z * c;
    x = rx;
    z = rz;
  }
  return [x, y, z] as const;
}

function unitBall(rand: () => number) {
  const u = rand();
  const v = rand();
  const w = rand();
  const r = Math.cbrt(u);
  const theta = v * Math.PI * 2;
  const z = w * 2 - 1;
  const ring = Math.sqrt(Math.max(0, 1 - z * z));
  return [ring * Math.cos(theta) * r, ring * Math.sin(theta) * r, z * r] as const;
}

export function sampleSpirit(mbti: string, count: number, seed = 41397) {
  const kind = spiritOf(mbti);
  const blobs = recipes(kind.animal);
  const weights = blobs.map((blob) => blob.rx * blob.ry * blob.rz);
  const total = weights.reduce((sum, w) => sum + w, 0);
  const rand = mulberry(seed + kind.id.charCodeAt(0) * 97);
  const positions = new Float32Array(count * 3);
  const density = new Float32Array(count);
  const picks = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    let choose = rand() * total;
    let blob = blobs[0];
    for (let k = 0; k < blobs.length; k++) {
      choose -= weights[k];
      if (choose <= 0) {
        blob = blobs[k];
        break;
      }
    }
    let [lx, ly, lz] = unitBall(rand);
    if (rand() < 0.84) {
      const len = Math.hypot(lx, ly, lz) || 1;
      const skin = 0.78 + rand() * 0.22;
      lx = (lx / len) * skin;
      ly = (ly / len) * skin;
      lz = (lz / len) * skin;
    }
    const [sx, sy, sz] = rotate(lx * blob.rx, ly * blob.ry, lz * blob.rz, blob.yaw, blob.roll);
    const x = sx + blob.x;
    const y = sy + blob.y;
    const z = sz + blob.z;
    picks[i * 3] = x;
    picks[i * 3 + 1] = y;
    picks[i * 3 + 2] = z;
    density[i] = Math.hypot(lx, ly, lz);
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = picks[i * 3];
    const y = picks[i * 3 + 1];
    const z = picks[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 0.001);
  const scale = 1.7 / span;
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (picks[i * 3] - cx) * scale;
    positions[i * 3 + 1] = (picks[i * 3 + 1] - cy) * scale;
    positions[i * 3 + 2] = (picks[i * 3 + 2] - cz) * scale;
  }
  return { kind, positions, density };
}
