// สถิติคำตอบ: ฟังก์ชันล้วน ไม่แตะ DOM ใช้ทั้งในเบราว์เซอร์และในการทดสอบ node
// โครงข้อมูล st = {v: 1, q: {s1: {"12": [ทำ, ผิด, ตอบผิดครั้งล่าสุด, ถูกครั้งล่าสุด]}}, x: [ผลสอบ]}
// และ r: {s1: [{t, no, done, right}]} รอบที่จบแล้วของโหมดฝึก กับ p: {s1: ความคืบหน้ารอบปัจจุบัน} ดู progress.js
// f: {s1: {"12": [ปักธงไหม 0 หรือ 1, เวลาที่เปลี่ยนล่าสุด ms]}} ปักธงแล้วเอาออกก็เก็บไว้ (0) เพื่อให้รวมสองเครื่องได้ถูก
// คีย์ "12" คือลำดับข้อจาก 0 (ข้อ 13 ในหน้าจอ) ตอบผิดครั้งล่าสุด -1 คือไม่ได้ตอบหรือไม่เคยผิด
import {cleanProgressMap, cleanRounds, lostRound, mergeProgress, mergeRounds} from './progress.js';

export const MIN_SUBJECT = 10; // ต้องตอบอย่างน้อยกี่ข้อจึงคิดคะแนนวิชา
export const MIN_AREA = 5;     // ต้องตอบอย่างน้อยกี่ข้อจึงคิดคะแนนหมวด
export const PASS_PCT = 60;
export const X_MAX = 50;

export const emptyStats = () => ({v: 1, q: {}, x: [], r: {}, p: {}, f: {}});

// ผลสอบหนึ่งครั้ง {t, id, n, ok, sec, by: {วิชา: [ถูก, ข้อ, [[ถูก, ข้อ] ต่อหมวด]]}, src, b} รุ่นเก่าไม่มีหมวด src และ b
const BKEYS = ['n', 'blank', 'out', 'med', 'fast', 'fastOk', 'slow', 'chg', 'wr', 'rw', 'ww'];
const nat = v => Number.isInteger(v) && v >= 0 && v < 1e6;
const pair = v => Array.isArray(v) && nat(v[0]) && nat(v[1]) && v[0] <= v[1];
export function cleanExam(r) {
  if (!r || typeof r !== 'object' || !Number.isFinite(r.t) || r.t < 0 || !nat(r.id) || r.id > 8) return null;
  if (!pair([r.ok, r.n]) || !nat(r.sec) || !r.by || typeof r.by !== 'object') return null;
  const out = {t: r.t, id: r.id, n: r.n, ok: r.ok, sec: r.sec, by: {}};
  for (const [k, v] of Object.entries(r.by)) {
    if (!/^[1-8]$/.test(k) || !pair(v)) continue;
    out.by[k] = [v[0], v[1]];
    if (Array.isArray(v[2]) && v[2].length <= 10 && v[2].every(pair)) out.by[k].push(v[2].map(a => [a[0], a[1]]));
  }
  if (r.src === 'rnd' || r.src === 'miss') out.src = r.src;
  const b = r.b;
  if (b && typeof b === 'object' && BKEYS.every(k => nat(b[k])) && b.fastOk <= b.fast && b.wr + b.rw + b.ww <= b.chg
    && [b.blank, b.fast, b.slow, b.chg].every(v => v <= b.n)) out.b = Object.fromEntries(BKEYS.map(k => [k, b[k]]));
  return out;
}

