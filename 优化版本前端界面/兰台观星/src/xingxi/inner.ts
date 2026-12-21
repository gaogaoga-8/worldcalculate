/**
 * Inner scene: the plate keeps the person and any globe still.
 * Ring dust is lifted off the image and crawls around the fitted disk;
 * a separate star field twinkles so the page is never a frozen frame.
 */

export interface Plate {
  far?: string;
  mid: string;
  near?: string;
}

interface FieldDot {
  u: number;
  v: number;
  size: number;
  phase: number;
  freq: number;
  drift: number;
}

interface RingDot {
  angle: number;
  rad: number;
  size: number;
  bright: number;
  phase: number;
  freq: number;
  spin: number;
}

interface Orbit {
  cx: number;
  cy: number;
  rot: number;
  radius: number;
  omega: number;
  full: boolean;
  mean: number;
  minRel: number;
  maxRel: number;
}

interface Hero {
  u: number;
  v: number;
  r: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(url));
    img.src = encodeURI(url);
  });
}

function hash(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function makeSprite() {
  const el = document.createElement("canvas");
  el.width = 32;
  el.height = 32;
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("2d");
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 15);
  g.addColorStop(0, "rgba(255,252,245,1)");
  g.addColorStop(0.22, "rgba(255,244,220,0.78)");
  g.addColorStop(0.55, "rgba(255,236,200,0.22)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return el;
}

function fitRect(img: CanvasImageSource & { width: number; height: number }, width: number, height: number, ox: number, oy: number, zoom = 1.02) {
  const nw = "naturalWidth" in img && typeof img.naturalWidth === "number" && img.naturalWidth ? img.naturalWidth : img.width;
  const nh = "naturalHeight" in img && typeof img.naturalHeight === "number" && img.naturalHeight ? img.naturalHeight : img.height;
  const scale = Math.min(width / nw, height / nh) * zoom;
  const dw = nw * scale;
  const dh = nh * scale;
  return { dx: (width - dw) / 2 + ox, dy: (height - dh) / 2 + oy, dw, dh };
}

function readLuma(img: HTMLImageElement, width = 520) {
  const height = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) {
    const o = i * 4;
    luma[i] = Math.max(data[o], data[o + 1], data[o + 2]);
  }
  return { luma, width, height, data };
}

function boxMean(src: Float32Array, width: number, height: number, radius: number) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          acc += src[yy * width + xx];
          n++;
        }
      }
      out[y * width + x] = acc / Math.max(1, n);
    }
  }
  return out;
}

function fitCircle(pts: Array<{ u: number; v: number }>) {
  const n = pts.length;
  if (n < 12) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.u;
    my += p.v;
  }
  mx /= n;
  my /= n;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of pts) {
    const u = p.u - mx;
    const v = p.v - my;
    const uu = u * u;
    const vv = v * v;
    suu += uu;
    svv += vv;
    suv += u * v;
    suuu += uu * u;
    svvv += vv * v;
    suvv += u * vv;
    svuu += v * uu;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-8) return null;
  const uc = (svv * (suuu + suvv) - suv * (svvv + svuu)) / (2 * det);
  const vc = (suu * (svvv + svuu) - suv * (suuu + suvv)) / (2 * det);
  const cx = mx + uc;
  const cy = my + vc;
  let rAcc = 0;
  for (const p of pts) rAcc += Math.hypot(p.u - cx, p.v - cy);
  return { cx, cy, r: rAcc / n };
}

function pcaAxes(pts: Array<{ u: number; v: number }>, cx: number, cy: number) {
  const n = pts.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const x = p.u - cx;
    const y = p.v - cy;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;
  const split = Math.hypot(sxx - syy, 2 * sxy);
  const l1 = (sxx + syy + split) / 2;
  const rot = Math.abs(sxy) < 1e-10 && sxx >= syy ? 0 : Math.atan2(l1 - sxx, sxy);
  return { rot, ax: Math.sqrt(Math.max(1e-6, l1)) * 2, ay: Math.sqrt(Math.max(1e-6, (sxx + syy - split) / 2)) * 2 };
}

