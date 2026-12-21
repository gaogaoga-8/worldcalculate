import * as THREE from "three";

/** The moon gate: a ring standing in the terrace, a third of it below the paving. */
export const GATE = { y: 5.8, inner: 10, outer: 12.4, depth: 3 };
export const WATER_Y = -0.75;
/** Paving and pool together. Cloud is kept below the paving inside this rectangle. */
export const FOOTPRINT = { x0: -90, x1: 52, z0: -5, z1: 72 };

/** Seven named stars laid out as the Dipper inside the gate, in gate-plane coordinates. */
export const NAMED_STARS = [
  { id: "ming", name: "命宫", x: 2.5, y: 11.6 },
  { id: "health", name: "疾厄", x: 1.3, y: 13.7 },
  { id: "career", name: "官禄", x: -1.9, y: 13.3 },
  { id: "self", name: "本命", x: -2.2, y: 11.1 },
  { id: "wealth", name: "财帛", x: -4.3, y: 10.2 },
  { id: "spouse", name: "夫妻", x: -6.1, y: 9.1 },
  { id: "child", name: "子女", x: -7.6, y: 7.5 },
] as const;
export const STAR_LINKS: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]];

const MANSIONS = "角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸";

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

export function noiseVolume(): THREE.Data3DTexture {
  const size = 64;
  const data = new Uint8Array(size * size * size);
  const rand = mulberry(20261126);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rand() * 256);
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RedFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

export function fullscreenTriangle(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return geometry;
}

export function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  geometry.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return geometry;
}

/** The wall the gate is set into: a slab with the ring's disc bitten out of its edge. */
export function wallGeometry(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const r = (GATE.inner + GATE.outer) / 2;
  const reach = Math.sqrt(r * r - x1 * x1);
  const angle = Math.atan2(reach, x1);
  const shape = new THREE.Shape();
  shape.moveTo(x0, y0);
  shape.lineTo(x1, y0);
  shape.lineTo(x1, GATE.y - reach);
  shape.absarc(0, GATE.y, r, -angle, angle, true);
  shape.lineTo(x1, y1);
  shape.lineTo(x0, y1);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 96 });
  geometry.translate(0, 0, z0);
  return geometry;
}

/** A soft dark streak, strongest at the foot: the long shadow of something standing in a low sun. */
export function shadowTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  const along = g.createLinearGradient(0, h, 0, 0);
  along.addColorStop(0, "rgba(0,0,0,1)");
  along.addColorStop(0.5, "rgba(0,0,0,0.7)");
  along.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = along;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "destination-in";
  const across = g.createLinearGradient(0, 0, w, 0);
  across.addColorStop(0, "rgba(0,0,0,0)");
  across.addColorStop(0.32, "rgba(0,0,0,1)");
  across.addColorStop(0.68, "rgba(0,0,0,1)");
  across.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = across;
  g.fillRect(0, 0, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/** Four flat surfaces rather than one lathe, so the edges of the ring stay crisp. */
export function gateGeometries(): THREE.BufferGeometry[] {
  const { y, inner, outer, depth } = GATE;
  const half = depth / 2;
  const front = new THREE.RingGeometry(inner, outer, 192, 1);
  front.translate(0, y, half);
  const back = new THREE.RingGeometry(inner, outer, 192, 1);
  back.translate(0, y, -half);
  const bore = new THREE.CylinderGeometry(inner, inner, depth, 192, 1, true);
  bore.rotateX(Math.PI / 2);
  bore.translate(0, y, 0);
  const rim = new THREE.CylinderGeometry(outer, outer, depth, 192, 1, true);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, y, 0);
  return [front, back, bore, rim];
}

export function pillarGeometries(height: number): { shaft: THREE.BufferGeometry; base: THREE.BufferGeometry } {
  const shaft = new THREE.CylinderGeometry(1.75, 1.9, height - 5.2, 72, 1, true);
  shaft.translate(0, 5.2 + (height - 5.2) / 2, 0);
  // Stacked mouldings, widest at the paving.
  const profile: [number, number][] = [
    [3.25, 0.0], [3.25, 0.55], [3.05, 0.7], [2.9, 0.75], [2.95, 1.3], [2.7, 1.5], [2.5, 1.55],
    [2.62, 2.15], [2.45, 2.4], [2.25, 2.45], [2.42, 3.2], [2.3, 3.5], [2.1, 3.6], [2.3, 4.3],
    [2.15, 4.75], [1.98, 4.9], [2.08, 5.25], [1.9, 5.5],
  ];
  const base = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 72);
  return { shaft, base };
}

