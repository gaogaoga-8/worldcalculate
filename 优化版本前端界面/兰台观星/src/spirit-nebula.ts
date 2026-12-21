import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { sampleSpirit, spiritOf } from "./spirit";
import { softDisc } from "./xingxi/textures";

const VERT = /* glsl */ `
attribute float aSize;
attribute float aTw;
attribute float aPh;
attribute vec3 aColor;
uniform float uTime;
uniform float uHeight;
varying vec3 vColor;

void main() {
  float pulse = 0.78 + 0.22 * (0.5 + 0.5 * sin(uTime * aTw + aPh));
  vColor = aColor * pulse;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uHeight / max(3.4, -mv.z), 0.45, 9.0);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec3 vColor;

void main() {
  vec4 sprite = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(vColor * sprite.rgb, sprite.a);
}
`;

function hash(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

export class SpiritNebula {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(46, 1, 0.05, 40);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly group = new THREE.Group();
  private readonly disc: THREE.Texture;
  private readonly clock = new THREE.Clock();
  private readonly target = new THREE.Vector3(0, 0.02, 0);
  private raf = 0;
  private width = 1;
  private height = 1;
  private yaw = 0.95;
  private pitch = 0.18;
  private yawTarget = 0.95;
  private pitchTarget = 0.18;
  private dragging = false;
  private dead = false;

  constructor(private readonly canvas: HTMLCanvasElement, mbti: string) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x05060c, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.disc = softDisc();
    this.scene.add(this.group);
    const mobile = matchMedia("(max-width: 720px), (pointer: coarse)").matches;
    this.addField(mbti, mobile ? 18000 : 42000, 0.042, 0.16);
    this.addField(mbti, mobile ? 1400 : 2600, 0.72, 0.012, 80000);
    const pass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.18, 0.32, 0.22);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(pass);
    this.composer.addPass(this.bloom);
    this.resize();
    this.tick();
  }

  private addField(mbti: string, count: number, size: number, brightness: number, seed = 41397) {
    const { positions, density } = sampleSpirit(mbti, count, seed);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const tw = new Float32Array(count);
    const ph = new Float32Array(count);
    const dense = new THREE.Color("#1885ff");
    const sparse = new THREE.Color("#ffb380");
    const cloud = new THREE.Color("#ffdace");
    const mix = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const t = Math.min(1, density[i] * 1.15);
      if (size > 0.4) mix.copy(cloud).multiplyScalar(0.55 + t * 0.2);
      else mix.copy(dense).lerp(sparse, t);
      colors[i * 3] = mix.r * brightness;
      colors[i * 3 + 1] = mix.g * brightness;
      colors[i * 3 + 2] = mix.b * brightness;
      sizes[i] = size * (0.65 + hash(i + seed) * 0.9);
      tw[i] = 0.35 + hash(i * 3.1 + seed) * 1.4;
      ph[i] = hash(i * 5.7 + seed) * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aTw", new THREE.BufferAttribute(tw, 1));
    geo.setAttribute("aPh", new THREE.BufferAttribute(ph, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHeight: { value: 900 },
        uMap: { value: this.disc },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    this.group.add(points);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setSize(this.width, this.height);
    this.bloom.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.group.traverse((obj) => {
      const mat = (obj as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if (mat?.uniforms?.uHeight) mat.uniforms.uHeight.value = this.height;
    });
  }

  drag(dx: number, dy: number) {
    this.dragging = true;
    this.yawTarget += dx * 0.005;
    this.pitchTarget = THREE.MathUtils.clamp(this.pitchTarget + dy * 0.0034, -0.42, 0.72);
  }

  release() {
    this.dragging = false;
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.group.traverse((obj) => {
      const points = obj as THREE.Points;
      points.geometry?.dispose();
      const mat = points.material as THREE.Material | undefined;
      mat?.dispose();
    });
    this.disc.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }

  private pose() {
    const el = this.pitch;
    const az = this.yaw;
    const dist = 3.35;
    this.camera.position.set(
      Math.sin(az) * Math.cos(el) * dist,
      Math.sin(el) * dist + 0.08,
      Math.cos(az) * Math.cos(el) * dist,
    );
    this.camera.lookAt(this.target);
  }

  private tick = () => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    if (!this.dragging) this.yawTarget += dt * 0.12;
    this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 6);
    this.pitch += (this.pitchTarget - this.pitch) * Math.min(1, dt * 6);
    this.pose();
    this.group.traverse((obj) => {
      const mat = (obj as THREE.Points).material as THREE.ShaderMaterial | undefined;
      if (mat?.uniforms?.uTime) mat.uniforms.uTime.value = t;
    });
    this.composer.render();
  };
}

export function bindSpirit(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
  const title = root.querySelector<HTMLElement>("#spirit-title")!;
  const note = root.querySelector<HTMLElement>("#spirit-note")!;
  const back = root.querySelector<HTMLButtonElement>("#spirit-back")!;
  const go = root.querySelector<HTMLButtonElement>("#spirit-go")!;
  let nebula: SpiritNebula | null = null;
  let press: { x: number; y: number } | null = null;
  const observers: { confirm?: () => void; back?: () => void } = {};

  const hide = () => {
    root.hidden = true;
    nebula?.dispose();
    nebula = null;
  };

  const show = (mbti: string, noteText?: string) => {
    const kind = spiritOf(mbti);
    title.textContent = `${kind.id} · ${kind.label}`;
    if (note) {
      note.textContent = noteText ?? `这是按你的人格凝成的${kind.label}星云。确认后进入七政。`;
    }
    nebula?.dispose();
    root.hidden = false;
    requestAnimationFrame(() => {
      nebula = new SpiritNebula(canvas, kind.id);
    });
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!press) return;
    nebula?.drag(event.clientX - press.x, event.clientY - press.y);
    press = { x: event.clientX, y: event.clientY };
  });
  const end = () => {
    press = null;
    nebula?.release();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  window.addEventListener("resize", () => nebula?.resize());
  back.addEventListener("click", () => {
    if (observers.back) observers.back();
    else hide();
  });
  go.addEventListener("click", () => observers.confirm?.());

  return {
    show,
    hide,
    onConfirm(fn: () => void) {
      observers.confirm = fn;
    },
    onBack(fn: () => void) {
      observers.back = fn;
    },
  };
}
