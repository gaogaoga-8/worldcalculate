/**
 * Every material in the scene reads the same sky. `skyChunk` is the single description of
 * the light at a given hour, so stone, gold, water and cloud all change together at dusk.
 */
export const skyChunk = /* glsl */ `
precision highp sampler3D;
uniform highp sampler3D uNoise;
uniform float uTime;
uniform float uNight;
uniform vec3 uSun;
uniform vec3 uMoon;

// Value noise read from a tiling 64^3 texture: one fetch per octave.
float n3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) / 64.0, 0.0).r;
}

float sunUp() {
  return smoothstep(-0.09, 0.05, uSun.y);
}

vec3 sunLight() {
  return vec3(1.70, 0.82, 0.34) * sunUp() * (1.0 - smoothstep(0.25, 0.62, uNight));
}

vec3 moonLight() {
  return vec3(0.40, 0.50, 0.72) * smoothstep(0.35, 1.0, uNight) * 0.6;
}

vec3 skyBase(vec3 d) {
  float up = max(d.y, 0.0);
  float k = pow(1.0 - up, 5.0);
  float az = dot(normalize(d.xz + vec2(1e-4)), normalize(uSun.xz)) * 0.5 + 0.5;
  az *= az;

  // Scene-linear values, chosen against the filmic curve in the grade pass: they look far
  // more orange here than they do on screen.
  vec3 zenith = vec3(0.21, 0.20, 0.24);
  vec3 horizon = mix(vec3(0.50, 0.35, 0.28), vec3(1.02, 0.50, 0.24), az);
  vec3 day = mix(zenith, horizon, k);
  day = mix(day, horizon, 0.3 * (1.0 - up));
  float s = max(dot(d, uSun), 0.0);
  day += vec3(1.5, 0.76, 0.30) * (pow(s, 9.0) * 0.22 + pow(s, 160.0) * 0.8) * sunUp();

  vec3 night = mix(vec3(0.006, 0.010, 0.028), vec3(0.030, 0.048, 0.100), k);
  float m = max(dot(d, uMoon), 0.0);
  night += vec3(0.10, 0.13, 0.20) * (pow(m, 24.0) * 0.45 + pow(m, 300.0) * 0.8);

  // The afterglow stays on the horizon for a while after the sun is gone.
  vec3 glow = vec3(0.62, 0.25, 0.20) * k * az * sin(3.14159 * clamp(uNight, 0.0, 1.0));
  return mix(day, night, uNight) + glow * 0.55;
}
`;