// อ่านข้อมูลที่เก็บไว้ ซึ่งอาจผิดรูปแบบ จึงตรวจทีละส่วนและทิ้งส่วนที่ใช้ไม่ได้
export function clean(obj) {
  const out = emptyStats();
  if (!obj || typeof obj !== 'object') return out;
  if (obj.q && typeof obj.q === 'object') {
    for (const [sk, bag] of Object.entries(obj.q)) {
      if (!/^s[1-8]$/.test(sk) || !bag || typeof bag !== 'object') continue;
      for (const [k, e] of Object.entries(bag)) {
        if (!/^\d{1,3}$/.test(k) || Number(k) >= 500 || !Array.isArray(e) || e.length !== 4) continue;
        if (!e.every(v => Number.isFinite(v))) continue;
        (out.q[sk] ||= {})[k] = e.map(v => Math.trunc(v));
      }
    }
  }
  if (Array.isArray(obj.x)) {
    out.x = obj.x.map(cleanExam).filter(Boolean).sort((p, q) => q.t - p.t).slice(0, X_MAX);
  }
  for (let id = 1; id <= 8; id++) {
    const rounds = cleanRounds(obj.r?.['s' + id]);
    if (rounds.length) out.r['s' + id] = rounds;
  }
  out.p = cleanProgressMap(obj.p, 's');
  if (obj.f && typeof obj.f === 'object') {
    for (const [sk, bag] of Object.entries(obj.f)) {
      if (!/^s[1-8]$/.test(sk) || !bag || typeof bag !== 'object') continue;
      for (const [k, e] of Object.entries(bag)) {
        if (!/^\d{1,3}$/.test(k) || Number(k) >= 500 || !Array.isArray(e) || e.length !== 2) continue;
        if ((e[0] !== 0 && e[0] !== 1) || !Number.isFinite(e[1]) || e[1] < 0) continue;
        (out.f[sk] ||= {})[k] = [e[0], Math.trunc(e[1])];
      }
    }
  }
  return out;
}

// รวมสองชุดเข้าด้วยกัน ข้อที่มีคนทำมากกว่าชนะ เสมอให้ a ชนะ ผลสอบรวมตามเวลา ไม่ซ้ำ
export function mergeStats(a, b) {
  const A = clean(a), B = clean(b), out = emptyStats();
  for (const sk of new Set([...Object.keys(A.q), ...Object.keys(B.q)])) {
    const ka = A.q[sk] || {}, kb = B.q[sk] || {}, bag = (out.q[sk] = {});
    for (const k of new Set([...Object.keys(ka), ...Object.keys(kb)])) {
      const ea = ka[k], eb = kb[k];
      bag[k] = !eb ? ea.slice() : !ea ? eb.slice() : (eb[0] > ea[0] ? eb.slice() : ea.slice());
    }
  }
  for (const sk of new Set([...Object.keys(A.f), ...Object.keys(B.f)])) {
    // ธงของข้อเดียวกัน ฝั่งที่เปลี่ยนทีหลังชนะ เวลาเท่ากันเลือกของ a
    const fa = A.f[sk] || {}, fb = B.f[sk] || {}, bag = (out.f[sk] = {});
    for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
      const ea = fa[k], eb = fb[k];
      bag[k] = !eb ? ea.slice() : !ea ? eb.slice() : (eb[1] > ea[1] ? eb.slice() : ea.slice());
    }
  }
  const seen = new Map();
  for (const r of [...A.x, ...B.x]) if (!seen.has(r.t)) seen.set(r.t, r);
  out.x = [...seen.values()].sort((p, q) => q.t - p.t).slice(0, X_MAX);
  for (let id = 1; id <= 8; id++) {
    const sk = 's' + id, lost = lostRound(A.p[sk], B.p[sk]);
    const rounds = mergeRounds(A.r[sk], [...(B.r[sk] || []), ...(lost ? [lost] : [])]), p = mergeProgress(A.p[sk], B.p[sk]);
    if (rounds.length) out.r[sk] = rounds;
    if (p) out.p[sk] = p;
  }
  return out;
}

