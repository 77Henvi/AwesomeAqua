/** ย่อรูปไม่เกิน 800px เป็น JPEG (throw ถ้าเบราว์เซอร์เปิดไฟล์นี้ไม่ได้ เช่น HEIC บางเครื่อง) */
export async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale  = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width  = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // JPEG ไม่มีพื้นใส ถ้าไม่รองพื้น PNG จะกลายเป็นพื้นดำ
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('แปลงรูปไม่สำเร็จ'))), 'image/jpeg', 0.8));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function previewNewImage(input) {
  if (input.files[0]) {
    const p = document.getElementById('newImagePreview');
    p.src = URL.createObjectURL(input.files[0]);
    p.style.display = 'block';
  }
}

export function previewEditImage(input) {
  if (input.files[0]) {
    const p = document.getElementById('editImagePreview');
    p.src = URL.createObjectURL(input.files[0]);
    p.style.display = 'block';
  }
}

/**
 * บีบอัด + อัปโหลดรูปปลาขึ้น Supabase Storage แล้วคืน public URL
 * ใช้ทั้งตอนเพิ่มปลาใหม่ (addFish) และแก้ไขปลา (saveEdit)
 * @param {File} file ไฟล์รูปจาก input[type=file]
 * @param {SupabaseClient} supabase client ที่ตั้งค่าไว้แล้ว (ส่งเข้ามาแทนการ import ตรงๆ กันปัญหา circular import)
 * @param {Function} showToast ฟังก์ชันแจ้งเตือน
 * @returns {Promise<string|null>} public URL หรือ null ถ้าอัปโหลดไม่สำเร็จ
 */
export async function uploadImage(file, supabase, showToast) {
  const filename   = `fish_${Date.now()}.jpg`;
  let blob;
  try {
    blob = await compressImage(file);
  } catch (err) {
    console.error(err);
    showToast('<i class="ph-fill ph-x-circle" style="color:#ef4444;"></i> เปิดไฟล์รูปนี้ไม่ได้ ใช้ไฟล์ JPG, PNG หรือ WebP');
    return null;
  }

  const { error } = await supabase.storage
    .from('fish-images')
    .upload(filename, blob, { contentType: 'image/jpeg', upsert: false });

  if (error) {
    console.error('Upload error:', error);
    showToast('<i class="ph-fill ph-x-circle" style="color:#ef4444; font-size:1.1em; vertical-align:-2px;"></i> อัปโหลดรูปไม่ได้: ' + error.message);
    return null;
  }

  const { data: urlData } = supabase.storage
    .from('fish-images')
    .getPublicUrl(filename);

  return urlData.publicUrl;
}