/** Volumetric cloud sea. The terrace footprint keeps cloud from rising in front of geometry. */
export const cloudChunk = /* glsl */ `
uniform vec4 uFoot;

float cloudTop(vec2 xz) {
  float low = n3(vec3(xz.x * 0.0045 + 3.1, 0.5, xz.y * 0.0045 + uTime * 0.0015));
  float mid = n3(vec3(xz.x * 0.011, 7.3, xz.y * 0.011));
  float roll = smoothstep(0.32, 0.74, 0.6 * low + 0.4 * mid);
  // A rolling sea well below the terrace, so the eye looks down on its tops...
  float top = mix(-27.0, -8.0, roll);
  // ...banked up to eye level behind the moon gate...
  float bank = smoothstep(-4.0, -46.0, xz.y) * (1.0 - smoothstep(34.0, 80.0, abs(xz.x)));
  top = mix(top, mix(2.0, 15.0, roll), bank);
  // ...and one thunderhead standing in the east.
  float tower = 1.0 - smoothstep(0.2, 1.0, length((xz - vec2(214.0, -94.0)) / vec2(46.0, 52.0)));
  top += tower * (40.0 + 50.0 * mid);
  // Billows stand up to 15 above "top", so inside the terrace it sits that far under the water.
  vec2 f = max(abs(xz - uFoot.xy) - uFoot.zw, 0.0);
  return min(top, mix(-16.0, 30.0, smoothstep(0.0, 28.0, length(f))));
}

// Unclamped: negative above the cloud surface, so differences still mean something there.
float cloudDensity(vec3 p, float top, int octaves) {
  vec3 q = p * 0.021 + vec3(uTime * 0.006, 0.0, uTime * 0.002);
  float f = 0.0;
  float a = 0.5;
  float w = 0.0;
  for (int i = 0; i < octaves; i++) {
    f += a * n3(q);
    w += a;
    q = q * 2.07 + vec3(11.3, 5.1, 7.7);
    a *= 0.56;
  }
  return (f / w - 0.5) * 2.4 - (p.y - top) * 0.05;
}

/**
 * The cloud is a soft-skinned surface, so the march strides by how far the skin still is
 * (the density is close to a scaled distance), then takes short steps through the skin.
 * That keeps the billows crisp at any range for a few dozen samples.
 */
vec4 marchClouds(vec3 ro, vec3 rd, int steps, float jitter, float tMin) {
  const float CEILING = 112.0;
  float t0 = tMin;
  float t1 = 760.0;
  if (rd.y > 1e-4) {
    if (ro.y > CEILING) return vec4(0.0);
    t1 = min(t1, (CEILING - ro.y) / rd.y);
  } else if (ro.y > CEILING) {
    t0 = max(t0, (CEILING - ro.y) / min(rd.y, -1e-4));
  }
  if (t1 <= t0) return vec4(0.0);

  // Nothing floats over the terrace: begin where the ray leaves its footprint or dips under the floor.
  vec3 from = ro + rd * t0;
  vec2 lo = uFoot.xy - uFoot.zw;
  vec2 hi = uFoot.xy + uFoot.zw;
  if (from.y > -1.0 && all(greaterThan(from.xz, lo)) && all(lessThan(from.xz, hi))) {
    vec2 heading = step(0.0, rd.xz);
    vec2 across = (mix(lo, hi, heading) - from.xz) / (rd.xz + (heading * 2.0 - 1.0) * 1e-5);
    float under = rd.y < -1e-4 ? (-1.0 - from.y) / rd.y : 1e5;
    t0 += min(min(across.x, across.y), under);
    if (t1 <= t0) return vec4(0.0);
  }

  float night = smoothstep(0.3, 0.9, uNight);
  vec3 L = normalize(mix(vec3(uSun.x, max(uSun.y, 0.04), uSun.z), uMoon, night));
  vec3 lit = mix(vec3(1.25, 0.64, 0.31) * mix(0.55, 1.0, sunUp()), vec3(0.20, 0.25, 0.37), night);
  vec3 shade = mix(vec3(0.14, 0.085, 0.075), vec3(0.012, 0.020, 0.046), night);
  vec3 haze = skyBase(normalize(vec3(rd.x, 0.03, rd.z))) * 0.9;
  float toward = pow(max(dot(rd, L), 0.0), 48.0);
  // The key light for shaping is lifted well above the real sun: crowns lit, hollows in shade.
  vec3 K = normalize(vec3(L.x, L.y + 0.5, L.z));

  float t = t0 + jitter * max(0.7, t0 * 0.045);
  float last = 0.0;
  bool unfinished = true;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < steps; i++) {
    if (t > t1 || sum.a > 0.985) {
      unfinished = false;
      break;
    }
    vec3 p = ro + rd * t;
    float top = cloudTop(p.xz);
    float fine = max(0.7, t * 0.045);
    float dt = fine;
    float clear = p.y - top - 15.0;
    if (clear > 0.0) {
      // Open air above the layer. The cap keeps a rising bank from being stepped over.
      dt = max(fine, min(clear * 0.8, t * 0.2));
    } else {
      float d = cloudDensity(p, top, 5);
      if (d > 0.0) {
        if (sum.a < 0.01 && last > 1.4) {
          // First contact after a long stride: back up onto the skin.
          float back = last;
          for (int k = 0; k < 3; k++) {
            back *= 0.5;
            vec3 pm = ro + rd * (t - back);
            float tm = cloudTop(pm.xz);
            float dm = cloudDensity(pm, tm, 5);
            if (dm > 0.0) {
              t -= back;
              p = pm;
              top = tm;
              d = dm;
            }
          }
        }
        // Thinner toward the light means this side faces it...
        float dl = cloudDensity(p + K * 7.0, top, 3);
        // ...and the crowns of the billows catch more of it than the hollows between them.
        float dif = clamp((d - dl) * 2.4 + 0.04 + (p.y - top) * 0.016, 0.0, 1.0);
        float body = min(d * 5.0, 1.0);
        vec3 c = mix(shade, lit, dif);
        c += lit * toward * (1.0 - body) * 0.8;
        c = mix(c, haze, 1.0 - exp(-t * 0.0008));
        dt = max(0.7, t * 0.02);
        float a = 1.0 - exp(-body * dt * 1.6);
        sum.rgb += c * a * (1.0 - sum.a);
        sum.a += a * (1.0 - sum.a);
      } else {
        dt = max(fine, -d * 10.0);
      }
    }
    last = dt;
    t += dt;
  }
  if (unfinished && rd.y < 0.0) {
    // Out of samples over an endless sea: what is left is cloud too far away to have a shape.
    vec3 c = mix(mix(shade, lit, 0.4), haze, 1.0 - exp(-t * 0.0008));
    sum.rgb += c * (1.0 - sum.a);
    sum.a = 1.0;
  }
  return sum;
}

float ditherAt(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`;

