// ความคืบหน้าของโหมดฝึกหนึ่งวิชา และประวัติรอบ ฟังก์ชันล้วน ไม่แตะ DOM
// p = {i: ตำแหน่งปัจจุบันในลำดับ, a: {ข้อ: ตัวเลือกเดิม}, k: {ข้อ: 1 ถ้าถูก}, sh: seed ของการสลับ (0 คือเรียงปกติ),
//      z: {ข้อ: กดทำใหม่กี่ครั้ง}, no: รอบที่, u: เวลาที่เปลี่ยนล่าสุด}
// คีย์ของ a k z เป็นเลขข้อจริงเสมอ มีแค่ i ที่เป็นตำแหน่ง
export const ROUND_MAX = 40;
const ITEMS = 500;

export const fresh = (no = 1, sh = 0) => ({i: 0, a: {}, k: {}, sh, z: {}, no, u: 0});

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const int = (v, lo, hi, def) => (Number.isInteger(v) && v >= lo && v <= hi ? v : def);
const itemKey = k => /^(0|[1-9]\d{0,2})$/.test(k) && Number(k) < ITEMS;

// ตรวจข้อมูลที่เก็บไว้ คืน null ถ้าใช้ไม่ได้ ข้อมูลรุ่นเก่าที่ไม่มี sh z no u ใช้ค่าเริ่มต้น
export function cleanProgress(v) {
  if (!isObj(v) || !isObj(v.a)) return null;
  const p = fresh(int(v.no, 1, 9999, 1), int(v.sh, 0, 2147483647, 0));
  p.i = int(v.i, 0, ITEMS - 1, 0);
  p.u = Number.isFinite(v.u) && v.u > 0 ? v.u : 0;
  for (const [n, c] of Object.entries(v.a)) {
    if (!itemKey(n) || int(c, 0, 3, -1) < 0) continue;
    p.a[n] = c;
    if (v.k?.[n]) p.k[n] = 1;
  }
  if (isObj(v.z)) for (const [n, c] of Object.entries(v.z)) if (itemKey(n) && int(c, 1, 9999, 0)) p.z[n] = c;
  return p;
}

// {วิชา: p} ตรวจทุกวิชา pre คือคำนำหน้าคีย์ ('s' ในสถิติ ว่างในเครื่อง)
export function cleanProgressMap(obj, pre = '') {
  const out = {};
  if (!isObj(obj)) return out;
  for (let id = 1; id <= 8; id++) {
    const p = cleanProgress(obj[pre + id]);
    if (p) out[pre + id] = p;
  }
  return out;
}

export const tally = p => ({done: Object.keys(p?.a || {}).length, right: Object.keys(p?.k || {}).length});

// รวมสองเครื่อง: รอบที่สูงกว่าชนะทั้งก้อน รอบเดียวกันให้ชุดที่เปลี่ยนล่าสุดกำหนดตำแหน่งและการสลับ
// ส่วนข้อที่มีแค่อีกชุดหนึ่งยังเก็บไว้ คำตอบจึงไม่หายเมื่อทำสองเครื่องสลับกัน
// ข้อที่กดทำใหม่มากครั้งกว่าถือว่าใหม่กว่า คำตอบเก่าจึงไม่กลับมา
export function mergeProgress(a, b) {
  const A = cleanProgress(a), B = cleanProgress(b);
  if (!A || !B) return A || B;
  if (A.no !== B.no) return A.no > B.no ? A : B;
  const [win, lose] = B.u > A.u ? [B, A] : [A, B];
  for (const n of new Set([...Object.keys(lose.a), ...Object.keys(lose.z)])) {
    const zw = win.z[n] || 0, zl = lose.z[n] || 0;
    if (zl < zw || (zl === zw && win.a[n] !== undefined)) continue;
    delete win.a[n]; delete win.k[n];
    if (lose.a[n] !== undefined) win.a[n] = lose.a[n];
    if (lose.k[n]) win.k[n] = 1;
    if (zl) win.z[n] = zl;
  }
  return win;
}

// สองเครื่องอยู่คนละรอบ คืนผลของรอบที่แพ้เพื่อเก็บลงประวัติ หรือ null ถ้าไม่มีอะไรต้องเก็บ
export function lostRound(a, b) {
  const A = cleanProgress(a), B = cleanProgress(b);
  if (!A || !B || A.no === B.no) return null;
  const old = A.no < B.no ? A : B, {done, right} = tally(old);
  return done ? {t: old.u, no: old.no, done, right} : null;
}

// ประวัติรอบ r = [{t, no, done, right}] เก่าไปใหม่ รอบละหนึ่งรายการ เก็บ 40 รอบล่าสุด
// รอบเดียวกันจากสองเครื่อง เก็บชุดที่ทำมากกว่า เท่ากันดูข้อถูก แล้วดูเวลา ผลจึงเหมือนกันไม่ว่ารวมจากฝั่งไหน
const better = (p, q) => (p.done - q.done) || (p.right - q.right) || (p.t - q.t);
export function cleanRounds(list) {
  const seen = new Map();
  for (const e of Array.isArray(list) ? list : []) {
    if (!isObj(e) || !Number.isFinite(e.t) || !int(e.no, 1, 9999, 0) || !int(e.done, 1, ITEMS, 0)) continue;
    if (int(e.right, 0, e.done, -1) < 0) continue;
    const old = seen.get(e.no);
    if (!old || better(e, old) > 0) seen.set(e.no, {t: e.t, no: e.no, done: e.done, right: e.right});
  }
  return [...seen.values()].sort((p, q) => p.no - q.no).slice(-ROUND_MAX);
}
export const mergeRounds = (a, b) => cleanRounds([...cleanRounds(a), ...cleanRounds(b)]);

// จบรอบของ p คืนประวัติชุดใหม่และความคืบหน้าของรอบถัดไป รอบที่ยังไม่ได้ทำสักข้อไม่บันทึก
export function nextRound(rounds, p, now, sh = 0) {
  const {done, right} = tally(p), no = p.no || 1;
  return {rounds: done ? mergeRounds(rounds, [{t: now, no, done, right}]) : cleanRounds(rounds),
    p: done ? {...fresh(no + 1, sh), u: now} : {...fresh(no, sh), u: now}};
}