function toLocal(u: number, v: number, cx: number, cy: number, rot: number) {
  const dx = u - cx;
  const dy = v - cy;
  const c = Math.cos(-rot);
  const s = Math.sin(-rot);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

function fromLocal(x: number, y: number, orbit: Orbit) {
  const c = Math.cos(orbit.rot);
  const s = Math.sin(orbit.rot);
  return { u: orbit.cx + x * c - y * s, v: orbit.cy + x * s + y * c };
}

function wrapRel(angle: number, mean: number, minRel: number, maxRel: number) {
  const rel = Math.atan2(Math.sin(angle - mean), Math.cos(angle - mean));
  const span = maxRel - minRel;
  if (span <= 0.001) return mean;
  let t = (rel - minRel) % span;
  if (t < 0) t += span;
  return mean + minRel + t;
}

function analyzeRing(img: HTMLImageElement) {
  const plate = readLuma(img);
  const field: FieldDot[] = [];
  const ringPts: Array<{ u: number; v: number; size: number; bright: number }> = [];
  const empty = { field, ring: [] as RingDot[], orbit: null as Orbit | null, hero: null as Hero | null, massU: 0.5 };
  if (!plate) return empty;
  const { luma, width, height } = plate;
  const mask = new Float32Array(luma.length);
  for (let i = 0; i < luma.length; i++) mask[i] = luma[i] > 42 ? 1 : 0;
  const dense = boxMean(mask, width, height, 2);
  let heroU = 0.5;
  let heroV = 0.5;
  let heroLuma = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const here = luma[i];
      if (here < 48) continue;
      const u = x / width;
      const v = y / height;
      if (dense[i] > 0.12) {
        ringPts.push({
          u,
          v,
          size: 0.28 + (here / 255) * 0.9,
          bright: here / 255,
        });
        if (here > heroLuma) {
          heroLuma = here;
          heroU = u;
          heroV = v;
        }
      } else if (here > 72) {
        field.push({
          u,
          v,
          size: 0.35 + (here / 255) * 1.05,
          phase: hash(i + 3.2) * Math.PI * 2,
          freq: 0.8 + hash(i + 7.1) * 2.8,
          drift: 0.35 + hash(i + 9.4) * 1.3,
        });
      }
    }
  }
  const stride = Math.max(1, Math.ceil(ringPts.length / 3600));
  const kept = ringPts.filter((_, i) => i % stride === 0);
  const circle = fitCircle(kept);
  let orbit: Orbit | null = null;
  if (circle && circle.r > 0.08 && circle.r < 3.4) {
    let residual = 0;
    const rel: number[] = [];
    let x = 0;
    let y = 0;
    for (const p of kept) {
      residual += Math.abs(Math.hypot(p.u - circle.cx, p.v - circle.cy) - circle.r);
      const a = Math.atan2(p.v - circle.cy, p.u - circle.cx);
      x += Math.cos(a);
      y += Math.sin(a);
      rel.push(a);
    }
    residual /= kept.length * circle.r;
    if (residual < 0.55) {
      const mean = Math.atan2(y, x);
      let minRel = 0;
      let maxRel = 0;
      for (const a of rel) {
        const d = Math.atan2(Math.sin(a - mean), Math.cos(a - mean));
        minRel = Math.min(minRel, d);
        maxRel = Math.max(maxRel, d);
      }
      const full = maxRel - minRel > 4.4;
      const axes = full ? pcaAxes(kept, circle.cx, circle.cy) : { rot: 0 };
      orbit = {
        cx: circle.cx,
        cy: circle.cy,
        rot: axes.rot,
        radius: circle.r,
        omega: 0.1,
        full,
        mean,
        minRel,
        maxRel,
      };
    }
  }
  const hero: Hero | null = heroLuma > 80 ? { u: heroU, v: heroV, r: 0.034 } : null;
  const ring: RingDot[] = [];
  if (orbit) {
    const rads: number[] = [];
    for (const p of kept) {
      const loc = toLocal(p.u, p.v, orbit.cx, orbit.cy, orbit.rot);
      const rad = orbit.full ? Math.hypot(loc.x, loc.y) : orbit.radius * (0.97 + hash(p.u * 40 + p.v) * 0.06);
      rads.push(rad);
      ring.push({
        angle: Math.atan2(loc.y, loc.x),
        rad,
        size: p.size,
        bright: p.bright,
        phase: hash(p.u * 80 + p.v * 17) * Math.PI * 2,
        freq: 0.7 + hash(p.u * 11 + 4) * 2.4,
        spin: 1,
      });
    }
    rads.sort((a, b) => a - b);
    const median = rads[Math.floor(rads.length / 2)] || 0.4;
    for (const dot of ring) {
      dot.spin = 0.82 + 0.28 * (median / Math.max(0.08, dot.rad));
    }
  }
  let massU = 0.5;
  if (kept.length) {
    massU = kept.reduce((sum, p) => sum + p.u, 0) / kept.length;
  } else if (hero) {
    massU = hero.u;
  }
  return {
    field: field.slice(0, 1200),
    ring,
    orbit,
    hero,
    massU,
  };
}

