import {
  access, approve, askAccess, configured, decline, importExams, listPeople, loadSubject, noteVisit, onUser, revoke, signIn, signOut,
} from './firebase.js';

const SUBJECTS = ['การผดุงครรภ์', 'การพยาบาลเด็กและวัยรุ่น', 'กฎหมายและจรรยาบรรณวิชาชีพ', 'การพยาบาลมารดาและทารก',
  'อนามัยชุมชนและการรักษาพยาบาลขั้นต้น', 'การพยาบาลผู้สูงอายุ', 'การพยาบาลผู้ใหญ่', 'การพยาบาลจิตเวชและสุขภาพจิต'];
const SITE = 'แนวข้อสอบพยาบาล 8 วิชา โดย studybunny';
const LETTERS = 'กขคง', TOTAL = 500, SET = 100, KEY = 'nurseExam.v1';
const $ = id => document.getElementById(id);
const app = $('app'), dlg = $('dlg'), root = document.documentElement;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IN_APP_RE = /FBAN|FBAV|Instagram|Messenger/i;
const SIGNIN_QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
const SIGNIN_ERR = {
  'auth/popup-blocked': 'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ อนุญาตหน้าต่างป๊อปอัปของเว็บนี้แล้วลองอีกครั้ง',
  'auth/network-request-failed': 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง',
};

// ---------- บัญชีและสิทธิ์ ----------
// level: checking | signedout | none | asked | error | owner | approved | unconfigured
let who = null;          // {email, name} หรือ null
let level = 'checking';
let gen = 0;             // เพิ่มทุกครั้งที่บัญชีเปลี่ยน งานที่ค้างอยู่จะถูกทิ้ง
let gateMsg = '';        // ข้อความผิดพลาดบนการ์ดเข้าสู่ระบบ
const inApp = () => level === 'owner' || level === 'approved';

// ---------- ความคืบหน้า (เก็บในเบราว์เซอร์ แยกตามอีเมล) ----------
// s[วิชา] = { i: ข้อปัจจุบัน, a: {ข้อ: คำตอบ}, k: {ข้อ: 1 ถ้าถูก} }
let store = {fs: 18, s: {}};
let progressOwner = '';  // อีเมลที่ความคืบหน้าถูกโหลดอยู่ ว่างถ้ายังไม่ได้เข้าระบบ
const save = () => {
  if (!progressOwner) return;
  try { localStorage.setItem(KEY + ':' + progressOwner, JSON.stringify(store)); } catch {}
};
function loadProgress(email) {
  if (progressOwner === email) return;
  progressOwner = email;
  store = {fs: 18, s: {}};
  try {
    const v = JSON.parse(localStorage.getItem(KEY + ':' + email));
    if (v && typeof v === 'object') store = {fs: v.fs || 18, last: v.last, s: v.s || {}};
  } catch {}
  applyFs();
}
function forgetProgress() {
  progressOwner = '';
  store = {fs: store.fs, s: {}};
}
const progress = id => store.s[id] ||= {i: 0, a: {}, k: {}};
const count = id => {
  const p = store.s[id];
  return p ? {done: Object.keys(p.a).length, right: Object.keys(p.k || {}).length} : {done: 0, right: 0};
};
const isRight = (p, n) => !!p.k?.[n];
const find = (test, from = 0) => {
  for (let j = 0; j < TOTAL; j++) { const n = (from + j) % TOTAL; if (test(n)) return n; }
  return -1;
};

const applyFs = () => root.style.setProperty('--fs', store.fs + 'px');
function setSize(px) {
  store.fs = Math.max(15, Math.min(26, px));
  applyFs();
  save();
}

// ---------- หน้าแรก ----------
// จำนวนข้อที่ทำแล้วในชุดที่ s (ชุดละ 100 ข้อ) ของความคืบหน้า p
const setDone = (p, s) => Object.keys(p.a).filter(k => Math.floor(k / SET) === s).length;
// แถบ 5 ท่อนต่อวิชา ท่อนละ 100 ข้อ ยาวตามจำนวนข้อที่ทำในท่อนนั้น
const segs = id => {
  const p = store.s[id] || {a: {}};
  return `<span class="segs" aria-hidden="true">${[0, 1, 2, 3, 4].map(s => `<i style="--f:${setDone(p, s)}%"></i>`).join('')}</span>`;
};