/** Full-screen triangle that hands each pixel its world-space view ray. */
export const rayVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  // Only rows 0, 1 and 3 of the projection are read, so an oblique clip plane does not skew the ray.
  vec3 v = vec3(
    (position.x + projectionMatrix[2][0]) / projectionMatrix[0][0],
    (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1],
    -1.0);
  vDir = transpose(mat3(viewMatrix)) * v;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const cloudFragment = /* glsl */ `
${skyChunk}
${cloudChunk}
uniform int uSteps;
varying vec3 vDir;
void main() {
  vec3 rd = normalize(vDir);
  gl_FragColor = marchClouds(cameraPosition, rd, uSteps, ditherAt(gl_FragCoord.xy), 8.0);
}
`;

export const skyFragment = /* glsl */ `
${skyChunk}
${cloudChunk}
uniform sampler2D uClouds;
uniform vec2 uRes;
uniform vec2 uCloudPx;
uniform float uDirect;
uniform float uWaterY;
uniform float uMoonSize;
varying vec3 vDir;

float hash1(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

float starField(vec3 d, float scale, float keep) {
  vec3 p = d * scale;
  vec3 i = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash1(i);
  vec3 o = vec3(hash1(i + 17.0), hash1(i + 31.0), hash1(i + 53.0)) - 0.5;
  float dist = length(f - o * 0.7);
  float size = 0.035 + 0.06 * pow(hash1(i + 71.0), 6.0);
  float twinkle = 0.72 + 0.28 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
  return step(keep, h) * smoothstep(size, 0.0, dist) * twinkle;
}

float craters(vec3 s, float scale) {
  vec3 p = s * scale;
  vec3 base = floor(p - 0.5);
  float acc = 0.0;
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) for (int z = 0; z < 2; z++) {
    vec3 cell = base + vec3(float(x), float(y), float(z));
    float h = hash1(cell);
    if (h < 0.42) continue;
    vec3 centre = cell + 0.5 + (vec3(hash1(cell + 3.0), hash1(cell + 9.0), hash1(cell + 27.0)) - 0.5) * 0.6;
    float r = 0.12 + 0.30 * hash1(cell + 81.0);
    float x1 = length(p - centre) / r;
    acc += (smoothstep(0.72, 1.0, x1) - smoothstep(1.0, 1.28, x1)) * 0.10;
    acc -= (1.0 - smoothstep(0.0, 0.92, x1)) * 0.07;
  }
  return acc;
}

vec3 withMoon(vec3 col, vec3 d) {
  float c = dot(d, uMoon);
  if (c < 0.2) return col;
  vec3 right = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, uMoon);
  vec2 q = vec2(dot(d, right), dot(d, up)) / (c * uMoonSize);
  float r = length(q);
  if (r > 1.0) return col;
  float edge = 1.0 - smoothstep(0.985, 1.0, r);
  vec3 n = vec3(q, sqrt(max(1.0 - r * r, 0.0)));
  vec3 s = vec3(n.x * 0.94 - n.z * 0.34, n.y, n.x * 0.34 + n.z * 0.94);

  float seas = n3(s * 1.7 + 4.0) * 0.6 + n3(s * 3.6 + 9.0) * 0.4;
  float maria = smoothstep(0.44, 0.60, seas);
  float fine = n3(s * 9.0) * 0.6 + n3(s * 21.0) * 0.4;
  float albedo = mix(0.96, 0.60, maria) * (0.84 + 0.32 * fine);
  albedo += craters(s, 4.0) + craters(s, 9.0) * 0.6;

  float lit = smoothstep(-0.10, 0.34, dot(n, normalize(vec3(0.60, 0.16, 0.78))));
  lit *= 0.72 + 0.28 * n.z;
  float haze = smoothstep(-0.03, 0.12, d.y);
  vec3 tint = mix(vec3(1.00, 0.60, 0.38), vec3(1.05, 0.98, 0.84), uNight);
  vec3 m = tint * albedo * mix(1.0, 0.9, uNight);
  // The unlit limb stays the colour of the sky in front of it, as a daytime moon does.
  col = mix(col, col * mix(0.86, 1.0, uNight) + vec3(0.02, 0.025, 0.035) * uNight, edge);
  return mix(col, m, edge * lit * haze);
}

void main() {
  vec3 rd = normalize(vDir);
  vec3 col = skyBase(rd);
  float above = smoothstep(-0.02, 0.06, rd.y);

  float s = max(dot(rd, uSun), 0.0);
  col += vec3(6.0, 4.0, 2.2) * smoothstep(0.99955, 0.99985, s) * sunUp() * (1.0 - uNight);

  // High thin cloud, drawn along the wind.
  vec2 w = rd.xz / (rd.y + 0.14);
  float wisp = n3(vec3(w.x * 0.9 + uTime * 0.004, 2.0, w.y * 2.6)) * 0.6
    + n3(vec3(w.x * 2.1, 5.0, w.y * 6.0)) * 0.4;
  float cirrus = smoothstep(0.44, 0.78, wisp) * smoothstep(0.03, 0.15, rd.y);
  // Lit through near the sun, a grey-brown bar across the sky away from it.
  vec3 cirrusDay = mix(vec3(0.30, 0.22, 0.19), skyBase(normalize(vec3(rd.x, 0.05, rd.z))) * 1.2, pow(s, 6.0));
  vec3 cirrusColor = mix(cirrusDay, vec3(0.10, 0.13, 0.20), uNight);
  col = mix(col, cirrusColor, cirrus * mix(0.62, 0.22, uNight));

  if (uNight > 0.02) {
    vec3 axis = normalize(vec3(0.55, 0.50, 0.67));
    float band = exp(-pow(dot(rd, axis) / 0.24, 2.0));
    float dust = n3(rd * 5.0 + 2.0) * 0.6 + n3(rd * 12.0) * 0.4;
    float stars = starField(rd, 90.0, 0.55 - band * 0.25) + starField(rd, 190.0, 0.62 - band * 0.3) * 0.7;
    vec3 heaven = vec3(0.85, 0.90, 1.0) * stars * 1.5;
    heaven += vec3(0.30, 0.36, 0.52) * band * smoothstep(0.35, 0.75, dust) * 0.32;
    col += heaven * above * smoothstep(0.25, 1.0, uNight) * (1.0 - cirrus * 0.7);
  }

  col = withMoon(col, rd);

  vec4 cloud;
  if (uDirect > 0.5) {
    // Mirror pass: the eye is below the water, so start marching where the ray leaves it.
    float t0 = rd.y > 1e-3 ? (uWaterY - cameraPosition.y) / rd.y : 8.0;
    cloud = marchClouds(cameraPosition, rd, 22, ditherAt(gl_FragCoord.xy), max(t0, 8.0));
  } else {
    // Five taps of the half-size buffer: enough to melt the march dither into the cloud.
    vec2 uv = gl_FragCoord.xy / uRes;
    cloud = texture2D(uClouds, uv) * 0.4
      + (texture2D(uClouds, uv + uCloudPx) + texture2D(uClouds, uv - uCloudPx)
      + texture2D(uClouds, uv + uCloudPx * vec2(1.0, -1.0)) + texture2D(uClouds, uv + uCloudPx * vec2(-1.0, 1.0))) * 0.15;
  }
  col = col * (1.0 - cloud.a) + cloud.rgb;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const surfaceVertex = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/**
 * One lit surface for everything built: uKind picks the carving.
 * 0 plain · 1 moon-gate ridges · 2 fluted marble · 3 coffered ceiling · 4 carved gold · 5 plaster · 6 polished paving
 */
export const surfaceFragment = /* glsl */ `
${skyChunk}
uniform vec3 uColor;
uniform float uMetal;
uniform float uGloss;
uniform int uKind;
uniform vec3 uCentre;
varying vec3 vWorld;
varying vec3 vNormal;