function sprinkleField(count: number) {
  const dots: FieldDot[] = [];
  for (let i = 0; i < count; i++) {
    const along = hash(i + 0.41);
    const side = hash(i + 1.88);
    dots.push({
      u: hash(i + 0.13),
      v: 0.08 + hash(i + 2.07) * 0.84,
      size: along > 0.82 ? 0.7 + side * 1.1 : 0.22 + side * 0.7,
      phase: hash(i + 6.2) * Math.PI * 2,
      freq: 0.55 + hash(i + 8.8) * 3.1,
      drift: 0.4 + hash(i + 10.1) * 1.5,
    });
  }
  return dots;
}

export class InnerSky {
  open = false;
  reveal = 0;

  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly title: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprite: HTMLCanvasElement;
  private far: HTMLImageElement | null = null;
  private mid: HTMLImageElement | null = null;
  private near: HTMLImageElement | null = null;
  private field: FieldDot[] = [];
  private ring: RingDot[] = [];
  private orbit: Orbit | null = null;
  private hero: Hero | null = null;
  private reduced: boolean;
  private running = false;
  private pointerX = 0;
  private pointerY = 0;

  constructor(root: HTMLElement, reduced: boolean) {
    this.root = root;
    this.reduced = reduced;
    this.canvas = root.querySelector("canvas")!;
    this.title = root.querySelector(".inner-name")!;
    const ctx = this.canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2d");
    this.ctx = ctx;
    this.sprite = makeSprite();
  }

  async show(plate: Plate, name: string) {
    this.title.textContent = name;
    const [far, mid, near] = await Promise.all([
      plate.far ? loadImage(plate.far) : Promise.resolve(null),
      loadImage(plate.mid),
      plate.near ? loadImage(plate.near) : Promise.resolve(null),
    ]);
    this.far = far;
    this.mid = mid;
    this.near = near;
    this.orbit = null;
    this.ring = [];
    this.hero = null;
    this.field = this.reduced ? [] : sprinkleField(4200);
    this.reveal = 0;
    this.root.classList.remove("plate-right");
    this.root.style.setProperty("--inner-ui", "0");
    this.root.hidden = false;
    this.open = true;
    this.resize();
    if (!this.running) {
      this.running = true;
      this.loop();
    }
    if (!this.reduced) {
      window.setTimeout(() => {
        if (!this.open || this.mid !== mid) return;
        try {
          const analyzed = analyzeRing(mid);
          this.orbit = analyzed.orbit;
          this.ring = analyzed.ring;
          this.hero = analyzed.hero;
          this.field = analyzed.field.concat(this.field);
          this.root.classList.toggle("plate-right", analyzed.massU < 0.48);
        } catch (error) {
          console.error(error);
        }
      }, 40);
    }
  }

  setReveal(value: number) {
    this.reveal = Math.max(0, Math.min(1, value));
    this.root.style.setProperty("--inner-ui", this.reveal > 0.62 ? ((this.reveal - 0.62) / 0.38).toFixed(3) : "0");
  }

  setPointer(x: number, y: number) {
    this.pointerX = (x / window.innerWidth) * 2 - 1;
    this.pointerY = (y / window.innerHeight) * 2 - 1;
  }

  hide() {
    this.open = false;
    this.running = false;
    this.reveal = 0;
    this.root.hidden = true;
    this.far = null;
    this.mid = null;
    this.near = null;
    this.field = [];
    this.ring = [];
    this.orbit = null;
    this.hero = null;
    this.root.classList.remove("plate-right");
    this.root.style.setProperty("--inner-ui", "0");
  }