function showHome() {
  subject = null;
  document.title = SITE;
  const last = store.last && count(store.last).done ? store.last : null;
  const total = SUBJECTS.reduce((sum, _, j) => sum + count(j + 1).done, 0);
  app.innerHTML = `<div class="front">
    <h1 class="title">วันนี้ฝึกวิชาไหนดี</h1>
    <p class="count">${total ? `ทำไปแล้ว ${total} จาก 4,000 ข้อ` : 'มี 8 วิชา วิชาละ 500 ข้อ พร้อมเฉลยทุกข้อ'}</p>
    <img class="bunny" src="img/bunny.svg" width="220" height="290" alt="">
    ${last ? `<a class="btn main resume" href="#s${last}">ทำต่อ ${esc(SUBJECTS[last - 1])} ข้อ ${progress(last).i + 1}</a>` : ''}
    <ul class="sheet">${SUBJECTS.map((name, j) => {
      const id = j + 1, {done, right} = count(id);
      return `<li class="c${id}"><a href="#s${id}">
        <span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${id}"/></svg></span>
        <span class="info"><strong>${esc(name)}</strong>
        <span class="state">${done ? `ทำแล้ว ${done} ข้อ ถูก ${right} ข้อ` : 'ยังไม่ได้เริ่ม'}</span>
        ${segs(id)}</span></a></li>`;
    }).join('')}</ul>
    <p class="about">ข้อสอบชุดนี้เขียนขึ้นใหม่ตามขอบเขตเนื้อหาของสภาการพยาบาล ไม่ใช่ข้อสอบจริง ความคืบหน้าเก็บอยู่ในเบราว์เซอร์เครื่องนี้เท่านั้น ถ้าเปลี่ยนเครื่องจะเริ่มนับใหม่${level === 'approved' ? ' อาจารย์เห็นอีเมล เวลาที่เข้าใช้ล่าสุด และจำนวนครั้งที่เข้าใช้ของคุณ แต่ไม่เห็นคำตอบหรือคะแนน' : ''}</p>
  </div>`;
}

// ---------- ทำข้อสอบ ----------
const cache = new Map();
let subject = null, data = null, showWhy = false, setNo = 0, confirming = false;

const OOPS = '<img class="face" src="img/bunny-oops.svg" alt="">';
const missingHtml = () => `<div class="msg" role="alert"><div class="mcard">${OOPS}${level === 'owner'
  ? `<p>ยังไม่มีข้อสอบวิชานี้ นำเข้าข้อสอบได้ที่ <a href="#people">หน้านักศึกษา</a></p>`
  : `<p>ยังไม่มีข้อสอบวิชานี้ แจ้งอาจารย์</p>`}</div></div>`;

async function openSubject(id) {
  subject = null; data = null;
  const g = gen, stale = () => g !== gen || location.hash !== '#s' + id;
  document.title = `${SUBJECTS[id - 1]} | ${SITE}`;
  if (!cache.has(id)) {
    app.innerHTML = `<div class="msg" role="status"><div class="mcard"><img class="face" src="img/bunny-happy.svg" alt=""><p>กำลังเปิดข้อสอบวิชา${esc(SUBJECTS[id - 1])}</p></div></div>`;
    try {
      const loaded = await loadSubject(id);
      if (g !== gen) return; // บัญชีเปลี่ยนระหว่างโหลด ห้ามเก็บข้อสอบไว้
      cache.set(id, loaded);
    } catch (e) {
      if (stale()) return;
      if (e?.code === 'permission-denied') {
        // สิทธิ์อาจถูกยกเลิกระหว่างใช้งาน ตรวจใหม่ครั้งเดียว ถ้ายังมีสิทธิ์จะแสดงข้อความผิดพลาดแทน จะไม่วนซ้ำ
        const lv = await fetchLevel();
        if (g !== gen) return;
        level = lv;
        if (!inApp()) return route();
      }
      if (stale()) return;
      app.innerHTML = e?.code === 'missing' ? missingHtml()
        : `<div class="msg" role="alert"><div class="mcard">${OOPS}<p>เปิดข้อสอบไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง</p>
          <button type="button" class="btn main" data-act="reload">ลองอีกครั้ง</button></div></div>`;
      return;
    }
  }
  if (stale()) return; // ผู้ใช้เปลี่ยนหน้าไประหว่างโหลด
  subject = id; data = cache.get(id); store.last = id; save();
  showWhy = false;
  setNo = Math.floor(progress(id).i / SET);
  render();
  scrollTo(0, 0);
}

