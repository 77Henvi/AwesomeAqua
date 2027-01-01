/**
 * scripts/modules/miniGlobe.js
 * 3D Photorealistic Interactive Virtual Earth Mini-Engine for Homepage
 * Awesome Aqua — Powered by Three.js WebGL
 */

import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { fishData } from './fishData.js';
import { CONTINENT_META, countSpeciesByContinent, formatContinentName } from '../shared/continents.js';

const TEXTURE_ASSETS = {
  earthDay: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@master/examples/textures/planets/earth_atmos_2048.jpg',
  earthClouds: 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@master/examples/textures/planets/earth_clouds_1024.png'
};

const AtmosphereShader = {
  vertexShader: `
    varying vec3 vNormal;
    void main() {
      vNormal = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    varying vec3 vNormal;
    void main() {
      float intensity = pow(0.72 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.2);
      gl_FragColor = vec4(0.35, 0.82, 0.95, 1.0) * intensity * 1.8;
    }
  `
};

const DRIFT = 0.02;                                     // โลกหมุนเองช้าๆ เรเดียนต่อวินาที
const STAY = 12000;                                     // ms ที่หยุดดูแต่ละทวีปก่อนพาไปทวีปถัดไป
const TAP = 8;                                          // นิ้วขยับไม่เกินกี่ px ยังนับว่าแตะ ไม่ใช่ลาก

export class MiniVirtualGlobe {
  constructor(hostElement) {
    this.host = hostElement;
    if (!this.host) return;

    this.width = this.host.clientWidth || 260;
    this.height = this.host.clientHeight || 260;
    this.globeRadius = 5.2;

    this.shift = 0;                                     // ลูกโลกถูกการ์ดตัดขอบ จุดที่เห็นชัดสุดจึงไม่ใช่กลางลูกโลก
    this.rotY = this.targetRotY = 0;
    this.rotX = this.targetRotX = 0;
    this.velX = this.velY = 0;

    this.isDragging = false;
    this.moved = 0;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.holdUntil = performance.now() + STAY;           // ครบเวลานี้แล้วไปทวีปถัดไป
    this.still = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.isVisible = false;
    this.rafId = null;
    this.lastFrame = 0;

    this.initScene();
    this.initEarthSystem();
    this.initEvents();
    this.initObserver();
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, this.width / this.height, 0.1, 100);
    this.camera.position.set(0, 0, 15.5);

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.84;

    this.canvas = this.renderer.domElement;
    this.canvas.className = 'mini-globe-canvas';
    this.host.appendChild(this.canvas);

