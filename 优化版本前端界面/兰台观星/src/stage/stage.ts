import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import {
  cloudFragment,
  gradeShader,
  rayVertex,
  skyFragment,
  starFragment,
  starVertex,
  surfaceFragment,
  surfaceVertex,
  tuftFragment,
  tuftVertex,
  waterFragment,
  waterVertex,
} from "./glsl";
import {
  FOOTPRINT,
  GATE,
  NAMED_STARS,
  STAR_LINKS,
  WATER_Y,
  box,
  figureGeometries,
  fullscreenTriangle,
  gateGeometries,
  mansionTexture,
  mistTexture,
  needleTexture,
  noiseVolume,
  pillarGeometries,
  pineParts,
  shadowTexture,
  wallGeometry,
} from "./props";

export const ACT_COUNT = 3;

export interface Tier {
  name: string;
  /** Cloud buffer size relative to the drawing buffer. */
  cloudScale: number;
  steps: number;
  maxPixels: number;
  /** Mirror buffer size relative to the drawing buffer. */
  mirror: number;
}

const TIERS: Record<string, Tier> = {
  mobile: { name: "mobile", cloudScale: 0.34, steps: 32, maxPixels: 2.0e6, mirror: 0.35 },
  standard: { name: "standard", cloudScale: 0.42, steps: 44, maxPixels: 3.4e6, mirror: 0.5 },
  high: { name: "high", cloudScale: 0.5, steps: 56, maxPixels: 5.2e6, mirror: 0.5 },
};

export function pickTier(override: string | null): Tier {
  if (override && TIERS[override]) return TIERS[override];
  const coarse = matchMedia("(pointer: coarse)").matches;
  if (coarse && Math.min(screen.width, screen.height) < 900) return TIERS.mobile;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  return memory >= 8 && cores >= 8 ? TIERS.high : TIERS.standard;
}

export interface Anchor {
  id: string;
  name: string;
  x: number;
  y: number;
  alpha: number;
}

export interface Stats {
  fps: number;
  width: number;
  height: number;
  steps: number;
  cloud: number;
  tier: string;
}

export interface StageOptions {
  canvas: HTMLCanvasElement;
  tier: Tier;
  reducedMotion: boolean;
  adaptive: boolean;
}

type Triple = [number, number, number];

interface Framing {
  pos: Triple;
  target: Triple;
  fov: number;
  /** Half-width, in world units at the target, that must stay in frame. */
  fit: number;
}

/** One framing for a wide screen and one for a tall one; the stage blends by aspect. */
const POSES: { wide: Framing; narrow: Framing }[] = [
  // 登台 · looking east past the colonnade, into the sun over the cloud sea
  {
    wide: { pos: [22, 5, 50], target: [54.4, 6.0, 18.7], fov: 28, fit: 0 },
    narrow: { pos: [20, 5.4, 53], target: [52.5, 4.6, 21], fov: 44, fit: 0 },
  },
  // 月门 · the gate and the moon, pine to the left
  {
    wide: { pos: [-5, 1.7, 40], target: [-5, 6.6, 0], fov: 32, fit: 18.6 },
    narrow: { pos: [0, 1.7, 40], target: [0, 8.2, 0], fov: 46, fit: 13.4 },
  },
  // 观星 · square on to the gate, after dark
  {
    wide: { pos: [0, 1.5, 37], target: [0, 7.6, 0], fov: 32, fit: 13.6 },
    narrow: { pos: [0, 1.5, 37], target: [0, 9.0, 0], fov: 46, fit: 13.2 },
  },
];

/** Where the moon sits in the plane of the gate, and how large: [x, y, radius]. */
const MOON_AT_GATE: Triple = [1.5, 9.0, 5.8];
const MOON_AT_NIGHT: Triple = [5.1, 4.2, 5.2];
const SUN_AZIMUTH = THREE.MathUtils.degToRad(38);

