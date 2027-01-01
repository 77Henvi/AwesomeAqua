/**
 * scripts/shared/tank.js
 * ตู้ปลาเต็มจอของหน้าเปิดเว็บ: ไฟติด → น้ำเทจนท่วมจอ → ฝูงปลาว่ายเข้า → ม่านฟองอากาศเปิดหน้าเว็บ
 * ไม่แตะ DOM เลย เพื่อให้รันใน Worker ได้ (ดู scripts/workers/introWorker.js และ scripts/modules/intro.js)
 */
import { ALTUM, ALTIFRONS, compiled, createFishRenderer, mul, place, rotX, rotY, rotZ } from './fish3d.js';

// ── ลำดับเวลา (วินาที) ──
export const TIMES = { pour: 0.45, full: 2.75, title: 1.75, ready: 3.45, leave: 4.15, curtain: 0.85 };
const FISH_WAIT = 900;                                  // รอไฟล์ปลาหลังฉากพร้อมแล้วไม่เกินเท่านี้ (ms)
export const FULL_TANK = 3.0;                           // เริ่มที่เวลานี้ = ตู้ที่น้ำเต็มแล้ว (แบบสั้น)

// ภาพตู้แห้งจาก Blender, hor = ระดับสายตาในภาพ (0 ล่าง..1 บน)
const SCENES = {
  wide: { src: 'images/tank-wide.webp', depth: 'images/tank-wide-depth.webp', hor: 0.31 },
  tall: { src: 'images/tank-tall.webp', depth: 'images/tank-tall-depth.webp', hor: 0.21 },
};

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT, uLeave;
uniform sampler2D uNoise;
const float POUR = ${TIMES.pour.toFixed(2)}, FULL = ${TIMES.full.toFixed(2)};
vec4 noise(vec2 p) { return textureLod(uNoise, p, 0.0); }         // ระบุ mip เอง Windows จึงคอมไพล์เร็วขึ้นมาก
float levelAt(float t) {                                // ระดับน้ำเฉลี่ย 0 = ขอบล่างจอ
  float u = clamp((t - POUR - 0.22) / (FULL - POUR - 0.22), 0.0, 1.0);
  return -0.04 + 1.30 * (u * 0.45 + 0.55 * u * u * (3.0 - 2.0 * u));
}
float pourX(float asp) { return asp > 1.0 ? asp * 0.20 : asp * 0.17; }        // จุดที่น้ำเทลงมา วัดจากกลางจอ
`;

const QUAD = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0; gl_Position = vec4(p, 0.0, 1.0); }`;