    // Dynamic Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.60);
    this.scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xf2f8ff, 3.5);
    sunLight.position.set(12, 8, 12);
    this.scene.add(sunLight);

    const backRimLight = new THREE.DirectionalLight(0x0284c7, 1.6);
    backRimLight.position.set(-10, -6, -10);
    this.scene.add(backRimLight);
  }

  initEarthSystem() {
    this.globePivot = new THREE.Group();
    this.scene.add(this.globePivot);

    const earthGeo = new THREE.SphereGeometry(this.globeRadius, 48, 48);
    const textureLoader = new THREE.TextureLoader();

    const earthMap = textureLoader.load(TEXTURE_ASSETS.earthDay, () => {
      this.canvas.classList.add('is-live');
      this.renderer.render(this.scene, this.camera);
    }, undefined, () => {
      this.earthMesh.material.map = this.createFallbackEarthTexture();
      this.earthMesh.material.needsUpdate = true;
      this.canvas.classList.add('is-live');
    });

    this.earthMaterial = new THREE.MeshStandardMaterial({
      map: earthMap,
      color: 0xdcebff,
      roughness: 1,                                     // ไม่ให้แสงสะท้อนเคลือบทะเลจนเป็นสีเทา
      metalness: 0
    });

    this.earthMesh = new THREE.Mesh(earthGeo, this.earthMaterial);
    this.globePivot.add(this.earthMesh);

    // Glowing Atmospheric Aura
    const atmosGeo = new THREE.SphereGeometry(this.globeRadius * 1.04, 48, 48);
    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: AtmosphereShader.vertexShader,
      fragmentShader: AtmosphereShader.fragmentShader,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true
    });
    this.atmosphereMesh = new THREE.Mesh(atmosGeo, atmosMat);
    this.scene.add(this.atmosphereMesh);

    // Floating Clouds Layer
    const cloudGeo = new THREE.SphereGeometry(this.globeRadius * 1.018, 48, 48);
    const cloudMap = textureLoader.load(TEXTURE_ASSETS.earthClouds, undefined, undefined, () => {});
    const cloudMat = new THREE.MeshStandardMaterial({
      map: cloudMap,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending
    });
    this.cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    this.globePivot.add(this.cloudMesh);
  }

  createFallbackEarthTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#061c36');
    grad.addColorStop(0.5, '#0a2e58');
    grad.addColorStop(1, '#05182e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    ctx.fillStyle = '#26543b';
    ctx.beginPath();
    ctx.ellipse(260, 260, 70, 130, 0.2, 0, Math.PI * 2);
    ctx.ellipse(540, 260, 90, 120, 0, 0, Math.PI * 2);
    ctx.ellipse(750, 200, 140, 100, 0, 0, Math.PI * 2);
    ctx.ellipse(820, 360, 60, 45, 0, 0, Math.PI * 2);
    ctx.fill();

    return new THREE.CanvasTexture(canvas);
  }

  initEvents() {
    const el = this.host;

    el.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.moved = 0;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      el.setPointerCapture?.(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      const speed = 2 / (this.width * 0.9);             // ผิวโลกขยับตามนิ้วพอดี

      this.moved += Math.hypot(dx, dy);
      this.targetRotY += dx * speed;
      this.targetRotX = THREE.MathUtils.clamp(this.targetRotX + dy * speed, -1.1, 1.1);

      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    const stopDrag = () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.holdUntil = performance.now() + STAY;
    };
    el.addEventListener('pointerup', stopDrag);
    el.addEventListener('pointercancel', stopDrag);
  }

  /** ลากแล้วปล่อยก็เกิด click เหมือนกัน ใช้แยกว่าเป็นการแตะจริงหรือเปล่า */
  get wasTap() { return this.moved <= TAP; }

  /** หมุนพิกัดนี้มาอยู่กลางส่วนที่มองเห็น โดยไปทางที่ใกล้กว่า */
  focus(lat, lon, instantly = false) {
    const want = -(lon + 90) * Math.PI / 180 + this.shift;
    const turn = want - this.targetRotY;
    this.targetRotY += Math.atan2(Math.sin(turn), Math.cos(turn));
    this.targetRotX = lat * Math.PI / 180 * 0.6;
    this.holdUntil = performance.now() + STAY;
    if (instantly) { this.rotY = this.targetRotY; this.rotX = this.targetRotX; this.velX = this.velY = 0; }
  }

  /** ลองจิจูดที่อยู่กลางส่วนที่มองเห็นตอนนี้ */
  get facingLon() { return -(this.targetRotY - this.shift) * 180 / Math.PI - 90; }

  /** ขนาดกล่องเปลี่ยน (หมุนจอ ย่อหน้าต่าง) หรือการ์ดตัดขอบลูกโลกต่างจากเดิม */
  resize() {
    const card = this.host.closest('.aqua-discovery-card').getBoundingClientRect();
    const box = this.host.getBoundingClientRect();
    const r = box.width / 2, cx = box.left + r;
    const seen = (Math.max(box.left, card.left) + Math.min(box.right, card.right)) / 2;
    const shift = Math.asin(THREE.MathUtils.clamp((seen - cx) / r, -0.9, 0.9));
    this.targetRotY += shift - this.shift;
    this.rotY += shift - this.shift;
    this.shift = shift;
    this.width = this.host.clientWidth || 260;
    this.height = this.host.clientHeight || 260;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
    this.renderer.render(this.scene, this.camera);
  }

  initObserver() {
    const wake = () => {
      if (this.isVisible && !document.hidden && !this.rafId) {
        this.lastFrame = performance.now();
        this.rafId = requestAnimationFrame(this.animate);
      }
    };
    new IntersectionObserver(([entry]) => { this.isVisible = entry.isIntersecting; wake(); }).observe(this.host);
    document.addEventListener('visibilitychange', wake);   // กลับมาที่แท็บแล้วต้องหมุนต่อ
    new ResizeObserver(() => this.resize()).observe(this.host);
  }

  animate = (now) => {
    if (!this.isVisible || document.hidden) {
      this.rafId = null;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);

    // โลกหมุนช้า วาด 30 ครั้งต่อวินาทีก็ลื่น เหลือแรงเครื่องให้ปลา ตอนลากหรือหมุนไปหาทวีปค่อยวาดเต็มที่
    const busy = this.isDragging || Math.abs(this.targetRotY - this.rotY) > 0.02;
    if (!busy && now - this.lastFrame < 30) return;
    const dt = Math.min((now - this.lastFrame) / 1000, 0.1);
    this.lastFrame = now;

    if (!this.isDragging && !this.still.matches) {
      this.targetRotY += DRIFT * dt;
      if (now > this.holdUntil) { this.holdUntil = now + STAY; this.onIdle?.(); }
    }
    // สปริงหน่วงพอดี: ออกตัวนุ่ม หยุดนุ่ม ตอนลากแข็งขึ้นให้ติดนิ้ว
    const k = this.isDragging ? 24 : 2.6;
    const fade = Math.exp(-k * dt), gx = this.rotX - this.targetRotX, gy = this.rotY - this.targetRotY;
    const px = (this.velX + k * gx) * dt, py = (this.velY + k * gy) * dt;
    this.velX = (this.velX - k * px) * fade;
    this.velY = (this.velY - k * py) * fade;
    this.rotX = this.targetRotX + (gx + px) * fade;
    this.rotY = this.targetRotY + (gy + py) * fade;
    this.globePivot.rotation.set(this.rotX, this.rotY, 0);
    if (!this.still.matches) this.cloudMesh.rotation.y += 0.02 * dt;

    this.renderer.render(this.scene, this.camera);
    this.onTurn?.();
  };
}