/** Columns of the east wing: x, z. */
const COLUMNS: [number, number][] = [
  [39.3, 40],
  [49.6, 39],
];
/** Three in white before the gate, then the one who came up first, at the edge of the east wing: x, z, turn. */
const FIGURES: Triple[] = [
  [1.7, 3.2, 0.1],
  [3.0, 3.45, 0],
  [4.3, 3.15, -0.12],
  [49.4, 22, -0.8],
];

const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (a: number, b: number, x: number) => smooth(THREE.MathUtils.clamp((x - a) / (b - a), 0, 1));
const rgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);

export class Stage {
  /** 0 → 登台, 1 → 月门, 2 → 观星. Fractions are in between. */
  progress = 0;
  night = 0;
  readonly anchors: Anchor[] = NAMED_STARS.map((star) => ({ id: star.id, name: star.name, x: 0, y: 0, alpha: 0 }));
  readonly stats: Stats = { fps: 0, width: 0, height: 0, steps: 0, cloud: 0, tier: "" };

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cloudScene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.3, 900);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly cloudTarget: THREE.WebGLRenderTarget;
  private readonly water: Reflector;
  private readonly sky: THREE.ShaderMaterial;
  private readonly cloud: THREE.ShaderMaterial;
  private readonly mansions: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly named: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly links: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly mist: THREE.Sprite[] = [];
  private readonly mistMaterial: THREE.SpriteMaterial;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;

  private readonly shared = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uMoon: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
    uNoise: { value: null as THREE.Data3DTexture | null },
  };

  private readonly tier: Tier;
  private readonly reduced: boolean;
  private readonly adaptive: boolean;
  private width = 1;
  private height = 1;
  private deviceRatio = 1;
  private quality = 1;
  private steps: number;
  private cloudScale: number;
  private wide = 1;

  private readonly pointer = new THREE.Vector2();
  private readonly pointerNow = new THREE.Vector2();
  private readonly boost = new Float32Array(NAMED_STARS.length);
  private readonly boostTarget = new Float32Array(NAMED_STARS.length);

  private last = 0;
  private sampleFrames = 0;
  private sampleTime = 0;
  private warmup = 0;
  private slow = 0;

  private readonly basePos = new THREE.Vector3();
  private readonly baseTarget = new THREE.Vector3();
  private readonly poseA = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 32 };
  private readonly poseB = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 32 };
  private readonly scratch = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(options: StageOptions) {
    this.tier = options.tier;
    this.reduced = options.reducedMotion;
    this.adaptive = options.adaptive;
    this.steps = options.tier.steps;
    this.cloudScale = options.tier.cloudScale;
    this.stats.tier = options.tier.name;

    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(1);

    this.shared.uNoise.value = noiseVolume();

    this.cloudTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    const footprint = new THREE.Vector4(
      (FOOTPRINT.x0 + FOOTPRINT.x1) / 2,
      (FOOTPRINT.z0 + FOOTPRINT.z1) / 2,
      (FOOTPRINT.x1 - FOOTPRINT.x0) / 2,
      (FOOTPRINT.z1 - FOOTPRINT.z0) / 2,
    );

    this.cloud = new THREE.ShaderMaterial({
      uniforms: { ...this.shared, uFoot: { value: footprint }, uSteps: { value: this.steps } },
      vertexShader: rayVertex,
      fragmentShader: cloudFragment,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const cloudQuad = new THREE.Mesh(fullscreenTriangle(), this.cloud);
    cloudQuad.frustumCulled = false;
    this.cloudScene.add(cloudQuad);

    this.sky = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uFoot: { value: footprint },
        uClouds: { value: this.cloudTarget.texture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uCloudPx: { value: new THREE.Vector2(1, 1) },
        uDirect: { value: 0 },
        uWaterY: { value: WATER_Y },
        uMoonSize: { value: 0.16 },
      },
      vertexShader: rayVertex,
      fragmentShader: skyFragment,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const skyQuad = new THREE.Mesh(fullscreenTriangle(), this.sky);
    skyQuad.frustumCulled = false;
    skyQuad.renderOrder = -100;
    this.scene.add(skyQuad);

    this.buildTerrace();
    this.buildPine();
    this.buildFigures();

    this.water = this.buildWater();
    this.mistMaterial = this.buildMist();
    this.shadowMaterial = this.buildShadows();
    this.mansions = this.buildMansions();
    const stars = this.buildNamedStars();
    this.named = stars.points;
    this.links = stars.links;

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.6, 1.5);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(gradeShader);
    this.composer.addPass(this.grade);
  }

  // ---- public controls ----------------------------------------------------

  setProgress(value: number) {
    this.progress = THREE.MathUtils.clamp(value, 0, ACT_COUNT - 1);
  }

  /** Pointer in -1..1 on both axes; the camera leans a little toward it. */
  setPointer(x: number, y: number) {
    this.pointer.set(x, y);
  }

  setBoost(id: string, amount: number) {
    const index = NAMED_STARS.findIndex((star) => star.id === id);
    if (index >= 0) this.boostTarget[index] = amount;
  }

  /** Where a world point lands on the page, in CSS pixels, as of the last frame. */
  screenPoint(x: number, y: number, z: number): { x: number; y: number } {
    this.scratch.set(x, y, z).project(this.camera);
    return { x: (this.scratch.x * 0.5 + 0.5) * this.width, y: (-this.scratch.y * 0.5 + 0.5) * this.height };
  }

  resize(width: number, height: number, deviceRatio: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.deviceRatio = deviceRatio;
    this.applySize();
  }

  render(now: number) {
    const elapsed = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.measure(elapsed);

    const time = now / 1000;
    this.shared.uTime.value = this.reduced ? 40 : time;

    const p = this.progress;
    this.night = smoothstep(1.1, 1.82, p);
    this.shared.uNight.value = this.night;

    const elevation = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(8, -15, smoothstep(0, 0.75, this.night)));
    this.shared.uSun.value.set(
      Math.sin(SUN_AZIMUTH) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(SUN_AZIMUTH) * Math.cos(elevation),
    );

    // Camera: blend the two neighbouring framings.
    const index = Math.min(ACT_COUNT - 2, Math.floor(p));
    const f = smooth(THREE.MathUtils.clamp(p - index, 0, 1));
    this.framing(index, this.poseA);
    this.framing(index + 1, this.poseB);
    this.basePos.lerpVectors(this.poseA.pos, this.poseB.pos, f);
    this.baseTarget.lerpVectors(this.poseA.target, this.poseB.target, f);
    this.camera.fov = THREE.MathUtils.lerp(this.poseA.fov, this.poseB.fov, f);
    this.camera.updateProjectionMatrix();

    // The moon is at infinity: fix its direction from the unshifted camera so the pointer gives parallax.
    const drift = smoothstep(1.0, 2.0, p);
    const mx = THREE.MathUtils.lerp(MOON_AT_GATE[0], MOON_AT_NIGHT[0], drift);
    const my = THREE.MathUtils.lerp(MOON_AT_GATE[1], MOON_AT_NIGHT[1], drift);
    const mr = THREE.MathUtils.lerp(MOON_AT_GATE[2], MOON_AT_NIGHT[2], drift);
    this.scratch.set(mx, my, 0).sub(this.basePos);
    const range = this.scratch.length();
    this.shared.uMoon.value.copy(this.scratch).divideScalar(range);
    this.sky.uniforms.uMoonSize.value = mr / range;

    const ease = elapsed > 0 ? 1 - Math.exp(-elapsed * 3.2) : 1;
    this.pointerNow.lerp(this.pointer, this.reduced ? 1 : ease);
    this.camera.position.copy(this.basePos);
    this.camera.lookAt(this.baseTarget);
    this.camera.updateMatrixWorld();
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(this.camera.matrixWorld, 1);
    if (!this.reduced) {
      this.camera.position
        .addScaledVector(this.right, this.pointerNow.x * 1.1)
        .addScaledVector(this.up, this.pointerNow.y * 0.45);
      this.camera.position.y = Math.max(this.camera.position.y, WATER_Y + 0.7);
      this.camera.lookAt(this.baseTarget);
    }

    // Night dressing.
    const show = smoothstep(1.55, 1.95, p);
    this.mansions.material.opacity = smoothstep(1.35, 1.9, p) * 0.85;
    this.mansions.visible = this.mansions.material.opacity > 0.002;
    this.mansions.rotation.z = this.reduced ? 0 : -time * 0.012;
    this.named.material.uniforms.uShow.value = show;
    this.named.visible = show > 0.002;
    this.links.material.opacity = show * 0.3;
    this.links.visible = this.named.visible;
    const boost = this.named.geometry.getAttribute("aBoost") as THREE.BufferAttribute;
    for (let i = 0; i < this.boost.length; i++) {
      this.boost[i] += (this.boostTarget[i] - this.boost[i]) * (elapsed > 0 ? 1 - Math.exp(-elapsed * 9) : 1);
      boost.setX(i, this.boost[i]);
    }
    boost.needsUpdate = true;

    this.mistMaterial.color.setRGB(
      THREE.MathUtils.lerp(0.74, 0.1, this.night),
      THREE.MathUtils.lerp(0.5, 0.14, this.night),
      THREE.MathUtils.lerp(0.33, 0.22, this.night),
    );
    this.shadowMaterial.opacity = 0.5 * (1 - smoothstep(0.08, 0.5, this.night));
    this.shadowMaterial.visible = this.shadowMaterial.opacity > 0.004;
    if (!this.reduced) {
      this.mist.forEach((sprite, i) => {
        sprite.position.x = sprite.userData.x + Math.sin(time * 0.05 + i * 1.7) * 2.2;
      });
    }

    this.grade.uniforms.uTime.value = time;
    this.grade.uniforms.uExposure.value = THREE.MathUtils.lerp(0.84, 1.18, this.night);

    this.renderer.setRenderTarget(this.cloudTarget);
    this.renderer.render(this.cloudScene, this.camera);
    this.renderer.setRenderTarget(null);
    this.composer.render(elapsed);

    this.project(show);
  }

  dispose() {
    this.composer.dispose();
    this.cloudTarget.dispose();
    this.water.dispose();
    this.renderer.dispose();
  }

  // ---- construction ---------------------------------------------------------

  private surface(color: THREE.Color, kind: number, metal: number, gloss: number, centre = new THREE.Vector3()) {
    return new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uColor: { value: color },
        uMetal: { value: metal },
        uGloss: { value: gloss },
        uKind: { value: kind },
        uCentre: { value: centre },
      },
      vertexShader: surfaceVertex,
      fragmentShader: surfaceFragment,
      side: THREE.DoubleSide,
    });
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    return mesh;
  }

  private buildTerrace() {
    const paving = this.surface(rgb(0.30, 0.27, 0.23), 6, 0, 0.4);
    const stone = this.surface(rgb(0.42, 0.36, 0.29), 0, 0, 0.3);
    const gold = this.surface(rgb(1.0, 0.72, 0.33), 0, 1, 0.55);
    const plaster = this.surface(rgb(0.52, 0.17, 0.09), 5, 0, 0.08);

    // Paving behind the pool, and the east wing the colonnade stands on.
    this.add(box(FOOTPRINT.x0, FOOTPRINT.x1, -3, 0, FOOTPRINT.z0, 10), paving);
    this.add(box(14, FOOTPRINT.x1, -3, 0, 10, FOOTPRINT.z1), paving);
    // Broad steps down into the water.
    for (let k = 1; k <= 5; k++) this.add(box(FOOTPRINT.x0, 14, -3, -0.15 * k, 10, 10 + 0.9 * k), stone);

    // The vermilion wall the gate is set against.
    this.add(wallGeometry(FOOTPRINT.x0, -7.5, -3, 48, -1.7, -0.7), plaster);
    this.add(box(-17.4, -16.0, -3, 48, -0.7, -0.05), this.surface(rgb(0.30, 0.10, 0.055), 5, 0, 0.08));

    const centre = new THREE.Vector3(0, GATE.y, 0);
    const ring = this.surface(rgb(1.0, 0.70, 0.30), 1, 1, 0.6, centre);
    for (const geometry of gateGeometries()) this.add(geometry, ring);

    // A low dais and an offering table in front of the gate.
    this.add(box(-9.6, -1.4, 0, 0.2, 1.8, 7.6), stone);
    this.add(box(-8.7, -2.3, 0.2, 0.4, 2.5, 6.9), stone);
    this.add(box(-7.5, -3.5, 0.4, 0.98, 3.9, 5.3), gold);

    // The colonnade over the east wing.
    const height = 12;
    const pillar = pillarGeometries(height);
    for (const [x, z] of COLUMNS) {
      const at = new THREE.Vector3(x, 0, z);
      this.add(pillar.shaft, this.surface(rgb(0.40, 0.42, 0.38), 2, 0, 0.5, at), x, 0, z);
      this.add(pillar.base, this.surface(rgb(0.95, 0.70, 0.36), 4, 1, 0.5, at), x, 0, z);
      this.add(box(-3.9, 3.9, 0, 0.22, -3.9, 3.9), stone, x, 0, z);
    }
    this.add(box(36, 60, height, height + 2, 26, FOOTPRINT.z1), this.surface(rgb(0.2, 0.12, 0.07), 3, 0, 0.5));
  }

  private buildPine() {
    const { limbs, tufts } = pineParts();
    const group = new THREE.Group();
    const bark = this.surface(rgb(0.10, 0.065, 0.045), 0, 0, 0.05);
    for (const geometry of limbs) group.add(new THREE.Mesh(geometry, bark));
    const needles = new THREE.Mesh(
      tufts,
      new THREE.ShaderMaterial({
        uniforms: { ...this.shared, uMap: { value: needleTexture() } },
        vertexShader: tuftVertex,
        fragmentShader: tuftFragment,
        side: THREE.DoubleSide,
        alphaToCoverage: true,
      }),
    );
    needles.frustumCulled = false;
    group.add(needles);
    group.position.set(-13.4, -0.35, 22);
    group.scale.setScalar(0.92);
    this.scene.add(group);
  }

  private buildFigures() {
    const { robe, hair } = figureGeometries();
    const white = this.surface(rgb(0.90, 0.84, 0.74), 0, 0, 0.05);
    const ink = this.surface(rgb(0.07, 0.06, 0.06), 0, 0, 0.05);
    const dark = this.surface(rgb(0.035, 0.03, 0.03), 0, 0, 0.1);
    const place = (x: number, z: number, cloth: THREE.Material, turn: number) => {
      const figure = new THREE.Group();
      for (const geometry of robe) figure.add(new THREE.Mesh(geometry, cloth));
      for (const geometry of hair) figure.add(new THREE.Mesh(geometry, dark));
      figure.position.set(x, 0, z);
      figure.rotation.y = turn;
      this.scene.add(figure);
    };
    FIGURES.forEach(([x, z, turn], i) => place(x, z, i < 3 ? white : ink, turn));
  }

  private buildWater() {
    const geometry = new THREE.PlaneGeometry(14 - FOOTPRINT.x0, FOOTPRINT.z1 - 10);
    const water = new Reflector(geometry, {
      textureWidth: 512,
      textureHeight: 288,
      clipBias: 0.003,
      multisample: 0,
      color: 0xffffff,
      shader: {
        name: "LantaiWater",
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
        vertexShader: waterVertex,
        fragmentShader: waterFragment,
      },
    });
    Object.assign((water.material as THREE.ShaderMaterial).uniforms, this.shared);
    // The Reflector takes its mirror plane from the mesh, so the mesh is what gets laid flat.
    water.rotation.x = -Math.PI / 2;
    water.position.set((FOOTPRINT.x0 + 14) / 2, WATER_Y, (10 + FOOTPRINT.z1) / 2);

    // The mirror pass has no cloud buffer of its own; the sky marches a short version instead.
    const mirror = water.onBeforeRender;
    water.onBeforeRender = (...args) => {
      // Point sprites are sized in pixels, and the mirror buffer has fewer of them.
      const px = this.named.material.uniforms.uPx;
      const full = px.value;
      px.value = full * this.tier.mirror;
      this.sky.uniforms.uDirect.value = 1;
      mirror.apply(water, args);
      this.sky.uniforms.uDirect.value = 0;
      px.value = full;
    };
    this.scene.add(water);
    return water;
  }

  private buildMist() {
    const material = new THREE.SpriteMaterial({
      map: mistTexture(),
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    const spots: [number, number, number, number, number][] = [
      [-13, -0.2, 21.5, 15, 3.2],
      [-7, -0.45, 17, 20, 3.4],
      [-21, -0.3, 15, 22, 4.2],
      [3, -0.5, 13.2, 26, 3.0],
      [-2, -0.5, 26, 18, 2.6],
      [12, -0.45, 19, 20, 3.0],
      [-30, -0.2, 28, 26, 4.5],
      [8, -0.55, 31, 16, 2.2],
    ];
    for (const [x, y, z, w, h] of spots) {
      const sprite = new THREE.Sprite(material);
      sprite.position.set(x, y + h * 0.28, z);
      sprite.scale.set(w, h, 1);
      sprite.userData.x = x;
      sprite.renderOrder = 5;
      this.scene.add(sprite);
      this.mist.push(sprite);
    }
    return material;
  }

  /** Long shadows on the paving while the sun is still up. Each entry: x, z, width, length. */
  private buildShadows() {
    const material = new THREE.MeshBasicMaterial({
      map: shadowTexture(),
      color: 0x000000,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const casters: [number, number, number, number][] = [
      ...COLUMNS.map(([x, z]): [number, number, number, number] => [x, z, 5.4, 30]),
      ...FIGURES.map(([x, z], i): [number, number, number, number] => [x, z, 1.2, i < 3 ? 6.5 : 11]),
    ];
    for (const [x, z, width, length] of casters) {
      const geometry = new THREE.PlaneGeometry(width, length);
      geometry.translate(0, length / 2, 0);
      geometry.rotateX(-Math.PI / 2);
      const mesh = this.add(geometry, material, x, 0.02, z);
      // Laid along the ground, pointing straight away from the sun.
      mesh.rotation.y = Math.PI - SUN_AZIMUTH;
      mesh.renderOrder = 2;
    }
    return material;
  }

  private buildMansions() {
    const material = new THREE.MeshBasicMaterial({
      map: mansionTexture(),
      color: rgb(2.3, 1.75, 0.95),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(GATE.inner, GATE.outer, 160, 1), material);
    mesh.position.set(0, GATE.y, GATE.depth / 2 + 0.03);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    return mesh;
  }

  private buildNamedStars() {
    const position = new Float32Array(NAMED_STARS.length * 3);
    NAMED_STARS.forEach((star, i) => position.set([star.x, star.y, -0.4], i * 3));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("aBoost", new THREE.BufferAttribute(new Float32Array(NAMED_STARS.length), 1));
    const points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: this.shared.uTime,
          uShow: { value: 0 },
          uPx: { value: 64 },
          uTint: { value: rgb(1.9, 1.6, 1.15) },
        },
        vertexShader: starVertex,
        fragmentShader: starFragment,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 7;

    const line = new Float32Array(STAR_LINKS.length * 6);
    STAR_LINKS.forEach(([a, b], i) => {
      line.set([NAMED_STARS[a].x, NAMED_STARS[a].y, -0.4, NAMED_STARS[b].x, NAMED_STARS[b].y, -0.4], i * 6);
    });
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute("position", new THREE.BufferAttribute(line, 3));
    const links = new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({
        color: rgb(1.5, 1.25, 0.8),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    links.renderOrder = 6;
    this.scene.add(links, points);
    return { points, links };
  }

  // ---- framing, size and quality --------------------------------------------

  private framing(index: number, out: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }) {
    const { wide, narrow } = POSES[index];
    const w = this.wide;
    out.pos.set(
      THREE.MathUtils.lerp(narrow.pos[0], wide.pos[0], w),
      THREE.MathUtils.lerp(narrow.pos[1], wide.pos[1], w),
      THREE.MathUtils.lerp(narrow.pos[2], wide.pos[2], w),
    );
    out.target.set(
      THREE.MathUtils.lerp(narrow.target[0], wide.target[0], w),
      THREE.MathUtils.lerp(narrow.target[1], wide.target[1], w),
      THREE.MathUtils.lerp(narrow.target[2], wide.target[2], w),
    );
    out.fov = THREE.MathUtils.lerp(narrow.fov, wide.fov, w);
    const fit = THREE.MathUtils.lerp(narrow.fit, wide.fit, w);
    if (fit <= 0) return;
    // Step back until the subject fits across the frame.
    const distance = out.pos.distanceTo(out.target);
    const half = Math.tan(THREE.MathUtils.degToRad(out.fov) / 2) * (this.width / this.height) * distance;
    if (half < fit) out.pos.sub(out.target).multiplyScalar(fit / half).add(out.target);
  }

  private applySize() {
    const ratio = Math.min(this.deviceRatio, 2);
    const budget = Math.sqrt(this.tier.maxPixels / (this.width * this.height));
    const scale = Math.max(0.5, Math.min(ratio, budget) * this.quality);
    const bw = Math.max(2, Math.floor(this.width * scale));
    const bh = Math.max(2, Math.floor(this.height * scale));

    this.renderer.setSize(bw, bh, false);
    this.composer.setSize(bw, bh);
    const cw = Math.max(2, Math.floor(bw * this.cloudScale));
    const ch = Math.max(2, Math.floor(bh * this.cloudScale));
    this.cloudTarget.setSize(cw, ch);
    this.sky.uniforms.uCloudPx.value.set(1 / cw, 1 / ch);
    this.water.getRenderTarget().setSize(Math.max(2, Math.floor(bw * this.tier.mirror)), Math.max(2, Math.floor(bh * this.tier.mirror)));
    this.sky.uniforms.uRes.value.set(bw, bh);
    this.cloud.uniforms.uSteps.value = this.steps;
    this.named.material.uniforms.uPx.value = bh * 0.085;
    this.grade.uniforms.uAspect.value = this.width / this.height;

    const aspect = this.width / this.height;
    this.wide = smoothstep(0.8, 1.5, aspect);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.stats.width = bw;
    this.stats.height = bh;
    this.stats.steps = this.steps;
    this.stats.cloud = this.cloudScale;
  }

  /** Step quality down when the measured frame rate stays low. It never climbs back, to avoid hunting. */
  private measure(elapsed: number) {
    if (elapsed <= 0 || elapsed > 0.25) return;
    this.sampleFrames++;
    this.sampleTime += elapsed;
    if (this.sampleTime < 1) return;
    const fps = this.sampleFrames / this.sampleTime;
    this.stats.fps = fps;
    this.sampleFrames = 0;
    this.sampleTime = 0;
    this.warmup++;
    if (!this.adaptive || this.warmup < 4) return;
    this.slow = fps < 40 ? this.slow + 1 : 0;
    if (this.slow < 2) return;
    this.slow = 0;
    if (this.steps > 20) this.steps -= 6;
    else if (this.cloudScale > 0.26) this.cloudScale *= 0.8;
    else if (this.quality > 0.6) this.quality *= 0.85;
    else return;
    this.applySize();
  }

  private project(show: number) {
    NAMED_STARS.forEach((star, i) => {
      this.scratch.set(star.x, star.y, -0.4).project(this.camera);
      const anchor = this.anchors[i];
      anchor.x = (this.scratch.x * 0.5 + 0.5) * this.width;
      anchor.y = (-this.scratch.y * 0.5 + 0.5) * this.height;
      anchor.alpha = this.scratch.z < 1 ? show : 0;
    });
  }
}