/** A tapering tube along a spline: trunk and boughs of the pine. */
function limb(points: THREE.Vector3[], r0: number, r1: number, segments: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segments, false);
  const radial = 8;
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const centre = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, centre);
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      position.push(centre.x + n.x * r, centre.y + n.y * r, centre.z + n.z * r);
      normal.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = a + radial;
      const d = b + radial;
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

interface Pad {
  centre: [number, number, number];
  radius: [number, number, number];
  count: number;
}

/**
 * A Huangshan-style pine: a leaning trunk, long level boughs, needles in flat-bottomed pads.
 * Coordinates are local to the foot of the trunk.
 */
export function pineParts(): { limbs: THREE.BufferGeometry[]; tufts: THREE.InstancedBufferGeometry } {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const limbs = [
    limb([v(0, -1.2, 0), v(-0.35, 0.9, 0.1), v(0.35, 2.5, -0.1), v(-0.25, 4.2, 0), v(0.55, 5.8, -0.1), v(1.5, 6.9, 0)], 0.42, 0.09, 40),
    limb([v(0.2, 2.2, 0), v(1.6, 2.7, 0.2), v(3.4, 2.5, 0.3), v(5.6, 2.1, 0.2), v(7.2, 1.9, 0)], 0.19, 0.035, 28),
    limb([v(-0.1, 3.9, 0), v(-1.3, 4.5, -0.2), v(-2.6, 4.6, -0.3)], 0.14, 0.035, 14),
    limb([v(0.1, 4.6, 0), v(1.5, 5.1, 0.2), v(3.2, 5.0, 0.4), v(4.6, 4.8, 0.3)], 0.15, 0.035, 20),
    limb([v(1.2, 6.6, 0), v(2.6, 7.2, 0.1), v(4.4, 7.3, 0.2), v(6.4, 7.0, 0.1)], 0.11, 0.03, 20),
    limb([v(0.8, 6.2, 0), v(-0.4, 7.0, -0.1), v(-1.8, 7.3, -0.2)], 0.09, 0.03, 12),
  ];
  const pads: Pad[] = [
    { centre: [3.3, 7.55, 0.15], radius: [3.7, 0.62, 1.4], count: 560 },
    { centre: [-1.2, 7.55, -0.15], radius: [1.7, 0.45, 1.0], count: 200 },
    { centre: [2.6, 5.35, 0.3], radius: [2.6, 0.52, 1.2], count: 380 },
    { centre: [-1.9, 4.85, -0.25], radius: [1.5, 0.42, 0.9], count: 190 },
    { centre: [4.6, 2.55, 0.25], radius: [3.4, 0.5, 1.3], count: 480 },
    { centre: [1.2, 3.0, 0.2], radius: [1.3, 0.34, 0.8], count: 130 },
  ];

  const rand = mulberry(7);
  const total = pads.reduce((sum, pad) => sum + pad.count, 0);
  const offset = new Float32Array(total * 3);
  const seed = new Float32Array(total * 4);
  let n = 0;
  for (const pad of pads) {
    for (let i = 0; i < pad.count; i++) {
      const u = Math.sqrt(rand());
      const a = rand() * Math.PI * 2;
      // Flat underneath, domed on top.
      const lift = Math.pow(rand(), 0.7) * Math.sqrt(1 - u * u);
      const x = Math.cos(a) * u;
      offset[n * 3] = pad.centre[0] + x * pad.radius[0];
      offset[n * 3 + 1] = pad.centre[1] + lift * pad.radius[1] - 0.12;
      offset[n * 3 + 2] = pad.centre[2] + Math.sin(a) * u * pad.radius[2];
      // Needles fan upward and lean outward toward the edge of the pad.
      seed[n * 4] = -x * 0.75 + (rand() - 0.5) * 0.9;
      seed[n * 4 + 1] = 0.62 + rand() * 0.5;
      seed[n * 4 + 2] = Math.min(1, 0.18 + lift * 0.7 + rand() * 0.25);
      seed[n * 4 + 3] = rand() * Math.PI * 2;
      n++;
    }
  }

  const quad = new THREE.PlaneGeometry(1, 1);
  quad.translate(0, 0.32, 0);
  const tufts = new THREE.InstancedBufferGeometry();
  tufts.index = quad.index;
  tufts.setAttribute("position", quad.getAttribute("position"));
  tufts.setAttribute("uv", quad.getAttribute("uv"));
  tufts.setAttribute("aOffset", new THREE.InstancedBufferAttribute(offset, 3));
  tufts.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4));
  tufts.instanceCount = total;
  return { limbs, tufts };
}

