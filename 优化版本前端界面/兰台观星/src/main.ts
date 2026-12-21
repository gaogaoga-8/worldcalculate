import Lenis from "lenis";
import "lenis/dist/lenis.css";
import "./style.css";
import { bindGate, clearBooting } from "./gate";
import { bindStarPeek } from "./peek";

const gate = bindGate(document.querySelector("#gate"));
const STILL_FRAMES = 52;

function seekVideo(video: HTMLVideoElement, time: number) {
  if (!Number.isFinite(time)) return Promise.resolve();
  if (Math.abs(video.currentTime - time) < 0.012 && video.readyState >= 2) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("seeked", finish);
      video.removeEventListener("error", finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 380);
    video.addEventListener("seeked", finish);
    video.addEventListener("error", finish);
    video.currentTime = time;
  });
}

/**
 * Scroll is the camera: wheel progress picks a stored frame of the 1080p push.
 * On phones the same video is shown live — frame capture there paints black.
 *
 *   ?hud     frame readout, for lining the button up
 *   ?webgl   previous real-time scene
 */
const query = new URLSearchParams(location.search);
if (query.has("webgl")) {
  void import("./webgl");
} else {
  bootFilm();
}

/** Image-space pins. 观星 is a single point so it does not drift while the camera dollies. */
const MOON_SIDE = { u: 0.498, v: 0.252 };
/** Dark sky just right of 观星, so the caption does not sit on the pale terrace. */
const HINT_SIDE = { u: 0.572, v: 0.268 };
/** Just left of the hanging bell; a short lerp keeps it on the bell as the eaves grow. */
const BELL_SIDE = {
  start: { u: 0.778, v: 0.188 },
  end: { u: 0.758, v: 0.218 },
};
/** Portrait cover: keep the person and the terrace, not only the moon. */
const PHONE_FOCUS = { u: 0.36, v: 0.58 };

function liveFilm() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod|Android|MicroMessenger|HarmonyOS|OpenHarmony/i.test(ua)) return true;
  if (matchMedia("(max-width: 760px)").matches) return true;
  if (matchMedia("(hover: none)").matches && (navigator.maxTouchPoints || 0) > 0) return true;
  return false;
}

function bootFilm() {
  if (liveFilm()) bootLiveFilm();
  else bootStillFilm();
}

function coverBox(
  viewW: number,
  viewH: number,
  mediaW: number,
  mediaH: number,
  anchor = { u: 0.5, v: 0.5 },
) {
  const scale = Math.max(viewW / mediaW, viewH / mediaH);
  const dw = mediaW * scale;
  const dh = mediaH * scale;
  return { scale, dw, dh, x: anchor.u * (viewW - dw), y: anchor.v * (viewH - dh) };
}

function viewportSize() {
  const view = window.visualViewport;
  return {
    width: Math.max(1, Math.round(view?.width ?? innerWidth)),
    height: Math.max(1, Math.round(view?.height ?? innerHeight)),
  };
}

