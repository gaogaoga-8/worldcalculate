import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { BODIES, OVERVIEW, SCENE_COUNT, type BodyDef } from "./bodies";
import { POINT_FRAG, POINT_VERT, STAR_VERT } from "./shaders";
import { fibonacciDir, surfaceColor } from "./skin";
import { hash, sampleImage, softDisc, tryLoadImageData } from "./textures";

const FOV = 46;
/** How much of a world is left once the 序章 lets it sink. */
const DIM = 0.07;
/** Angle between the camera and the line from a world to 日 while the 序章 is filming it. */
const SUNWARD = 0.9;
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

interface CamLens {
  camDistance: number;
  camAzimuth: number;
  camElevation: number;
}

function sphericalPose(
  center: THREE.Vector3,
  lens: CamLens,
  yaw: number,
  pitch: number,
  parallax: THREE.Vector2,
  radius: number,
) {
  const az = lens.camAzimuth + yaw + parallax.x * 0.16;
  const el = THREE.MathUtils.clamp(lens.camElevation + pitch + parallax.y * 0.1, -0.7, 0.86);
  const offset = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  ).multiplyScalar(lens.camDistance);
  const target = center.clone();
  if (radius > 0.01) {
    const right = new THREE.Vector3().crossVectors(offset, new THREE.Vector3(0, 1, 0)).normalize();
    target.addScaledVector(right, -radius * 0.7);
  }
  return { eye: center.clone().add(offset), target };
}

