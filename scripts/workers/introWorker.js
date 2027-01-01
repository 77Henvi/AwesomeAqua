// scripts/workers/introWorker.js — วาดตู้ปลาของหน้าเปิดเว็บแยกจากหน้าหลัก ภาพจึงไม่กระตุกระหว่างเว็บโหลด
import { playTank } from '../shared/tank.js';

let player = null, wantsLeave = false;
self.onmessage = async ({ data }) => {
  if (data.type === 'leave') { wantsLeave = true; player?.leave(); }
  if (data.type === 'resize') player?.resize(data.width, data.height);
  if (data.type !== 'play') return;
  try {
    player = await playTank(data.canvas, { ...data, onTime: (name) => self.postMessage(name) });
    if (!player) self.postMessage('unsupported');
    else if (wantsLeave) requestAnimationFrame(() => player.leave());
  } catch (err) {
    console.warn('หน้าเปิดเว็บเล่นไม่ได้:', err);
    self.postMessage('unsupported');
  }
};