const TANK = COMMON + `
uniform sampler2D uScene, uDepth;
uniform vec4 uCover; uniform float uHor;
out vec4 o;

float surface(float x, float asp) {                     // ผิวน้ำที่แนบกระจกหน้า รวมคลื่นกระฉอก
  float busy = smoothstep(POUR, POUR + 0.5, uT) * (1.0 - smoothstep(FULL - 0.5, FULL + 1.4, uT));
  float w = 0.55 * sin(x * 3.3 - uT * 5.2) + 0.35 * sin(x * 7.9 + uT * 7.1) + 2.2 * (noise(vec2(x * 0.30, uT * 0.16)).r - 0.5);
  float d = x - pourX(asp);
  float hit = exp(-d * d * 70.0) * (0.5 + 1.6 * noise(vec2(x * 1.3, uT * 1.1)).g);
  return levelAt(uT) + busy * (0.020 * w + 0.030 * hit);
}
float web(vec2 p) {                                     // ลายแสงน้ำ
  float a = noise(p * 0.11 + vec2(uT * 0.020, uT * 0.013)).r, b = noise(p * 0.13 - vec2(uT * 0.017, uT * 0.022) + 0.37).g;
  return pow(clamp(1.0 - abs(a - b) * 5.5, 0.0, 1.0), 5.0);
}
vec3 waterTint(vec2 s) {
  vec3 c = mix(vec3(0.002, 0.034, 0.052), vec3(0.012, 0.19, 0.235), smoothstep(-0.05, 1.05, s.y));
  float g = exp(-pow((s.x - 0.5) * 1.9, 2.0)) * smoothstep(0.15, 1.1, s.y);
  return c + vec3(0.035, 0.27, 0.27) * g;
}
vec3 shot(vec2 s, out float d) {                        // ภาพตู้ + กล้องเคลื่อนเข้าช้าๆ ของใกล้ขยับมากกว่าของไกล
  vec2 q = s * uCover.xy + uCover.zw;
  float near = 1.0 - textureLod(uDepth, vec2(q.x, 1.0 - q.y), 0.0).r;
  float push = smoothstep(0.0, 5.0, uT);
  vec2 c = vec2(0.5, uHor);
  q = c + (q - c) * (1.0 - push * (0.035 + 0.075 * near));
  q.x += sin(uT * 0.45) * 0.006 * near;
  q.y = 1.0 - q.y;
  d = textureLod(uDepth, q, 0.0).r;
  return pow(textureLod(uScene, q, 0.0).rgb, vec3(2.2));
}
vec3 under(vec2 s, float asp, float top) {
  vec2 wob = (noise(vec2(s.x * asp, s.y) * 0.34 + vec2(uT * 0.021, -uT * 0.034)).rg - 0.5) * vec2(0.020 / asp, 0.020);
  float d; vec3 c = shot(s + wob, d);
  float z = 1.4 + d * 6.6;
  vec2 w = vec2((s.x - 0.5) * asp, s.y - uHor) * z;
  float ca = web(vec2(w.x + w.y * 0.45, z * 1.5 + w.y * 0.7) * 2.6);
  c *= 0.72 + ca * 3.0 * (1.0 - 0.7 * d) * smoothstep(0.93, 0.80, d);      // ไม่ให้ลายแสงลอยบนผนังหลัง
  vec3 tint = waterTint(s);
  c = c * exp(-vec3(0.20, 0.035, 0.045) * (z - 1.0)) + tint * (1.0 - exp(-0.165 * (z - 1.4)));
  float a = (s.x - 0.5) * asp / (1.75 - s.y);           // ลำแสงแผ่จากไฟเหนือตู้
  float ray = smoothstep(0.46, 0.80, noise(vec2(a * 0.42 + uT * 0.006, 0.13 + uT * 0.008)).r) + 0.5 * smoothstep(0.5, 0.8, noise(vec2(a * 1.1 - uT * 0.008, 0.61)).g);
  c += vec3(0.10, 0.42, 0.38) * ray * smoothstep(0.0, 1.0, s.y) * 0.42;
  c += vec3(0.20, 0.55, 0.50) * exp(-max(top - s.y, 0.0) * 7.0) * 0.20;
  return c;
}
void main() {
  float asp = uRes.x / uRes.y;
  vec2 s = gl_FragCoord.xy / uRes;
  float x = (s.x - 0.5) * asp, px = pourX(asp), dx = x - px;
  float top = uT > POUR + 0.22 ? surface(x, asp) : -1.0;
  float power = 0.10 + 0.90 * (smoothstep(0.02, 0.05, uT) * (1.0 - smoothstep(0.09, 0.12, uT)) * 0.35 + smoothstep(0.20, 0.55, uT));   // ไฟกะพริบหนึ่งครั้งแล้วติด

  float d; vec3 c;
  float eye = (uHor - uCover.w) / uCover.y;             // ระดับสายตาบนจอ
  float back = top < -0.5 ? -1.0 : eye + (top - eye) * 0.74 + 0.006 * sin(x * 17.0 + uT * 3.0);        // ผิวน้ำที่แตะผนังหลัง
  bool deep = s.y < min(top, back), dry = s.y > max(top, back);
  float k = clamp((s.y - back) / (top - back + 1e-4), 0.0, 1.0), n = 0.0;
  if (dry) {
    c = shot(s, d);
    c *= mix(vec3(0.80, 0.84, 0.84), vec3(1.0, 1.10, 1.10), smoothstep(-0.1, 0.9, s.y));
    c += vec3(0.30, 0.36, 0.33) * exp(-(1.0 - s.y) * 3.6) * exp(-pow((s.x - 0.5) * 2.1, 2.0));       // แสงไฟเหนือตู้
    c += vec3(0.05, 0.13, 0.13) * exp(-(s.y - top) * 6.0) * smoothstep(POUR, POUR + 0.6, uT);                     // แสงสะท้อนจากผิวน้ำขึ้นมา
  } else {                                              // มองเห็นแผ่นผิวน้ำ: จากใต้น้ำถ้าน้ำสูงกว่าสายตา ไม่งั้นจากด้านบน
    vec2 at = s;                                        // เรียก under() ที่เดียวทั้งไฟล์ ตัวคอมไพล์จะได้ไม่ต้องกางซ้ำ
    if (!deep) {
      vec2 r = vec2(x / (0.35 + k), 1.0 / (0.25 + k));
      n = noise(r * vec2(0.30, 0.55) + vec2(uT * 0.03, uT * 0.11)).r + 0.5 * noise(r * vec2(0.9, 1.3) - vec2(uT * 0.05, uT * 0.07)).g - 0.75;
      at = vec2(s.x + n * 0.05, clamp(2.0 * back - s.y + n * 0.10, 0.0, 1.0));
    }
    vec3 mirror = under(at, asp, top);
    c = deep ? mirror : top > back ? mix(mirror * vec3(0.75, 1.05, 1.02), vec3(0.45, 0.95, 0.90), smoothstep(0.02, 0.42, n) * (0.45 + 0.35 * k))
                   : mix(mirror, vec3(0.34, 0.62, 0.62), 0.45 + n * 0.8);
  }
  float pix = 1.0 / uRes.y;
  float e = s.y - top;                                  // ขอบน้ำที่ไต่กระจก
  c += vec3(0.55, 0.85, 0.82) * smoothstep(3.5 * pix + 0.0022, 0.0, abs(e)) * 0.75;
  c *= 1.0 - 0.45 * smoothstep(0.010, 0.0, abs(e + 0.009));

  // ── น้ำที่เทลงมา ──
  float head = 1.06 - 5.2 * pow(max(uT - POUR, 0.0), 2.0), tail = 1.06 - 5.2 * pow(max(uT - FULL + 0.42, 0.0), 2.0);
  float fall = 1.06 - s.y;
  float sc = dx + 0.018 * (noise(vec2(0.2, s.y * 0.22 + uT * 0.55)).r - 0.5) * (1.0 + fall * 3.0);
  float wd = (asp > 1.0 ? 0.060 : 0.046) * (1.0 - 0.28 * fall) + 0.030 * (noise(vec2(sc * 0.8, s.y * 0.30 + uT * 0.9)).g - 0.45);
  float body = smoothstep(wd, wd - 0.012, abs(sc)) * smoothstep(head - 0.03, head + 0.02, s.y + 0.05 * (noise(vec2(sc * 3.0, uT)).r - 0.5)) * step(s.y, tail + 0.05 * (noise(vec2(sc * 4.0, 0.5)).r - 0.5)) * step(top - 0.01, s.y);
  if (body > 0.001) {
    float st = noise(vec2(sc * 1.9, s.y * 0.16 + uT * 0.95)).r, fine = noise(vec2(sc * 5.5, s.y * 0.30 + uT * 1.5)).g;
    float dd; vec3 bent = shot(s + vec2((st - 0.5) * 0.13, 0.05), dd);
    float round = sqrt(max(0.0, 1.0 - pow(sc / max(wd, 0.001), 2.0)));
    vec3 w = bent * vec3(0.55, 0.92, 0.92) + vec3(0.05, 0.17, 0.17);
    w += vec3(0.80, 1.0, 0.98) * (smoothstep(0.52, 0.80, st) * 0.55 + smoothstep(0.56, 0.78, fine) * 0.60 + pow(1.0 - round, 2.5) * 0.45);
    c = mix(c, w, body * 0.93);
  }
  // ── ฟองตรงจุดกระแทก และฟองที่ถูกดันลงใต้น้ำ ──
  float on = smoothstep(POUR + 0.36, POUR + 0.60, uT) * (1.0 - smoothstep(FULL - 0.15, FULL + 0.55, uT));
  if (on > 0.0) {
    float dep = top - s.y;
    float sp = 0.055 + 0.55 * max(dep, 0.0);
    vec2 f = (vec2(dx, s.y) + vec2(0.0, -uT * 0.10)) * (asp > 1.0 ? 1.0 : 1.55);      // มือถือ: เม็ดฟองละเอียดขึ้นให้สมส่วนจอ
    float n = noise(f * vec2(1.5, 1.3) + vec2(0.0, uT * 0.35)).r * 0.50 + noise(f * 3.6 + vec2(uT * 0.1, uT * 0.5)).g * 0.24 + noise(f * 4.6 + vec2(-uT * 0.2, uT * 0.7)).b * 0.26;
    float plume = exp(-pow(dx / sp, 2.0)) * exp(-max(dep, 0.0) * 6.5) * smoothstep(-0.005, 0.02, dep);
    float soft = 0.10 + 0.55 * smoothstep(0.0, 0.35, dep);                       // ยิ่งลึกฟองยิ่งฟุ้งจาง ไม่เป็นปื้นขอบคม
    vec3 froth = mix(vec3(0.16, 0.62, 0.64), vec3(0.95, 1.25, 1.22), smoothstep(0.42, 0.66 + soft * 0.5, n));
    c = mix(c, froth, clamp(plume * smoothstep(0.40 - soft * 0.5, 0.60 + soft * 0.5, n) * 1.7, 0.0, 0.95) * on);
    float crest = smoothstep(0.022 + 0.075 * n * exp(-dx * dx * 26.0), 0.0, abs(e - 0.012)) * exp(-dx * dx * 11.0);
    c = mix(c, vec3(1.05, 1.28, 1.26) * (0.62 + 0.55 * smoothstep(0.38, 0.62, n)), clamp(crest * smoothstep(0.34, 0.52, n) * 1.4, 0.0, 0.97) * on);
  }
  vec2 v = s - 0.5;
  c *= 1.0 - dot(v, v) * 0.85;
  c *= power;
  c = c * (1.0 + c * 0.45) / (1.0 + c * 0.75);
  o = vec4(pow(c * 0.92, vec3(1.0 / 2.2)) + (noise(gl_FragCoord.xy / 256.0 * 1.7).a - 0.5) / 160.0, 1.0);
}`;