export class StarSystem {
  morph = 0;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 900);
  private readonly composer: EffectComposer | null;
  private readonly bloom: UnrealBloomPass | null;
  private readonly clock = new THREE.Clock();
  private readonly disc: THREE.Texture;
  private readonly worlds: THREE.Group[] = [];
  private readonly holders: THREE.Group[] = [];
  private readonly angles: number[] = [];
  private readonly coats: Array<Array<{ material: THREE.PointsMaterial; base: number }>> = [];
  private readonly lit: number[] = [];
  private readonly litTarget: number[] = [];
  private diskLit = 1;
  private diskLitTarget = 1;
  private sunward = false;
  private readonly swing: number[] = [];
  private readonly look = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly parallax = new THREE.Vector2();
  private readonly parallaxTarget = new THREE.Vector2();
  private morphTarget = 0;
  private yaw = 0;
  private pitch = 0;
  private yawTarget = 0;
  private pitchTarget = 0;
  private dragging = false;
  private width = 1;
  private height = 1;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pickSphere = new THREE.Sphere();
  private readonly pickHit = new THREE.Vector3();
  private readonly labelWorld = new THREE.Vector3();
  private readonly diskUniforms: Array<{ uTime: { value: number }; uGain: { value: number }; uHeight: { value: number } }> =
    [];
  private readonly starUniforms = {
    uTime: { value: 0 },
    uHeight: { value: 900 },
    uMap: { value: null as THREE.Texture | null },
  };

  static async create(canvas: HTMLCanvasElement, overlay = false) {
    const skins = new Map<string, ImageData>();
    await Promise.all(
      BODIES.map(async (body) => {
        const data = await tryLoadImageData(body.map);
        if (data) skins.set(body.id, data);
      }),
    );
    return new StarSystem(canvas, skins, overlay);
  }

  private constructor(canvas: HTMLCanvasElement, skins: Map<string, ImageData>, overlay = false) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: overlay,
      premultipliedAlpha: overlay,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x000000, overlay ? 0 : 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.disc = softDisc();
    this.starUniforms.uMap.value = this.disc;
    if (!overlay) this.addStars();
    for (const def of BODIES) {
      this.angles.push(def.theta);
      this.worlds.push(this.addWorld(def, skins.get(def.id) ?? null));
    }
    this.addAccretion();

    if (overlay) {
      this.bloom = null;
      this.composer = null;
    } else {
      const renderPass = new RenderPass(this.scene, this.camera);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.5, 0.48);
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(renderPass);
      this.composer.addPass(this.bloom);
    }
  }

  setMorph(value: number) {
    this.morphTarget = THREE.MathUtils.clamp(value, 0, SCENE_COUNT - 1);
  }

  /** Keep only these worlds bright and let the rest sink; null lights all seven again. */
  setLit(ids: readonly string[] | null, floor = DIM) {
    this.setLevels(Object.fromEntries(BODIES.map((body) => [body.id, !ids || ids.includes(body.id) ? 1 : floor])));
  }

  /** Brightness per world, 0–1. Only a world at full brightness can be entered. */
  setLevels(levels: Record<string, number>) {
    BODIES.forEach((body, i) => {
      this.litTarget[i] = THREE.MathUtils.clamp(levels[body.id] ?? 1, DIM, 1);
    });
    const bright = this.litTarget.filter((level) => level >= 1).length;
    this.diskLitTarget = THREE.MathUtils.lerp(0.36, 1, clamp01((bright - 1) / (BODIES.length - 1)));
  }

  /**
   * Film each world from its sunward side. The stations normally keep a fixed heading, so 日
   * drifts behind a world once an orbit and drowns it; the 序章 cannot afford that shot.
   */
  setSunward(on: boolean) {
    this.sunward = on;
  }

  /** Turn the whole 系; used by the 观星 hover preview. */
  spin(radians: number) {
    this.yawTarget += radians;
    this.yaw += radians;
  }

  setPointer(x: number, y: number, active: boolean) {
    if (this.dragging || !active) {
      if (!active && !this.dragging) this.parallaxTarget.set(0, 0);
      return;
    }
    this.parallaxTarget.set((x / this.width) * 2 - 1, -((y / this.height) * 2 - 1));
  }

  drag(dx: number, dy: number) {
    this.dragging = true;
    this.yawTarget += dx * 0.0048;
    this.pitchTarget = THREE.MathUtils.clamp(this.pitchTarget + dy * 0.0032, -0.7, 0.7);
  }

  release() {
    this.dragging = false;
  }

  /** Pixel position and apparent radius of a world, for the click-through guide. */
  screenOf(id: string) {
    const i = BODIES.findIndex((body) => body.id === id);
    if (i < 0) return null;
    this.worlds[i].getWorldPosition(this.labelWorld);
    const dist = this.labelWorld.distanceTo(this.camera.position);
    this.labelWorld.project(this.camera);
    if (this.labelWorld.z > 1) return null;
    const x = (this.labelWorld.x * 0.5 + 0.5) * this.width;
    const y = (-this.labelWorld.y * 0.5 + 0.5) * this.height;
    const half = this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5));
    const r = dist > 0.08 ? (BODIES[i].radius / dist) * half : 28;
    if (x < -40 || x > this.width + 40 || y < -40 || y > this.height + 40) return null;
    return { x, y, r };
  }

  /** Screen-space planet names, sitting just outside each globe. */
  placeLabels(labels: HTMLElement[]) {
    const half = this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5));
    BODIES.forEach((body, i) => {
      const el = labels[i];
      if (!el) return;
      this.worlds[i].getWorldPosition(this.labelWorld);
      const dist = this.labelWorld.distanceTo(this.camera.position);
      this.labelWorld.project(this.camera);
      const behind = this.labelWorld.z > 1;
      const x = (this.labelWorld.x * 0.5 + 0.5) * this.width;
      const y = (-this.labelWorld.y * 0.5 + 0.5) * this.height;
      const px = dist > 0.08 ? (body.radius / dist) * half : this.height;
      let ox = px + 18;
      if (x + ox > this.width - 96) ox = -(px + 18 + el.offsetWidth);
      el.style.transform = `translate3d(${(x + ox).toFixed(1)}px, ${(y - 8).toFixed(1)}px, 0)`;
      const gone = behind || x < -80 || x > this.width + 80 || y < -40 || y > this.height + 40;
      const glow = this.lit[i];
      el.style.opacity = gone ? "0" : glow > 0.99 ? "1" : (0.16 + glow * 0.84).toFixed(2);
    });
  }

  /** Hit-test any world that has an inner plate. */
  pick(clientX: number, clientY: number): string | null {
    const ndc = new THREE.Vector2(
      (clientX / this.width) * 2 - 1,
      -(clientY / this.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    let bestId: string | null = null;
    let bestDist = Infinity;
    BODIES.forEach((body, i) => {
      if (!body.layers) return;
      this.worlds[i].getWorldPosition(this.pickSphere.center);
      this.pickSphere.radius = body.radius * (body.id === "sun" ? 2.4 : body.rings ? 2.6 : 1.9);
      if (this.raycaster.ray.intersectSphere(this.pickSphere, this.pickHit)) {
        const d = this.pickHit.distanceTo(this.camera.position);
        if (d < bestDist) {
          bestDist = d;
          bestId = body.id;
        }
      }
    });
    return bestId;
  }

  resize(width: number, height: number, pixelRatio: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const ratio = Math.min(2, Math.max(1, pixelRatio));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(this.width, this.height);
    this.bloom?.setSize(this.width, this.height);
    const aspect = this.width / this.height;
    this.camera.fov =
      aspect < 0.9
        ? THREE.MathUtils.lerp(62, 48, THREE.MathUtils.clamp((aspect - 0.42) / 0.48, 0, 1))
        : FOV;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const pointScale = this.height * ratio;
    this.starUniforms.uHeight.value = pointScale;
    for (const uniforms of this.diskUniforms) uniforms.uHeight.value = pointScale;
  }

  render() {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.morph += (this.morphTarget - this.morph) * approach(3.4, dt);
    this.yaw += (this.yawTarget - this.yaw) * approach(7, dt);
    this.pitch += (this.pitchTarget - this.pitch) * approach(7, dt);
    this.parallax.lerp(this.parallaxTarget, approach(4.2, dt));

    this.stepOrbits(dt);

    const index = Math.min(SCENE_COUNT - 2, Math.floor(this.morph));
    const local = this.morph - index;
    const from = this.stationPose(index);
    const to = this.stationPose(index + 1);
    const t = smoother(clamp01(local));
    this.eye.lerpVectors(from.eye, to.eye, t);
    this.look.lerpVectors(from.target, to.target, t);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);

    const elapsed = this.clock.elapsedTime;
    this.starUniforms.uTime.value = elapsed;
    const fade = approach(2.4, dt);
    this.diskLit += (this.diskLitTarget - this.diskLit) * fade;
    for (let i = 0; i < this.coats.length; i++) {
      this.lit[i] += (this.litTarget[i] - this.lit[i]) * fade;
      for (const coat of this.coats[i]) coat.material.opacity = coat.base * this.lit[i];
    }
    const diskGain = (1 - smoother(clamp01((this.morph - 0.12) / 1.35)) * 0.55) * this.diskLit;
    for (const uniforms of this.diskUniforms) {
      uniforms.uTime.value = elapsed;
      uniforms.uGain.value = diskGain;
    }

    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.composer?.dispose();
    this.renderer.dispose();
    this.disc.dispose();
  }

  /** Tall phones see a narrower slice; pull the 系 camera back so 填星 stays in frame. */
  private overviewLens(): CamLens {
    const aspect = this.width / Math.max(1, this.height);
    const pull =
      aspect >= 1.2
        ? 1
        : THREE.MathUtils.lerp(1.62, 1.1, THREE.MathUtils.clamp((aspect - 0.42) / 0.78, 0, 1));
    return {
      camDistance: OVERVIEW.camDistance * pull,
      camAzimuth: OVERVIEW.camAzimuth,
      camElevation: OVERVIEW.camElevation + (aspect < 1 ? 0.06 : 0),
    };
  }

  private stationPose(station: number) {
    if (station <= 0) {
      return sphericalPose(new THREE.Vector3(0, 0, 0), this.overviewLens(), this.yaw, this.pitch, this.parallax, 0);
    }
    const body = BODIES[station - 1];
    return sphericalPose(
      this.worlds[station - 1].position,
      body,
      this.yaw + this.swing[station - 1],
      this.pitch,
      this.parallax,
      body.radius,
    );
  }

  private stepOrbits(dt: number) {
    const ease = approach(2.2, dt);
    BODIES.forEach((body, i) => {
      this.holders[i].rotation.y += dt * body.spin;
      if (body.orbit <= 0) return;
      this.angles[i] += dt * (0.48 / Math.pow(body.orbit, 1.5));
      const a = this.angles[i];
      this.worlds[i].position.set(Math.cos(a) * body.orbit, 0, Math.sin(a) * body.orbit);
      this.worlds[i].rotation.y = a;
      // Heading that puts 日 behind the camera's left shoulder, as extra yaw on this station.
      const want = this.sunward
        ? Math.atan2(-Math.cos(a), -Math.sin(a)) + SUNWARD - body.camAzimuth - this.yaw
        : 0;
      const gap = want - this.swing[i];
      this.swing[i] += Math.atan2(Math.sin(gap), Math.cos(gap)) * ease;
    });
  }

  private addAccretion() {
    const inner = 2.25;
    const outer = 19.8;
    const count = 56000;
    const rails = BODIES.filter((body) => body.orbit > 0).map((body) => body.orbit);
    const aRadius = new Float32Array(count);
    const aAngle = new Float32Array(count);
    const aY = new Float32Array(count);
    const aTw = new Float32Array(count);
    const aPh = new Float32Array(count);
    const aSize = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const lane = hash(i * 1.07) < 0.38;
      let radius: number;
      if (lane) {
        const rail = rails[Math.floor(hash(i * 1.9) * rails.length)] ?? outer;
        radius = rail + (hash(i * 2.3) - 0.5) * 0.7;
      } else {
        radius = THREE.MathUtils.lerp(inner, outer, hash(i * 1.17) ** 1.28);
      }
      const t = THREE.MathUtils.clamp((radius - inner) / (outer - inner), 0, 1);
      const angle = hash(i * 2.09 + 4) * Math.PI * 2;
      const lift = (hash(i * 3.3) - 0.5) * (0.04 + 0.16 * t);
      const warm = 1 - t;
      aRadius[i] = radius;
      aAngle[i] = angle;
      aY[i] = lift;
      aTw[i] = 0.55 + hash(i * 5.1) * 2.1;
      aPh[i] = hash(i * 6.7) * Math.PI * 2;
      aSize[i] = 0.08 + hash(i * 8.2) * 0.12;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = lift;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      const spark = (lane ? 0.38 : 0.2) + warm * 0.22 + (hash(i * 9.4) > 0.93 ? 0.35 : 0);
      colors[i * 3] = (0.78 + warm * 0.22) * spark;
      colors[i * 3 + 1] = (0.72 + warm * 0.1) * spark;
      colors[i * 3 + 2] = (0.62 + t * 0.28) * spark;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aRadius", new THREE.BufferAttribute(aRadius, 1));
    geo.setAttribute("aAngle", new THREE.BufferAttribute(aAngle, 1));
    geo.setAttribute("aY", new THREE.BufferAttribute(aY, 1));
    geo.setAttribute("aTw", new THREE.BufferAttribute(aTw, 1));
    geo.setAttribute("aPh", new THREE.BufferAttribute(aPh, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));

    const uniforms = {
      uTime: { value: 0 },
      uSpin: { value: 0.34 },
      uHeight: { value: 900 },
      uGain: { value: 1 },
      uMap: { value: this.disc },
    };
    this.diskUniforms.push(uniforms);
    const points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: POINT_VERT,
        fragmentShader: POINT_FRAG,
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    points.frustumCulled = false;
    this.scene.add(points);
  }

  private addWorld(def: BodyDef, skin: ImageData | null) {
    const group = new THREE.Group();
    const holder = new THREE.Group();
    const parts = [this.makeGlobe(def, skin)];
    if (def.rings) parts.push(this.makeRing(def.rings));
    holder.add(...parts);
    this.coats.push(parts.map((part) => ({ material: part.material, base: part.material.opacity })));
    this.lit.push(1);
    this.litTarget.push(1);
    this.swing.push(0);
    group.add(holder);
    if (def.orbit > 0) {
      group.position.set(Math.cos(def.theta) * def.orbit, 0, Math.sin(def.theta) * def.orbit);
      group.rotation.y = def.theta;
    }
    this.holders.push(holder);
    this.scene.add(group);
    return group;
  }

  private makeGlobe(def: BodyDef, skin: ImageData | null) {
    const count = def.count;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const dir = new THREE.Vector3();
    const sampled = new THREE.Color();
    const sunDir = new THREE.Vector3(-1, 0, 0);

    for (let i = 0; i < count; i++) {
      fibonacciDir(i, count, dir);
      dir.x += (hash(i + 0.2) - 0.5) * 0.08;
      dir.y += (hash(i + 0.7) - 0.5) * 0.08;
      dir.z += (hash(i + 1.3) - 0.5) * 0.08;
      dir.normalize();
      const radius = def.radius * (0.96 + hash(i + 2.1) * 0.08);
      const px = dir.x * radius;
      const py = dir.y * radius;
      const pz = dir.z * radius;
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;

      let rgb: [number, number, number];
      if (skin) {
        const u = Math.atan2(dir.z, dir.x) / (Math.PI * 2) + 0.5;
        const v = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) / Math.PI + 0.5;
        sampleImage(skin, u, v, sampled);
        rgb = [sampled.r, sampled.g, sampled.b];
      } else {
        rgb = surfaceColor(def.id, dir);
      }

      const day = def.id === "sun" ? 1 : THREE.MathUtils.clamp(dir.dot(sunDir) * 0.65 + 0.38, 0.06, 1);
      colors[i * 3] = rgb[0] * day;
      colors[i * 3 + 1] = rgb[1] * day;
      colors[i * 3 + 2] = rgb[2] * day;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: this.disc,
        size: def.radius * (def.id === "sun" ? 0.062 : 0.068),
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
  }

  private makeRing(ring: NonNullable<BodyDef["rings"]>) {
    const count = ring.count;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const t = hash(i + 2);
      const a = hash(i + 9) * Math.PI * 2;
      const gap = t > 0.42 && t < 0.52;
      const r = THREE.MathUtils.lerp(ring.inner, ring.outer, gap ? 0.47 : t);
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = (hash(i + 13) - 0.5) * 0.04;
      positions[i * 3 + 2] = Math.sin(a) * r;
      const shade = 0.55 + hash(i + 21) * 0.4;
      colors[i * 3] = 0.86 * shade;
      colors[i * 3 + 1] = 0.74 * shade;
      colors[i * 3 + 2] = 0.52 * shade;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: this.disc,
        size: 0.06,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
    points.rotation.x = 0.18;
    return points;
  }

  private addStars() {
    const count = 36000;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const aTw = new Float32Array(count);
    const aPh = new Float32Array(count);
    const aSize = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const roll = hash(i);
      let radius: number;
      let phi: number;
      const theta = hash(i + 3) * Math.PI * 2;
      if (roll < 0.18) {
        radius = 28 + hash(i + 1) * 36;
        phi = Math.PI / 2 + (hash(i + 8) - 0.5) * 0.18;
      } else if (roll < 0.58) {
        radius = 80 + hash(i + 1) * 100;
        phi = Math.PI / 2 + (hash(i + 8) - 0.5) * 0.3;
      } else {
        radius = 110 + hash(i + 1) * 160;
        phi = Math.acos(hash(i + 8) * 2 - 1);
      }
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi);
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
      const warm = hash(i + 17);
      const dim = roll < 0.18 ? 0.32 : 0.55;
      colors[i * 3] = (0.78 + warm * 0.22) * dim;
      colors[i * 3 + 1] = (0.8 + warm * 0.12) * dim;
      colors[i * 3 + 2] = (0.9 - warm * 0.22) * dim;
      aTw[i] = 0.9 + hash(i + 21) * 2.8;
      aPh[i] = hash(i + 29) * Math.PI * 2;
      aSize[i] = 0.1 + hash(i + 33) * (roll < 0.06 ? 0.28 : 0.16);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aTw", new THREE.BufferAttribute(aTw, 1));
    geo.setAttribute("aPh", new THREE.BufferAttribute(aPh, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
    const points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: POINT_FRAG,
        uniforms: this.starUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    points.frustumCulled = false;
    this.scene.add(points);
  }
}
