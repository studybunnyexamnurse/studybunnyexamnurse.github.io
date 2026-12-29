// โน้ตรายข้อ: ฟังก์ชันข้อมูลล้วน ตัวสร้าง HTML และการซิงก์กับบัญชี
// โน้ตเก็บตามดัชนีข้อในวิชา (0 ถึง 499) ไม่ใช่ตำแหน่งบนหน้าจอ เพราะการสลับลำดับข้อไม่ควรทำให้โน้ตย้ายที่
// รูปแบบ: {"ข้อ": {x: ข้อความ, t: เวลาที่แก้ ms}} ถ้า x เป็นข้อความว่าง คือลบแล้ว (tombstone) ใช้ t เทียบว่าใหม่กว่า
import {loadNotes, saveNotes} from './firebase.js';

export const NOTE_MAX = 1000;        // ตัวอักษรสูงสุดของโน้ตหนึ่งข้อ
export const NOTE_JSON_MAX = 300000; // ขนาด JSON ของวิชาหนึ่งวิชาที่ส่งขึ้นบัญชีได้ ตรงกับกฎของ Firestore
const ITEMS = 500, WARN_AT = 800, LOCAL_DELAY = 400, REMOTE_DELAY = 3000;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// ---------- ข้อมูลล้วน (ทดสอบได้ใน node) ----------
// อ่านข้อมูลที่เก็บไว้ ตรวจทีละรายการ ทิ้งรายการที่ใช้ไม่ได้
export function cleanNotes(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, e] of Object.entries(obj)) {
    if (!/^(0|[1-9]\d{0,2})$/.test(k) || Number(k) >= ITEMS) continue;
    if (!e || typeof e !== 'object' || typeof e.x !== 'string' || !Number.isFinite(e.t)) continue;
    out[Number(k)] = {x: Array.from(e.x).slice(0, NOTE_MAX).join(''), t: Math.trunc(e.t)};
  }
  return out;
}

// รวมสองชุด ข้อที่แก้ใหม่กว่าชนะ ถ้าเวลาเท่ากันให้ a ชนะ
export function mergeNotes(a, b) {
  const A = cleanNotes(a), B = cleanNotes(b), out = {};
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
    const ea = A[k], eb = B[k];
    out[k] = !eb ? ea : !ea ? eb : (eb.t > ea.t ? eb : ea);
  }
  return out;
}

// เปลี่ยนข้อความของหนึ่งข้อ คืนอ็อบเจ็กต์ใหม่ ถ้าไม่เปลี่ยนจะคืนของเดิม
export function setNote(obj, n, text, now = Date.now()) {
  const cur = obj[n]?.x ?? '';
  if (cur === text) return obj;
  return {...obj, [n]: {x: text, t: now}};
}

// รายการโน้ตที่ยังไม่ถูกลบ เรียงตามลำดับข้อ
export const notesList = obj => Object.keys(obj).map(Number).filter(n => obj[n]?.x)
  .sort((a, b) => a - b).map(n => ({n, x: obj[n].x, t: obj[n].t}));

export const encodeNotes = obj => JSON.stringify(obj);
export const fitsRemote = obj => encodeNotes(obj).length <= NOTE_JSON_MAX;

// ค้นหาจากข้อความโน้ตและหัวข้อของข้อ ไม่สนตัวพิมพ์เล็กใหญ่
export function matchesQuery(text, topic, q) {
  const s = String(q ?? '').trim().toLowerCase();
  if (!s) return true;
  return String(text).toLowerCase().includes(s) || String(topic ?? '').toLowerCase().includes(s);
}

export const limitText = len => (len >= WARN_AT ? `เหลือ ${NOTE_MAX - len} ตัวอักษร` : '');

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
function writeLocal(rec) {
  const k = localKey(rec.s.email);
  let all = {};
  try { all = JSON.parse(localStorage.getItem(k)) || {}; } catch {}
  if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
  all[rec.sid] = rec.obj;
  try { localStorage.setItem(k, JSON.stringify(all)); } catch {}
}