function wrongItem(text, opts) {
  const m = text.match(/^([กขคง])\s*(?:ผิด)?\s*(?:เพราะ)?\s*([\s\S]*)$/);
  if (!m) return `<li><span class="txt">${esc(text)}</span></li>`;
  return `<li><span class="wb">${m[1]}</span><span class="txt"><b>${esc(opts[LETTERS.indexOf(m[1])])}</b><span>ผิดเพราะ${/^[ก-๙]/.test(m[2]) ? '' : ' '}${esc(m[2])}</span></span></li>`;
}

function whyHtml(q) {
  const refs = (q.ref.match(/\d+/g) || []).filter(k => data.refs[k]);
  return `<section class="why" id="why" tabindex="-1">
    <h2>${esc(q.t || 'เฉลย')}</h2>
    <div class="box right"><h3>ข้อ ${LETTERS[q.a]} ถูกเพราะ</h3><p>${esc(q.r)}</p></div>
    ${q.h ? `<div class="box"><h3>หลักปฏิบัติ</h3><p>${esc(q.h)}</p></div>` : ''}
    <ul class="wrongs">${q.w.map(w => wrongItem(w, q.o)).join('')}</ul>
    ${refs.length ? `<details><summary>เอกสารอ้างอิง ${refs.length} รายการ</summary>
      <ol>${refs.map(k => `<li>[${k}] ${esc(data.refs[k])}</li>`).join('')}</ol></details>` : ''}
  </section>`;
}

// แผงผลหลังตอบ: กระต่ายหน้ายิ้มเมื่อถูก หน้าตกใจเมื่อผิด
function feedbackHtml(q, ans, just) {
  return ans === q.a
    ? `<div class="fb right" role="status"><img class="face${just ? ' hop' : ''}" src="img/bunny-happy.svg" alt="">
        <p><strong>ถูกต้อง เก่งมาก</strong></p></div>`
    : `<div class="fb wrong" role="status"><img class="face" src="img/bunny-oops.svg" alt="">
        <p><strong>ยังไม่ใช่ คำตอบที่ถูกคือ ${LETTERS[q.a]}</strong><small>อ่านเฉลยแล้วลองใหม่ได้</small></p></div>`;
}

function render(just = false) {
  const p = progress(subject), n = p.i, q = data.items[n], ans = p.a[n], done = ans !== undefined, c = count(subject);
  const sn = Math.floor(n / SET);
  app.innerHTML = `<div class="room"><div class="work c${subject}">
    <div class="where"><span class="tag"><span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${subject}"/></svg></span><span>${esc(SUBJECTS[subject - 1])}</span></span><span>ถูก ${c.right} จาก ${c.done} ข้อที่ทำ</span></div>
    <div class="bar" aria-hidden="true"><i style="--f:${setDone(p, sn)}%"></i></div>
    <div class="ask"><p class="qn"><span class="num">ข้อ ${n + 1}</span><span class="setno">ชุด ${sn + 1}</span></p><h1 id="stem" tabindex="-1">${esc(q.s)}</h1></div>
    <div class="opts">${q.o.map((text, i) => {
      const ok = done && i === q.a, no = done && i === ans && !ok;
      const mark = ok ? (ans === i ? 'คุณตอบถูก' : 'คำตอบที่ถูก') : no ? 'คุณตอบข้อนี้' : '';
      return `<button type="button" class="opt ${ok ? 'on ok' : no ? 'on no' : ''} ${just && i === ans ? 'just' : ''}" data-act="answer" data-v="${i}" ${done ? 'disabled' : ''}>
        <span class="bub"><i>${LETTERS[i]}</i></span><span class="txt">${esc(text)}${mark ? `<span class="sr">${mark}</span>` : ''}</span></button>`;
    }).join('')}</div>
    ${done ? feedbackHtml(q, ans, just) : ''}
    ${done ? `<div class="after">
      <button type="button" class="btn ${showWhy ? '' : 'main'}" data-act="why" aria-expanded="${showWhy}">${showWhy ? 'ซ่อนเฉลย' : 'ดูเฉลย'}</button>
      <button type="button" class="btn" data-act="redo">ทำข้อนี้ใหม่</button></div>` : ''}
    ${done && showWhy ? whyHtml(q) : ''}
    <nav class="nav" aria-label="เปลี่ยนข้อ">
      <button type="button" class="btn" data-act="go" data-v="${n - 1}" ${n ? '' : 'disabled'}>ก่อนหน้า</button>
      <button type="button" class="btn" data-act="pick">เลือกข้อ</button>
      <button type="button" class="btn main" data-act="go" data-v="${n + 1}" ${n < TOTAL - 1 ? '' : 'disabled'}>ถัดไป</button>
    </nav></div>
    <aside class="side" aria-label="เลือกข้อ">${pickerHtml()}</aside></div>`;
}