  resize() {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.paint(performance.now());
  }

  private loop = () => {
    if (!this.running) return;
    if (this.open) this.paint(performance.now());
    requestAnimationFrame(this.loop);
  };

  private paint(now: number) {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    if (!this.mid || this.reveal <= 0.001) return;

    const t = now * 0.001;
    const driftX = Math.sin(t * 0.045) * 8;
    const driftY = Math.cos(t * 0.033) * 5;
    const farA = Math.min(1, this.reveal / 0.32);
    const midA = Math.min(1, Math.max(0, (this.reveal - 0.14) / 0.5));
    const nearA = Math.min(1, Math.max(0, (this.reveal - 0.46) / 0.42));
    const ox = (this.pointerX * 16 + driftX) * (width / 1400);
    const oy = (this.pointerY * 10 + driftY) * (height / 900);

    ctx.globalCompositeOperation = "lighter";
    if (this.far && farA > 0.001) {
      const box = fitRect(this.far, width, height, ox * 0.35, oy * 0.35);
      ctx.globalAlpha = farA * 0.7;
      ctx.drawImage(this.far, box.dx, box.dy, box.dw, box.dh);
    }
    if (midA > 0.001) {
      const box = fitRect(this.mid, width, height, ox, oy);
      ctx.globalAlpha = midA * 0.82;
      ctx.drawImage(this.mid, box.dx, box.dy, box.dw, box.dh);
      this.drawField(ctx, box, t, midA);
      this.drawRing(ctx, box, t, midA);
    }
    if (this.near && nearA > 0.001) {
      const box = fitRect(this.near, width, height, ox * 1.7, oy * 1.7);
      ctx.globalAlpha = nearA * 0.55;
      ctx.drawImage(this.near, box.dx, box.dy, box.dw, box.dh);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  private drawField(
    ctx: CanvasRenderingContext2D,
    box: { dx: number; dy: number; dw: number; dh: number },
    t: number,
    alpha: number,
  ) {
    const scale = box.dw / 1400;
    for (const dot of this.field) {
      const breathe = 0.06 + 0.94 * Math.pow(0.5 + 0.5 * Math.sin(t * dot.freq + dot.phase), 2.15);
      const x = box.dx + dot.u * box.dw + Math.sin(t * 0.12 * dot.drift + dot.phase) * 2.4;
      const y = box.dy + dot.v * box.dh + Math.cos(t * 0.09 * dot.drift + dot.phase * 0.7) * 1.8;
      const r = (0.85 + dot.size * 1.7 * breathe) * scale;
      ctx.globalAlpha = alpha * breathe * 0.82;
      ctx.drawImage(this.sprite, x - r, y - r, r * 2, r * 2);
    }
  }

  private drawRing(
    ctx: CanvasRenderingContext2D,
    box: { dx: number; dy: number; dw: number; dh: number },
    t: number,
    alpha: number,
  ) {
    const orbit = this.orbit;
    if (!orbit || this.ring.length === 0) return;
    const scale = box.dw / 1400;
    const hero = this.hero;
    for (const dot of this.ring) {
      let ang = dot.angle + t * orbit.omega * dot.spin;
      if (!orbit.full) ang = wrapRel(ang, orbit.mean, orbit.minRel, orbit.maxRel);
      const pos = fromLocal(Math.cos(ang) * dot.rad, Math.sin(ang) * dot.rad, orbit);
      if (pos.u < -0.1 || pos.u > 1.1 || pos.v < -0.1 || pos.v > 1.1) continue;
      if (hero && Math.hypot(pos.u - hero.u, pos.v - hero.v) < hero.r * 0.85) continue;
      const breathe = 0.7 + 0.3 * (0.5 + 0.5 * Math.sin(t * dot.freq + dot.phase));
      const x = box.dx + pos.u * box.dw;
      const y = box.dy + pos.v * box.dh;
      const r = (0.7 + dot.size * 1.35 * breathe) * scale;
      ctx.globalAlpha = alpha * (0.14 + dot.bright * 0.36) * breathe;
      ctx.drawImage(this.sprite, x - r, y - r, r * 2, r * 2);
    }
  }
}