vec3 lightOne(vec3 N, vec3 V, vec3 L, vec3 colour, vec3 albedo, vec3 F0, float gloss, float metal) {
  float ndl = dot(N, L);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), mix(10.0, 260.0, gloss)) * mix(0.12, 2.4, gloss);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * pow(max(dot(-V, L), 0.0), 2.0);
  return colour * (albedo * max(ndl, 0.0) * (1.0 - metal)
    + F0 * spec * smoothstep(-0.2, 0.1, ndl)
    + mix(albedo, F0, metal) * rim * 0.7);
}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 albedo = uColor;
  float metal = uMetal;
  float gloss = uGloss;
  float occlusion = 1.0;

  if (uKind == 1) {
    vec3 rel = vWorld - uCentre;
    float r = length(rel.xy);
    vec3 radial = vec3(rel.xy / max(r, 1e-3), 0.0);
    float face = smoothstep(0.5, 0.9, abs(N.z));
    float ridge = r * 5.6 * 6.2832;
    float across = vWorld.z * 3.2 * 6.2832;
    N = normalize(N + radial * cos(ridge) * 0.62 * face + vec3(0.0, 0.0, 1.0) * cos(across) * 0.55 * (1.0 - face));
    occlusion = mix(0.66 + 0.34 * (0.5 + 0.5 * sin(across)), 0.62 + 0.38 * (0.5 + 0.5 * sin(ridge)), face);
    occlusion *= smoothstep(-1.0, 2.5, vWorld.y) * 0.4 + 0.6;
  } else if (uKind == 2) {
    float angle = atan(vWorld.z - uCentre.z, vWorld.x - uCentre.x);
    vec3 tangent = normalize(vec3(-sin(angle), 0.0, cos(angle)));
    N = normalize(N + tangent * cos(angle * 28.0) * 0.20);
    float vein = n3(vec3(vWorld.x * 0.5, vWorld.y * 0.16, vWorld.z * 0.5) + n3(vWorld * 0.7) * 1.6);
    albedo *= 0.72 + 0.5 * vein;
  } else if (uKind == 3) {
    vec2 g = abs(fract(vWorld.xz / 3.4) - 0.5);
    float beam = smoothstep(0.36, 0.40, max(g.x, g.y));
    float inner = smoothstep(0.20, 0.23, max(g.x, g.y)) * (1.0 - beam);
    albedo = mix(vec3(0.16, 0.09, 0.05), vec3(0.95, 0.66, 0.28), beam * 0.85 + inner * 0.35);
    metal = beam;
    occlusion = 0.55 + 0.45 * beam;
  } else if (uKind == 4) {
    // Gadrooned mouldings: upright ribs round each tier, with a little hammering in the metal.
    float angle = atan(vWorld.z - uCentre.z, vWorld.x - uCentre.x);
    vec3 tangent = normalize(vec3(-sin(angle), 0.0, cos(angle)));
    float rib = angle * 44.0;
    float e = 0.05;
    float h0 = n3(vWorld * 7.0);
    vec3 grad = vec3(n3(vWorld * 7.0 + vec3(e, 0.0, 0.0)) - h0, n3(vWorld * 7.0 + vec3(0.0, e, 0.0)) - h0,
      n3(vWorld * 7.0 + vec3(0.0, 0.0, e)) - h0) / e;
    N = normalize(N + tangent * cos(rib) * 0.34 - grad * 0.07);
    occlusion = (0.62 + 0.38 * (0.5 + 0.5 * sin(rib))) * (0.8 + 0.2 * h0);
  } else if (uKind == 5) {
    albedo *= 0.80 + 0.36 * n3(vec3(vWorld.x * 0.35, vWorld.y * 0.12, vWorld.z * 0.35));
    occlusion = 0.62 + 0.38 * smoothstep(0.0, 9.0, vWorld.y);
  } else if (uKind == 6) {
    vec2 seam = abs(fract(vWorld.xz / 6.0) - 0.5);
    float joint = smoothstep(0.492, 0.498, max(seam.x, seam.y));
    albedo *= 0.86 + 0.22 * n3(vec3(vWorld.xz * 0.22, 1.0).xzy) - joint * 0.18;
    gloss *= 1.0 - joint * 0.6;
  }

  vec3 F0 = mix(vec3(0.04), albedo, metal);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  // A rough surface never turns into a mirror at a glancing angle.
  vec3 F = F0 + (max(vec3(gloss), F0) - F0) * fresnel;

  vec3 ambient = skyBase(normalize(N + vec3(0.0, 0.45, 0.0))) * 0.62
    + skyBase(vec3(N.x, 0.08, N.z)) * 0.22;
  vec3 R = reflect(-V, N);
  vec3 env = skyBase(normalize(vec3(R.x, abs(R.y) + 0.03, R.z)));

  vec3 col = albedo * ambient * (1.0 - metal) + F * env * mix(0.30, 1.0, gloss);
  col += lightOne(N, V, normalize(vec3(uSun.x, max(uSun.y, 0.03), uSun.z)), sunLight(), albedo, F0, gloss, metal);
  col += lightOne(N, V, uMoon, moonLight(), albedo, F0, gloss, metal);
  gl_FragColor = vec4(col * occlusion, 1.0);
}
`;

export const waterVertex = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vUv;
varying vec3 vWorld;
void main() {
  vUv = textureMatrix * vec4(position, 1.0);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const waterFragment = /* glsl */ `
