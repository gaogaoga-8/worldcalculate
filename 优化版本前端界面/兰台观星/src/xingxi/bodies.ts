export const SCENE_COUNT = 8;

export type InnerKind = "benming" | "ming" | "spouse" | "child" | "health" | "career" | "wealth";

export interface BodyDef {
  id: string;
  name: string;
  palace: string;
  kind: InnerKind;
  /** Compressed orbital radius; 0 = sits at the origin (日). */
  orbit: number;
  /** Starting angle on the rail, so the overview is not a pile-up. */
  theta: number;
  radius: number;
  count: number;
  rings?: { inner: number; outer: number; count: number };
  map: string;
  /** Far / mid / near plates for the inner 2D scene. */
  layers?: { far?: string; mid: string; near?: string };
  spin: number;
  camDistance: number;
  camAzimuth: number;
  camElevation: number;
}

/** First camera stop: the whole 七政 in one frame. */
export const OVERVIEW = {
  camDistance: 42,
  camAzimuth: 0.38,
  camElevation: 0.78,
};

/**
 * 日 at the centre; 月 occupies the old Earth rail; 五星 on Kepler-compressed rings.
 */
export const BODIES: BodyDef[] = [
  {
    id: "sun",
    name: "日",
    palace: "本命",
    kind: "benming",
    orbit: 0,
    theta: 0,
    radius: 1.9,
    count: 22000,
    map: "./xingxi/maps/sun.jpg",
    layers: { mid: "./xingxi/太阳.jpg" },
    spin: 0.05,
    camDistance: 11.2,
    camAzimuth: 0.35,
    camElevation: 0.18,
  },
  {
    id: "moon",
    name: "月",
    palace: "夫妻",
    kind: "spouse",
    orbit: 7.6,
    theta: 2.15,
    radius: 0.72,
    count: 9000,
    map: "./xingxi/maps/moon.jpg",
    layers: { mid: "./xingxi/月亮.jpg" },
    spin: 0.03,
    camDistance: 3.4,
    camAzimuth: 0.48,
    camElevation: 0.14,
  },
  {
    id: "mercury",
    name: "辰星",
    palace: "命宫",
    kind: "ming",
    orbit: 4.2,
    theta: 0.55,
    radius: 0.34,
    count: 4600,
    map: "./xingxi/maps/mercury.jpg",
    layers: { mid: "./xingxi/辰星.jpg" },
    spin: 0.06,
    camDistance: 1.7,
    camAzimuth: 0.4,
    camElevation: 0.16,
  },
  {
    id: "venus",
    name: "太白",
    palace: "子女",
    kind: "child",
    orbit: 5.8,
    theta: 1.35,
    radius: 0.5,
    count: 6200,
    map: "./xingxi/maps/venus.jpg",
    layers: { mid: "./xingxi/太白.jpg" },
    spin: -0.02,
    camDistance: 2.3,
    camAzimuth: 0.46,
    camElevation: 0.12,
  },
  {
    id: "mars",
    name: "荧惑",
    palace: "疾厄",
    kind: "health",
    orbit: 9.6,
    theta: 3.05,
    radius: 0.44,
    count: 5600,
    map: "./xingxi/maps/mars.jpg",
    layers: { mid: "./xingxi/荧惑.jpg" },
    spin: 0.48,
    camDistance: 2.05,
    camAzimuth: 0.44,
    camElevation: 0.14,
  },
  {
    id: "jupiter",
    name: "岁星",
    palace: "官禄",
    kind: "career",
    orbit: 13.8,
    theta: 4.1,
    radius: 1.5,
    count: 18000,
    map: "./xingxi/maps/jupiter.jpg",
    layers: { mid: "./xingxi/岁星.jpg" },
    spin: 0.55,
    camDistance: 6.4,
    camAzimuth: 0.38,
    camElevation: 0.12,
  },
  {
    id: "saturn",
    name: "填星",
    palace: "财帛",
    kind: "wealth",
    orbit: 18.2,
    theta: 5.2,
    radius: 1.3,
    count: 12000,
    rings: { inner: 1.75, outer: 3.0, count: 9000 },
    map: "./xingxi/maps/saturn.jpg",
    layers: { mid: "./xingxi/填星.jpg" },
    spin: 0.5,
    camDistance: 7.2,
    camAzimuth: 0.55,
    camElevation: 0.32,
  },
];