/** ปุ่มทวีปในการ์ด: แสดงเฉพาะทวีปที่ร้านมีปลา กดแล้วโลกหมุนไปหา */
function initContinentButtons(globe, onPick) {
  const row = document.getElementById('aquaContinents');
  const link = document.getElementById('aquaExploreLink');
  let buttons = [], lit = null, at = 'South America';
  function visit(name) {
    const { lat, lon } = CONTINENT_META[name];
    at = name;
    globe.focus(lat, lon);
    onPick(name);
    light();
  }

  function build() {
    const isEn = document.documentElement.lang === 'en';
    const counts = Object.entries(countSpeciesByContinent(fishData)).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    buttons = counts.map(([name, n]) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.append(formatContinentName(name, isEn), Object.assign(document.createElement('span'), { textContent: isEn ? `${n} fish` : `${n} ชนิด` }));
      el.addEventListener('click', () => visit(name));
      return { name, el };
    });
    row.replaceChildren(...buttons.map(b => b.el));
    lit = null;
    light();
  }
  // ไฮไลต์ทวีปที่หันมาหาคนดูอยู่จริง แม้โลกหมุนเองหรือถูกลาก และให้ปุ่มสำรวจพาไปทวีปนั้น
  function light() {
    const away = ({ name }) => { const d = (CONTINENT_META[name].lon - globe.facingLon) * Math.PI / 180; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
    const near = buttons.filter(b => away(b) < 0.75).sort((a, b) => away(a) - away(b))[0]?.name ?? '';
    if (near === lit) return;
    lit = near;
    for (const b of buttons) b.el.setAttribute('aria-pressed', String(b.name === near));
    link.href = near ? `aqua-world.html?continent=${encodeURIComponent(near)}` : 'aqua-world.html';
  }
  build();
  window.addEventListener('fishDataLoaded', build);
  window.addEventListener('languageChanged', build);
  globe.onTurn = light;
  // ปล่อยไว้เฉยๆ: พาเที่ยวทีละทวีป ไล่ไปทางตะวันออก
  globe.onIdle = () => {
    const east = (b) => (CONTINENT_META[b.name].lon - CONTINENT_META[at].lon + 360) % 360 || 360;
    const next = [...buttons].sort((a, b) => east(a) - east(b))[0];
    if (next) visit(next.name);
  };
}

export function initMiniVirtualGlobe() {
  const host = document.getElementById('miniGlobeCanvasHost');
  if (!host) return null;
  const globe = new MiniVirtualGlobe(host);
  const card = host.closest('.aqua-discovery-card');
  const home = CONTINENT_META['South America'];
  globe.resize();
  globe.focus(home.lat, home.lon, true);

  let fish = null;
  initContinentButtons(globe, (continent) => fish?.call(continent));
  // แตะปลา: ปลาพุ่ง, แตะลูกโลก: ไปหน้า Aqua World, ลากแล้วปล่อย: หมุนอย่างเดียว
  card.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    const onGlobe = host.contains(e.target);
    if (onGlobe && !globe.wasTap) return;
    if (fish?.poke(e.clientX, e.clientY)) return;
    if (onGlobe) window.location.href = document.getElementById('aquaExploreLink').href;
  });
  import('./globeFish.js')
    .then(m => m.initGlobeFish(card, host))
    .then(f => { fish = f; })
    .catch(err => console.warn('โหลดปลา 3D รอบลูกโลกไม่สำเร็จ แสดงลูกโลกอย่างเดียว:', err));
  return globe;
}
