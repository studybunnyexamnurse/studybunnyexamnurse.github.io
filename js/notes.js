// โน้ตรายข้อ: ฟังก์ชันข้อมูลล้วน ตัวสร้าง HTML และการซิงก์กับบัญชี
// โน้ตเก็บตามดัชนีข้อในวิชา (0 ถึง 499) ไม่ใช่ตำแหน่งบนหน้าจอ เพราะการสลับลำดับข้อไม่ควรทำให้โน้ตย้ายที่
// รูปแบบในบัญชี: {"ข้อ": {x: ข้อความ, t: รุ่นของข้อความ เป็นเวลาที่แก้ ms}} ถ้า x เป็นข้อความว่าง คือลบแล้ว (tombstone)
// ในเครื่องมี s เพิ่ม: t ของรุ่นในบัญชีที่ข้อความนี้แก้ต่อมา s เท่ากับ t คือส่งแล้ว ไม่มี s คือเขียนโดยยังไม่เคยเห็นของบัญชี
import {loadNotes, saveNotes} from './firebase.js';

export const NOTE_MAX = 1000;        // ตัวอักษรสูงสุดของโน้ตหนึ่งข้อ
export const NOTE_JSON_MAX = 300000; // ขนาด JSON ของวิชาหนึ่งวิชาที่ส่งขึ้นบัญชีได้ ตรงกับกฎของ Firestore
const ITEMS = 500, WARN_AT = 800, LOCAL_DELAY = 400, REMOTE_DELAY = 3000,
  STALE_AFTER = 60000, COMPOSE_WAIT = 1500;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// ---------- ข้อมูลล้วน (ทดสอบได้ใน node) ----------
// อ่านข้อมูลที่เก็บไว้ ตรวจทีละรายการ ทิ้งรายการที่ใช้ไม่ได้ ไม่ตัดข้อความที่ยาวเกิน NOTE_MAX เพราะอาจมาจากการต่อสองข้อความ
export function cleanNotes(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, e] of Object.entries(obj)) {
    if (!/^(0|[1-9]\d{0,2})$/.test(k) || Number(k) >= ITEMS) continue;
    if (!e || typeof e !== 'object' || typeof e.x !== 'string' || !Number.isFinite(e.t)) continue;
    out[k] = {x: e.x, t: Math.trunc(e.t)};
    if (Number.isFinite(e.s)) out[k].s = Math.trunc(e.s);
  }
  return out;
}

const synced = e => ({x: e.x, t: e.t, s: e.t});
const isDirty = e => e.s !== e.t;
export const hasDirty = obj => Object.values(obj).some(isDirty);
// รูปแบบที่ส่งขึ้นบัญชี ไม่มี s
export const forRemote = obj => Object.fromEntries(Object.entries(obj).map(([k, e]) => [k, {x: e.x, t: e.t}]));

// ต่อสองข้อความ ของบัญชีขึ้นก่อน เว้นหนึ่งบรรทัด ถ้าข้อความหนึ่งอยู่ในอีกข้อความแล้วไม่ต่อซ้ำ
export function joinText(remote, mine) {
  if (remote.includes(mine)) return remote;
  if (mine.includes(remote)) return mine;
  return `${remote}\n\n${mine}`;
}

// รวมหนึ่งข้อของเครื่องนี้ (l) กับของบัญชี (r) แก้ทั้งสองฝั่งโดยไม่เห็นกัน จะต่อข้อความกัน ไม่ทิ้งฝั่งใด
function mergeOne(l, r) {
  if (!r) return {x: l.x, t: l.t};          // บัญชีไม่มี ต้องส่งขึ้นไป
  if (!l || l.x === r.x) return synced(r);
  if (!isDirty(l)) return r.t >= l.t ? synced(r) : {x: l.x, t: l.t, s: r.t};
  const t = Math.max(l.t, r.t + 1);
  if (l.s === r.t || !r.x) return {x: l.x, t, s: r.t}; // แก้ต่อจากรุ่นนี้ หรืออีกฝั่งลบไปแล้ว
  const x = joinText(r.x, l.x);             // เครื่องนี้ว่างอยู่ จะได้ของบัญชี
  return x === r.x ? synced(r) : {x, t, s: r.t};
}
// รวมของเครื่องนี้กับของบัญชี ไม่แก้ของเดิม
export function mergeNotes(local, remote) {
  const L = cleanNotes(local), R = cleanNotes(remote), out = {};
  for (const k of new Set([...Object.keys(L), ...Object.keys(R)])) out[k] = mergeOne(L[k], R[k]);
  return out;
}