// ── ฟองอากาศและหยดน้ำ: ตำแหน่งคำนวณจากเวลาล้วนๆ ไม่ต้องเก็บสถานะ ──
const COUNT = { plume: 340, columns: 120, drops: 130 };
const DOTS_V = COMMON + `
out float vKind, vFade;
float h(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
void main() {
  float i = float(gl_VertexID), asp = uRes.x / uRes.y, size = 0.0, fade = 1.0; vec2 p = vec2(0.0);
  float a = h(i), b = h(i + 511.0), c = h(i + 1093.0), now = levelAt(uT);
  vKind = 0.0;
  if (i < ${COUNT.plume}.0) {                            // ฟองจากน้ำที่เท: จมลงก่อนแล้วลอยขึ้น
    float born = POUR + 0.45 + a * (FULL - POUR - 0.5), age = uT - born;
    float down = (0.10 + 0.34 * b) * (1.0 - exp(-age * 4.5));
    p = vec2(pourX(asp) + (c - 0.5) * (0.30 + 0.45 * b) * (1.0 - exp(-age * 3.0)) + 0.008 * sin(uT * 7.0 + i), levelAt(born) - down + age * age * (0.10 + 0.13 * a));
    size = (0.0035 + 0.011 * b * b) * step(0.0, age); fade = step(p.y, now - 0.008);
  } else if (i < ${COUNT.plume + COUNT.columns}.0) {     // สายฟองจากพื้นตู้
    float col = floor(h(floor(i / 20.0) + 7.0) * 9.0), life = 2.6 + b * 1.6, age = mod(uT + a * life, life);
    p = vec2((h(col + 31.0) - 0.5) * asp * 0.95 + 0.012 * sin(age * 6.0 + i) + (c - 0.5) * 0.02, 0.06 + age * 0.36);
    size = 0.0018 + 0.0046 * c * c + 0.0009 * age; fade = step(p.y, now - 0.01) * smoothstep(1.3, 2.3, uT);
  } else {                                               // หยดน้ำกระเซ็น
    float life = 0.55 + 0.35 * b, n = floor((uT + a * life) / life), age = mod(uT + a * life, life), q = h(i + n * 17.0), r = h(i + n * 29.0);
    float born = uT - age;
    p = vec2(pourX(asp) + (q - 0.5) * 1.25 * age, levelAt(born) + (0.35 + 0.75 * r) * age - 1.55 * age * age);
    size = 0.0022 + 0.0052 * c * c; fade = step(now, p.y) * step(POUR + 0.45, born) * (1.0 - step(FULL - 0.45, born)); vKind = 1.0;
  }
  vFade = fade;
  gl_Position = vec4(p.x / asp * 2.0, p.y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = fade > 0.0 ? max(size * 2.0 * uRes.y, 2.0) : 0.0;
}`;
const DOTS_F = `#version 300 es
precision highp float;
in float vKind, vFade; out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q);
  if (r > 1.0 || vFade <= 0.0) discard;
  float rim = smoothstep(0.45, 0.92, r) * smoothstep(1.0, 0.86, r);
  float glint = smoothstep(0.34, 0.06, length(q - vec2(-0.34, -0.38))) + 0.35 * smoothstep(0.30, 0.05, length(q - vec2(0.36, 0.40)));
  float a = vKind > 0.5 ? 0.35 + 0.55 * glint + 0.3 * rim : 0.07 + 0.55 * rim + 0.85 * glint;
  o = vec4(vec3(0.82, 1.0, 0.98), 1.0) * clamp(a * smoothstep(1.0, 0.88, r), 0.0, 1.0);
}`;