${skyChunk}
uniform sampler2D tDiffuse;
uniform vec3 color;
varying vec4 vUv;
varying vec3 vWorld;

float ripple(vec2 p) {
  return n3(vec3(p.x * 0.30 + uTime * 0.05, uTime * 0.06, p.y * 0.30)) * 0.65
    + n3(vec3(p.x * 0.95 - uTime * 0.07, 3.0 + uTime * 0.09, p.y * 0.95)) * 0.35;
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  float e = 0.4;
  float h = ripple(vWorld.xz);
  vec2 slope = vec2(ripple(vWorld.xz + vec2(e, 0.0)) - h, ripple(vWorld.xz + vec2(0.0, e)) - h) / e;
  vec4 uv = vUv;
  uv.xy += slope * uv.w * 0.035 / (1.0 + dist * 0.02);
  vec3 mirror = texture2DProj(tDiffuse, uv).rgb;
  float fresnel = 0.62 + 0.38 * pow(1.0 - max(V.y, 0.0), 3.0);
  vec3 deep = mix(vec3(0.20, 0.14, 0.10), vec3(0.008, 0.014, 0.030), uNight) * color;
  gl_FragColor = vec4(mix(deep, mirror, fresnel), 1.0);
}
`;

export const tuftVertex = /* glsl */ `
attribute vec3 aOffset;
attribute vec4 aSeed;
uniform float uTime;
varying vec2 vUv;
varying float vShade;
void main() {
  vUv = uv;
  vShade = aSeed.z;
  vec4 mv = viewMatrix * modelMatrix * vec4(aOffset, 1.0);
  float a = aSeed.x + sin(uTime * 0.7 + aSeed.w) * 0.05;
  float c = cos(a);
  float s = sin(a);
  vec2 q = position.xy * aSeed.y * 0.8;
  mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  gl_Position = projectionMatrix * mv;
}
`;

export const tuftFragment = /* glsl */ `
${skyChunk}
uniform sampler2D uMap;
varying vec2 vUv;
varying float vShade;
void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (tex.a < 0.42) discard;
  vec3 needle = mix(vec3(0.014, 0.030, 0.016), vec3(0.10, 0.17, 0.065), vShade * tex.g);
  vec3 light = skyBase(vec3(0.0, 1.0, 0.0)) * 1.5 + sunLight() * vec3(0.5, 0.8, 0.8) * (0.2 + 0.8 * vShade) * 0.3
    + moonLight() * (0.3 + 0.7 * vShade);
  gl_FragColor = vec4(needle * light, 1.0);
}
`;

export const starVertex = /* glsl */ `
attribute float aBoost;
uniform float uShow;
uniform float uPx;
uniform float uTime;
varying float vGain;
void main() {
  vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
  float pulse = 0.9 + 0.1 * sin(uTime * 1.3 + position.x * 2.0);
  vGain = uShow * pulse * (1.0 + aBoost * 0.9);
  gl_PointSize = uPx * (1.0 + aBoost * 0.35);
  gl_Position = projectionMatrix * mv;
}
`;

export const starFragment = /* glsl */ `
uniform vec3 uTint;
varying float vGain;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float core = exp(-r * r * 90.0) * 3.0;
  float halo = exp(-r * 5.5) * 0.55;
  float spike = (exp(-abs(p.x) * 46.0) + exp(-abs(p.y) * 46.0)) * exp(-r * 3.2) * 0.9;
  float fade = 1.0 - smoothstep(0.75, 1.0, r);
  gl_FragColor = vec4(uTint * (core + halo + spike) * fade * vGain, 1.0);
}
`;

/** Last pass: vignette, filmic roll-off, sRGB, and a dither that hides banding. */
export const gradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uVignette: { value: 0.5 },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uExposure;
    uniform float uVignette;
    uniform float uAspect;
    varying vec2 vUv;

    vec3 filmic(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    float grain(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb * uExposure;
      vec2 p = (vUv - 0.5) * vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0)) / max(uAspect, 1.0 / uAspect);
      color *= mix(1.0, smoothstep(0.92, 0.25, length(p)), uVignette);
      color = filmic(color);
      color = pow(color, vec3(1.0 / 2.2));
      color += (grain(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * (2.0 / 255.0);
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};
