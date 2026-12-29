// สนามสอบจำลอง: ฟังก์ชันล้วนสำหรับการสุ่มข้อ เวลา และการตรวจ ไม่แตะ DOM
import {shuffle} from './stats.js';

export const MINUTES = {1: 40, 2: 40, 3: 30, 4: 40, 5: 40, 6: 20, 7: 40, 8: 40}; // ตารางสอบของสภาการพยาบาล
export const ORDER = [1, 4, 2, 3, 7, 6, 8, 5];  // ลำดับวิชาในวันสอบจริง
export const PASS = 0.6;
export const SHORT_N = 10, LONG_N = 100;
// ผ่านเมื่อถูกอย่างน้อยร้อยละ 60 เทียบด้วยจำนวนเต็มเพื่อไม่ให้เศษทศนิยมทำผิด
export const passOk = (ok, n) => ok * 10 >= n * 6;

// จำนวนข้อและนาทีของวิชาหนึ่งตามรูปแบบ ข้อละ 1 นาทียกเว้นเหมือนวันสอบ
export function sectionSize(id, mode) {
  if (mode === 'short') return {n: SHORT_N, min: SHORT_N};
  if (mode === 'long') return {n: LONG_N, min: LONG_N};
  return {n: MINUTES[id], min: MINUTES[id]};
}

// สุ่มข้อโดยไม่ซ้ำ กระจายตามสัดส่วนขนาดของแต่ละหมวด แล้วสลับลำดับทั้งหมด
// map คือสตริงตัวเลขยาวเท่าจำนวนข้อ ตัวที่ n คือหมวดของข้อ n
export function sampleItems(map, count, rnd = Math.random) {
  const N = map.length, pools = new Map();
  for (let n = 0; n < N; n++) {
    const k = map.charCodeAt(n) - 48;
    if (!pools.has(k)) pools.set(k, []);
    pools.get(k).push(n);
  }
  const want = Math.min(count, N);
  const keys = [...pools.keys()].sort((a, b) => a - b);
  const quota = keys.map(k => want * pools.get(k).length / N);
  const base = quota.map(Math.floor);
  let rest = want - base.reduce((s, v) => s + v, 0);
  keys.map((_, i) => ({i, r: quota[i] - base[i]}))
    .sort((p, q) => (q.r - p.r) || (p.i - q.i))
    .slice(0, rest).forEach(({i}) => base[i]++);
  const picked = [];
  keys.forEach((k, i) => {
    picked.push(...shuffle([...pools.get(k)], rnd).slice(0, base[i]));
  });
  return shuffle(picked, rnd);
}

// สร้างสนามสอบ all เป็นจริงถ้าครบ 8 วิชา areas คือ {วิชา: {map}}
export function newSession({all, id, mode = 'real', areas, now = Date.now(), rnd = Math.random}) {
  const ids = all ? ORDER : [id];
  const secs = ids.map(sid => {
    const {n, min} = sectionSize(sid, mode);
    return {id: sid, qs: sampleItems(areas[sid].map, n, rnd), a: {}, f: {}, min, done: false, c: null, sec: 0};
  });
  return {all: !!all, mode, secs, k: 0, i: 0, min: secs[0].min, ss: 0, end: 0, start: now, fin: 0};
}

// เริ่มนับเวลาวิชาปัจจุบัน
export function startSection(sess, now) {
  sess.min = sess.secs[sess.k].min;
  sess.i = 0;
  sess.ss = now;
  sess.end = now + sess.min * 60000;
}

// เวลาที่เหลือเป็นมิลลิวินาที
export const remaining = (sess, now) => sess.end ? Math.max(0, sess.end - now) : sess.min * 60000;
export const timeUp = (sess, now) => !!sess.end && now >= sess.end;

// ตอบได้หลายครั้ง ตอบทับได้ ไม่บอกว่าถูกหรือผิด
export function answer(sess, pos, choice) {
  const sec = sess.secs[sess.k];
  if (!sec || pos < 0 || pos >= sec.qs.length || !(choice >= 0 && choice <= 3)) return false;
  sec.a[pos] = choice;
  return true;
}

export function toggleFlag(sess, pos) {
  const sec = sess.secs[sess.k];
  if (!sec || pos < 0 || pos >= sec.qs.length) return false;
  if (sec.f[pos]) delete sec.f[pos]; else sec.f[pos] = 1;
  return !!sec.f[pos];
}

// ตรวจวิชาหนึ่ง items คือข้อสอบทั้ง 500 ข้อของวิชานั้น ไม่ตอบถือว่าผิด
export function gradeSec(sec, items) {
  const c = sec.qs.map((n, p) => (sec.a[p] !== undefined && sec.a[p] === items[n].a ? 1 : 0));
  const ok = c.reduce((s, v) => s + v, 0);
  return {c, ok, n: sec.qs.length, pass: passOk(ok, sec.qs.length)};
}

// ส่งวิชาปัจจุบัน at คือเวลาที่ส่ง ถ้าหมดเวลาใช้เวลาเต็มตามที่กำหนด
export function submitSection(sess, at, items) {
  const sec = sess.secs[sess.k];
  const g = gradeSec(sec, items);
  const used = Math.min(sess.min * 60, Math.max(0, Math.round((at - sess.ss) / 1000)));
  Object.assign(sec, {c: g.c, ok: g.ok, done: true, sec: used});
  sess.k++;
  sess.end = 0;
  sess.i = 0;
  return g;
}

export const finished = sess => sess.k >= sess.secs.length;

// จำนวนข้อ ถูก และเวลาที่ใช้ของวิชาที่ส่งแล้ว
export function totals(sess) {
  const done = sess.secs.filter(s => s.done);
  return {
    subjects: done.length,
    n: done.reduce((s, x) => s + x.qs.length, 0),
    ok: done.reduce((s, x) => s + x.ok, 0),
    passed: done.filter(x => passOk(x.ok, x.qs.length)).length,
    sec: done.reduce((s, x) => s + x.sec, 0),
  };
}

// คะแนนรายหมวดของวิชาที่ส่งแล้ว
export function areaScore(sec, map, count) {
  const out = Array.from({length: count}, (_, k) => ({k, n: 0, ok: 0}));
  sec.qs.forEach((n, p) => {
    const k = map.charCodeAt(n) - 48;
    if (k < 0 || k >= count) return;
    out[k].n++;
    if (sec.c?.[p]) out[k].ok++;
  });
  return out;
}