// รวมสองชุดในเครื่องเดียวกัน (หลายแท็บ) รุ่นใหม่กว่าชนะ รุ่นเดียวกันเลือกชุดที่ส่งแล้ว
export function mergeTabs(a, b) {
  const out = {...a};
  for (const [k, e] of Object.entries(b)) {
    const m = out[k];
    if (!m || e.t > m.t || (e.t === m.t && isDirty(m) && !isDirty(e))) out[k] = e;
  }
  return out;
}

// หลังส่งสำเร็จ snap คือที่ส่งจากเครื่องนี้ wrote คือที่บัญชีเก็บจริง cur คือปัจจุบันซึ่งอาจพิมพ์ต่อระหว่างส่ง
export function afterPush(cur, snap, wrote) {
  const out = {};
  for (const k of new Set([...Object.keys(cur), ...Object.keys(wrote)])) {
    const c = cur[k], p = snap[k], w = wrote[k];
    if (!w) { out[k] = c; continue; }
    if (!c || (p && c.t === p.t && c.x === p.x)) { out[k] = synced(w); continue; }
    if (!isDirty(c)) { out[k] = c.t > w.t ? c : synced(w); continue; }
    // พิมพ์ต่อระหว่างส่ง ถ้าบัญชีต่อข้อความไว้ข้างหน้า เก็บส่วนนั้นไว้แล้วแทนเฉพาะส่วนของเครื่องนี้
    const head = p && w.x.endsWith(p.x) ? w.x.slice(0, w.x.length - p.x.length) : null;
    out[k] = head === null ? mergeOne(c, w) : {x: head + c.x, t: Math.max(c.t, w.t + 1), s: w.t};
  }
  return out;
}

// เปลี่ยนข้อความของหนึ่งข้อ คืนอ็อบเจ็กต์ใหม่ ถ้าไม่เปลี่ยนจะคืนของเดิม t เพิ่มขึ้นเสมอแม้นาฬิกาของอีกเครื่องเร็วกว่า
export function setNote(obj, n, text, now = Date.now()) {
  const cur = obj[n];
  if ((cur?.x ?? '') === text) return obj;
  const e = {x: text, t: Math.max(now, (cur?.t ?? 0) + 1)};
  if (cur?.s !== undefined) e.s = cur.s;
  return {...obj, [n]: e};
}

// รายการโน้ตที่ยังไม่ถูกลบ เรียงตามลำดับข้อ
export const notesList = obj => Object.keys(obj).map(Number).filter(n => obj[n]?.x)
  .sort((a, b) => a - b).map(n => ({n, x: obj[n].x, t: obj[n].t}));

export const fitsRemote = obj => JSON.stringify(forRemote(obj)).length <= NOTE_JSON_MAX;

// ค้นหาจากข้อความโน้ตและหัวข้อของข้อ ไม่สนตัวพิมพ์เล็กใหญ่
export function matchesQuery(text, topic, q) {
  const s = String(q ?? '').trim().toLowerCase();
  if (!s) return true;
  return String(text).toLowerCase().includes(s) || String(topic ?? '').toLowerCase().includes(s);
}

export const limitText = len => (len > NOTE_MAX ? `ยาวเกิน ${len - NOTE_MAX} ตัวอักษร ลบบางส่วนก่อนจึงพิมพ์เพิ่มได้` : len >= WARN_AT ? `เหลือ ${NOTE_MAX - len} ตัวอักษร` : '');