function bootLiveFilm() {
  const video = document.querySelector<HTMLVideoElement>("#source")!;
  const track = document.querySelector<HTMLElement>("#track")!;
  const hot = document.querySelector<HTMLElement>("#star-hot")!;
  const mail = document.querySelector<HTMLButtonElement>("#mail-entry")!;
  const hint = document.querySelector<HTMLElement>("#film-hint")!;
  document.body.classList.add("is-live-film");
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");
  video.setAttribute("x5-playsinline", "true");

  let width = 1;
  let height = 1;
  let ready = false;
  let seeking = false;
  let seekTo = 0;
  let issued = 0;
  let seekTimer = 0;

  const progress = () => {
    const span = Math.max(1, track.offsetHeight - innerHeight);
    return Math.min(1, Math.max(0, scrollY / span));
  };

  function pin(
    el: HTMLElement,
    box: { x: number; y: number; dw: number; dh: number },
    uv: { u: number; v: number },
    hideIfClamped = false,
  ) {
    const rawX = box.x + uv.u * box.dw;
    const rawY = box.y + uv.v * box.dh;
    const clamped = rawX < 20 || rawX > width - 20 || rawY < 20 || rawY > height - 20;
    if (hideIfClamped && clamped) {
      el.hidden = true;
      return;
    }
    const x = Math.min(width - 28, Math.max(28, rawX));
    const y = Math.min(height - 28, Math.max(28, rawY));
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    el.hidden = false;
    el.classList.add("is-ready");
  }

  function layoutButtons(p = 0) {
    const mediaW = video.videoWidth || 1920;
    const mediaH = video.videoHeight || 1088;
    const box = coverBox(width, height, mediaW, mediaH, PHONE_FOCUS);
    pin(hot, box, MOON_SIDE);
    pin(
      mail,
      box,
      {
        u: BELL_SIDE.start.u + (BELL_SIDE.end.u - BELL_SIDE.start.u) * p,
        v: BELL_SIDE.start.v + (BELL_SIDE.end.v - BELL_SIDE.start.v) * p,
      },
      true,
    );
    if (width < 640) {
      hint.style.transform = `translate3d(${(width / 2).toFixed(1)}px, ${(height * 0.78).toFixed(1)}px, 0) translate(-50%, 0)`;
    } else {
      const hx = Math.min(width - 72, Math.max(72, box.x + HINT_SIDE.u * box.dw));
      const hy = Math.min(height - 48, Math.max(36, box.y + HINT_SIDE.v * box.dh));
      hint.style.transform = `translate3d(${hx.toFixed(1)}px, ${hy.toFixed(1)}px, 0) translate(-50%, 0)`;
    }
    if (hint.hidden) {
      hint.hidden = false;
      hint.classList.add("is-ready");
    }
  }

  function resize() {
    const view = viewportSize();
    width = view.width;
    height = view.height;
    if (ready) layoutButtons(progress());
  }

  function scrub(p: number) {
    if (!video.duration || Number.isNaN(video.duration)) return;
    seekTo = p * Math.max(0, video.duration - 0.08);
    if (Math.abs(video.currentTime - seekTo) < 0.04) return;
    if (seeking) return;
    seeking = true;
    issued = seekTo;
    video.currentTime = seekTo;
    window.clearTimeout(seekTimer);
    seekTimer = window.setTimeout(() => {
      seeking = false;
    }, 240);
  }

  video.addEventListener("seeked", () => {
    window.clearTimeout(seekTimer);
    seeking = false;
    if (Math.abs(seekTo - issued) > 0.08) {
      seeking = true;
      issued = seekTo;
      video.currentTime = seekTo;
    }
  });

  function frame() {
    if (ready) {
      const p = progress();
      scrub(p);
      layoutButtons(p);
    }
    requestAnimationFrame(frame);
  }

  async function waitReady() {
    if (video.readyState >= 1) return;
    await new Promise<void>((resolve, reject) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error("load")), { once: true });
    });
  }

  async function wake() {
    try {
      await video.play();
      video.pause();
    } catch {
      hint.textContent = "轻触画面";
      hint.hidden = false;
      hint.classList.add("is-ready");
      await new Promise<void>((resolve) => {
        window.addEventListener(
          "pointerdown",
          () => {
            void video
              .play()
              .then(() => video.pause())
              .finally(() => resolve());
          },
          { once: true },
        );
      });
      hint.textContent = "点击观星，看你的行星系";
    }
  }

  async function start() {
    try {
      gate.set(0.18);
      await waitReady();
      gate.set(0.48);
      await wake();
      gate.set(0.82);
      video.currentTime = 0;
      await seekVideo(video, 0);
      ready = true;
      resize();
      gate.set(1);
    } catch (error) {
      console.error(error);
      document.querySelector<HTMLElement>("#fallback")!.hidden = false;
    } finally {
      clearBooting();
      await gate.done();
    }
  }

  hot.addEventListener("click", () => {
    location.href = "./xingxi.html";
  });
  bindStarPeek(hot, document.querySelector<HTMLCanvasElement>("#star-peek-stage")!);

  history.scrollRestoration = "manual";
  scrollTo(0, 0);
  visualViewport?.addEventListener("resize", resize);
  visualViewport?.addEventListener("scroll", resize);
  addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);
  void start();
}