/** One spray of needles, drawn once and stamped a couple of thousand times. */
export function needleTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  const rand = mulberry(99);
  const ox = size / 2;
  const oy = size * 0.82;
  g.lineCap = "round";
  for (let i = 0; i < 150; i++) {
    const a = (rand() - 0.5) * 3.3;
    const length = size * (0.3 + rand() * 0.42);
    const green = 150 + Math.floor(rand() * 105);
    g.strokeStyle = `rgba(255, ${green}, 255, 0.95)`;
    g.lineWidth = 1.6 + rand() * 1.6;
    g.beginPath();
    g.moveTo(ox + (rand() - 0.5) * 14, oy + (rand() - 0.5) * 10);
    g.lineTo(ox + Math.sin(a) * length, oy - Math.cos(a) * length);
    g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

/** Soft, uneven puff for the mist lying on the water. */
export function mistTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  const rand = mulberry(5);
  for (let i = 0; i < 46; i++) {
    const x = w * (0.14 + rand() * 0.72);
    const y = h * (0.42 + rand() * 0.2);
    const r = h * (0.16 + rand() * 0.3);
    const fill = g.createRadialGradient(x, y, 0, x, y, r);
    fill.addColorStop(0, "rgba(255,255,255,0.16)");
    fill.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, r * 2.1, r, 0, 0, Math.PI * 2);
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/** The twenty-eight lunar mansions and a ring of degree marks, to be lit on the gate at night. */
export function mansionTexture(): THREE.CanvasTexture {
  const size = 2048;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  const c = size / 2;
  const unit = c / GATE.outer;
  g.strokeStyle = "#fff";
  g.fillStyle = "#fff";

  for (const [radius, width] of [[10.28, 2], [11.05, 1.5], [12.12, 2]] as const) {
    g.lineWidth = width;
    g.beginPath();
    g.arc(c, c, radius * unit, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 360; i += 1) {
    const a = (i / 360) * Math.PI * 2;
    const long = i % 10 === 0;
    const r0 = 10.28 * unit;
    const r1 = (long ? 10.78 : i % 5 === 0 ? 10.62 : 10.46) * unit;
    g.lineWidth = long ? 2.5 : 1.2;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    g.stroke();
  }
  g.font = `${Math.round(0.72 * unit)}px "STKaiti", "KaiTi", "Kaiti SC", "Songti SC", "SimSun", serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const glyphs = Array.from(MANSIONS);
  glyphs.forEach((glyph, i) => {
    const a = (i / glyphs.length) * Math.PI * 2 - Math.PI / 2;
    g.save();
    g.translate(c + Math.cos(a) * 11.6 * unit, c + Math.sin(a) * 11.6 * unit);
    g.rotate(a + Math.PI / 2);
    g.fillText(glyph, 0, 0);
    g.restore();
    // A division mark between neighbouring mansions.
    const b = a + Math.PI / glyphs.length;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(c + Math.cos(b) * 11.05 * unit, c + Math.sin(b) * 11.05 * unit);
    g.lineTo(c + Math.cos(b) * 12.12 * unit, c + Math.sin(b) * 12.12 * unit);
    g.stroke();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A robed figure seen from behind: a lathe robe, two sleeves, head and topknot. */
export function figureGeometries(): { robe: THREE.BufferGeometry[]; hair: THREE.BufferGeometry[] } {
  const profile: [number, number][] = [
    [0.40, 0], [0.41, 0.06], [0.33, 0.55], [0.26, 1.0], [0.29, 1.28], [0.25, 1.4], [0.09, 1.49], [0.0, 1.5],
  ];
  const body = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 20);
  body.scale(1, 1, 0.72);
  const sleeve = (side: number) => {
    const g = new THREE.CylinderGeometry(0.07, 0.17, 0.82, 10);
    g.rotateZ(side * 0.16);
    g.translate(side * 0.33, 0.93, 0);
    return g;
  };
  const head = new THREE.SphereGeometry(0.108, 16, 12);
  head.translate(0, 1.61, 0);
  const knot = new THREE.SphereGeometry(0.05, 10, 8);
  knot.translate(0, 1.75, 0);
  return { robe: [body, sleeve(-1), sleeve(1)], hair: [head, knot] };
}