// ---------- การซิงก์ ----------
// ตั้งค่าจาก app.js ตอนเริ่มโหลด: key คือคีย์ของความคืบหน้า subjects คือชื่อวิชา
// topicOf(วิชา, ข้อ) คืนหัวข้อเมื่อข้อสอบของวิชานั้นโหลดอยู่แล้ว ไม่โหลดเพิ่มเพื่อหน้านี้
// openItem(วิชา, ข้อ) ไปที่ข้อนั้นในหน้าทำข้อ
let deps = {key: 'nurseExam.v1', subjects: [], topicOf: () => '', openItem: () => {}};
export function notesInit(d) { deps = {...deps, ...d}; }

let sess = null;            // {email, recs: Map วิชา -> rec} ของบัญชีที่เข้าสู่ระบบอยู่ null ถ้าไม่มี
const openSet = new Set();  // ช่องโน้ตที่นักศึกษาเปิดเองในหน้าเล็ก รูปแบบ "วิชา:ข้อ"
let delAsk = '', query = '';
const localKey = email => `${deps.key}.nt:${email}`;

// ข้อมูลในเครื่องของวิชานั้น อ่านได้ทันทีโดยไม่ต้องรอเครือข่าย
function readLocal(email, sid) {
  try { return cleanNotes(JSON.parse(localStorage.getItem(localKey(email)))?.[sid]); }
  catch { return {}; }
}
// รวมกับที่แท็บอื่นเขียนไว้แล้วจึงเก็บ คืน true ถ้าเก็บสำเร็จ
function writeLocal(rec) {
  clearTimeout(rec.lt);
  const k = localKey(rec.s.email);
  let all = null;
  try {
    all = JSON.parse(localStorage.getItem(k));
  } catch {}
  if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
  rec.obj = mergeTabs(rec.obj, cleanNotes(all[rec.sid]));
  all[rec.sid] = rec.obj;
  try { localStorage.setItem(k, JSON.stringify(all)); rec.unsaved = false; }
  catch { rec.unsaved = true; }
  return !rec.unsaved;
}

// ระหว่างที่แป้นพิมพ์กำลังประกอบคำ การเปลี่ยนค่าในช่องจะทำให้คำเสีย จึงรอให้จบก่อน แต่ไม่รอนาน
let composing = false;
const composeWaits = new Set();
const typed = () => (composing ? new Promise(done => { composeWaits.add(done); setTimeout(done, COMPOSE_WAIT); }) : null);

// rec ของวิชา สร้างครั้งแรกจากข้อมูลในเครื่อง แล้วอ่านบัญชีถ้ายังอ่านไม่สำเร็จ
function recFor(sid) {
  if (!sess) return null;
  let rec = sess.recs.get(sid);
  if (!rec) {
    rec = {sid, s: sess, obj: readLocal(sess.email, sid), ok: false, loading: false,
      run: null, again: false, saved: false, fail: false, long: false, unsaved: false, rt: 0, lt: 0};
    sess.recs.set(sid, rec);
  }
  if (!rec.ok && !rec.loading) readRemote(rec);
  return rec;
}

async function readRemote(rec) {
  const s = rec.s;
  rec.loading = true;
  paintSub(rec.sid);
  let remote = null, failed = false;
  try { remote = await loadNotes(s.email, rec.sid); } catch { failed = true; }
  await typed();
  rec.loading = false;
  if (sess !== s) return; // บัญชีเปลี่ยนระหว่างโหลด ทิ้งผลนี้
  if (!failed) {
    rec.obj = mergeNotes(rec.obj, remote);
    rec.ok = true;
    writeLocal(rec);
    if (hasDirty(rec.obj)) schedulePush(rec);
  }
  paintSub(rec.sid);
}

function schedulePush(rec) {
  clearTimeout(rec.rt);
  rec.rt = setTimeout(() => pushRemote(rec), REMOTE_DELAY);
}