function bootStillFilm() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const video = document.querySelector<HTMLVideoElement>("#source")!;
  const canvas = document.querySelector<HTMLCanvasElement>("#stage")!;
  const track = document.querySelector<HTMLElement>("#track")!;
  const hot = document.querySelector<HTMLElement>("#star-hot")!;
  const mail = document.querySelector<HTMLButtonElement>("#mail-entry")!;
  const hint = document.querySelector<HTMLElement>("#film-hint")!;
  const surface = canvas.getContext("2d", { alpha: false });
  if (!surface) {
    document.querySelector<HTMLElement>("#fallback")!.hidden = false;
    return;
  }
  const ctx = surface;

  const lenis = reduced ? null : new Lenis({ lerp: 0.1, wheelMultiplier: 0.85, autoRaf: false });
  lenis?.stop();
  const stills: Blob[] = [];
  let bitmap: ImageBitmap | null = null;
  let decoded = -1;
  let token = 0;
  let ready = false;
  let width = 1;
  let height = 1;
  let last = 0;
  let shown = 0;
  let hud: HTMLElement | null = null;

  const progress = () => {
    const span = Math.max(1, track.offsetHeight - innerHeight);
    return Math.min(1, Math.max(0, scrollY / span));
  };

  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (bitmap) draw(bitmap, progress());
  }
  new ResizeObserver(resize).observe(canvas);

  function pin(el: HTMLElement, box: { x: number; y: number; dw: number; dh: number }, uv: { u: number; v: number }) {
    const x = Math.min(width - 28, Math.max(28, box.x + uv.u * box.dw));
    const y = Math.min(height - 28, Math.max(28, box.y + uv.v * box.dh));
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    el.hidden = false;
    el.classList.add("is-ready");
  }

  function draw(image: ImageBitmap, p = 0) {
    const box = coverBox(width, height, image.width, image.height);
    ctx.fillStyle = "#070814";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, box.x, box.y, box.dw, box.dh);
    pin(hot, box, MOON_SIDE);
    pin(mail, box, {
      u: BELL_SIDE.start.u + (BELL_SIDE.end.u - BELL_SIDE.start.u) * p,
      v: BELL_SIDE.start.v + (BELL_SIDE.end.v - BELL_SIDE.start.v) * p,
    });
    const hx = Math.min(width - 72, Math.max(72, box.x + HINT_SIDE.u * box.dw));
    const hy = Math.min(height - 48, Math.max(36, box.y + HINT_SIDE.v * box.dh));
    hint.style.transform = `translate3d(${hx.toFixed(1)}px, ${hy.toFixed(1)}px, 0) translate(-50%, 0)`;
    if (hint.hidden) {
      hint.hidden = false;
      hint.classList.add("is-ready");
    }
  }

  function show(index: number) {
    if (!stills.length) return;
    const i = Math.min(stills.length - 1, Math.max(0, Math.round(index)));
    if (i === decoded && bitmap) {
      draw(bitmap, progress());
      return;
    }
    const stamp = ++token;
    decoded = i;
    void createImageBitmap(stills[i]).then((next) => {
      if (stamp !== token) {
        next.close();
        return;
      }
      bitmap?.close();
      bitmap = next;
      draw(next, progress());
    });
    if (hud) hud.textContent = `${i + 1} / ${stills.length}`;
  }

  function frame(now: number) {
    const elapsed = last ? Math.min(0.08, (now - last) / 1000) : 0;
    last = now;
    lenis?.raf(now);
    if (ready && stills.length) {
      const p = progress();
      const target = p * (stills.length - 1);
      const ease = reduced || elapsed <= 0 ? 1 : 1 - Math.exp(-elapsed * 8);
      shown += (target - shown) * ease;
      show(shown);
    }
    requestAnimationFrame(frame);
  }

  const cap = document.createElement("canvas");
  const capCtx = cap.getContext("2d", { alpha: false })!;

  async function grabFrame(): Promise<Blob> {
    if (cap.width !== video.videoWidth || cap.height !== video.videoHeight) {
      cap.width = video.videoWidth;
      cap.height = video.videoHeight;
    }
    capCtx.drawImage(video, 0, 0, cap.width, cap.height);
    const blob = await new Promise<Blob | null>((resolve) => cap.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) throw new Error("frame");
    return blob;
  }

  async function capture(): Promise<Blob[]> {
    try {
      await video.play();
      video.pause();
    } catch {
      /* muted autoplay may still allow draws after metadata */
    }
    const duration = Math.max(0.05, (video.duration || 1) - 0.05);
    const out: Blob[] = [];
    for (let i = 0; i < STILL_FRAMES; i++) {
      await seekVideo(video, (i / (STILL_FRAMES - 1)) * duration);
      try {
        out.push(await grabFrame());
      } catch {
        /* skip a missed frame rather than freeze the walk */
      }
      gate.set(0.18 + 0.74 * ((i + 1) / STILL_FRAMES));
    }
    return out;
  }

  async function start() {
    try {
      gate.set(0.12);
      if (video.readyState < 1) {
        await new Promise<void>((resolve, reject) => {
          video.addEventListener("loadedmetadata", () => resolve(), { once: true });
          video.addEventListener("error", () => reject(new Error("load")), { once: true });
        });
      }
      gate.set(0.18);
      const rest = await capture();
      if (rest.length) {
        stills.length = 0;
        stills.push(...rest);
        decoded = -1;
      } else {
        await seekVideo(video, 0);
        stills.push(await grabFrame());
      }
      ready = true;
      resize();
      show(0);
      gate.set(1);
      lenis?.start();
    } catch (error) {
      console.error(error);
      document.querySelector<HTMLElement>("#fallback")!.hidden = false;
    } finally {
      clearBooting();
      await gate.done();
      lenis?.start();
    }
  }

  if (query.has("hud")) {
    hud = document.createElement("aside");
    hud.id = "hud";
    document.body.append(hud);
  }

  hot.addEventListener("click", () => {
    location.href = "./xingxi.html";
  });
  bindStarPeek(hot, document.querySelector<HTMLCanvasElement>("#star-peek-stage")!);

  history.scrollRestoration = "manual";
  scrollTo(0, 0);
  resize();
  requestAnimationFrame(frame);
  void start();
}
