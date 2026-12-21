/** Additive point sprites: Kepler shear on discs, independent twinkle on field stars. */

export const POINT_VERT = /* glsl */ `
attribute float aRadius;
attribute float aAngle;
attribute float aY;
attribute float aTw;
attribute float aPh;
attribute float aSize;
attribute vec3 aColor;
uniform float uTime;
uniform float uSpin;
uniform float uHeight;
uniform float uGain;
varying vec3 vColor;

void main() {
  float w = pow(max(aRadius, 0.18), 1.5);
  float ang = aAngle + uTime * uSpin / w;
  vec3 pos = vec3(cos(ang) * aRadius, aY, sin(ang) * aRadius);
  float pulse = 0.78 + 0.22 * (0.5 + 0.5 * sin(uTime * aTw + aPh));
  vColor = aColor * pulse * uGain;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = clamp(aSize * uHeight / max(4.0, -mv.z), 0.5, 4.2);
  gl_Position = projectionMatrix * mv;
}
`;

export const STAR_VERT = /* glsl */ `
attribute float aTw;
attribute float aPh;
attribute float aSize;
attribute vec3 aColor;
uniform float uTime;
uniform float uHeight;
varying vec3 vColor;

void main() {
  float wave = 0.5 + 0.5 * sin(uTime * aTw + aPh);
  float pulse = 0.28 + 0.72 * pow(wave, 1.35);
  vColor = aColor * pulse;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uHeight / max(4.0, -mv.z), 0.55, 5.5);
  gl_Position = projectionMatrix * mv;
}
`;

export const POINT_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec3 vColor;

void main() {
  vec4 sprite = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(vColor * sprite.rgb, sprite.a);
}
`;