// ส่งขึ้นบัญชี คืน promise ที่จบเมื่อส่งเสร็จหรือล้มเหลว เรียกซ้ำระหว่างส่งจะส่งรอบต่อไปให้ก่อนจบ
function pushRemote(rec) {
  clearTimeout(rec.rt);
  if (rec.run) { rec.again = true; return rec.run; }
  rec.run = (async () => {
    do { rec.again = false; await pushOnce(rec); }
    while (rec.again && !rec.fail && !rec.long && sess === rec.s && hasDirty(rec.obj));
  })().finally(() => {
    rec.run = null;
    if (sess !== rec.s) return;
    if (hasDirty(rec.obj) && !rec.fail && !rec.long) schedulePush(rec); // พิมพ์ต่อระหว่างส่ง
    paintSub(rec.sid);
  });
  paintSub(rec.sid);
  return rec.run;
}

async function pushOnce(rec) {
  const s = rec.s;
  if (sess !== s || !hasDirty(rec.obj)) return;
  rec.fail = false; rec.long = false;
  let snap, wrote, err = null;
  try {
    // อ่านและรวมกับของบัญชีในธุรกรรมเดียวกับที่เขียน โน้ตจากเครื่องอื่นจึงไม่หาย
    await saveNotes(s.email, rec.sid, remote => {
      snap = rec.obj;
      wrote = mergeNotes(snap, remote);
      if (!fitsRemote(wrote)) throw Object.assign(new Error('notes too long'), {code: 'long'});
      return forRemote(wrote);
    });
  } catch (e) { err = e; }
  await typed();
  if (sess !== s) return;
  if (err) {
    if (err.code === 'long') rec.long = true; else rec.fail = true;
    return;
  }
  rec.obj = afterPush(rec.obj, snap, wrote);
  rec.ok = true; rec.saved = true;
  writeLocal(rec);
}

// บันทึกทุกวิชาที่ค้างอยู่ทันที ใช้ตอนเปลี่ยนข้อ ซ่อนหน้า หรือก่อนออกจากระบบ
// คืน promise ที่จบเมื่อการส่งที่ค้างทั้งหมดเสร็จหรือล้มเหลว ไม่โยนข้อผิดพลาด
function flushAll() {
  if (!sess) return Promise.resolve();
  const jobs = [];
  for (const rec of sess.recs.values()) {
    if (!hasDirty(rec.obj)) { if (rec.run) jobs.push(rec.run); continue; }
    writeLocal(rec);
    jobs.push(pushRemote(rec));
  }
  return Promise.all(jobs).then(() => {});
}
export const notesFlush = () => flushAll();

// เริ่มเมื่อนักศึกษาหรือเจ้าของเข้าสู่ระบบแล้ว วิชาที่มีโน้ตค้างส่งจากครั้งก่อนจะส่งต่อเอง
export function notesStart(email) {
  if (sess && sess.email === email) return;
  notesStop();
  sess = {email, recs: new Map()};
  for (let sid = 1; sid <= deps.subjects.length; sid++) if (hasDirty(readLocal(email, sid))) recFor(sid);
}
// เลิกเมื่อออกจากระบบหรือเปลี่ยนบัญชี เก็บลงเครื่องและส่งที่ค้างก่อนเลิก
export function notesStop() {
  if (!sess) return Promise.resolve();
  const done = flushAll();
  for (const rec of sess.recs.values()) clearTimeout(rec.rt);
  sess = null; openSet.clear(); delAsk = ''; query = '';
  return done;
}

// โน้ตของวิชาที่ใช้ทำเครื่องหมายในแผงเลือกข้อ
export function notesMarks(sid) {
  return recFor(sid)?.obj ?? {};
}

const statusText = rec => {
  if (!rec) return '';
  const dirty = hasDirty(rec.obj);
  if (dirty && rec.unsaved && !rec.run) return 'ยังไม่ได้บันทึก เครื่องนี้เก็บโน้ตไม่ได้ คัดลอกข้อความไว้ก่อนปิดหน้านี้';
  if (rec.long) return 'โน้ตวิชานี้ยาวเกินที่จะส่งขึ้นบัญชี เก็บไว้ในเครื่องนี้ก่อน';
  if (rec.fail && dirty) return 'ส่งขึ้นบัญชีไม่ได้ เก็บไว้ในเครื่องนี้แล้ว';
  if (!rec.ok) return rec.loading ? 'กำลังโหลดโน้ต' : dirty ? 'เก็บไว้ในเครื่องนี้ก่อน' : 'ดึงโน้ตจากบัญชียังไม่ได้';
  if (dirty) return 'กำลังบันทึก';
  return rec.saved ? 'บันทึกแล้ว' : '';
};

