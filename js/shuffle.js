// สลับลำดับข้อและตัวเลือกจากเลขสุ่มตั้งต้น (seed) ฟังก์ชันล้วน seed เดิมได้ลำดับเดิมเสมอ
// ใช้เพื่อการแสดงผลเท่านั้น ข้อมูลที่เก็บใช้เลขข้อ 0-499 และลำดับตัวเลือกเดิม 0-3 เสมอ
// seed 0 คือไม่สลับ
const ITEMS = 500;

// ตัวสุ่ม mulberry32 คืนฟังก์ชันที่ให้เลข 0 ถึงน้อยกว่า 1
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// seed ใหม่ 1 ถึง 2147483647 ไม่มีทางได้ 0
export const newSeed = () => 1 + Math.floor(Math.random() * 2147483647);

// order(seed)[ตำแหน่ง] = เลขข้อ
export function order(seed) {
  const out = Array.from({length: ITEMS}, (_, n) => n);
  if (!seed) return out;
  const rnd = rng(seed);
  for (let i = ITEMS - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// การเรียงตัวเลือกทั้ง 24 แบบ
const PERMS = [];
for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) {
  if (a !== b && a !== c && b !== c) PERMS.push([a, b, c, 6 - a - b - c]);
}
const STEPS = [5, 7, 11, 13, 17, 19];

// optOrder(seed, n, redo)[ช่องที่แสดง] = ลำดับตัวเลือกเดิม
// redo ที่ติดกันได้ลำดับไม่ซ้ำกันเสมอ
export function optOrder(seed, n, redo = 0) {
  if (!seed) return [0, 1, 2, 3];
  const rnd = rng((seed ^ Math.imul(n + 1, 0x9E3779B1)) >>> 0);
  const base = Math.floor(rnd() * 24), step = STEPS[Math.floor(rnd() * STEPS.length)];
  return PERMS[(base + redo * step) % 24].slice();
}