// บันทึกคำตอบหนึ่งข้อ choice คือลำดับตัวเลือก หรือ -1 ถ้าไม่ได้ตอบ ok คือถูกหรือไม่
export function recordItem(st, id, n, choice, ok) {
  const bag = (st.q['s' + id] ||= {});
  const e = (bag[n] ||= [0, 0, -1, 0]);
  e[0]++;
  if (!ok) { e[1]++; e[2] = choice; }
  e[3] = ok ? 1 : 0;
  return st;
}

// เพิ่มผลสอบหนึ่งครั้ง rec ดูที่ cleanExam id 0 คือทั้ง 8 วิชา
export function addExam(st, rec) {
  st.x = [rec, ...st.x].sort((p, q) => q.t - p.t).slice(0, X_MAX);
  return st;
}

const areaOf = (map, n) => map.charCodeAt(n) - 48;

// ปักธงหรือเอาธงออกของข้อ n ในวิชา id เวลาใหม่กว่าครั้งก่อนเสมอ เพื่อให้เครื่องอื่นรับค่านี้ทับของเก่าได้
export function setFlag(st, id, n, on, now = Date.now()) {
  const bag = ((st.f ||= {})['s' + id] ||= {});
  const prev = bag[n];
  bag[n] = [on ? 1 : 0, Math.max(now, (prev?.[1] ?? 0) + 1)];
  return st;
}
// ข้อ n ของวิชา id ปักธงอยู่หรือไม่
export const isFlagged = (st, id, n) => st.f?.['s' + id]?.[n]?.[0] === 1;
// เลขข้อของวิชา id ที่ปักธงอยู่ เรียงจากปักล่าสุดก่อน
export function flagList(st, id) {
  return Object.entries(st.f?.['s' + id] || {})
    .filter(([, e]) => e[0] === 1)
    .sort((p, q) => (q[1][1] - p[1][1]) || (Number(p[0]) - Number(q[0])))
    .map(([k]) => Number(k));
}

// สรุปของวิชา id: ตอบไปกี่ข้อ ถูกกี่ข้อ (ดูคำตอบล่าสุด) และยังตอบผิดอยู่กี่ข้อ
export function summary(st, id) {
  const bag = st.q['s' + id] || {};
  let answered = 0, right = 0, missed = 0;
  for (const e of Object.values(bag)) {
    answered++;
    if (e[3] === 1) right++; else missed++;
  }
  return {answered, right, missed, pct: answered ? Math.round(right * 100 / answered) : null};
}

// สรุปแยกตามหมวด คืนค่าหนึ่งรายการต่อหมวด 0 ถึง names.length-1
export function areaSummary(st, id, map, count) {
  const out = Array.from({length: count}, (_, k) => ({k, size: 0, answered: 0, right: 0, pct: null}));
  for (let n = 0; n < map.length; n++) if (areaOf(map, n) < count) out[areaOf(map, n)].size++;
  for (const [k, e] of Object.entries(st.q['s' + id] || {})) {
    const n = Number(k), a = n < map.length ? areaOf(map, n) : -1;
    if (a < 0 || a >= count) continue;
    out[a].answered++;
    if (e[3] === 1) out[a].right++;
  }
  for (const o of out) o.pct = o.answered ? Math.round(o.right * 100 / o.answered) : null;
  return out;
}

// ข้อที่ตอบผิดของวิชา เรียง ยังผิดอยู่ก่อน แล้วผิดหลายครั้งก่อน แล้วทำหลายครั้งก่อน
export function wrongItems(st, id) {
  return Object.entries(st.q['s' + id] || {})
    .filter(([, e]) => e[1] >= 1)
    .map(([k, e]) => ({n: Number(k), tries: e[0], wrongs: e[1], lastWrong: e[2], ok: e[3] === 1}))
    .sort((p, q) => (p.ok - q.ok) || (q.wrongs - p.wrongs) || (q.tries - p.tries) || (p.n - q.n));
}

// ลำดับข้อสำหรับการฝึกข้อที่ผิด ยังผิดอยู่ จำกัดตามจำนวน
export const wrongDrill = (st, id, max = 20) => wrongItems(st, id).filter(w => !w.ok).slice(0, max).map(w => w.n);