// ---------- ตัวสร้าง HTML ----------
const growTa = ta => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
const keyOf = (sid, n) => `${sid}:${n}`;

// การ์ดโน้ตของข้อหนึ่ง wide คือคอลัมน์ขวาบนจอกว้าง ไม่ซ่อน ส่วนหน้าเล็กเป็นปุ่ม "จดโน้ต" จนกว่าจะเปิด
export function notesCard(sid, n, wide) {
  const rec = recFor(sid);
  const text = rec?.obj[n]?.x ?? '';
  const attrs = `data-sid="${sid}" data-n="${n}"`;
  if (!wide && !text && !openSet.has(keyOf(sid, n))) {
    return `<div class="ncard under" ${attrs}><button type="button" class="btn nopen" data-nact="show" ${attrs} aria-expanded="false">จดโน้ต</button></div>`;
  }
  const hide = wide ? '' : `<button type="button" class="btn nhide" data-nact="hide" ${attrs} ${text ? 'hidden' : ''}>ซ่อน</button>`;
  return `<section class="ncard ${wide ? 'wide' : 'under'}" ${attrs} aria-label="โน้ตของข้อ ${n + 1}">
    <div class="nhead"><h2>โน้ตของฉัน</h2>${hide}</div>
    <div class="nsheet">
      <textarea class="nta" ${attrs} maxlength="${NOTE_MAX}" rows="4" placeholder="จดเนื้อหาที่อยากจำของข้อนี้" aria-label="โน้ตของข้อ ${n + 1}">${esc(text)}</textarea>
      <div class="nfoot"><p class="nstate" data-nstate="${sid}" role="status">${esc(statusText(rec))}</p>
        <p class="nlimit">${esc(limitText(text.length))}</p></div>
    </div></section>`;
}

// อัปเดตช่องโน้ตและสถานะของวิชานั้นในที่เดิม ไม่วาดการ์ดใหม่ จึงไม่เสียข้อความหรือโฟกัส
function paintSub(sid) {
  const rec = sess?.recs.get(sid);
  const obj = rec?.obj ?? {};
  document.querySelectorAll(`textarea.nta[data-sid="${sid}"]`).forEach(ta => {
    const x = obj[Number(ta.dataset.n)]?.x ?? '';
    if (ta.value !== x) {
      // ช่องต้องตรงกับข้อมูลเสมอ แม้กำลังพิมพ์อยู่ ไม่อย่างนั้นตัวอักษรถัดไปจะทับโน้ตที่เพิ่งโหลดมา เคอร์เซอร์อยู่ที่เดิมนับจากท้าย
      const live = document.activeElement === ta, from = ta.value.length - ta.selectionStart, to = ta.value.length - ta.selectionEnd;
      ta.value = x;
      if (live) ta.setSelectionRange(Math.max(0, x.length - from), Math.max(0, x.length - to));
    }
    growTa(ta);
    const card = ta.closest('.ncard');
    const lim = card?.querySelector('.nlimit');
    if (lim) lim.textContent = limitText(ta.value.length);
    const hide = card?.querySelector('.nhide');
    if (hide) hide.hidden = ta.value !== '';
  });
  document.querySelectorAll(`[data-nstate="${sid}"]`).forEach(el => { el.textContent = statusText(rec); });
  paintMarks(sid, obj);
  if (document.getElementById('nlist')) paintPage();
}