// ── ม่านฟอง: VEIL ลบตู้ใต้แนวฟองให้เห็นหน้าเว็บ (uPass 0) แล้วเติมฝ้าฟองที่รอยต่อ (uPass 1), FOAM คือเม็ดฟองที่ดันแนวนั้นขึ้นไป ──
const FOAM_COUNT = 620;
const EDGE = COMMON + `
float edgeAt(float x) {                                 // ความสูงของแนวม่าน ณ เวลานี้
  float u = uLeave / ${TIMES.curtain.toFixed(2)};
  return mix(-0.34, 1.36, u * u * (1.7 - 0.7 * u)) + 0.14 * (noise(vec2(x * 0.28, 0.3)).r - 0.5) + 0.05 * sin(x * 5.0 + 1.0);
}`;
const VEIL = EDGE + `
uniform float uPass; out vec4 o;
void main() {
  float x = gl_FragCoord.x / uRes.y, y = gl_FragCoord.y / uRes.y, e = y - edgeAt(x);
  if (uPass < 0.5) { o = vec4(0.0, 0.0, 0.0, smoothstep(-0.07, 0.05, e)); return; }
  float a = exp(-pow(e / 0.13, 2.0)) * (0.30 + 0.55 * noise(vec2(x * 0.7, y * 0.7 - uLeave)).r);
  o = vec4(vec3(0.80, 0.985, 0.97) * a, a);
}`;
const FOAM = EDGE + `
out float vKind, vFade;
float h(float n) { return fract(sin(n * 91.7 + 1.3) * 43758.5453); }
void main() {
  float i = float(gl_VertexID), a = h(i), b = h(i + 777.0), c = h(i + 1555.0), asp = uRes.x / uRes.y;
  float off = (b + h(i + 2333.0) - 1.0) * 0.27 - 0.02, x = a * asp + 0.014 * sin(uT * 7.0 + i);
  vec2 p = vec2(x, edgeAt(x) + off + uLeave * 0.10 * (c - 0.3));
  float size = (0.008 + 0.064 * pow(c, 3.2)) * smoothstep(0.27, 0.06, abs(off + 0.02));
  vKind = 0.0; vFade = 1.0;
  gl_Position = vec4(p.x / asp * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = max(size * 2.0 * uRes.y, 1.5);
}`;

