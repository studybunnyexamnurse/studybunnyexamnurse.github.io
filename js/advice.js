// คำแนะนำจากผลสอบ: จังหวะการทำข้อสอบ หมวดที่ควรอ่านเพิ่ม และผลแต่ละรอบ ฟังก์ชันล้วน ไม่แตะ DOM
import {PASS_PCT} from './stats.js';
import {FAST_SEC, SLOW_SEC, sumBehaviour} from './exam.js';

export const LAST_EXAMS = 5;       // ใช้ผลสอบกี่ครั้งล่าสุด
export const MIN_BEHAVE = 20;      // ต้องมีอย่างน้อยกี่ข้อจึงบอกจังหวะได้
export const FAST_SHARE = 30, FAST_PASS = 60, SLOW_SHARE = 25, CHANGE_SHARE = 20; // ร้อยละ
export const MIN_EXAM_AREA = 3;    // ผลรวมสอบจำลอง: ต้องมีอย่างน้อยกี่ข้อจึงคิดคะแนนหมวด
export const MIN_RESULT_AREA = 2;  // ผลสอบครั้งเดียวมีข้อต่อหมวดน้อย ใช้เกณฑ์ต่ำกว่า
export const CODES = {1: 1101, 2: 1103, 3: 1108, 4: 1102, 5: 1107, 6: 1105, 7: 1104, 8: 1106}; // รหัสวิชาของสภาการพยาบาล

const share = (part, all, pct) => all > 0 && part * 100 >= pct * all;
const pct = (a, b) => Math.round(a * 100 / b);

// จังหวะการทำข้อสอบจาก b คืน null ถ้าข้อมูลไม่พอ ไม่อย่างนั้นคืนรายการ [{k, title, fact, tip}]
export function verdicts(b) {
  if (!b || b.n < MIN_BEHAVE) return null;
  const out = [];
  if (share(b.fast, b.n, FAST_SHARE)) {
    const fact = `ตอบเร็วกว่า ${FAST_SEC} วินาที ${b.fast} จาก ${b.n} ข้อ ในกลุ่มนี้ถูก ${pct(b.fastOk, b.fast)}%`;
    out.push(share(b.fastOk, b.fast, FAST_PASS)
      ? {k: 'quick', title: 'ทำเร็วและยังแม่น', fact, tip: 'ใช้เวลาที่เหลือกลับไปดูข้อที่ปักธงไว้'}
      : {k: 'fast', title: 'เร่งเกินไป', fact, tip: 'อ่านโจทย์ให้จบ แล้วดูตัวเลือกให้ครบทั้ง 4 ข้อก่อนกดตอบ'});
  }
  if ((b.out > 0 && b.blank > 0) || share(b.slow, b.n, SLOW_SHARE)) {
    out.push({k: 'slow', title: 'ช้าเกินไป',
      fact: `ใช้เวลาเกิน ${SLOW_SEC} วินาที ${b.slow} จาก ${b.n} ข้อ${b.out && b.blank ? ` และหมดเวลาก่อนทำครบ เหลือว่าง ${b.blank} ข้อ` : ''}`,
      tip: 'ข้อที่คิดนานเกิน 1 นาที ให้เลือกข้อที่น่าจะถูกที่สุด ปักธงไว้ แล้วไปข้อถัดไปก่อน'});
  }
  if (share(b.chg, b.n, CHANGE_SHARE)) {
    out.push({k: 'waver', title: 'ลังเลบ่อย', fact: `เปลี่ยนคำตอบ ${b.chg} จาก ${b.n} ข้อ`,
      tip: 'ก่อนเปลี่ยนคำตอบ ให้บอกตัวเองได้ก่อนว่าข้อเดิมผิดตรงไหน'});
  }
  if (!out.length) out.push({k: 'good', title: 'จังหวะการทำข้อสอบกำลังดี', fact: `ใช้เวลาข้อละประมาณ ${b.med} วินาที`, tip: 'รักษาจังหวะนี้ไว้ในวันสอบจริง'});
  return out;
}

// ผลของการเปลี่ยนคำตอบ {text, tip} tip ว่างถ้าผลสองทางเท่ากัน
export function changeOutcome(b) {
  if (!b?.chg) return {text: 'ไม่ได้เปลี่ยนคำตอบเลย', tip: ''};
  const same = b.chg - b.wr - b.rw - b.ww;
  return {
    text: `เปลี่ยนคำตอบ ${b.chg} ข้อ จากผิดเป็นถูก ${b.wr} จากถูกเป็นผิด ${b.rw} ผิดเหมือนเดิม ${b.ww}${same > 0 ? ` กลับมาตอบข้อเดิมที่ถูก ${same}` : ''}`,
    tip: b.rw > b.wr ? 'คำตอบแรกของคุณมักถูก เปลี่ยนเมื่อมีเหตุผลชัดเท่านั้น' : b.wr > b.rw ? 'การทบทวนช่วยคุณได้ ทำต่อไป' : '',
  };
}