// มุมส้มในแผงเลือกข้อ ปรับในที่เดิมเมื่อโน้ตของวิชานั้นเปลี่ยน ไม่ต้องวาดแผงใหม่
function paintMarks(sid, obj) {
  document.querySelectorAll(`.dots[data-sid="${sid}"] button[data-n]`).forEach(b => {
    const n = Number(b.dataset.n), on = !!obj[n]?.x;
    b.toggleAttribute('data-note', on);
    const label = (b.getAttribute('aria-label') || '').replace(/ มีโน้ต$/, '');
    b.setAttribute('aria-label', on ? `${label} มีโน้ต` : label);
  });
}

// ---------- หน้าโน้ตของฉัน ----------
export function notesPage(el) {
  delAsk = ''; query = '';
  if (!sess) {
    el.innerHTML = '<div class="spage notes"><h1>โน้ตของฉัน</h1><p class="empty">เข้าสู่ระบบก่อนจึงจะเห็นโน้ต</p></div>';
    return;
  }
  el.innerHTML = `<div class="spage notes">
    <h1>โน้ตของฉัน</h1>
    <p class="lead">เว็บไม่แสดงโน้ตของคุณให้อาจารย์หรือคนอื่นเห็น</p>
    <div class="nsearch"><label for="nq">ค้นหาในโน้ต</label>
      <input id="nq" type="search" autocomplete="off" placeholder="พิมพ์คำที่อยากหา"></div>
    <div id="nlist" aria-live="polite"></div>
  </div>`;
  for (let sid = 1; sid <= deps.subjects.length; sid++) recFor(sid);
  paintPage();
}

function paintPage() {
  const el = document.getElementById('nlist');
  if (!el || !sess) return;
  const groups = [], failed = [];
  let pending = false;
  deps.subjects.forEach((name, j) => {
    const sid = j + 1, rec = sess.recs.get(sid);
    if (!rec || rec.loading) pending = true;
    else if (!rec.ok) failed.push(name);
    const items = notesList(rec?.obj ?? {}).filter(e => matchesQuery(e.x, deps.topicOf(sid, e.n), query));
    if (items.length) groups.push({sid, name, items});
  });
  let empty = '';
  if (!groups.length) {
    empty = pending ? '<p class="empty">กำลังโหลดโน้ต</p>'
      : query.trim() ? `<p class="empty">ไม่พบโน้ตที่มีคำว่า ${esc(query.trim())}</p>`
        : `<div class="mcard nempty"><img class="face" src="img/bunny-happy.svg" alt="">
          <p>ยังไม่มีโน้ต ลองจดเนื้อหาที่อยากจำในข้อที่ทำ แล้วโน้ตจะขึ้นที่นี่</p>
          <a class="btn main" href="#">ฝึกทำ</a></div>`;
  }
  const note = failed.length ? `<p class="pmsg" role="status">${esc(failed.join(', '))} ดึงโน้ตจากบัญชียังไม่ได้ ที่เห็นคือโน้ตในเครื่องนี้</p>` : '';
  const list = groups.map(g => `<section class="ngroup c${g.sid}" aria-labelledby="ng-${g.sid}">
      <h2 id="ng-${g.sid}"><span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${g.sid}"/></svg></span>
        <span>${esc(g.name)}</span><small>${g.items.length} โน้ต</small></h2>
      <ul class="nlist-items">${g.items.map(e => {
        const topic = deps.topicOf(g.sid, e.n), key = keyOf(g.sid, e.n), at = `data-sid="${g.sid}" data-v="${e.n}"`;
        return `<li class="nentry">
          <p class="nhead2"><b>ข้อ ${e.n + 1}</b>${topic ? `<span>${esc(topic)}</span>` : ''}</p>
          <p class="ntext">${esc(e.x)}</p>
          <div class="nacts">
            <button type="button" class="btn main" data-nact="open" ${at}>เปิดข้อนี้</button>
            ${delAsk === key
              ? `<span class="nconfirm">ลบโน้ตข้อนี้หรือไม่</span>
                 <button type="button" class="btn danger" data-nact="del" ${at}>ลบโน้ต</button>
                 <button type="button" class="btn" data-nact="keep">ไม่ลบ</button>`
              : `<button type="button" class="btn" data-nact="ask" ${at}>ลบ</button>`}
          </div></li>`;
      }).join('')}</ul></section>`).join('');
  el.innerHTML = note + (groups.length ? list : empty);
}