/** สั่งคอมไพล์ไว้ก่อนโดยยังไม่รอผล การ์ดจอจึงคอมไพล์หลายตัวพร้อมกันได้ เรียก () เมื่อจะใช้จริง */
function build(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  let ready = null;
  const use = () => (ready ??= finish(gl, p));
  use.program = p;
  return use;
}
function finish(gl, p) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(' ') || 'link failed');
  }
  const names = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
    const { name } = gl.getActiveUniform(p, i);
    names[name] = gl.getUniformLocation(p, name);
  }
  return { p, u: names };
}

/** ลายนอยส์ต่อขอบได้ 256x256: r,g = ก้อนนุ่ม b = ละเอียด a = สุ่มล้วน */
function noisePixels() {
  const N = 256, out = new Uint8Array(N * N * 4);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const layer = (first, octaves) => {
    const sum = new Float32Array(N * N);
    let amp = 0.5;
    for (let o = 0, g = first; o < octaves; o++, g *= 2, amp *= 0.5) {
      const grid = Float32Array.from({ length: g * g }, rnd), step = g / N;
      for (let y = 0; y < N; y++) {
        const fy = y * step, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), a = y0 * g, b = ((y0 + 1) % g) * g;
        for (let x = 0; x < N; x++) {
          const fx = x * step, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % g;
          const p = grid[a + x0] + (grid[a + x1] - grid[a + x0]) * sx, q = grid[b + x0] + (grid[b + x1] - grid[b + x0]) * sx;
          sum[y * N + x] += (p + (q - p) * sy) * amp;
        }
      }
    }
    return sum;
  };
  [layer(8, 4), layer(8, 4), layer(32, 3)].forEach((l, c) => {
    for (let i = 0; i < l.length; i++) out[i * 4 + c] = Math.max(0, Math.min(255, (l[i] / 0.94 - 0.5) * 330 + 128));
  });
  for (let i = 0; i < N * N; i++) out[i * 4 + 3] = rnd() * 255;
  return out;
}