// ฝึกหมวด: ข้อที่ยังไม่เคยทำหรือยังผิดอยู่ขึ้นก่อน สุ่มในแต่ละกลุ่ม
export function areaDrill(st, id, map, area, count = 10, rnd = Math.random) {
  const bag = st.q['s' + id] || {};
  const first = [], rest = [];
  for (let n = 0; n < map.length; n++) {
    if (areaOf(map, n) !== area) continue;
    const e = bag[n];
    (!e || e[3] !== 1 ? first : rest).push(n);
  }
  const shuffled = arr => shuffle(arr, rnd);
  return [...shuffled(first), ...shuffled(rest)].slice(0, count);
}

// สลับลำดับแบบ Fisher-Yates ในที่เดิม
export function shuffle(arr, rnd = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// เรดาร์ของวิชาหรือหมวด axes = [{name, pct (null ถ้ายังไม่พอ), title, href หรือ act กับ v}]
// รูปเป็น SVG และป้ายชื่ออยู่เป็นลิงก์ซ้อนทับ เพื่อให้ตัดคำขึ้นบรรทัดใหม่ได้
export function radarHtml(axes, summaryText) {
  // สูงกว่ากว้าง ให้ป้ายสามบรรทัดของ 9 หมวดไม่ทับกันบนจอ 320px
  const C = 180, CY = 210, H = 420, R = 110, n = axes.length;
  const pt = (i, r, ry = r) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    return [C + r * Math.cos(a), CY + ry * Math.sin(a)];
  };
  const f = v => Math.round(v * 10) / 10;
  let rings = '';
  for (const p of [20, 40, 60, 80, 100]) {
    rings += `<circle cx="${C}" cy="${CY}" r="${f(R * p / 100)}" class="${p === PASS_PCT ? 'pass' : 'ring'}"/>`;
  }
  const axisLines = axes.map((_, i) => {
    const [x, y] = pt(i, R);
    return `<line x1="${C}" y1="${CY}" x2="${f(x)}" y2="${f(y)}" class="axis"/>`;
  }).join('');
  const have = axes.map((a, i) => a.pct === null ? null : pt(i, R * a.pct / 100));
  const valid = have.filter(Boolean);
  const poly = valid.length >= 3
    ? `<polygon points="${valid.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" class="shape"/>` : '';
  const dots = have.map((p, i) => p
    ? `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="4.5" class="dot"/>`
    : `<circle cx="${C}" cy="${CY}" r="4.5" class="hollow"/>`).join('');
  const labels = axes.map((a, i) => {
    const [px, y] = pt(i, R + 34, R + 66), dx = px - C;
    const x = Math.abs(dx) < 1 ? C : C + Math.sign(dx) * Math.max(Math.abs(dx), 60); // คู่ป้ายบนหรือล่างสุดไม่ชิดกันเกินไป
    const pct = a.pct === null ? 'ยังไม่พอ' : `${a.pct}%`;
    const cls = `rl${a.pct === null ? ' thin' : ''}`;
    const at = `style="left:${(x / 360 * 100).toFixed(2)}%;top:${(y / H * 100).toFixed(2)}%"`;
    const inner = `<span class="rn">${esc(a.name)}</span><b class="rp">${pct}</b>`;
    return a.href
      ? `<a class="${cls}" href="${esc(a.href)}" title="${esc(a.title)}" ${at}>${inner}</a>`
      : `<button type="button" class="${cls}" data-act="${esc(a.act)}" data-v="${esc(a.v)}" title="${esc(a.title)}" ${at}>${inner}</button>`;
  }).join('');
  return `<div class="radar">
    <svg viewBox="0 0 360 ${H}" role="img" aria-label="${esc(summaryText)}"><g>${rings}${axisLines}${poly}${dots}</g></svg>
    ${labels}</div>`;
}
