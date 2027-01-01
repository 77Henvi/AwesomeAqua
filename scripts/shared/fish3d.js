/**
 * scripts/shared/fish3d.js
 * ตัววาดปลา 3D ที่ปั้นจาก Blender ด้วย WebGL2 โดยตรง ไม่ใช้ไลบรารี
 * ใช้ร่วมกันระหว่างปลาอัลตั้มในฮีโร่ ฝูงหมออัลติฟรอนในส่วน "เกี่ยวกับเรา" และปลาที่ว่ายรอบลูกโลก
 */

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec2 aFlap;      // x = อิสระในการพลิ้ว 0..1, y = ชนิดครีบ
uniform mat4 uModel, uViewProj;
uniform float uTime, uPhase, uPower, uBend, uLoose;
uniform vec4 uSwim;                     // x เริ่มส่าย, x สุดหาง, แรงส่าย, ความถี่ลอน
out vec3 vWorld, vNormal; out vec2 vUv; out float vFree;
void main() {
  vec3 p = aPos * 3.2;                                 // สเกลต้องตรงกับตอนส่งออกจาก Blender
  float f = aFlap.x, kind = aFlap.y, t = uTime;
  // ลำตัวส่ายจากกลางตัวไปหาง หัวแทบนิ่ง
  float along = smoothstep(uSwim.x, uSwim.y, p.x);
  float wave = sin(uPhase - p.x * uSwim.w);
  float sway = wave * along * along * uSwim.z * uPower;
  float ff = f * f;
  if (kind > 0.95) {                                   // เส้นครีบท้อง ลอยช้าๆ
    p.z += uLoose * ff * (sin(t * 0.9 - f * 2.6 + p.z * 2.0) * 0.20);
    p.x += uLoose * ff * (sin(t * 0.7 - f * 2.2) * 0.13 + 0.05 * uPower);
  } else if (kind > 0.85) {                            // ครีบอก โบกเร็ว
    float s = sign(p.z);
    float flick = sin(t * 5.2 + s * 0.7 - f * 1.1) * (0.6 + 0.4 * sin(t * 0.8));
    p.z += s * f * (flick * 0.13 + 0.05);
    p.x -= f * abs(flick) * 0.05;
  } else if (f > 0.0) {                                // กระโดง ครีบก้น หาง
    p.z += f * f * sin(uPhase * 0.8 - f * 2.4 - p.x * 1.1 + kind * 5.0) * (0.13 + 0.05 * uPower) * uLoose;
    p.z += f * sin(t * 2.3 + p.y * 3.0 + p.x * 4.0) * 0.018 * uLoose;
  }
  p.z += sway + uBend * max(p.x, 0.0) * p.x * 0.10;
  float slope = (cos(uPhase - p.x * uSwim.w) * -uSwim.w * along * along * uSwim.z + wave * along * uSwim.z * 0.66) * uPower;
  vec3 n = normalize(aNormal + vec3(-slope * aNormal.z, 0.0, slope * aNormal.x));
  vec4 w = uModel * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(uModel) * n;
  vUv = aUv; vFree = f + step(0.001, kind) * 0.001;
  gl_Position = uViewProj * w;
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vWorld, vNormal; in vec2 vUv; in float vFree;
uniform sampler2D uSkin;
uniform vec3 uEye, uSun, uSunColor, uHaze; uniform vec4 uBall; uniform float uTime, uFade, uWater, uKind;         // uKind: 0 ลำตัว, 1 ตา, 2 ครีบ
out vec4 outColor;
const vec3 RIM = vec3(0.46, 0.89, 0.88);               // สีเดียวกับแสงเรืองในฮีโร่
float caustic(vec2 q) {
  float a = sin(q.x * 3.1 + uTime * 0.9 + sin(q.y * 2.3 - uTime * 0.5) * 1.4);
  float b = sin(q.y * 2.7 - uTime * 0.7 + sin(q.x * 2.1 + uTime * 0.6) * 1.6);
  return pow(1.0 - abs(a + b) * 0.5, 5.0);
}
void main() {
  if (uBall.w > 0.0) {                                                // มีลูกโลกบัง: ไม่วาดส่วนที่อยู่หลังทรงกลม
    vec3 o = uEye - uBall.xyz, d = vWorld - uEye;
    float b = dot(o, d), q = b * b - dot(d, d) * (dot(o, o) - uBall.w * uBall.w);
    if (q > 0.0 && b < 0.0 && -b - sqrt(q) < dot(d, d)) discard;
  }
  vec3 L = normalize(uSun);
  vec4 tx = texture(uSkin, vUv);
  vec3 V = normalize(uEye - vWorld);
  if (uKind > 1.5) {
    if (tx.a < 0.004) discard;
    vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (dot(N, V) < 0.0) N = -N;
    vec3 c = tx.rgb / max(tx.a, 0.02);
    float through = pow(max(dot(-N, L), 0.0), 1.0) * 0.25;            // แสงลอดครีบ
    float light = 0.80 + 0.34 * abs(dot(N, L)) + through;
    c *= light * mix(vec3(1.0), vec3(0.88, 1.03, 1.05), 0.5);
    c += RIM * pow(1.0 - abs(dot(N, V)), 3.0) * 0.16;
    c += tx.rgb * caustic(vWorld.xy * 1.1) * 0.22 * smoothstep(-0.6, 1.6, vWorld.y);
    outColor = vec4(mix(min(c * uSunColor, 1.0), uHaze, uWater) * tx.a, tx.a) * uFade;
    return;
  }
  vec3 c = tx.rgb / max(tx.a, 0.3);
  vec3 N = normalize(vNormal);
  if (uKind < 0.5) {                                                  // ผิวเกล็ดนูนเล็กน้อยจากลายผิว
    float h = dot(c, vec3(0.33));
    vec3 dx = dFdx(vWorld), dy = dFdy(vWorld);
    vec3 r1 = cross(dy, N), r2 = cross(N, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    N = normalize(abs(det) * N - g * 0.012);
  }
  float ndl = dot(N, L), ndv = max(dot(N, V), 0.0);
  float wrap = max((ndl + 0.5) / 1.5, 0.0);
  vec3 amb = mix(vec3(0.20, 0.34, 0.38), vec3(0.62, 0.74, 0.76), 0.5 + 0.5 * N.y);
  vec3 lit = c * (amb * 0.62 + vec3(1.0, 0.97, 0.91) * (wrap * 0.58 + max(ndl, 0.0) * 0.28));
  lit += c * caustic(vWorld.xy * 1.1) * max(N.y * 0.6 + 0.4, 0.0) * 0.30;
  vec3 H = normalize(L + V);
  float sp = max(dot(N, H), 0.0);
  if (uKind > 0.5) lit = lit * 0.95 + pow(sp, 160.0) * 1.5 + pow(1.0 - ndv, 3.0) * RIM * 0.25;
  else {
    vec3 sheen = 0.5 + 0.5 * cos(6.2831 * (ndv * 0.8 + vWorld.y * 0.35 + vec3(0.02, 0.28, 0.55)));
    lit += (pow(sp, 22.0) * 0.20 + pow(sp, 90.0) * 0.16) * mix(vec3(1.0, 0.95, 0.84), sheen, 0.35);
    lit += RIM * pow(1.0 - ndv, 3.5) * 0.42;
  }
  outColor = vec4(mix(min(lit * uSunColor, 1.0), uHaze, uWater), 1.0) * uFade;
}`;

// ── เมทริกซ์ (column-major) ──
export function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
export const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
export const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
export const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
export const place = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

// ── ปลาแต่ละชนิด: parts คือช่วง index ในไฟล์ .bin [เริ่ม, จำนวน] ต้องตรงกับที่ส่งออกจาก Blender ──
export const ALTUM = {
  model: 'models/altum.bin?v=1', skin: 'images/altum-skin.webp?v=1',
  body: [0, 31872], eyes: [31872, 1320], centre: [33192, 8646],
  left: [[41838, 420], [42678, 360]], right: [[42258, 420], [43038, 360]],
  swim: [-0.5, 2.1, 0.30, 1.7], loose: 1,
  sun: [-0.42, 0.72, 0.62], sunColor: [1, 1, 1], haze: [0.012, 0.115, 0.135],
};
export const ALTIFRONS = {
  model: 'models/geophagus.bin?v=1', skin: 'images/geophagus-skin.webp?v=1',
  body: [0, 20280], eyes: [20280, 1320], centre: [21600, 6378],
  left: [[27978, 1914], [31806, 360]], right: [[29892, 1914], [32166, 360]],
  swim: [-0.75, 1.45, 0.24, 2.3], loose: 0.42,
  // แสงให้ตรงกับฉากพื้นแม่น้ำ (images/riverbed-*.webp): มาจากขวาบน ผ่านน้ำเขียวจนสีแดงจาง
  sun: [0.46, 0.80, 0.40], sunColor: [0.80, 0.93, 0.88], haze: [0.062, 0.245, 0.250],
};
export const MBU = {
  model: 'models/mbu.bin?v=1', skin: 'images/mbu-skin.webp?v=1',
  body: [0, 20280], eyes: [20280, 1320], centre: [21600, 5094],
  left: [[26694, 714]], right: [[27408, 714]],
  swim: [-0.15, 1.35, 0.20, 2.0], loose: 0.30,             // ปักเป้าตัวแข็ง ส่ายแค่ช่วงโคนหาง
  sun: [-0.42, 0.72, 0.62], sunColor: [1, 1, 1], haze: [0.012, 0.115, 0.135],
};

export const FOV = 24 * Math.PI / 180;
const UNIFORMS = ['uModel', 'uViewProj', 'uTime', 'uPhase', 'uPower', 'uBend', 'uLoose', 'uSwim', 'uEye', 'uSun', 'uSunColor', 'uHaze', 'uBall', 'uFade', 'uWater', 'uKind'];

function compile(gl) {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  return program;
}

/** รอการ์ดจอคอมไพล์โดยไม่บล็อก thread (เบราว์เซอร์ที่ไม่มี extension นี้จะไปรอตอนใช้งานแทน) */
export async function compiled(gl, programs) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  if (!ext) return;
  const until = performance.now() + 4000;
  while (!gl.isContextLost() && performance.now() < until && !programs.every(p => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
    await new Promise(r => setTimeout(r, 12));
  }
}

async function load(url) {
  const res = await fetch(new URL(`../../${url}`, import.meta.url));   // อ้างจากไฟล์นี้ เพราะใน Worker ที่อยู่แบบสั้นจะชี้ผิดโฟลเดอร์
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

/** โหลดโมเดล (ชนิดเดียวหรือหลายชนิดเป็นอาร์เรย์) แล้วคืนตัววาด หรือ null ถ้าเครื่องไม่รองรับ WebGL2 */
export async function createFishRenderer(canvas, species) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const all = [].concat(species);
  const first = compile(gl);
  const files = await Promise.all(all.map(s => Promise.all([
    load(s.model).then(r => r.arrayBuffer()),
    load(s.skin).then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'premultiply' })),
  ])));

  await compiled(gl, [first]);

  let program, u, ready, current;
  function setup(linked = compile(gl)) {
    program = linked;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'link failed');
    gl.useProgram(program);
    u = {};
    for (const n of UNIFORMS) u[n] = gl.getUniformLocation(program, n);

    ready = files.map(upload);
    current = -1;
  }
  function upload([model, skin]) {
    const [nv, ni] = new Uint32Array(model, 0, 2);
    const mesh = gl.createVertexArray(), paint = gl.createTexture();
    gl.bindVertexArray(mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(model, 8, nv * 20), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(model, 8 + nv * 20, ni * 2), gl.STATIC_DRAW);
    [[3, gl.SHORT, 0], [3, gl.BYTE, 8], [2, gl.UNSIGNED_SHORT, 12], [2, gl.UNSIGNED_BYTE, 16]].forEach(([size, type, off], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, true, 20, off);
    });

    gl.bindTexture(gl.TEXTURE_2D, paint);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, skin);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return { mesh, paint };
  }
  /** สลับไปวาดปลาชนิดที่ i */
  function use(i) {
    const s = all[i];
    gl.bindVertexArray(ready[i].mesh);
    gl.bindTexture(gl.TEXTURE_2D, ready[i].paint);
    gl.uniform4f(u.uSwim, ...s.swim);
    gl.uniform1f(u.uLoose, s.loose);
    gl.uniform3f(u.uSun, ...s.sun);
    gl.uniform3f(u.uSunColor, ...s.sunColor);
    gl.uniform3f(u.uHaze, ...s.haze);
    current = i;
  }
  setup(first);

  let viewProj;
  const draws = (list) => list.forEach(([start, count]) => gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, start * 2));
  return {
    gl,
    setup: () => setup(),
    /**
     * visible = ความสูงของฉากที่ระนาบ z = 0 (หน่วยโมเดล)
     * centre = จุดศูนย์กลางฉากบนจอ เป็น -1..1 จากกลาง canvas, ball = [x, y, z, รัศมี] ของทรงกลมที่บังปลาได้
     */
    resize(w, h, dpr, visible, centre = [0, 0], ball = [0, 0, 0, 0]) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const f = 1 / Math.tan(FOV / 2), d = visible / 2 * f, near = Math.max(1, d - 12), far = d + 20;
      viewProj = mul([f * h / w, 0, 0, 0, 0, f, 0, 0, -centre[0], -centre[1], (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0], place(0, 0, -d));
      gl.useProgram(program);
      gl.uniform3f(u.uEye, 0, 0, d);
      gl.uniform4f(u.uBall, ...ball);
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    },
    /** wipe = false: วาดปลาทับภาพที่มีอยู่แล้วบน canvas เดียวกัน (เช่นตู้ปลาในหน้าเปิดเว็บ) */
    begin(wipe = true) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(wipe ? gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT : gl.DEPTH_BUFFER_BIT);
      if (!wipe) { gl.useProgram(program); current = -1; }
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    /** ถ้ามีหลายตัว ให้เรียกจากตัวไกลไปใกล้, kind = ลำดับชนิดในอาร์เรย์ที่ส่งเข้ามา */
    fish({ kind = 0, model, yaw, time, phase, power = 1, bend = 0, fade = 1, water = 0 }) {
      if (kind !== current) use(kind);
      const s = all[kind];
      gl.uniformMatrix4fv(u.uModel, false, model);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uPhase, phase);
      gl.uniform1f(u.uPower, power);
      gl.uniform1f(u.uBend, bend);
      gl.uniform1f(u.uFade, fade);
      gl.uniform1f(u.uWater, water);
      gl.uniform1f(u.uKind, 0); draws([s.body]);
      gl.uniform1f(u.uKind, 1); draws([s.eyes]);
      // ครีบโปร่งแสง: วาดฝั่งไกลก่อนเสมอ
      const facing = Math.cos(yaw) > 0;
      gl.depthMask(false);
      gl.uniform1f(u.uKind, 2);
      draws(facing ? s.right : s.left); draws([s.centre]); draws(facing ? s.left : s.right);
      gl.depthMask(true);
    },
  };
}

/**
 * ลูปวาด: หยุดเมื่อ el พ้นจอ/สลับแท็บ/การ์ดจอถูกตัด และลดความละเอียดเองถ้าเครื่องตามไม่ทัน
 * measure(dpr) ปรับขนาด, draw(dt) วาดหนึ่งเฟรม, settle() จัดท่านิ่งสำหรับคนที่ปิดการเคลื่อนไหว
 */
export function runFishLoop({ el, sizeOf, canvas, renderer, maxDpr, measure, draw, settle, onLive }) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  let raf = 0, last = 0, onScreen = false, lost = false, slow = 0, frames = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = now - last;
    last = now;
    if (gap < 250) {
      frames++;
      if (gap > 24) slow++;
      if (frames >= 90) {
        if (slow > 40 && dpr > 1) { dpr = Math.max(1, dpr * 0.75); measure(dpr); }
        frames = slow = 0;
      }
    }
    draw(Math.min(gap / 1000, 0.05));
  }
  function update() {
    const covered = document.documentElement.classList.contains('intro-on');      // หน้าเปิดเว็บบังอยู่ ยังไม่ต้องวาด
    const run = onScreen && !covered && !document.hidden && !lost && !still.matches;
    if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
    if (still.matches && !lost) { settle(); draw(0); }
  }
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; update(); }).observe(el);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('introreveal', update);
  still.addEventListener('change', update);
  new ResizeObserver(() => { measure(dpr); if (!raf && !lost) draw(0); }).observe(sizeOf);
  // การ์ดจอถูกตัด (เช่น iOS พักแอปนาน): ซ่อน canvas แล้วสร้างใหม่เมื่อได้การ์ดจอคืน
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; update(); onLive(false); });
  canvas.addEventListener('webglcontextrestored', () => { renderer.setup(); lost = false; measure(dpr); update(); onLive(true); });
  measure(dpr);
  draw(0);
  requestAnimationFrame(() => onLive(true));
}
