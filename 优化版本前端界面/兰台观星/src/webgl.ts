/**
 * The previous real-time terrace, kept behind ?webgl.
 * Loaded only when that switch is present, so the film page does not pull Three.js in.
 */
import { ACT_COUNT, Stage, pickTier } from "./stage/stage";

const query = new URLSearchParams(location.search);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const canvas = document.querySelector<HTMLCanvasElement>("#stage");
if (!canvas) throw new Error("stage");

const stage = new Stage({
  canvas,
  tier: pickTier(query.get("tier")),
  reducedMotion: reduced,
  adaptive: query.get("quality") !== "fixed",
});

function frame(now: number) {
  stage.render(now);
  requestAnimationFrame(frame);
}
stage.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio || 1);
requestAnimationFrame(frame);

void ACT_COUNT;