const bitmap = async (url) => {
  const res = await fetch(new URL(`../../${url}`, import.meta.url));
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob());
};

/** ฝูงปลาในตู้ ตำแหน่งเป็นสัดส่วนของจอ (-0.5..0.5 แนวนอน, 0..1 แนวตั้ง), dir -1 = ว่ายไปซ้าย */
function cast(asp) {
  const wide = asp > 1;
  const school = [0, 1, 2, 3, 4, 5].map(i => ({
    kind: 1, dir: 1, at: 1.55 + i * 0.13, speed: 1.15,
    from: -0.72 - (i % 3) * 0.05, to: (wide ? [0.30, 0.16, 0.22, 0.04, 0.10, -0.06] : [0.34, 0.06, 0.22, -0.12, 0.10, -0.26])[i],
    y: (wide ? [0.30, 0.21, 0.38, 0.28, 0.16, 0.36] : [0.33, 0.27, 0.39, 0.34, 0.24, 0.41])[i],
    size: (wide ? [0.130, 0.100, 0.088, 0.112, 0.082, 0.074] : [0.088, 0.070, 0.060, 0.076, 0.058, 0.052])[i], z: -i * 0.4, water: 0.10 + i * 0.03, seed: i * 1.9,
  }));
  const angels = wide
    ? [{ at: 1.90, to: 0.395, y: 0.66, size: 0.230, water: 0.04 }, { at: 2.15, to: -0.355, y: 0.76, size: 0.145, water: 0.22 }, { at: 2.35, to: 0.145, y: 0.85, size: 0.090, water: 0.36 }]
    : [{ at: 1.95, to: 0.03, y: 0.755, size: 0.150, water: 0.04 }, { at: 2.20, to: -0.31, y: 0.655, size: 0.072, water: 0.22 }, { at: 2.40, to: 0.33, y: 0.905, size: 0.055, water: 0.36 }];
  return [...school, ...angels.map((f, i) => ({ kind: 0, dir: -1, speed: 0.95, from: 0.85, z: -2 - i, seed: 2 + i * 2.3, ...f }))].sort((a, b) => b.water - a.water);
}