// ---------- แผ่นเลือกข้อ (ด้านข้างบนจอกว้าง หน้าต่างบนมือถือ) ----------
function pickerHtml() {
  const p = progress(subject);
  const todo = find(n => p.a[n] === undefined, p.i + 1), miss = find(n => p.a[n] !== undefined && !isRight(p, n), p.i + 1);
  return `<div class="pick"><h2>เลือกข้อ</h2>
    <form><input name="n" type="number" inputmode="numeric" min="1" max="${TOTAL}" required placeholder="เลขข้อ 1 ถึง ${TOTAL}" aria-label="เลขข้อ"><button class="btn">ไป</button></form>
    <div class="quick">
      <button type="button" class="btn" data-act="go" data-v="${todo}" ${todo < 0 ? 'disabled' : ''}>ข้อที่ยังไม่ทำ</button>
      <button type="button" class="btn" data-act="go" data-v="${miss}" ${miss < 0 ? 'disabled' : ''}>ข้อที่ตอบผิด</button></div>
    <div class="sets" role="group" aria-label="ชุดข้อสอบ">${[0, 1, 2, 3, 4].map(s =>
      `<button type="button" data-act="set" data-v="${s}" aria-pressed="${s === setNo}">ชุด ${s + 1}</button>`).join('')}</div>
    <div class="dots">${Array.from({length: SET}, (_, j) => {
      const n = setNo * SET + j, d = p.a[n] !== undefined, r = isRight(p, n);
      return `<button type="button" data-act="go" data-v="${n}" class="${d ? (r ? 'g' : 'r') : ''}" ${n === p.i ? 'aria-current="true"' : ''}
        aria-label="ข้อ ${n + 1}${d ? (r ? ' ตอบถูก' : ' ตอบผิด') : ''}">${n + 1}</button>`;
    }).join('')}</div>
    <p class="key">สีเขียวคือตอบถูก สีแดงคือตอบผิด</p>
    <div class="reset">${confirming
      ? `<p>ล้างคำตอบทั้งหมดของวิชานี้หรือไม่ ล้างแล้วเรียกคืนไม่ได้</p>
         <button type="button" class="btn danger" data-act="wipe">ล้างคำตอบ</button><button type="button" class="btn" data-act="keep">เก็บไว้</button>`
      : `<button type="button" class="btn danger" data-act="wipeask" ${count(subject).done ? '' : 'disabled'}>ล้างคำตอบวิชานี้</button>`}</div></div>`;
}
function drawPicker() {
  const side = app.querySelector('.side');
  if (side) side.innerHTML = pickerHtml();
  if (dlg.open) dlg.innerHTML = pickerHtml() + '<button type="button" class="btn close" data-act="close">ปิด</button>';
}
const refocus = act => (dlg.open ? dlg : app).querySelector(act)?.focus({preventScroll: true});

function go(n) {
  if (!(n >= 0 && n < TOTAL)) return;
  progress(subject).i = n; save();
  setNo = Math.floor(n / SET); showWhy = false; confirming = false;
  if (dlg.open) dlg.close();
  render();
  scrollTo(0, 0);
  $('stem').focus({preventScroll: true});
}
function answer(i) {
  const p = progress(subject), n = p.i;
  if (p.a[n] !== undefined) return;
  p.a[n] = i;
  if (i === data.items[n].a) (p.k ||= {})[n] = 1;
  save();
  render(true);
  refocus('[data-act=why]');
}

// ---------- หน้าเข้าสู่ระบบ และสิทธิ์ ----------
// โลโก้ G สี่สีของ Google
const GOOGLE_G = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

