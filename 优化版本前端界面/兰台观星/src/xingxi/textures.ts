import * as THREE from "three";

export function hash(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

export function softDisc(): THREE.Texture {
  const el = document.createElement("canvas");
  el.width = 64;
  el.height = 64;
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("2d");
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.55, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export async function tryLoadImageData(url: string): Promise<ImageData | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  }
}

export function sampleImage(data: ImageData, u: number, v: number, target: THREE.Color) {
  const x = Math.max(0, Math.min(data.width - 1, Math.floor(((u % 1) + 1) % 1 * data.width)));
  const y = Math.max(0, Math.min(data.height - 1, Math.floor((1 - Math.max(0, Math.min(1, v))) * (data.height - 1))));
  const i = (y * data.width + x) * 4;
  target.setRGB(data.data[i] / 255, data.data[i + 1] / 255, data.data[i + 2] / 255);
}
