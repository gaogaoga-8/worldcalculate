import * as THREE from "three";

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function fade(t: number) {
  return t * t * (3 - 2 * t);
}

function hash3(x: number, y: number, z: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);
  const n = (i: number, j: number, k: number) => hash3(ix + i, iy + j, iz + k);
  const x00 = n(0, 0, 0) + (n(1, 0, 0) - n(0, 0, 0)) * fx;
  const x10 = n(0, 1, 0) + (n(1, 1, 0) - n(0, 1, 0)) * fx;
  const x01 = n(0, 0, 1) + (n(1, 0, 1) - n(0, 0, 1)) * fx;
  const x11 = n(0, 1, 1) + (n(1, 1, 1) - n(0, 1, 1)) * fx;
  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

function fbm(x: number, y: number, z: number) {
  return noise(x, y, z) * 0.55 + noise(x * 2.12, y * 2.12, z * 2.12) * 0.3 + noise(x * 4.3, y * 4.3, z * 4.3) * 0.15;
}

function mix(a: number[], b: number[], t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Particle colour on the unit sphere. Written for 七政, not copied from Cosmos. */
export function surfaceColor(id: string, dir: THREE.Vector3): [number, number, number] {
  const lat = dir.y;
  const lon = Math.atan2(dir.z, dir.x);
  const n = fbm(dir.x * 2.4, dir.y * 2.4, dir.z * 2.4);

  switch (id) {
    case "sun": {
      const t = fbm(dir.x * 3.2, dir.y * 3.2, dir.z * 3.2) * 0.5 + 0.5;
      return mix([1, 0.5, 0.12], [1, 0.93, 0.62], t);
    }
    case "moon": {
      const pit = fbm(dir.x * 7.1, dir.y * 7.1, dir.z * 7.1) > 0.28 ? 0.7 : 1;
      const c = mix([0.74, 0.75, 0.78], [0.36, 0.38, 0.42], n * 0.5 + 0.5);
      return [c[0] * pit, c[1] * pit, c[2] * pit];
    }
    case "mercury": {
      const pit = fbm(dir.x * 8.4, dir.y * 8.4, dir.z * 8.4) > 0.32 ? 0.62 : 1;
      const c = mix([0.58, 0.56, 0.53], [0.26, 0.25, 0.24], n * 0.5 + 0.5);
      return [c[0] * pit, c[1] * pit, c[2] * pit];
    }
    case "venus": {
      const swirl = fbm(lon * 0.9, lat * 2.7, 0.6) * 0.5 + 0.5;
      return mix([0.97, 0.84, 0.54], [0.7, 0.5, 0.26], swirl);
    }
    case "mars": {
      if (Math.abs(lat) > 0.84 + n * 0.04) return [0.91, 0.88, 0.84];
      return mix([0.74, 0.34, 0.18], [0.4, 0.16, 0.1], n * 0.5 + 0.5);
    }
    case "jupiter": {
      const warp = n * 0.42;
      const band = Math.sin((lat + warp) * 9.2) * 0.5 + 0.5;
      const spot = Math.hypot((lon - 0.72) * 0.78, (lat + 0.28) * 2.5);
      if (spot < 0.3) return [0.76, 0.34, 0.2];
      return mix([0.84, 0.7, 0.5], [0.5, 0.36, 0.22], band);
    }
    case "saturn": {
      const band = Math.sin(lat * 10.6 + n * 1.6) * 0.5 + 0.5;
      return mix([0.9, 0.78, 0.56], [0.62, 0.5, 0.32], band);
    }
    default:
      return [0.8, 0.8, 0.82];
  }
}

export function fibonacciDir(index: number, count: number, out: THREE.Vector3) {
  const y = 1 - (index / Math.max(1, count - 1)) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = GOLDEN * index;
  out.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
}