function renderGate() {
  const emailLine = who ? `<p class="who">${esc(who.email)}</p>` : '';
  const signout = '<button type="button" class="btn" data-act="signout">ใช้บัญชีอื่น</button>';
  let body;
  switch (level) {
    case 'unconfigured':
      body = '<h1>เว็บยังตั้งค่าไม่เสร็จ</h1><p>ผู้ดูแลยังไม่ได้ตั้งค่าระบบ กรุณาลองใหม่ภายหลัง</p>';
      break;
    case 'checking':
      body = '<h1>กำลังตรวจสอบสิทธิ์</h1>';
      break;
    case 'signedout':
      body = '<h1>เข้าสู่ระบบ</h1><p>ใช้บัญชี Google ที่อาจารย์อนุมัติแล้ว</p>' + (IN_APP_RE.test(navigator.userAgent)
        ? '<p>เปิดหน้านี้ใน Chrome หรือ Safari เพื่อเข้าสู่ระบบด้วย Google</p>'
        : `<div class="stack"><button type="button" class="btn google" data-act="signin">${GOOGLE_G}<span>เข้าสู่ระบบด้วย Google</span></button></div>`);
      break;
    case 'none':
      body = `<h1>อีเมลนี้ยังไม่ได้รับอนุมัติ</h1>${emailLine}
        <div class="stack"><button type="button" class="btn main" data-act="ask">ขออนุมัติ</button>${signout}</div>`;
      break;
    case 'asked':
      body = `<h1>ส่งคำขอแล้ว รออาจารย์อนุมัติ</h1>${emailLine}
        <div class="stack"><button type="button" class="btn main" data-act="recheck">ตรวจอีกครั้ง</button>${signout}</div>`;
      break;
    default: // error
      body = `<h1>ตรวจสอบสิทธิ์ไม่สำเร็จ</h1><p>ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง</p>
        <div class="stack"><button type="button" class="btn main" data-act="recheck">ลองอีกครั้ง</button>${signout}</div>`;
  }
  const msg = gateMsg ? `<p class="gate-msg" role="alert">${esc(gateMsg)}</p>` : '';
  // ตอนผิดพลาด กระต่ายหน้าตกใจอยู่ในการ์ดเหนือหัวข้อ ที่อื่นกระต่ายยืนอยู่เหนือการ์ด
  const err = level === 'error';
  const face = err ? '<img class="face" src="img/bunny-oops.svg" alt="">' : '';
  document.title = SITE;
  app.innerHTML = `<section class="gate"><div class="gwrap">
    ${err ? '' : '<img class="bunny" src="img/bunny.svg" width="220" height="290" alt="">'}
    <div class="card">${face}${body}${msg}</div>
  </div></section>`;
}

function renderHeader() {
  const owner = level === 'owner' ? '<a class="btn" href="#people">นักศึกษา</a>' : '';
  $('acct').innerHTML = who ? `${owner}<button type="button" class="btn" data-act="signout">ออก</button>` : '';
}

async function fetchLevel() {
  try { return await access(who.email); } catch { return 'error'; }
}

const visitNoted = new Set();
async function checkAccess() {
  if (!who) return;
  const g = gen, email = who.email;
  level = 'checking'; gateMsg = '';
  route();
  const lv = await fetchLevel();
  if (g !== gen) return;
  level = lv;
  if (inApp()) loadProgress(email);
  if (level === 'approved' && !visitNoted.has(email)) { // นับครั้งเดียวต่อการเปิดหน้าหนึ่งครั้ง ไม่นับซ้ำตอนกดตรวจอีกครั้ง
    visitNoted.add(email);
    noteVisit(email).catch(() => {});
  }
  route();
}

function onAccount(user) {
  gen++;
  who = user;
  gateMsg = '';
  subject = null; data = null;
  cache.clear();
  people = null; peopleNote = null; addText = ''; revokeEmail = ''; importNote = null;
  if (!user || user.email !== progressOwner) forgetProgress();
  if (user) checkAccess();
  else { level = 'signedout'; route(); }
}

async function signInNow(btn) {
  btn.disabled = true; gateMsg = '';
  try { await signIn(); }
  catch (e) {
    if (!SIGNIN_QUIET.includes(e?.code)) gateMsg = SIGNIN_ERR[e?.code] || 'เข้าสู่ระบบไม่สำเร็จ ลองอีกครั้ง';
    route();
  }
}

async function signOutNow() {
  try { await signOut(); }
  catch { gateMsg = 'ออกจากระบบไม่สำเร็จ ลองอีกครั้ง'; route(); }
}