/** สร้างฉากบน canvas (หรือ OffscreenCanvas) คืน null ถ้าเครื่องไม่รองรับ WebGL2 */
export async function createTank(canvas, asp) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const tank = build(gl, QUAD, TANK), dots = build(gl, DOTS_V, DOTS_F), veil = build(gl, QUAD, VEIL), foam = build(gl, FOAM, DOTS_F);
  const scene = asp > 1 ? SCENES.wide : SCENES.tall;
  const [photo, depth] = await Promise.all([bitmap(scene.src), bitmap(scene.depth)]);
  const empty = gl.createVertexArray();
  const texture = (wrap, mip, put) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    put();
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  };
  const textures = [
    texture(gl.REPEAT, true, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels())),
    texture(gl.CLAMP_TO_EDGE, true, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)),
    texture(gl.CLAMP_TO_EDGE, false, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, depth)),
  ];

  // ปลาโหลดตามมาทีหลังได้ ตู้กับน้ำเริ่มก่อนไม่ต้องรอ
  let fish = null, fishFrom = Infinity, w = 1, h = 1, scale = 1;
  const actors = cast(asp);
  const light = { sun: [0.10, 0.86, 0.42], sunColor: [0.90, 1.06, 1.02], haze: [0.06, 0.38, 0.42] };
  const size = () => { if (fish) fish.resize(w, h, scale, 10); };
  const arrived = createFishRenderer(canvas, [{ ...ALTUM, ...light }, { ...ALTIFRONS, ...light }])
    .then(r => { fish = r; size(); })
    .catch(err => console.warn('โหลดปลาในหน้าเปิดไม่สำเร็จ เล่นต่อโดยไม่มีปลา:', err));

  function use(program, t, leave) {
    const { p, u } = program();
    gl.useProgram(p);
    gl.bindVertexArray(empty);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uT, t);
    if (u.uLeave) gl.uniform1f(u.uLeave, leave);
    textures.forEach((tex, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); });
    gl.activeTexture(gl.TEXTURE0);
    for (const [i, n] of ['uNoise', 'uScene', 'uDepth'].entries()) if (u[n]) gl.uniform1i(u[n], i);
  }

  function swim(t, leave) {
    if (fishFrom === Infinity) fishFrom = Math.max(0, t - 2.3);          // โหลดช้า: เลื่อนคิวปลาทั้งฝูงออกไป ไม่ให้โผล่กลางจอ
    const clock = t - fishFrom, units = 10 * w / h, go = Math.max(leave, 0);
    fish.begin(false);
    for (const f of actors) {
      const age = clock - f.at;
      if (age <= 0) continue;
      const glide = 1 - Math.exp(-age * f.speed * 1.25), rush = Math.exp(-age * 1.5) + go * 2.2;
      const wave = t + f.seed;
      const x = f.from + (f.to - f.from) * glide + f.dir * (0.016 * age + go * go * 0.9);
      const y = f.y + Math.sin(wave * 0.9) * 0.008 + go * go * 0.10;
      const yaw = (f.dir < 0 ? 0 : Math.PI) + f.dir * (-0.30 + 0.16 * Math.sin(wave * 0.6)) * (f.kind ? 1 : -1);
      const s = f.size * 10 / 2.1;
      const model = mul(mul(mul(mul(place(x * units, (y - 0.5) * 10, f.z), rotY(yaw)), rotZ(Math.sin(wave * 0.8) * 0.05 + 0.03)), rotX(Math.sin(wave) * 0.03)), [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
      fish.fish({ kind: f.kind, model, yaw, time: wave, phase: f.seed + t * 6.2 + (1 - Math.exp(-age * 1.5)) * 5 + go * go * 9, power: 0.8 + rush * 0.8, water: f.water });
    }
  }

  const view = {
    gl,
    /** วาดทุกอย่างหนึ่งเฟรมโดยยังไม่เริ่มนับเวลา การ์ดจอจะได้เตรียมครบก่อน ไม่ไปสะดุดกลางเรื่อง */
    async warmUp() {
      await compiled(gl, [tank, dots, veil, foam].map(b => b.program));
      await Promise.race([arrived, new Promise(r => setTimeout(r, FISH_WAIT))]);
      view.draw(FULL_TANK + 0.5, 0.2);
      view.draw(0, -1);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));           // รอจนการ์ดจอทำเสร็จจริง
      fishFrom = fish ? 0 : Infinity;
    },
    resize(width, height, ratio) {
      w = width; h = height; scale = ratio;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      size();
    },
    /** t = เวลาของฉาก, leave = เวลาตั้งแต่เริ่มเปิดม่านฟอง (ติดลบ = ยังไม่เปิด) */
    draw(t, leave) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      use(tank, t, leave);
      const shape = w / h, pic = photo.width / photo.height;             // เติมเต็มจอ ยึดขอบล่างให้เห็นพื้นตู้เสมอ
      const cx = Math.min(1, shape / pic), cy = Math.min(1, pic / shape);
      const { u } = tank();
      gl.uniform4f(u.uCover, cx, cy, (1 - cx) / 2, 0);
      gl.uniform1f(u.uHor, scene.hor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (fish) swim(t, leave);

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      use(dots, t, leave);
      gl.drawArrays(gl.POINTS, 0, COUNT.plume + COUNT.columns + COUNT.drops);

      if (leave >= 0) {
        use(veil, t, leave);
        const { uPass } = veil().u;
        gl.uniform1f(uPass, 0);
        gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.uniform1f(uPass, 1);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        use(foam, t, leave);
        gl.drawArrays(gl.POINTS, 0, FOAM_COUNT);
      }
    },
  };
  return view;
}