// rec ของวิชา สร้างครั้งแรกจากข้อมูลในเครื่อง แล้วอ่านบัญชีถ้ายังอ่านไม่สำเร็จ
// ห้ามเขียนขึ้นบัญชีก่อนอ่านสำเร็จ เพราะจะทับข้อมูลที่มีอยู่
function recFor(sid) {
  if (!sess) return null;
  let rec = sess.recs.get(sid);
  if (!rec) {
    rec = {sid, s: sess, obj: readLocal(sess.email, sid), ok: false, loading: false, dirty: false,
      busy: false, again: false, saved: false, fail: false, long: false, rt: 0, lt: 0};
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
  if (sess !== s) return; // บัญชีเปลี่ยนระหว่างโหลด ทิ้งผลนี้
  rec.loading = false;
  if (failed) return paintSub(rec.sid); // เก็บไว้ในเครื่องก่อน
  const r = cleanNotes(remote), merged = mergeNotes(rec.obj, r);
  rec.ok = true;
  rec.dirty = rec.dirty || encodeNotes(merged) !== encodeNotes(r);
  rec.obj = merged;
  if (rec.dirty) { writeLocal(rec); schedulePush(rec); }
  paintSub(rec.sid);
}

function schedulePush(rec) {
  clearTimeout(rec.rt);
  rec.rt = setTimeout(() => pushRemote(rec), REMOTE_DELAY);
}

async function pushRemote(rec) {
  clearTimeout(rec.rt); rec.rt = 0;
  const s = rec.s;
  if (sess !== s || !rec.dirty) return;
  if (!rec.ok) { if (!rec.loading) readRemote(rec); return; } // ยังอ่านไม่สำเร็จ อ่านใหม่ก่อน แล้วค่อยเขียน
  if (rec.busy) { rec.again = true; return; }
  const snap = rec.obj;
  if (!fitsRemote(snap)) { rec.long = true; return paintSub(rec.sid); }
  rec.long = false;
  rec.busy = true; rec.fail = false;
  paintSub(rec.sid);
  let failed = false;
  try { await saveNotes(s.email, rec.sid, snap); } catch { failed = true; }
  rec.busy = false;
  if (sess !== s) return;
  const again = rec.again;
  rec.again = false;
  rec.fail = failed;
  if (!failed && rec.obj === snap) { rec.dirty = false; rec.saved = true; }
  if (rec.dirty && !failed) { if (again) pushRemote(rec); else schedulePush(rec); }
  paintSub(rec.sid);
}

// บันทึกทุกวิชาที่ค้างอยู่ทันที ใช้ตอนเปลี่ยนข้อ ซ่อนหน้า หรือเปลี่ยนบัญชี
function flushAll() {
  if (!sess) return;
  for (const rec of sess.recs.values()) {
    if (!rec.dirty) continue;
    clearTimeout(rec.lt);
    writeLocal(rec);
    pushRemote(rec);
  }
}
export function notesFlush() { flushAll(); }

// เริ่มเมื่อนักศึกษาหรือเจ้าของเข้าสู่ระบบแล้ว
export function notesStart(email) {
  if (sess && sess.email === email) return;
  notesStop();
  sess = {email, recs: new Map()};
}
// เลิกเมื่อออกจากระบบหรือเปลี่ยนบัญชี บันทึกที่ค้างจะส่งก่อนเลิก
export function notesStop() {
  if (!sess) return;
  flushAll();
  sess = null; openSet.clear(); delAsk = ''; query = '';
}

// โน้ตของวิชาที่ใช้ทำเครื่องหมายในแผงเลือกข้อ
export function notesMarks(sid) {
  return recFor(sid)?.obj ?? {};
}

const statusText = rec => {
  if (!rec) return '';
  if (!rec.ok) return rec.loading ? 'กำลังโหลดโน้ต' : 'เก็บไว้ในเครื่องนี้ก่อน';
  if (rec.long) return 'โน้ตวิชานี้ยาวเกินที่จะส่งขึ้นบัญชี เก็บไว้ในเครื่องนี้ก่อน';
  if (rec.fail) return 'ส่งขึ้นบัญชีไม่ได้ เก็บไว้ในเครื่องนี้แล้ว';
  if (rec.dirty) return 'กำลังบันทึก';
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
    if (document.activeElement !== ta && ta.value !== x) ta.value = x;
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
    <p class="lead">โน้ตมีแค่คุณที่เห็น อาจารย์เปิดดูไม่ได้</p>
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
  const note = failed.length ? `<p class="pmsg" role="status">${esc(failed.join(', '))} เก็บไว้ในเครื่องนี้ก่อน ดึงจากบัญชียังไม่ได้</p>` : '';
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
    rec.dirty = true; rec.saved = false;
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
  rec.dirty = true; rec.saved = false; rec.fail = false;
  growTa(t);
  const card = t.closest('.ncard');
  const lim = card?.querySelector('.nlimit');
  if (lim) lim.textContent = limitText(t.value.length);
  const hide = card?.querySelector('.nhide');
  if (hide) hide.hidden = t.value !== '';
  document.querySelectorAll(`[data-nstate="${sid}"]`).forEach(el => { el.textContent = statusText(rec); });
  paintMarks(sid, rec.obj);
  clearTimeout(rec.lt);
  rec.lt = setTimeout(() => writeLocal(rec), LOCAL_DELAY);
  schedulePush(rec);
});
// ออกจากหน้า ซ่อนแท็บ หรือปิดหน้าต่าง: บันทึกที่ค้างไว้ทันที
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
addEventListener('pagehide', flushAll);