// ---------- การกระทำและเหตุการณ์ ----------
const NACT = {
  show(btn) {
    const sid = Number(btn.dataset.sid), n = Number(btn.dataset.n);
    openSet.add(keyOf(sid, n));
    btn.closest('.ncard').outerHTML = notesCard(sid, n, false);
    document.querySelector(`.ncard.under[data-sid="${sid}"][data-n="${n}"] textarea`)?.focus({preventScroll: true});
  },
  hide(btn) {
    const sid = Number(btn.dataset.sid), n = Number(btn.dataset.n);
    openSet.delete(keyOf(sid, n));
    btn.closest('.ncard').outerHTML = notesCard(sid, n, false);
  },
  open(btn) { deps.openItem(Number(btn.dataset.sid), Number(btn.dataset.v)); },
  ask(btn) {
    delAsk = keyOf(btn.dataset.sid, btn.dataset.v);
    paintPage();
    document.querySelector(`[data-nact="del"][data-sid="${btn.dataset.sid}"][data-v="${btn.dataset.v}"]`)?.focus({preventScroll: true});
  },
  keep() { delAsk = ''; paintPage(); },
  del(btn) {
    const sid = Number(btn.dataset.sid), n = Number(btn.dataset.v);
    const rec = recFor(sid);
    if (!rec) return;
    delAsk = '';
    rec.obj = setNote(rec.obj, n, '');
    rec.saved = false;
    writeLocal(rec);
    pushRemote(rec);
    paintSub(sid);
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-nact]');
  if (!b || b.disabled) return;
  NACT[b.dataset.nact]?.(b);
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'nq') { query = t.value; return paintPage(); }
  if (!t.matches?.('textarea.nta')) return;
  const sid = Number(t.dataset.sid), n = Number(t.dataset.n);
  const rec = sess?.recs.get(sid);
  if (!rec) return;
  rec.obj = setNote(rec.obj, n, t.value);
  rec.saved = false; rec.fail = false;
  growTa(t);
  const card = t.closest('.ncard');
  const lim = card?.querySelector('.nlimit');
  if (lim) lim.textContent = limitText(t.value.length);
  const hide = card?.querySelector('.nhide');
  if (hide) hide.hidden = t.value !== '';
  document.querySelectorAll(`[data-nstate="${sid}"]`).forEach(el => { el.textContent = statusText(rec); });
  paintMarks(sid, rec.obj);
  clearTimeout(rec.lt);
  rec.lt = setTimeout(() => { writeLocal(rec); paintSub(sid); }, LOCAL_DELAY);
  schedulePush(rec);
});
document.addEventListener('compositionstart', e => { if (e.target.matches?.('textarea.nta')) composing = true; });
document.addEventListener('compositionend', () => {
  composing = false;
  // เหตุการณ์ input ตัวสุดท้ายอาจมาหลังจบการประกอบคำ จึงรอหนึ่งจังหวะ
  setTimeout(() => { composeWaits.forEach(done => done()); composeWaits.clear(); });
});
// แท็บอื่นของเบราว์เซอร์นี้แก้โน้ต รับมาทันที
addEventListener('storage', async e => {
  const s = sess;
  if (!s || e.key !== localKey(s.email) || !e.newValue) return;
  await typed();
  if (sess !== s) return;
  for (const rec of s.recs.values()) { rec.obj = mergeTabs(rec.obj, readLocal(s.email, rec.sid)); paintSub(rec.sid); }
});
// ออกจากหน้า ซ่อนแท็บ หรือปิดหน้าต่าง: บันทึกที่ค้างไว้ทันที กลับมาหลังซ่อนเกิน 1 นาที อ่านจากบัญชีใหม่
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); flushAll(); return; }
  if (!sess || !hiddenAt || Date.now() - hiddenAt <= STALE_AFTER) return;
  for (const rec of sess.recs.values()) { rec.ok = false; if (!rec.loading) readRemote(rec); }
});
addEventListener('pagehide', flushAll);
addEventListener('online', flushAll);