/**
 * เล่นตู้ปลา (ใช้ได้ทั้งใน Worker และบนหน้าเว็บ)
 * onTime(ชื่อ) แจ้งจังหวะ: loaded (ไฟล์ภาพครบ), start, title, ready (ใกล้เปิดม่าน ให้หน้าเว็บเตรียมวาด), leave, end, คืนตัวสั่ง leave()/resize()
 */
export async function playTank(canvas, { width, height, dpr, short, still, onTime }) {
  const tank = await createTank(canvas, width / height);
  if (!tank) return null;
  onTime('loaded');
  const cap = (w, h) => Math.min(dpr, 2, Math.sqrt(1.4e6 / (w * h)));   // จำกัดจำนวนพิกเซลให้มือถือวาดทัน
  let size = [width, height], scale = cap(...size), t = 0, leaveAt = Infinity, titled = false, warned = false, ended = false, slow = 0, last = 0;
  tank.resize(...size, scale);
  await tank.warmUp();
  t = short ? FULL_TANK : 0;
  const next = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(() => fn(performance.now()), 16);

  if (still) { tank.draw(FULL_TANK + 0.6, -1); onTime('start'); onTime('title'); return { leave: () => onTime('end'), resize() {}, free() {} }; }

  function frame(now) {
    if (ended) return;
    if (!last) { last = now; onTime('start'); }
    const gap = now - last;
    last = now;
    t += Math.min(gap, 50) / 1000;                      // เครื่องค้างชั่วครู่: เล่นต่อจากเดิม ไม่กระโดดข้าม
    slow = gap > 26 && gap < 250 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 9 && scale > 0.6) { scale = Math.max(0.6, scale * 0.78); slow = 0; tank.resize(...size, scale); }
    if (!titled && t >= TIMES.title) { titled = true; onTime('title'); }
    if (!short && !warned && t >= TIMES.ready) { warned = true; onTime('ready'); }
    if (!short && leaveAt === Infinity && t >= TIMES.leave) { leaveAt = t; onTime('leave'); }
    const leave = t - leaveAt;
    if (leave >= TIMES.curtain) {                       // ล้างจอให้ใส แล้วค่อยคืนการ์ดจอตอนถอด canvas (ตัดทันที = จอขาววาบ)
      ended = true;
      tank.gl.clearColor(0, 0, 0, 0);
      tank.gl.clear(tank.gl.COLOR_BUFFER_BIT);
      onTime('end');
      return;
    }
    tank.draw(t, leave);
    next(frame);
  }
  next(frame);
  return {
    /** เรียกหลังถอด canvas ออกจากหน้าแล้วเท่านั้น */
    free() { ended = true; tank.gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    leave() { if (leaveAt === Infinity && last) { leaveAt = t; onTime('leave'); } },
    resize(w, h) { size = [w, h]; scale = Math.min(scale, cap(w, h)); tank.resize(w, h, scale); },
  };
}
