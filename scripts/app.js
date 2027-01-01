import { loadFishFromDB }                          from './modules/fishData.js';
import { openFishDetail, closeFishModal,
         closeFishModalOutside,
         openComingSoonDetail, closeCsModal,
         closeCsModalOutside }                     from './modules/fishModal.js';
import { injectFishBackgrounds }                   from './modules/fishBackground.js';
import { setFishSort, filterFish }                 from './modules/render.js';
import { openMessenger, toggleMobile,
         scrollToSection }                         from './shared/utils.js';
import { toggleTag }                               from './shared/tags.js';
import { previewEditImage }                        from './shared/image.js';
import { toggleLanguage, initLanguage }            from './shared/i18n.js';
import { initAntigravityAnimations }               from './modules/animations.js';
import { introDone }                               from './modules/intro.js';
import { initSpotlight }                           from './modules/spotlight.js';
import { initOceanHero }                           from './modules/oceanHero.js';

window.setFishSort = setFishSort;
window.filterFish = filterFish;

window.openFishDetail        = openFishDetail;
window.closeFishModal        = closeFishModal;
window.closeFishModalOutside = closeFishModalOutside;
window.openMessenger          = openMessenger;
window.toggleTag             = toggleTag;
window.toggleMobile          = toggleMobile;
window.scrollToSection       = scrollToSection;
window.goSlide               = () => {}; // Safe stub for backward compatibility
window.previewEditImage      = previewEditImage;
window.openComingSoonDetail = openComingSoonDetail;
window.closeCsModal         = closeCsModal;
window.closeCsModalOutside  = closeCsModalOutside;

// ── Nav shadow on scroll ──
window.addEventListener('scroll', () => {
  document.querySelector('nav').classList.toggle('scrolled', window.scrollY > 40);
}, { passive: true });

window.toggleLanguage = toggleLanguage;

// ลูกโลก 3D ใช้ three.js (ไฟล์ใหญ่) — โหลดเมื่อเลื่อนมาใกล้เท่านั้น ไม่ให้รายการปลาต้องรอ
function loadMiniGlobeWhenNear() {
  const host = document.getElementById('miniGlobeCanvasHost');
  if (!host) return;

  const observer = new IntersectionObserver((entries) => {
    if (!entries.some(e => e.isIntersecting)) return;
    observer.disconnect();
    import('./modules/miniGlobe.js')
      .then(m => m.initMiniVirtualGlobe())
      .catch(err => {
        console.warn('โหลดลูกโลก 3D ไม่สำเร็จ:', err);
        document.getElementById('aquaContinents')?.remove();   // ปุ่มทวีปใช้หมุนลูกโลก ไม่มีลูกโลกก็ไม่ต้องเว้นที่ไว้
      });
  }, { rootMargin: '400px 0px' });
  observer.observe(host);
}

// ปลาเทวดาอัลตั้ม 3D ในฮีโร่ — โหลดหลังหน้าแรกขึ้นแล้ว ภาพนิ่งแสดงแทนระหว่างนั้น
function loadHeroAltum() {
  const wrap = document.getElementById('cinematicCreatureWrap');
  const hero = document.getElementById('heroOceanSection');
  if (!wrap || !hero) return;
  introDone.then(() => import('./modules/heroAltum.js'))          // ระหว่างหน้าเปิดเล่น ใช้ภาพนิ่ง ไม่แย่งการ์ดจอกัน
    .then(m => m.initHeroAltum(wrap, hero))
    .catch(err => console.warn('โหลดปลา 3D ไม่สำเร็จ ใช้ภาพนิ่งแทน:', err));
}

// ส่วนเกี่ยวกับเรา: แสงรอบวิดีโอ + ฝูงหมออัลติฟรอน 3D — โหลดเมื่อเลื่อนเข้าใกล้เท่านั้น
function loadAboutSchoolWhenNear() {
  const box = document.getElementById('aboutShowcase');
  if (!box) return;

  const observer = new IntersectionObserver((entries) => {
    if (!entries.some(e => e.isIntersecting)) return;
    observer.disconnect();
    import('./modules/aboutSchool.js')
      .then(m => m.initAboutSchool(box))
      .catch(err => console.warn('โหลดฝูงปลา 3D ไม่สำเร็จ แสดงวิดีโออย่างเดียว:', err));
  }, { rootMargin: '900px 0px' });
  observer.observe(box);
}

// ── Init ──
initLanguage();
injectFishBackgrounds();
initAntigravityAnimations();
loadMiniGlobeWhenNear();
initOceanHero();
loadHeroAltum();
loadAboutSchoolWhenNear();
initSpotlight();
loadFishFromDB().then(() => window.dispatchEvent(new Event('fishDataLoaded')));