async function askNow(btn) {
  if (!who) return;
  const g = gen;
  btn.disabled = true;
  let msg = '';
  try { await askAccess(who.email, who.name); }
  catch { msg = 'ส่งคำขอไม่สำเร็จ ลองอีกครั้ง'; }
  if (g !== gen) return;
  if (!msg) level = 'asked';
  gateMsg = msg;
  route();
}

// ---------- หน้านักศึกษา (เจ้าของเท่านั้น) ----------
let people = null;          // {allowed, asking} หลังโหลดเสร็จ
let peopleNote = null;      // {text, bad}
let addText = '';           // ข้อความที่พิมพ์ค้างไว้ในช่องเพิ่มอีเมล
let revokeEmail = '';       // อีเมลที่รอยืนยันการยกเลิกสิทธิ์
let importing = false, importNote = null;
const onPeoplePage = () => level === 'owner' && location.hash === '#people';
const fmtDateTime = d => d ? d.toLocaleString('th-TH', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '';
// ช่องเลือกไฟล์สร้างครั้งเดียว วาดหน้าใหม่แล้วย้ายช่องเดิมมาแทน ไฟล์ที่เลือกไว้จึงไม่หาย
const examInput = document.createElement('input');
examInput.type = 'file'; examInput.id = 'examfile'; examInput.accept = '.json';

function showPeople() {
  subject = null; data = null;
  people = null; peopleNote = null; revokeEmail = '';
  document.title = `นักศึกษา | ${SITE}`;
  renderPeople();
  loadPeople();
  scrollTo(0, 0);
}

async function loadPeople() {
  const g = gen;
  try {
    const r = await listPeople();
    if (g !== gen) return;
    people = r;
  } catch {
    if (g !== gen) return;
    peopleNote = {text: 'โหลดรายชื่อไม่สำเร็จ ลองอีกครั้ง', bad: true};
  }
  renderPeople();
}

// รันการเปลี่ยนแปลงหนึ่งครั้ง ปิดปุ่มระหว่างทำ แล้วโหลดรายชื่อใหม่
async function mutate(btn, job, ok, fail) {
  if (btn) btn.disabled = true;
  peopleNote = null;
  try {
    await job();
    if (ok) peopleNote = {text: ok, bad: false};
  } catch {
    peopleNote = {text: fail, bad: true};
  }
  revokeEmail = '';
  await loadPeople();
}

const askRow = p => `<li>
  <span class="who"><span class="name">${esc(p.name || 'ไม่ระบุชื่อ')}</span>${esc(p.email)}</span>
  <span class="acts">
    <button type="button" class="btn main" data-act="approve" data-e="${esc(p.email)}">อนุมัติ</button>
    <button type="button" class="btn" data-act="decline" data-e="${esc(p.email)}">ไม่อนุมัติ</button>
  </span></li>`;

const allowRow = p => `<li>
  <span class="who"><strong>${esc(p.email)}</strong>
  <span class="name">${p.seen ? `เข้าใช้ล่าสุด ${esc(fmtDateTime(p.seen))} รวม ${p.visits} ครั้ง` : 'ยังไม่เคยเข้าใช้'}</span></span>
  ${revokeEmail === p.email
    ? `<span class="acts"><span class="confirm">ยกเลิกสิทธิ์นี้หรือไม่</span>
        <button type="button" class="btn danger" data-act="revoke-yes" data-e="${esc(p.email)}">ยืนยัน</button>
        <button type="button" class="btn" data-act="revoke-no">ไม่ยกเลิก</button></span>`
    : `<span class="acts"><button type="button" class="btn danger" data-act="revoke" data-e="${esc(p.email)}">ยกเลิกสิทธิ์</button></span>`}
  </li>`;

function renderPeople() {
  if (!onPeoplePage()) return;
  addText = $('emails')?.value ?? addText; // เก็บข้อความที่พิมพ์ค้างไว้เมื่อวาดหน้าใหม่
  const allowed = people?.allowed ?? [], asking = people?.asking ?? [];
  const note = peopleNote ? `<p class="pmsg" role="${peopleNote.bad ? 'alert' : 'status'}">${esc(peopleNote.text)}</p>` : '';
  const askList = people === null ? '<p class="empty">กำลังโหลด</p>'
    : asking.length ? `<ul class="plist">${asking.map(askRow).join('')}</ul>` : '<p class="empty">ไม่มีคำขอใหม่</p>';
  const usedCount = allowed.filter(p => p.seen).length;
  const allowList = people === null ? '<p class="empty">กำลังโหลด</p>'
    : allowed.length ? `<p class="hint">เข้าใช้แล้ว ${usedCount} จาก ${allowed.length} คน</p>
      <ul class="plist">${allowed.map(allowRow).join('')}</ul>`
      : '<p class="empty">ยังไม่มีนักศึกษาที่อนุมัติ</p>';
  const note2 = importNote ? `<p class="pmsg" role="${importNote.bad ? 'alert' : 'status'}" id="importstatus">${esc(importNote.text)}</p>`
    : '<p class="pmsg" role="status" id="importstatus"></p>';
  app.innerHTML = `<div class="people">
    <h1>นักศึกษา</h1>
    <div class="pcard">
    ${note}
    <section class="${asking.length ? 'pending' : ''}" aria-labelledby="p-ask"><h2 id="p-ask">รออนุมัติ${asking.length ? ` ${asking.length} คน` : ''}</h2>${askList}</section>
    <section aria-labelledby="p-add"><h2 id="p-add">เพิ่มอีเมลเอง</h2>
      <form id="addform" class="addform">
        <label for="emails">อีเมลของนักศึกษา</label>
        <p class="hint">พิมพ์ได้หลายอีเมล คั่นด้วยช่องว่าง คอมมา หรือขึ้นบรรทัดใหม่</p>
        <textarea id="emails" name="emails" rows="4">${esc(addText)}</textarea>
        <button type="submit" class="btn main">อนุมัติ</button>
      </form>
    </section>
    <section aria-labelledby="p-ok"><h2 id="p-ok">อนุมัติแล้ว${people ? ` ${allowed.length} คน` : ''}</h2>${allowList}</section>
    <section aria-labelledby="p-exam"><h2 id="p-exam">นำเข้าข้อสอบ</h2>
      <p class="hint">เลือกไฟล์ .json ที่มีข้อสอบครบ 8 วิชา วิชาละ ${TOTAL} ข้อ</p>
      <span id="examslot"></span>
      ${note2}
    </section>
    </div>
  </div>`;
  app.querySelector('#examslot')?.replaceWith(examInput);
  examInput.disabled = importing;
}

// เพิ่มอีเมลหลายรายการ ถ้ามีอีเมลที่ไม่ถูกต้องจะไม่ส่งเลย
async function addEmails(form) {
  const text = form.elements.emails.value;
  addText = text;
  const list = [...new Set(text.split(/[\s,]+/).filter(Boolean).map(s => s.toLowerCase()))];
  if (!list.length) { peopleNote = {text: 'กรุณากรอกอีเมลอย่างน้อยหนึ่งอีเมล', bad: true}; return renderPeople(); }
  const bad = list.filter(s => !EMAIL_RE.test(s));
  if (bad.length) { peopleNote = {text: `อีเมลนี้ไม่ถูกต้อง: ${bad.join(', ')} แก้แล้วกดอนุมัติอีกครั้ง`, bad: true}; return renderPeople(); }
  await mutate(form.querySelector('button'), async () => { await approve(list); addText = ''; form.reset(); form.elements.emails.value = ''; },
    `อนุมัติแล้ว ${list.length} คน`, 'อนุมัติไม่สำเร็จ ลองอีกครั้ง');
}

function setImport(text, bad = false) {
  importNote = {text, bad};
  const el = $('importstatus');
  if (el) { el.textContent = text; el.setAttribute('role', bad ? 'alert' : 'status'); }
}

function importError(e) {
  if (e instanceof SyntaxError) return 'ไฟล์นี้ไม่ใช่ JSON ที่อ่านได้';
  if (e?.code === 'invalid') return e.message;
  if (e?.code === 'permission-denied') return 'ไม่มีสิทธิ์นำเข้าข้อสอบ';
  return 'นำเข้าไม่สำเร็จ ลองอีกครั้ง';
}

async function importFile(input) {
  const file = input.files[0];
  if (!file || importing) return;
  importing = true;
  input.disabled = true;
  importNote = null;
  setImport('กำลังอ่านไฟล์');
  try {
    const obj = JSON.parse(await file.text());
    await importExams(obj, (done, total) => setImport(`นำเข้าแล้ว ${done} จาก ${total} ส่วน`));
    cache.clear();
    setImport('นำเข้าข้อสอบครบ 8 วิชาแล้ว');
  } catch (e) {
    setImport(importError(e), true);
  } finally {
    importing = false;
    input.disabled = false;
    input.value = ''; // เลือกไฟล์เดิมซ้ำได้
    renderPeople();
  }
}

// ---------- เส้นทาง ----------
function route() {
  if (dlg.open) dlg.close();
  renderHeader();
  subject = null; data = null;
  if (!inApp()) return renderGate();
  const m = location.hash.match(/^#s([1-8])$/);
  if (m) return openSubject(Number(m[1]));
  if (location.hash === '#people' && level === 'owner') return showPeople();
  showHome(); scrollTo(0, 0);
}

const actions = {
  smaller: () => setSize(store.fs - 1),
  larger: () => setSize(store.fs + 1),
  reload: () => route(),
  answer: v => answer(v),
  go: v => go(v),
  why() {
    showWhy = !showWhy; render(); refocus('[data-act=why]');
    if (showWhy) $('why').scrollIntoView({block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
  },
  redo() {
    const p = progress(subject);
    delete p.a[p.i]; if (p.k) delete p.k[p.i];
    save(); showWhy = false; render(); $('stem').focus({preventScroll: true});
  },
  pick() { confirming = false; setNo = Math.floor(progress(subject).i / SET); dlg.showModal(); drawPicker(); dlg.scrollTop = 0; },
  close: () => dlg.close(),
  set(v) { setNo = v; drawPicker(); refocus(`[data-act=set][data-v="${v}"]`); },
  wipeask() { confirming = true; drawPicker(); refocus('[data-act=keep]'); },
  keep() { confirming = false; drawPicker(); refocus('[data-act=wipeask]'); },
  wipe() { store.s[subject] = {i: 0, a: {}, k: {}}; go(0); },

  signin: (_, btn) => signInNow(btn),
  signout: () => signOutNow(),
  ask: (_, btn) => askNow(btn),
  recheck: () => checkAccess(),

  approve: (_, btn) => mutate(btn, () => approve([btn.dataset.e]), null, 'อนุมัติไม่สำเร็จ ลองอีกครั้ง'),
  decline: (_, btn) => mutate(btn, () => decline(btn.dataset.e), null, 'ไม่อนุมัติไม่สำเร็จ ลองอีกครั้ง'),
  revoke(_, btn) { revokeEmail = btn.dataset.e; renderPeople(); refocus('[data-act=revoke-yes]'); },
  'revoke-yes': (_, btn) => mutate(btn, () => revoke(btn.dataset.e), null, 'ยกเลิกสิทธิ์ไม่สำเร็จ ลองอีกครั้ง'),
  'revoke-no'() { revokeEmail = ''; renderPeople(); refocus('[data-act=revoke]'); },
};
document.addEventListener('click', e => {
  if (e.target === dlg) return dlg.close();
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) actions[b.dataset.act](Number(b.dataset.v), b);
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'addform') addEmails(e.target);
  else go(Number(new FormData(e.target).get('n')) - 1);
});
document.addEventListener('change', e => {
  if (e.target.id === 'examfile') importFile(e.target);
});
document.addEventListener('keydown', e => {
  if (!subject || dlg.open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, textarea')) return;
  if (e.key === 'ArrowRight') go(progress(subject).i + 1);
  else if (e.key === 'ArrowLeft') go(progress(subject).i - 1);
  else if (/^[1-4]$/.test(e.key)) answer(Number(e.key) - 1);
});

addEventListener('hashchange', route);
// LINE ในตัวเบราว์เซอร์บล็อกการเข้าสู่ระบบด้วย Google จึงเปิดหน้านี้ในเบราว์เซอร์ภายนอกก่อน
const url = new URL(location.href);
if (/Line\//i.test(navigator.userAgent) && !url.searchParams.has('openExternalBrowser')) {
  url.searchParams.set('openExternalBrowser', '1');
  location.replace(url.href);
} else {
  applyFs();
  if (!configured) {
    level = 'unconfigured';
    route();
  } else {
    route(); // แสดงหน้าตรวจสอบสิทธิ์ระหว่างรอ Firebase ตอบสถานะบัญชี
    onUser(onAccount);
  }
}