// พฤติกรรมรวมของการสอบล่าสุดที่มีข้อมูล คืน {b, times}
export function recentBehaviour(st) {
  const list = st.x.filter(r => r.b).slice(0, LAST_EXAMS).map(r => r.b);
  return {b: sumBehaviour(list), times: list.length};
}

// ผลสอบจำลองของวิชา id รวม 5 ครั้งล่าสุด st.x เรียงใหม่ไปเก่าอยู่แล้ว
// last คือครั้งล่าสุด areas คือ [ถูก, ข้อ] ต่อหมวด (ผลสอบรุ่นเก่าไม่มีรายหมวด)
export function examSummary(st, id, count) {
  const list = st.x.filter(r => r.by[id]).slice(0, LAST_EXAMS).map(r => ({t: r.t, ok: r.by[id][0], n: r.by[id][1], areas: r.by[id][2]}));
  const areas = Array.from({length: count}, (_, k) => ({k, ok: 0, n: 0, pct: null}));
  for (const r of list) r.areas?.forEach(([ok, n], k) => { if (areas[k]) { areas[k].ok += ok; areas[k].n += n; } });
  for (const a of areas) if (a.n) a.pct = pct(a.ok, a.n);
  const ok = list.reduce((s, r) => s + r.ok, 0), n = list.reduce((s, r) => s + r.n, 0);
  return {list, last: list[0] || null, ok, n, pct: n ? pct(ok, n) : null, areas};
}

// หมวดที่ต่ำกว่าเกณฑ์ ต่ำสุดก่อน คะแนนเท่ากันให้หมวดที่มีข้อมูลมากกว่าขึ้นก่อน areas = [{ok, n, ...}]
export const weakAreas = (areas, min, max = 3) => areas
  .filter(a => a.n >= min && a.ok * 100 < PASS_PCT * a.n)
  .sort((p, q) => (p.ok / p.n - q.ok / q.n) || (q.n - p.n)).slice(0, max);

const WRONG_WEIGHT = 3;
// เรื่องที่ควรอ่านและหนังสือของหมวด k wrong คือเลขข้อที่ผิด เรียงข้อสำคัญก่อน ใช้เฉพาะข้อมูลที่มีในข้อสอบ
export function reading({items, refs}, map, k, wrong) {
  const mine = wrong.filter(n => map.charCodeAt(n) - 48 === k), bad = new Set(mine), score = new Map();
  const topics = [...new Set(mine.map(n => items[n].t).filter(Boolean))].slice(0, 4);
  items.forEach((q, n) => {
    if (map.charCodeAt(n) - 48 !== k) return;
    for (const r of new Set(q.ref.match(/\d+/g) || [])) if (refs[r]) score.set(r, (score.get(r) || 0) + (bad.has(n) ? WRONG_WEIGHT : 1));
  });
  const books = [...score].sort((p, q) => (q[1] - p[1]) || (p[0] - q[0])).slice(0, 3).map(([r]) => refs[r]);
  return {topics, books};
}

const ROUND_MIN = 10; // ทำน้อยกว่านี้ยังเทียบรอบกันไม่ได้
// รอบทั้งหมดของวิชา past = st.r (เก่าไปใหม่) cur = รอบที่กำลังทำ {no, a, k} คืน {rows, text}
export function rounds(past, cur) {
  const rows = (past || []).map(r => ({no: r.no, done: r.done, right: r.right, now: false}));
  const done = cur ? Object.keys(cur.a || {}).length : 0;
  if (done) rows.push({no: cur.no || rows.length + 1, done, right: Object.keys(cur.k || {}).length, now: true});
  for (const r of rows) r.pct = r.done ? pct(r.right, r.done) : 0;
  const two = rows.filter(r => r.done >= ROUND_MIN).slice(-2);
  let text = '';
  if (two.length === 2) {
    const d = two[1].pct - two[0].pct;
    text = d > 0 ? `ดีขึ้นจากรอบก่อน ${d}%` : d < 0 ? `ลดลงจากรอบก่อน ${-d}% ลองดูข้อที่ผิดบ่อยอีกครั้ง` : 'คะแนนเท่ากับรอบก่อน';
  }
  return {rows, text};
}
