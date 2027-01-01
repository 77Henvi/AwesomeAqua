// scripts/shared/restockAlert.js
// แจ้งลูกค้าที่กด "แจ้งเตือน" ไว้ เมื่อปลากลับมามีสต็อก ไม่ขัดจังหวะงานหลักถ้าส่งไม่สำเร็จ
import { supabase } from '../../supabase.js';

export async function notifyRestock(fishId) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    await fetch('/api/notify-restock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({ fish_id: fishId }),
    });
  } catch (err) {
    console.warn('แจ้งเตือนลูกค้าว่ามีของไม่สำเร็จ:', err);
  }
}
