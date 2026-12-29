// สนามสอบจำลอง: ฟังก์ชันล้วนสำหรับการสุ่มข้อ เวลา และการตรวจ ไม่แตะ DOM
import {shuffle, wrongItems} from './stats.js';
import {newSeed, optOrder} from './shuffle.js';

export const MINUTES = {1: 40, 2: 40, 3: 30, 4: 40, 5: 40, 6: 20, 7: 40, 8: 40}; // เท่าสนามจริง ใช้เป็นทั้งจำนวนข้อและนาที
export const ORDER = [1, 4, 2, 3, 7, 6, 8, 5];  // ลำดับวิชาในวันสอบจริง
export const PASS = 0.6;
// เกณฑ์เวลาต่อข้อ (วินาที) เวลาที่ให้คือข้อละ 60 วินาที
export const FAST_SEC = 20, SLOW_SEC = 90;
export const WARN_MIN = [10, 5, 1]; // เตือนเมื่อเหลือเวลากี่นาที
// ผ่านเมื่อถูกอย่างน้อยร้อยละ 60 เทียบด้วยจำนวนเต็มเพื่อไม่ให้เศษทศนิยมทำผิด
export const passOk = (ok, n) => ok * 10 >= n * 6;

// สุ่มข้อโดยไม่ซ้ำ กระจายตามสัดส่วนขนาดของแต่ละหมวด แล้วสลับลำดับทั้งหมด
// map คือสตริงตัวเลขยาวเท่าจำนวนข้อ ตัวที่ n คือหมวดของข้อ n ข้อใน skip จะไม่ถูกเลือก
export function sampleItems(map, count, rnd = Math.random, skip = new Set()) {
  const N = map.length - skip.size, pools = new Map();
  for (let n = 0; n < map.length; n++) {
    if (skip.has(n)) continue;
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

// ข้อที่ผิดบ่อยก่อน ถ้าไม่พอสุ่มข้ออื่นมาเติม แล้วสลับทั้งหมด ไม่มีข้อซ้ำ
export function missedFirst(st, id, map, count, rnd = Math.random) {
  const miss = wrongItems(st, id).map(w => w.n).filter(n => n < map.length).slice(0, count);
  return shuffle([...miss, ...sampleItems(map, count - miss.length, rnd, new Set(miss))], rnd);
}

// สร้างสนามสอบ all เป็นจริงถ้าครบ 8 วิชา areas คือ {วิชา: {map}} src คือ 'rnd' สุ่มทั้งวิชา หรือ 'miss' ข้อที่ผิดบ่อยก่อน
// sh คือเลขตั้งต้นของการสลับตัวเลือก count ใช้ในการทดสอบอัตโนมัติเท่านั้น
export function newSession({all, id, src = 'rnd', st = null, areas, now = Date.now(), rnd = Math.random, seed = newSeed(), count = 0}) {
  const secs = (all ? ORDER : [id]).map(sid => {
    const n = count || MINUTES[sid], map = areas[sid].map;
    return {id: sid, qs: src === 'miss' && st ? missedFirst(st, sid, map, n, rnd) : sampleItems(map, n, rnd),
      a: {}, f: {}, tm: {}, ch: {}, fc: {}, min: MINUTES[sid], done: false, c: null, sec: 0};
  });
  return {all: !!all, src, sh: seed, secs, k: 0, i: 0, min: secs[0].min, ss: 0, end: 0, wn: 0, start: now, fin: 0};
}

// ลำดับตัวเลือกของข้อ n ในสนามสอบนี้ [ช่องที่แสดง] = ลำดับตัวเลือกเดิม สนามสอบเก่าที่ไม่มี sh ไม่สลับ
export const examOrder = (sess, n) => optOrder(sess.sh || 0, n);

// เริ่มนับเวลาวิชาปัจจุบัน
export function startSection(sess, now) {
  sess.min = sess.secs[sess.k].min;
  sess.i = 0;
  sess.ss = now;
  sess.end = now + sess.min * 60000;
  sess.wn = 0;
}

// เวลาที่เหลือเป็นมิลลิวินาที
export const remaining = (sess, now) => sess.end ? Math.max(0, sess.end - now) : sess.min * 60000;
export const timeUp = (sess, now) => !!sess.end && now >= sess.end;

// ถึงเวลาเตือนหรือยัง คืนจำนวนนาทีที่เหลือ (ปัดขึ้น) หรือ 0 เตือนครั้งเดียวต่อช่วง จำไว้ใน sess.wn
export function dueWarning(sess, now) {
  if (!sess.end || timeUp(sess, now)) return 0;
  const left = sess.end - now, hit = WARN_MIN.filter(m => m < sess.min && left <= m * 60000).pop();
  if (!hit || (sess.wn && sess.wn <= hit)) return 0;
  sess.wn = hit;
  return Math.ceil(left / 60000);
}

export const blanks = sec => sec.qs.length - Object.keys(sec.a).length;
export const firstBlank = sec => sec.qs.findIndex((_, p) => sec.a[p] === undefined);

// เพิ่มเวลาที่เห็นข้อที่ pos บนจอ
export function addTime(sess, pos, ms) {
  const sec = sess.secs[sess.k];
  if (!sec || !(ms > 0) || pos < 0 || pos >= sec.qs.length) return;
  const tm = (sec.tm ||= {});
  tm[pos] = Math.round(((tm[pos] || 0) + ms / 1000) * 10) / 10;
}

// ตอบได้หลายครั้ง ตอบทับได้ ไม่บอกว่าถูกหรือผิด choice คือลำดับตัวเลือกเดิม จำคำตอบแรกและจำนวนครั้งที่เปลี่ยนไว้
export function answer(sess, pos, choice) {
  const sec = sess.secs[sess.k];
  if (!sec || pos < 0 || pos >= sec.qs.length || !(choice >= 0 && choice <= 3)) return false;
  const old = sec.a[pos];
  if (old === undefined) (sec.fc ||= {})[pos] = choice;
  else if (old !== choice) (sec.ch ||= {})[pos] = (sec.ch[pos] || 0) + 1;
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
  Object.assign(sec, {c: g.c, ok: g.ok, done: true, sec: used, out: timeUp(sess, at) ? 1 : 0});
  if (sec.tm) sec.b = behaviour(sec, items); // สนามสอบรุ่นเก่าไม่ได้จับเวลารายข้อ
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

// พฤติกรรมการทำข้อสอบของวิชาหนึ่ง นับเฉพาะตัวเลข ไม่มีข้อความข้อสอบ
// n ข้อทั้งหมด blank ไม่ได้ตอบ out หมดเวลา med ค่ากลางวินาทีต่อข้อ fast fastOk ตอบเร็วและถูก slow ใช้เวลานาน
// chg ข้อที่เปลี่ยนคำตอบ wr ผิดเป็นถูก rw ถูกเป็นผิด ww ผิดเหมือนเดิม (ที่เหลือคือกลับมาตอบเดิมที่ถูก)
export function behaviour(sec, items) {
  const b = {n: sec.qs.length, blank: blanks(sec), out: sec.out ? 1 : 0, med: 0, fast: 0, fastOk: 0, slow: 0, chg: 0, wr: 0, rw: 0, ww: 0};
  const times = [];
  sec.qs.forEach((n, p) => {
    const t = sec.tm?.[p] || 0, a = sec.a[p], right = a === items[n].a;
    if (t) times.push(t);
    if (t > SLOW_SEC) b.slow++;
    if (a === undefined) return;
    if (t && t < FAST_SEC) { b.fast++; if (right) b.fastOk++; }
    if (!sec.ch?.[p]) return;
    b.chg++;
    const was = sec.fc?.[p] === items[n].a;
    if (right && !was) b.wr++;
    else if (!right) b[was ? 'rw' : 'ww']++;
  });
  times.sort((x, y) => x - y);
  if (times.length) {
    const h = times.length >> 1;
    b.med = Math.round(times.length % 2 ? times[h] : (times[h - 1] + times[h]) / 2);
  }
  return b;
}

// รวมพฤติกรรมหลายวิชาหรือหลายครั้ง med ของผลรวมเป็นค่าเฉลี่ยถ่วงน้ำหนักตามจำนวนข้อ
export function sumBehaviour(list) {
  const out = {n: 0, blank: 0, out: 0, med: 0, fast: 0, fastOk: 0, slow: 0, chg: 0, wr: 0, rw: 0, ww: 0};
  for (const b of list) for (const k of Object.keys(out)) out[k] += k === 'med' ? b.med * b.n : b[k];
  out.med = out.n ? Math.round(out.med / out.n) : 0;
  return out;
}

// ลำดับการแก้ไขของสนามสอบ เพิ่มขึ้นเสมอ ใช้เลือกชุดล่าสุดเมื่อเปิดหลายแท็บ
export const stamp = (sess, now = Date.now()) => { sess.u = Math.max(now, (sess.u || 0) + 1); return sess; };

// สองแท็บเก็บสนามสอบไว้คนละชุด เลือกชุดล่าสุด gone คือ start ของการสอบที่จบหรือเลิกแล้ว จะไม่กลับมาอีก
export function pickSession(mine, theirs, gone = []) {
  const live = x => (x && !gone.includes(x.start) ? x : null), a = live(mine), b = live(theirs);
  if (!a || !b) return a || b;
  if (a.start !== b.start) return b.start > a.start ? b : a;
  return (b.u || 0) > (a.u || 0) ? b : a;
}

// บันทึกผลสอบสำหรับเก็บในสถิติ st.x เวลาเริ่มสอบเป็นรหัสของการสอบ การสอบเดียวกันจึงไม่ถูกนับซ้ำ
export function examRecord(sess, areas) {
  const done = sess.secs.filter(s => s.done), t = totals(sess), bs = done.map(s => s.b).filter(Boolean);
  return {t: sess.start, id: sess.all ? 0 : done[0].id, n: t.n, ok: t.ok, sec: t.sec, src: sess.src === 'miss' ? 'miss' : 'rnd',
    by: Object.fromEntries(done.map(s => [s.id, [s.ok, s.qs.length,
      areaScore(s, areas[s.id].map, areas[s.id].names.length).map(a => [a.ok, a.n])]])),
    ...(bs.length ? {b: sumBehaviour(bs)} : {})};
}
