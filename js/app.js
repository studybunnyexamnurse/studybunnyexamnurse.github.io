import {
  access, approve, askAccess, configured, decline, importExams, listPeople, loadStats, loadSubject, noteVisit, onUser, revoke,
  saveStats, signIn, signOut,
} from './firebase.js';
import {AREAS} from './areas.js';
import {mountBunny} from './bunny.js';
import {
  MIN_AREA, MIN_SUBJECT, PASS_PCT, addExam, areaDrill, areaSummary, clean, emptyStats, mergeStats, radarHtml, recordItem,
  summary, wrongDrill, wrongItems,
} from './stats.js';
import {newSeed, optOrder, order} from './shuffle.js';
import {cleanProgressMap, fresh, mergeProgress, nextRound, tally} from './progress.js';
import {
  notesCard, notesFlush, notesInit, notesMarks, notesPage, notesStart, notesStop,
} from './notes.js';
import {
  FAST_SEC, MINUTES, SLOW_SEC, addTime, answer as setAnswer, areaScore, blanks, dueWarning, examOrder, examRecord, finished,
  firstBlank, newSession, passOk, remaining, startSection, submitSection, sumBehaviour, timeUp, toggleFlag, totals,
} from './exam.js';
import {
  CHANGE_SHARE, CODES, FAST_PASS, FAST_SHARE, LAST_EXAMS, MIN_BEHAVE, MIN_EXAM_AREA, MIN_RESULT_AREA, SLOW_SHARE, changeOutcome,
  examSummary, reading, recentBehaviour, rounds, verdicts, weakAreas,
} from './advice.js';

const SUBJECTS = ['การผดุงครรภ์', 'การพยาบาลเด็กและวัยรุ่น', 'กฎหมายและจรรยาบรรณวิชาชีพ', 'การพยาบาลมารดาและทารก',
  'อนามัยชุมชนและการรักษาพยาบาลขั้นต้น', 'การพยาบาลผู้สูงอายุ', 'การพยาบาลผู้ใหญ่', 'การพยาบาลจิตเวชและสุขภาพจิต'];
// ชื่อสั้นสำหรับกราฟใยแมงมุม
const SHORT = ['ผดุงครรภ์', 'เด็กและวัยรุ่น', 'กฎหมาย', 'มารดา ทารก', 'อนามัยชุมชน', 'ผู้สูงอายุ', 'ผู้ใหญ่', 'จิตเวช'];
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
// s[วิชา] = ความคืบหน้ารอบปัจจุบัน รูปแบบอยู่ใน progress.js
let store = {fs: 18, s: {}, x: null, r: null}; // x = สนามสอบที่กำลังทำ r = ผลสอบล่าสุด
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
    if (v && typeof v === 'object') store = {fs: v.fs || 18, last: v.last, s: cleanProgressMap(v.s), x: v.x || null, r: v.r || null};
  } catch {}
  applyFs();
}
function forgetProgress() {
  progressOwner = '';
  store = {fs: store.fs, s: {}, x: null, r: null};
}
const progress = id => store.s[id] ||= fresh();
const count = id => tally(store.s[id]);
// ลำดับข้อของ seed หนึ่ง จำไว้ไม่ต้องสุ่มใหม่ทุกครั้งที่วาดหน้า ord[ตำแหน่ง] = เลขข้อ
const orders = new Map();
function orderOf(seed = 0) {
  if (!orders.has(seed)) {
    if (orders.size > 30) orders.clear();
    orders.set(seed, order(seed));
  }
  return orders.get(seed);
}
// ลำดับตัวเลือกที่แสดงของข้อ n ในโหมดฝึก
const optsOf = (p, n) => optOrder(p.sh, n, p.z[n] || 0);
// ตำแหน่งแรกที่ยังไม่ได้ทำ ถ้าทำครบแล้วใช้ตำแหน่งแรก
const firstTodo = p => Math.max(0, orderOf(p.sh).findIndex(n => p.a[n] === undefined));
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
// จำนวนข้อที่ทำแล้วในชุดที่ s (ชุดละ 100 ตำแหน่ง) ของความคืบหน้า p
const setDone = (p, s) => orderOf(p.sh).slice(s * SET, s * SET + SET).filter(n => p.a[n] !== undefined).length;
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
    ${store.x ? examBanner() : last ? `<a class="btn main resume" href="#s${last}">ทำต่อ ${esc(SUBJECTS[last - 1])} ข้อ ${progress(last).i + 1}</a>` : ''}
    <ul class="sheet">${SUBJECTS.map((name, j) => {
      const id = j + 1, {done, right} = count(id), no = store.s[id]?.no || 1;
      return `<li class="c${id}"><a href="#s${id}">
        <span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${id}"/></svg></span>
        <span class="info"><strong>${esc(name)}</strong>
        <span class="state">${done ? `รอบที่ ${no} ทำแล้ว ${done} ข้อ ถูก ${right} ข้อ` : no > 1 ? `รอบที่ ${no} ยังไม่ได้เริ่ม` : 'ยังไม่ได้เริ่ม'}</span>
        ${segs(id)}</span></a></li>`;
    }).join('')}</ul>
    <p class="about">ข้อสอบชุดนี้เขียนขึ้นใหม่ตามขอบเขตเนื้อหาของสภาการพยาบาล ไม่ใช่ข้อสอบจริง ความคืบหน้าและสถิติเก็บในบัญชีของคุณ เปิดเครื่องอื่นก็ทำต่อได้${level === 'approved' ? ' อาจารย์เห็นอีเมล เวลาที่เข้าใช้ล่าสุด จำนวนครั้งที่เข้าใช้ และสถิติคะแนนของคุณ นักศึกษาคนอื่นไม่เห็น' : ''} โน้ตมีแค่คุณที่เห็น อาจารย์เปิดดูไม่ได้</p>
  </div>`;
  mountBunny(app.querySelector('img.bunny'));
}

// ---------- ทำข้อสอบ ----------
const cache = new Map();
let subject = null, data = null, showWhy = false, setNo = 0;
let confirming = ''; // ที่ที่กำลังถามยืนยันเริ่มรอบใหม่: pick (แผ่นเลือกข้อ) หรือ fin (การ์ดทำครบ)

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
  pullProgress(); // วิชานี้ยังไม่เปิด รับความคืบหน้าล่าสุดจากบัญชีได้
  subject = id; data = cache.get(id); store.last = id; confirming = ''; save();
  showWhy = false;
  setNo = Math.floor(progress(id).i / SET);
  render();
  scrollTo(0, 0);
}

// ลำดับตัวเลือก oo[ช่องที่แสดง] = ลำดับเดิม ค่าเริ่มต้นคือไม่สลับ
const NATURAL = [0, 1, 2, 3];
const letterOf = (oo, i) => LETTERS[oo.indexOf(i)];

// เหตุผลของตัวเลือกที่ผิด ในข้อมูลขึ้นต้นด้วยตัวอักษรเดิม แสดงเป็นตัวอักษรที่เห็นบนจอ
function wrongItem(text, opts, oo = NATURAL) {
  const m = text.match(/^([กขคง])\s*(?:ผิด)?\s*(?:เพราะ)?\s*([\s\S]*)$/);
  if (!m) return `<li><span class="txt">${esc(text)}</span></li>`;
  const i = LETTERS.indexOf(m[1]);
  return `<li><span class="wb">${letterOf(oo, i)}</span><span class="txt"><b>${esc(opts[i])}</b><span>ผิดเพราะ${/^[ก-๙]/.test(m[2]) ? '' : ' '}${esc(m[2])}</span></span></li>`;
}

function whyHtml(q, refs = data.refs, id = 'why', oo = NATURAL) {
  const found = (q.ref.match(/\d+/g) || []).filter(k => refs[k]);
  const at = w => { const i = LETTERS.indexOf(w[0]); return i < 0 ? 9 : oo.indexOf(i); };
  const wrongs = [...q.w].sort((a, b) => at(a) - at(b));
  return `<section class="why"${id ? ` id="${id}" tabindex="-1"` : ''}>
    <h2>${esc(q.t || 'เฉลย')}</h2>
    <div class="box right"><h3>ข้อ ${letterOf(oo, q.a)} ถูกเพราะ</h3><p>${esc(q.r)}</p></div>
    ${q.h ? `<div class="box"><h3>หลักปฏิบัติ</h3><p>${esc(q.h)}</p></div>` : ''}
    <ul class="wrongs">${wrongs.map(w => wrongItem(w, q.o, oo)).join('')}</ul>
    ${found.length ? `<details><summary>เอกสารอ้างอิง ${found.length} รายการ</summary>
      <ol>${found.map(k => `<li>[${k}] ${esc(refs[k])}</li>`).join('')}</ol></details>` : ''}
  </section>`;
}

// แผงผลหลังตอบ: กระต่ายหน้ายิ้มเมื่อถูก หน้าตกใจเมื่อผิด
function feedbackHtml(q, ans, just, oo = NATURAL) {
  return ans === q.a
    ? `<div class="fb right" role="status"><img class="face${just ? ' hop' : ''}" src="img/bunny-happy.svg" alt="">
        <p><strong>ถูกต้อง เก่งมาก</strong></p></div>`
    : `<div class="fb wrong" role="status"><img class="face" src="img/bunny-oops.svg" alt="">
        <p><strong>ยังไม่ใช่ คำตอบที่ถูกคือ ${letterOf(oo, q.a)}</strong><small>อ่านเฉลยแล้วลองใหม่ได้</small></p></div>`;
}
// ข้อที่เคยทำมากกว่าหนึ่งครั้ง บอกว่าทำและผิดมากี่ครั้ง นับรวมทุกโหมด
function triedHtml(id, n) {
  const e = st.q['s' + id]?.[n];
  return e && e[0] > 1 ? `<p class="tried">ข้อนี้ทำมาแล้ว ${e[0]} ครั้ง ${e[1] ? `ผิด ${e[1]} ครั้ง` : 'ไม่เคยผิด'}</p>` : '';
}

// ปุ่มสลับข้อ อยู่ใต้ชื่อวิชาและในแผ่นเลือกข้อ
const mixHtml = p => `<div class="mix"><button type="button" class="btn" data-act="mix"><svg aria-hidden="true"><use href="img/icons.svg#shuffle"/></svg>สุ่มข้อ</button>${
  p.sh ? '<button type="button" class="btn" data-act="unmix">เรียงตามปกติ</button>' : ''}</div>`;

// เริ่มรอบใหม่ พร้อมคำถามยืนยัน where คือ pick หรือ fin
function roundHtml(where) {
  const p = progress(subject), {done} = tally(p);
  return confirming === where
    ? `<p>จบรอบที่ ${p.no} ที่ทำไป ${done} ข้อ แล้วเริ่มนับใหม่ ผลรอบนี้ยังเก็บไว้ในสถิติ</p>
      <button type="button" class="btn main" data-act="wipe" data-v="1">เริ่มใหม่แบบสุ่มข้อ</button>
      <button type="button" class="btn" data-act="wipe" data-v="0">เริ่มใหม่แบบเรียงข้อ</button>
      <button type="button" class="btn" data-act="keep">ทำรอบนี้ต่อ</button>`
    : `<button type="button" class="btn ${where === 'fin' ? 'main' : ''}" data-act="wipeask" data-w="${where}" ${done ? '' : 'disabled'}>เริ่มรอบใหม่</button>`;
}

function render(just = false) {
  const p = progress(subject), pos = p.i, n = orderOf(p.sh)[pos], oo = optsOf(p, n);
  const q = data.items[n], ans = p.a[n], done = ans !== undefined, c = count(subject);
  const sn = Math.floor(pos / SET);
  app.innerHTML = `<div class="room"><div class="work c${subject}">
    <div class="where"><span class="tag"><span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${subject}"/></svg></span><span>${esc(SUBJECTS[subject - 1])}</span></span><span>รอบที่ ${p.no} ทำแล้ว ${c.done} จาก ${TOTAL}${c.done ? ` ถูก ${c.right} ข้อ` : ''}</span></div>
    ${mixHtml(p)}
    <div class="bar" aria-hidden="true"><i style="--f:${setDone(p, sn)}%"></i></div>
    <div class="ask"><p class="qn"><span class="num">ข้อ ${pos + 1}</span><span class="setno">ชุด ${sn + 1}</span>${p.sh ? `<span class="setno">รหัสข้อ ${n + 1}</span>` : ''}</p><h1 id="stem" tabindex="-1">${esc(q.s)}</h1></div>
    <div class="opts">${oo.map((i, slot) => {
      const ok = done && i === q.a, no = done && i === ans && !ok;
      const mark = ok ? (ans === i ? 'คุณตอบถูก' : 'คำตอบที่ถูก') : no ? 'คุณตอบข้อนี้' : '';
      return `<button type="button" class="opt ${ok ? 'on ok' : no ? 'on no' : ''} ${just && i === ans ? 'just' : ''}" data-act="answer" data-v="${i}" ${done ? 'disabled' : ''}>
        <span class="bub"><i>${LETTERS[slot]}</i></span><span class="txt">${esc(q.o[i])}${mark ? `<span class="sr">${mark}</span>` : ''}</span></button>`;
    }).join('')}</div>
    ${done ? feedbackHtml(q, ans, just, oo) + triedHtml(subject, n) : ''}
    ${done ? `<div class="after">
      <button type="button" class="btn ${showWhy ? '' : 'main'}" data-act="why" aria-expanded="${showWhy}">${showWhy ? 'ซ่อนเฉลย' : 'ดูเฉลย'}</button>
      <button type="button" class="btn" data-act="redo">ทำข้อนี้ใหม่</button></div>` : ''}
    ${notesCard(subject, currentItem(), false)}
    ${done && showWhy ? whyHtml(q, data.refs, 'why', oo) : ''}
    ${c.done === TOTAL ? `<section class="fin"><h2>รอบที่ ${p.no} ทำครบ ${TOTAL} ข้อแล้ว</h2><p>ถูก ${c.right} ข้อ คิดเป็น ${Math.round(c.right * 100 / TOTAL)}%</p>
      <div class="reset" data-w="fin">${roundHtml('fin')}</div></section>` : ''}
    <nav class="nav" aria-label="เปลี่ยนข้อ">
      <button type="button" class="btn" data-act="go" data-v="${pos - 1}" ${pos ? '' : 'disabled'}>ก่อนหน้า</button>
      <button type="button" class="btn" data-act="pick">เลือกข้อ</button>
      <button type="button" class="btn main" data-act="go" data-v="${pos + 1}" ${pos < TOTAL - 1 ? '' : 'disabled'}>ถัดไป</button>
    </nav></div>
    <aside class="side" aria-label="เลือกข้อ">${notesCard(subject, currentItem(), true)}${pickerHtml()}</aside></div>`;
}

// ---------- แผ่นเลือกข้อ (ด้านข้างบนจอกว้าง หน้าต่างบนมือถือ) ----------
function pickerHtml() {
  const p = progress(subject), ord = orderOf(p.sh), marks = notesMarks(subject); // เลขที่เห็นคือตำแหน่งในลำดับ
  const todo = find(j => p.a[ord[j]] === undefined, p.i + 1), miss = find(j => p.a[ord[j]] !== undefined && !isRight(p, ord[j]), p.i + 1);
  return `<div class="pick"><h2>เลือกข้อ</h2>
    ${mixHtml(p)}
    <form><input name="n" type="number" inputmode="numeric" min="1" max="${TOTAL}" required placeholder="เลขข้อ 1 ถึง ${TOTAL}" aria-label="เลขข้อ"><button class="btn">ไป</button></form>
    <div class="quick">
      <button type="button" class="btn" data-act="go" data-v="${todo}" ${todo < 0 ? 'disabled' : ''}>ข้อที่ยังไม่ทำ</button>
      <button type="button" class="btn" data-act="go" data-v="${miss}" ${miss < 0 ? 'disabled' : ''}>ข้อที่ตอบผิด</button></div>
    <div class="sets" role="group" aria-label="ชุดข้อสอบ">${[0, 1, 2, 3, 4].map(s =>
      `<button type="button" data-act="set" data-v="${s}" aria-pressed="${s === setNo}">ชุด ${s + 1}</button>`).join('')}</div>
    <div class="dots" data-sid="${subject}">${Array.from({length: SET}, (_, j) => {
      const pos = setNo * SET + j, n = ord[pos], d = p.a[n] !== undefined, r = isRight(p, n), noted = !!marks[n]?.x;
      return `<button type="button" data-act="go" data-v="${pos}" class="${d ? (r ? 'g' : 'r') : ''}" data-n="${n}" ${noted ? 'data-note' : ''} ${pos === p.i ? 'aria-current="true"' : ''}
        aria-label="ข้อ ${pos + 1}${d ? (r ? ' ตอบถูก' : ' ตอบผิด') : ''}${noted ? ' มีโน้ต' : ''}">${pos + 1}</button>`;
    }).join('')}</div>
    <p class="key">สีเขียวคือตอบถูก สีแดงคือตอบผิด มุมส้มคือมีโน้ต</p>
    <div class="reset" data-w="pick">${roundHtml('pick')}</div></div>`;
}
function drawPicker() {
  const side = app.querySelector('.side');
  if (side) side.innerHTML = pickerHtml();
  const fin = app.querySelector('.fin .reset');
  if (fin) fin.innerHTML = roundHtml('fin');
  if (dlg.open) dlg.innerHTML = pickerHtml() + '<button type="button" class="btn close" data-act="close">ปิด</button>';
}
const refocus = act => (dlg.open ? dlg : app).querySelector(act)?.focus({preventScroll: true});

// ข้อปัจจุบันที่ใช้เก็บโน้ต ดัชนีในวิชา 0 ถึง 499 ในแบบฝึกคือข้อในรายการฝึก
const currentItem = () => {
  if (location.hash === '#drill' && drill) return drill.list[drill.pos];
  const p = progress(subject);
  return orderOf(p.sh)[p.i];
};
// เปิดข้อจากหน้าโน้ต ตั้งตำแหน่งของวิชานั้นตามลำดับที่ใช้อยู่ แล้วไปหน้าทำข้อ
function openItem(sid, n) {
  const p = progress(sid);
  p.i = orderOf(p.sh).indexOf(n); save(); location.hash = '#s' + sid;
}
// ไปที่ตำแหน่ง pos ในลำดับปัจจุบัน
function go(pos) {
  if (!(pos >= 0 && pos < TOTAL)) return;
  notesFlush();
  const p = progress(subject);
  p.i = pos;
  // ตำแหน่งนับเป็นการเปลี่ยนแปลงเมื่อรับข้อมูลจากบัญชีแล้วเท่านั้น เครื่องที่ข้อมูลเก่าจะไม่ทับลำดับของอีกเครื่อง
  if (remoteOk) { touch(subject); statsDirty = true; }
  save();
  setNo = Math.floor(pos / SET); showWhy = false; confirming = '';
  if (dlg.open) dlg.close();
  render();
  scrollTo(0, 0);
  $('stem').focus({preventScroll: true});
}
function answer(i) {
  const p = progress(subject), n = orderOf(p.sh)[p.i];
  if (!(i >= 0 && i <= 3) || p.a[n] !== undefined) return;
  p.a[n] = i;
  if (i === data.items[n].a) p.k[n] = 1;
  touch(subject);
  recordAnswer(subject, n, i, i === data.items[n].a);
  save();
  render(true);
  refocus('[data-act=why]');
}
// สลับลำดับข้อและตัวเลือก คำตอบของรอบนี้ยังอยู่
function mix() {
  const p = progress(subject);
  p.sh = newSeed(); p.i = firstTodo(p);
  touch(subject); scheduleUpload();
  go(p.i);
  toast('สลับลำดับข้อและตัวเลือกแล้ว');
}
// กลับไปเรียงตามปกติ โดยอยู่ที่ข้อเดิม
function unmix() {
  const p = progress(subject);
  p.i = orderOf(p.sh)[p.i]; p.sh = 0;
  touch(subject); scheduleUpload();
  go(p.i);
  toast('เรียงตามปกติแล้ว');
}
// จบรอบนี้ เก็บผลไว้ แล้วเริ่มรอบถัดไป
function newRound(shuffled) {
  const r = nextRound(st.r['s' + subject], progress(subject), Date.now(), shuffled ? newSeed() : 0);
  store.s[subject] = r.p;
  if (statsOwner) st.r['s' + subject] = r.rounds;
  touch(subject); scheduleUpload();
  go(0);
  toast(`เริ่มรอบที่ ${r.p.no} แล้ว`);
}

// ข้อความสั้นด้านบนจอ หายเองใน 3 วินาที
const toastEl = document.createElement('div');
toastEl.className = 'toast'; toastEl.setAttribute('role', 'status');
document.body.append(toastEl);
let toastTimer = 0;
function toast(text) {
  clearTimeout(toastTimer);
  toastEl.textContent = text;
  toastTimer = setTimeout(() => { toastEl.textContent = ''; }, 3000);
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
  mountBunny(app.querySelector('img.bunny'));
}

function renderHeader() {
  // ทุกหน้ายกเว้นหน้าแรก ชื่อเว็บมุมซ้ายกลายเป็นปุ่มกลับหน้าแรก กระต่ายกระโดดในปุ่ม
  const away = inApp() && !!location.hash && location.hash !== '#';
  const home = $('home');
  home.classList.toggle('back', away);
  home.classList.toggle('calm', runningNow()); // ระหว่างสอบกระต่ายอยู่นิ่ง ไม่รบกวนสมาธิ
  home.querySelector('.brand').innerHTML = away ? '<b>หน้าแรก</b>' : '<b>studybunny</b><small>แนวข้อสอบพยาบาล</small>';
  const owner = level === 'owner' ? '<a class="btn" href="#people">นักศึกษา</a>' : '';
  // ระหว่างสอบซ่อนปุ่มบัญชี ให้ทำข้อสอบอย่างเดียว
  $('acct').innerHTML = who && !runningNow() ? `${owner}<button type="button" class="btn" data-act="signout">ออก</button>` : '';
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
  if (inApp()) { loadProgress(email); startStats(email, g); notesStart(email); }
  if (level === 'approved' && !visitNoted.has(email)) { // นับครั้งเดียวต่อการเปิดหน้าหนึ่งครั้ง ไม่นับซ้ำตอนกดตรวจอีกครั้ง
    visitNoted.add(email);
    noteVisit(email).catch(() => {});
  }
  route();
}

function onAccount(user) {
  if (statsDirty && statsOwner) uploadNow(); // ส่งสถิติของบัญชีเดิมก่อนเปลี่ยนบัญชี
  notesStop(); // ส่งโน้ตที่ค้างของบัญชีเดิมก่อนเปลี่ยนบัญชี
  gen++;
  who = user;
  gateMsg = '';
  subject = null; data = null;
  cache.clear();
  people = null; peopleNote = null; addText = ''; revokeEmail = ''; importNote = null;
  if (!user || user.email !== progressOwner) forgetProgress();
  stopTick(); xMark = 0; hideWarn(); xConfirm = ''; drill = null; statMode = 'all';
  studentEmail = ''; studentSt = undefined; studentErr = false;
  clearTimeout(statsTimer); statsTimer = 0;
  st = emptyStats(); statsOwner = ''; statsReady = false; remoteOk = false; statsErr = false; statsDirty = false;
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
    : `<span class="acts"><button type="button" class="btn" data-act="viewstats" data-e="${esc(p.email)}">ดูสถิติ</button><button type="button" class="btn danger" data-act="revoke" data-e="${esc(p.email)}">ยกเลิกสิทธิ์</button></span>`}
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

// ---------- สถิติ (เก็บในบัญชี และเก็บในเครื่องไว้ก่อน) ----------
let st = emptyStats();
let statsOwner = '', statsReady = false, remoteOk = false, statsPrior = false;
let statsErr = false, statsDirty = false, statsBusy = false, statsTimer = 0, statsMore = 10;
const statsKey = e => KEY + '.st:' + e;
function readLocal(e) {
  try { const v = JSON.parse(localStorage.getItem(statsKey(e))); return v ? clean(v) : null; } catch { return null; }
}
function saveLocal() {
  if (!statsOwner) return;
  try { localStorage.setItem(statsKey(statsOwner), JSON.stringify(st)); } catch {}
}
// ครั้งแรกที่ยังไม่มีสถิติทั้งในเครื่องและในบัญชี นับจากความคืบหน้าของโหมดฝึก ทุกข้อนับว่าทำครั้งเดียว
function seedFromProgress() {
  const out = emptyStats();
  for (const [sid, p] of Object.entries(store.s || {})) {
    const id = Number(sid);
    if (!(id >= 1 && id <= SUBJECTS.length)) continue;
    for (const k of Object.keys(p.a || {})) recordItem(out, id, Number(k), p.a[k], !!p.k?.[k]);
  }
  return out;
}
// เทียบค่าแบบไม่สนลำดับคีย์ ใช้ดูว่าต้องส่งขึ้นบัญชีหรือไม่
const canon = o => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
const redrawStats = () => { if (location.hash.startsWith('#stats')) route(); };

// บันทึกว่าความคืบหน้าของวิชาเปลี่ยน แล้วคัดลอกลงสถิติเพื่อส่งขึ้นบัญชี
function touch(id) {
  const p = progress(id), sk = 's' + id;
  p.u = Math.max(Date.now(), p.u + 1);
  if (statsOwner) st.p[sk] = mergeProgress(p, st.p[sk]);
}
// รับความคืบหน้าจากสถิติที่รวมแล้ว ยกเว้นวิชาที่เปิดอยู่ คืน true ถ้ามีอะไรเปลี่ยน
function pullProgress() {
  let changed = false;
  if (!statsOwner) return changed;
  for (let id = 1; id <= SUBJECTS.length; id++) {
    const mine = store.s[id], both = mergeProgress(mine, st.p['s' + id]);
    if (!both || (!both.u && !tally(both).done)) continue;
    st.p['s' + id] = both;
    if (id === subject || (mine && canon(mine) === canon(both))) continue;
    store.s[id] = mergeProgress(both, null); // สำเนาแยก ไม่ใช้วัตถุร่วมกับสถิติ
    changed = true;
  }
  if (changed) save();
  return changed;
}
// หน้าแรกแสดงความคืบหน้า วาดใหม่เมื่อได้ของเครื่องอื่นมา โดยไม่เลื่อนจอ
const redrawHome = () => {
  if (!inApp() || !app.querySelector('.sheet')) return;
  const y = scrollY;
  showHome();
  scrollTo(0, y);
};

// เริ่มสถิติของบัญชีที่เข้าสู่ระบบ อ่านจากเครื่องก่อน แล้วรวมกับของบัญชีเมื่ออ่านได้
function startStats(email, g) {
  clearTimeout(statsTimer); statsTimer = 0;
  statsOwner = email; statsReady = false; remoteOk = false; statsErr = false; statsDirty = false;
  statsPrior = !!readLocal(email);
  st = readLocal(email) ?? emptyStats();
  syncStats(email, g);
}
async function syncStats(email, g) {
  const shown = statsReady ? canon(st) : ''; // อ่านซ้ำแล้วไม่มีอะไรใหม่ ไม่ต้องวาดหน้าสถิติใหม่
  let remote;
  try { remote = await loadStats(email); }
  catch {
    if (g !== gen) return;
    statsErr = true; statsReady = true; saveLocal();
    return redrawStats();
  }
  if (g !== gen) return;
  remote = remote ? clean(remote) : null;
  const base = readLocal(email) ?? st;
  st = !statsPrior && !remote ? mergeStats(seedFromProgress(), base) : mergeStats(base, remote);
  statsPrior = true;
  const pulled = pullProgress();
  remoteOk = true; statsReady = true; statsErr = false;
  saveLocal();
  statsDirty = canon(st) !== canon(remote ?? emptyStats());
  if (statsDirty) scheduleUpload();
  if (pulled) redrawHome();
  if (canon(st) !== shown) redrawStats();
}
// ส่งขึ้นบัญชีหลังเปลี่ยนแปลง 20 วินาที หรือทันทีหลังสอบ ยังไม่เคยอ่านบัญชีได้ต้องอ่านก่อนเขียนเสมอ
function scheduleUpload() {
  if (!statsOwner) return;
  statsDirty = true; saveLocal();
  clearTimeout(statsTimer);
  statsTimer = setTimeout(uploadNow, 20000);
}
async function uploadNow() {
  clearTimeout(statsTimer); statsTimer = 0;
  if (!statsDirty || statsBusy || !statsOwner) return;
  const g = gen, email = statsOwner, before = statsErr;
  statsBusy = true;
  try {
    if (!remoteOk) {
      const remote = await loadStats(email);
      if (g !== gen) return;
      st = mergeStats(st, remote ? clean(remote) : null);
      remoteOk = true;
      pullProgress();
      saveLocal();
    }
    const json = canon(st);
    await saveStats(email, st);
    if (g !== gen) return;
    if (canon(st) === json) statsDirty = false;
    statsErr = false;
  } catch {
    if (g !== gen) return;
    statsErr = true;
  } finally {
    statsBusy = false;
  }
  if (g !== gen) return;
  if (statsDirty && !statsErr) scheduleUpload(); // เปลี่ยนระหว่างส่ง ให้ส่งรอบถัดไป
  if (before !== statsErr) redrawStats();
}
function recordAnswer(id, n, choice, ok) {
  if (!statsOwner) return;
  recordItem(st, id, n, choice, ok);
  scheduleUpload();
}

// โหลดข้อสอบวิชานั้นถ้ายังไม่มี แล้วเรียก draw เมื่อยังอยู่ที่หน้าเดิม
const ensureItems = async id => { if (!cache.has(id)) cache.set(id, await loadSubject(id)); };
function withItems(id, draw) {
  if (cache.has(id)) return draw();
  const g = gen, h = location.hash;
  app.innerHTML = loadingHtml('กำลังเปิดข้อสอบวิชา' + SUBJECTS[id - 1]);
  ensureItems(id).then(() => { if (g === gen && location.hash === h) draw(); },
    e => { if (g === gen && location.hash === h) app.innerHTML = loadErrHtml(e); });
}
const loadingHtml = text => `<div class="msg" role="status"><div class="mcard"><img class="face" src="img/bunny-happy.svg" alt=""><p>${esc(text)}</p></div></div>`;
const loadErrHtml = e => e?.code === 'missing' ? missingHtml()
  : `<div class="msg" role="alert"><div class="mcard">${OOPS}<p>เปิดข้อสอบไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง</p>
    <button type="button" class="btn main" data-act="reload">ลองอีกครั้ง</button></div></div>`;
const wrongNs = (S, id) => wrongItems(S, id).map(w => w.n);
const pageWrap = (inner, cls = '') => `<div class="spage ${cls}">${inner}</div>`;
const fmtDur = s => `${s >= 60 ? `${Math.floor(s / 60)} นาที ` : ''}${s % 60} วินาที`;
const mmss = ms => { const s = Math.ceil(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const shortDate = t => new Date(t).toLocaleDateString('th-TH', {day: 'numeric', month: 'short', year: 'numeric'});

// ---------- สนามสอบจำลอง ----------
// ใช้ทดสอบอัตโนมัติบนเครื่องผู้พัฒนาเท่านั้น ?emu=1&xn=10 ย่อจำนวนข้อ บนเว็บจริงไม่มีผล
const TEST_N = (() => {
  const q = new URLSearchParams(location.search);
  return location.hostname === 'localhost' && q.get('emu') === '1' ? Math.trunc(Number(q.get('xn'))) || 0 : 0;
})();
let setup = {sub: 'all', src: 'rnd'};
let xMark = 0, xSaved = 0; // เวลาที่เริ่มเห็นข้อปัจจุบัน และเวลาที่บันทึกลงเครื่องล่าสุด
let statMode = 'all';      // หน้าสถิติ: all ทุกโหมด หรือ exam เฉพาะสอบจำลอง
let xTimerId = 0, xNext = 0, xBusy = false, xConfirm = '';
let drill = null, resFilter = 'wrong';
let studentEmail = '', studentSt = undefined, studentBusy = false, studentErr = false;
const TOTAL_MIN = Object.values(MINUTES).reduce((s, v) => s + v, 0);
const runningNow = () => !!store.x && location.hash === '#exam';
const examBanner = () => {
  const x = store.x;
  return `<div class="xbanner"><p>${x.end ? `กำลังสอบอยู่ เหลือเวลา <span class="clock" data-clock>${mmss(remaining(x, Date.now()))}</span>` : 'กำลังสอบอยู่ พักระหว่างวิชา'}</p>
    <a class="btn main" href="#exam">กลับไปสอบ</a></div>`;
};

function examPage() {
  const x = store.x;
  renderHeader(); renderTabs(location.hash); // เมนูและปุ่มบัญชีซ่อนระหว่างสอบ
  if (!x) return renderSetup();
  if (!x.end && x.k > 0) return renderBreak();
  if (!x.end) { app.innerHTML = loadingHtml('กำลังเตรียมวิชาถัดไป'); return beginSection(); }
  if (timeUp(x, Date.now())) { app.innerHTML = loadingHtml('หมดเวลาแล้ว กำลังส่งข้อสอบ'); return settle(); }
  const sid = x.secs[x.k].id;
  if (!cache.has(sid)) return withItems(sid, examPage);
  renderRunning();
}

function renderSetup() {
  document.title = `สนามสอบจำลอง | ${SITE}`;
  const subj = SUBJECTS.map((name, j) => `<label class="xcard c${j + 1}">
      <input type="radio" name="xsub" value="${j + 1}" ${setup.sub === String(j + 1) ? 'checked' : ''}>
      <span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${j + 1}"/></svg></span>
      <span class="xbody"><strong>${esc(name)}</strong><small>${MINUTES[j + 1]} ข้อ ${MINUTES[j + 1]} นาที</small></span></label>`).join('');
  const src = (v, title, sub) => `<label class="xcard"><input type="radio" name="xsrc" value="${v}" ${setup.src === v ? 'checked' : ''}>
      <span class="xbody"><strong>${title}</strong><small>${sub}</small></span></label>`;
  const hist = statsOwner ? st.x.slice(0, 5) : [];
  app.innerHTML = pageWrap(`<h1>สนามสอบจำลอง</h1>
    <p class="lead">จับเวลาจริง ไม่เฉลยระหว่างทำ ส่งแล้วจึงเห็นคะแนนและเฉลย</p>
    <div class="xform">
      <fieldset class="xset xsubs"><legend>เลือกวิชา</legend>
        <label class="xcard xall">
          <input type="radio" name="xsub" value="all" ${setup.sub === 'all' ? 'checked' : ''}>
          <span class="xbody"><strong>สอบครบ 8 วิชา</strong><small>รวม ${TOTAL_MIN} ข้อ ${TOTAL_MIN} นาที ทำทีละวิชาตามลำดับวันสอบจริง พักระหว่างวิชาได้</small></span></label>
        ${subj}
      </fieldset>
      <fieldset class="xset xsrcs"><legend>เลือกข้อจาก</legend>
        ${src('rnd', 'สุ่มจากทั้งวิชา', 'กระจายครบทุกหมวดของวิชา')}
        ${src('miss', 'ข้อที่ผิดบ่อยก่อน', 'ถ้าข้อที่เคยผิดไม่พอ จะสุ่มข้ออื่นมาเติม')}
      </fieldset>
      <button type="button" class="btn main xstart" data-act="xstart">เริ่มสอบ</button>
      <p class="note">จำนวนข้อและเวลาเท่าสนามจริง ผ่านเมื่อถูกอย่างน้อย 60% ของแต่ละวิชา</p>
    </div>
    ${store.r ? '<p class="xlast"><a class="btn" href="#result">ผลสอบครั้งล่าสุด</a></p>' : ''}
    ${hist.length ? `<section class="hist" aria-labelledby="hist-h"><h2 id="hist-h">สอบย้อนหลัง</h2><ul>${hist.map(r => `<li>
      <span>${esc(shortDate(r.t))}</span><span>${esc(r.id ? SUBJECTS[r.id - 1] : 'สอบครบ 8 วิชา')}</span><b>${r.ok} จาก ${r.n} ข้อ</b></li>`).join('')}</ul></section>` : ''}`, 'xsetup');
}
function setupPick(el) {
  if (el.name === 'xsub') setup.sub = el.value; else setup.src = el.value;
}
function startExam() {
  if (store.x) return examPage();
  const all = setup.sub === 'all';
  store.x = newSession({all, id: all ? 0 : Number(setup.sub), src: setup.src, st, areas: AREAS, count: TEST_N});
  save();
  examPage();
  scrollTo(0, 0);
}
// เริ่มวิชาถัดไป โหลดข้อสอบให้เสร็จก่อนจึงเริ่มนับเวลา
function beginSection() {
  const x = store.x;
  if (!x) return;
  withItems(x.secs[x.k].id, () => {
    if (store.x !== x) return examPage();
    if (!x.end) { startSection(x, Date.now()); xMark = 0; save(); }
    examPage();
  });
}
function renderBreak() {
  const x = store.x, done = x.secs[x.k - 1], next = x.secs[x.k];
  app.innerHTML = `<div class="msg" role="status"><div class="mcard"><img class="face" src="img/bunny-happy.svg" alt="">
    ${done.out ? '<p class="xout">หมดเวลาแล้ว ระบบส่งข้อสอบให้</p>' : ''}
    <p><strong>ส่งวิชา${esc(SUBJECTS[done.id - 1])} แล้ว</strong></p>
    <p>เหลืออีก ${x.secs.length - x.k} วิชา พักได้ตามสบาย เวลาจะเริ่มเมื่อกดปุ่ม</p>
    <button type="button" class="btn main" data-act="xnext">เริ่มวิชา${esc(SUBJECTS[next.id - 1])}</button>
    <button type="button" class="btn" data-act="xquitearly">จบการสอบแค่นี้</button></div></div>`;
  scrollTo(0, 0);
}
function renderRunning() {
  const x = store.x, sec = x.secs[x.k], items = cache.get(sec.id).items;
  const n = x.i, q = items[sec.qs[n]], ans = sec.a[n], flag = !!sec.f[n];
  const answered = Object.keys(sec.a).length, total = sec.qs.length, ord = examOrder(x, sec.qs[n]);
  document.title = `${SUBJECTS[sec.id - 1]} | ${SITE}`;
  app.innerHTML = `<div class="room xroom"><div class="work c${sec.id}">
    <div class="xtop">
      <span class="tag"><span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${sec.id}"/></svg></span><span class="long">${esc(SUBJECTS[sec.id - 1])}</span><span class="short">${esc(SHORT[sec.id - 1])}</span></span>
      <span class="clock" data-clock aria-hidden="true">${mmss(remaining(x, Date.now()))}</span>
    </div>
    <div class="where"><span>ทำแล้ว ${answered}/${total}</span>${x.all ? `<span>วิชาที่ ${x.k + 1} จาก ${x.secs.length}</span>` : ''}</div>
    <div class="bar" aria-hidden="true"><i style="--f:${Math.round(answered * 100 / total)}%"></i></div>
    <div class="ask"><p class="qn"><span class="num">ข้อ ${n + 1}</span><span class="setno">จาก ${total} ข้อ</span></p><h1 id="stem" tabindex="-1">${esc(q.s)}</h1></div>
    <div class="opts">${ord.map((o, i) => `<button type="button" class="opt ${ans === o ? 'on' : ''}" aria-pressed="${ans === o}" data-act="xans" data-v="${i}">
      <span class="bub"><i>${LETTERS[i]}</i></span><span class="txt">${esc(q.o[o])}</span></button>`).join('')}</div>
    <div class="after"><button type="button" class="btn ${flag ? 'main' : ''}" data-act="xflag" aria-pressed="${flag}">ปักธงไว้ดูอีกที</button></div>
    <nav class="nav" aria-label="เปลี่ยนข้อ">
      <button type="button" class="btn" data-act="xgo" data-v="${n - 1}" ${n ? '' : 'disabled'}>ก่อนหน้า</button>
      <button type="button" class="btn" data-act="xover">ดูทุกข้อ</button>
      ${n < total - 1 ? `<button type="button" class="btn main" data-act="xgo" data-v="${n + 1}">ถัดไป</button>`
        : '<button type="button" class="btn main" data-act="xover">ตรวจแล้วส่ง</button>'}
    </nav></div>
    <aside class="side" aria-label="ตรวจก่อนส่ง">${xOverHtml(false)}</aside></div>`;
  tick();
  syncTick();
}
// แผงตรวจก่อนส่ง ใช้ทั้งด้านข้างบนจอกว้างและหน้าต่างบนมือถือ
function xOverHtml(inDialog) {
  const x = store.x, sec = x.secs[x.k], total = sec.qs.length;
  const answered = Object.keys(sec.a).length, flagged = Object.keys(sec.f).length, blank = blanks(sec);
  const grid = sec.qs.map((_, p) => `<button type="button" class="xnum ${sec.a[p] !== undefined ? 'done' : ''} ${sec.f[p] ? 'flag' : ''}"
    data-act="xgo" data-v="${p}" aria-label="ข้อ ${p + 1}${sec.a[p] !== undefined ? ' ทำแล้ว' : ' ยังไม่ได้ทำ'}${sec.f[p] ? ' ปักธง' : ''}"
    ${p === x.i ? 'aria-current="true"' : ''}>${p + 1}</button>`).join('');
  let action;
  if (xConfirm === 'submit' && !blank) {
    action = `<div class="confirm"><p>ทำครบ ${total} ข้อแล้ว${flagged ? ` ปักธงไว้ ${flagged} ข้อ` : ''} ส่งเลยหรือไม่</p>
      <button type="button" class="btn main" data-act="xsubmit">ส่งข้อสอบ</button>
      <button type="button" class="btn" data-act="xback">กลับไปทำต่อ</button></div>`;
  } else if (xConfirm === 'quit') {
    action = `<div class="confirm"><p>เลิกแล้วคำตอบรอบนี้จะไม่ถูกนับ</p>
      <button type="button" class="btn danger" data-act="xquit">เลิกสอบ</button>
      <button type="button" class="btn" data-act="xback">กลับไปทำต่อ</button></div>`;
  } else {
    action = `${blank ? `<button type="button" class="btn main xsend" data-act="xblank">เหลืออีก ${blank} ข้อ</button>`
      : `<button type="button" class="btn main xsend" data-act="xask">${x.all ? 'ส่งวิชานี้' : 'ส่งข้อสอบ'}</button>`}
      <button type="button" class="btn quit" data-act="xquitask">เลิกสอบ</button>`;
  }
  return `<div class="pick xover"><h2>ตรวจก่อนส่ง</h2>
    <p class="xsum">ทำแล้ว ${answered} ข้อ จาก ${total} ข้อ</p>
    <ul class="legend"><li><i class="lg done"></i>ทำแล้ว</li><li><i class="lg flag"></i>ปักธง</li><li><i class="lg"></i>ยังไม่ได้ทำ</li></ul>
    <div class="xgrid">${grid}</div>
    ${action}
    ${inDialog ? '<button type="button" class="btn close" data-act="close">ปิด</button>' : ''}</div>`;
}
function redrawOver() {
  const side = app.querySelector('.side');
  if (side) side.innerHTML = xOverHtml(false);
  if (dlg.open) dlg.innerHTML = xOverHtml(true);
  refocus(xConfirm === 'submit' ? '[data-act=xsubmit]' : xConfirm === 'quit' ? '[data-act=xquit]' : '.xsend');
}
function xOpenOver() {
  xConfirm = '';
  if (matchMedia('(min-width:960px)').matches) return app.querySelector('.side .xsend')?.focus();
  dlg.innerHTML = xOverHtml(true);
  dlg.showModal();
  dlg.scrollTop = 0;
}
function xAnswer(i) {
  const x = store.x;
  if (!x || !x.end || timeUp(x, Date.now())) return;
  markTime();
  if (!setAnswer(x, x.i, examOrder(x, x.secs[x.k].qs[x.i])[i])) return; // i คือช่องที่แสดง
  save();
  renderRunning();
  refocus(`[data-act=xans][data-v="${i}"]`);
}
function xFlag() {
  const x = store.x;
  if (!x || !x.end) return;
  toggleFlag(x, x.i);
  save();
  renderRunning();
  refocus('[data-act=xflag]');
}
function xGo(v) {
  const x = store.x;
  if (!x || !x.end || !(v >= 0 && v < x.secs[x.k].qs.length)) return;
  markTime();
  if (dlg.open) dlg.close();
  x.i = v; save();
  renderRunning();
  scrollTo(0, 0);
  $('stem')?.focus({preventScroll: true});
}
// ส่งวิชาปัจจุบัน at คือเวลาที่ส่ง ต้องทำครบทุกข้อก่อน ยกเว้นหมดเวลาแล้ว
function submitCurrent(at) {
  const x = store.x, sec = x?.secs[x.k];
  if (!sec || !x.end || (blanks(sec) && !timeUp(x, at))) return;
  markTime(); xMark = 0;
  hideWarn();
  const items = cache.get(sec.id).items;
  xConfirm = '';
  if (dlg.open) dlg.close();
  submitSection(x, at, items);
  if (sec.out) $('xlive').textContent = 'หมดเวลาแล้ว ระบบส่งข้อสอบให้';
  save();
  if (finished(x)) return finishSession();
  route();
}
// จบการสอบ บันทึกคำตอบของวิชาที่ส่งแล้วลงสถิติ และผลสอบล่าสุด
function finishSession() {
  const x = store.x;
  if (!x) return;
  const now = Date.now(), done = x.secs.filter(s => s.done);
  x.fin = now;
  if (statsOwner) {
    for (const sec of done) sec.qs.forEach((n, p) => recordItem(st, sec.id, n, sec.a[p] ?? -1, sec.c[p] === 1));
    addExam(st, examRecord(x, AREAS, now));
    scheduleUpload();
    uploadNow();
  }
  store.r = x; store.x = null; resFilter = 'wrong';
  save();
  stopTick();
  navTo('#result');
}
function quitExam() {
  xConfirm = '';
  store.x = null; xMark = 0; hideWarn();
  save();
  stopTick();
  navTo('#exam');
}
const navTo = h => { if (location.hash === h) return route(); location.hash = h; };

// เวลาเดินทุกวินาที ทำเฉพาะตัวเลข ไม่วาดหน้าใหม่
function startTick() { if (!xTimerId) xTimerId = setInterval(tick, 1000); }
function stopTick() { clearInterval(xTimerId); xTimerId = 0; }
function syncTick() { if (store.x?.end) startTick(); else stopTick(); }
function tick() {
  const x = store.x;
  if (!x || !x.end) return stopTick();
  const now = Date.now(), ms = remaining(x, now);
  document.querySelectorAll('[data-clock]').forEach(el => {
    el.textContent = mmss(ms);
    el.classList.toggle('low', ms < 300000);
    el.classList.toggle('urgent', ms < 60000);
  });
  markTime();
  if (now - xSaved > 10000) { xSaved = now; save(); } // เวลารายข้อ ไม่ต้องบันทึกทุกวินาที
  if (xMark || (dlg.open && !document.hidden && runningNow())) { // เตือนเฉพาะตอนที่เห็นหน้าสอบอยู่
    const left = dueWarning(x, now);
    if (left) { save(); showWarn(left, blanks(x.secs[x.k])); }
  }
  if (timeUp(x, now) && (location.hash === '#exam' || location.hash === '') && now >= xNext) settle();
}
// นับเวลาที่เห็นข้อปัจจุบัน เรียกก่อนเปลี่ยนข้อ ก่อนส่ง และทุกวินาที ไม่นับตอนซ่อนหน้าจอหรือเปิดแผงดูทุกข้อ
function markTime() {
  const x = store.x, now = Date.now();
  if (xMark && x?.end) addTime(x, x.i, Math.min(now - xMark, 5000)); // เครื่องหลับไปไม่นับเกิน 5 วินาที
  xMark = x?.end && runningNow() && !document.hidden && !dlg.open && app.querySelector('.xroom') ? now : 0;
}
// แถบเตือนเวลา เลื่อนลงใต้ตัวจับเวลา ปิดเองใน 6 วินาที ใช้ popover เพื่อให้อยู่เหนือแผงดูทุกข้อด้วย
let warnTimer = 0;
function showWarn(min, blank) {
  const text = `เหลือเวลา ${min} นาที ${blank ? `ยังไม่ได้ทำ ${blank} ข้อ` : 'ทำครบทุกข้อแล้ว'}`, el = $('xwarn');
  hideWarn();
  $('xlive').textContent = text;
  el.innerHTML = `<svg aria-hidden="true"><use href="img/icons.svg#t2"/></svg><span>${esc(text)}</span>`;
  el.classList.toggle('urgent', min <= 1);
  el.style.setProperty('--top', `${Math.round(Math.max(0, app.querySelector('.xtop')?.getBoundingClientRect().bottom ?? 0)) + 10}px`);
  el.hidden = false;
  el.showPopover?.();
  warnTimer = setTimeout(hideWarn, 6000);
}
function hideWarn() {
  clearTimeout(warnTimer);
  const el = $('xwarn');
  if (el.hidden) return;
  el.hidePopover?.();
  el.hidden = true;
}
// หมดเวลาแล้วแต่ยังไม่ได้ส่ง จัดการส่งให้เองโดยใช้เวลาที่กำหนด
async function settle() {
  const x = store.x;
  if (!x || xBusy) return;
  const g = gen, sid = x.secs[x.k].id;
  xBusy = true;
  try { await ensureItems(sid); }
  catch (e) {
    xNext = Date.now() + 8000;
    if (g === gen && runningNow()) app.innerHTML = loadErrHtml(e);
    return;
  }
  finally { xBusy = false; }
  if (g !== gen || store.x !== x || !timeUp(x, Date.now())) return;
  submitCurrent(x.end);
}

// ---------- ผลสอบ ----------
const FILTERS = [['wrong', 'ข้อที่ผิด'], ['flag', 'ปักธง'], ['all', 'ทั้งหมด']];
const passedSec = s => passOk(s.ok, s.qs.length);
const filterPositions = (sec, f) => sec.qs.map((_, p) => p)
  .filter(p => f === 'all' || (f === 'flag' ? !!sec.f[p] : sec.c[p] !== 1));

// ป้ายผ่านหรือไม่ผ่าน มีทั้งรูปและคำ ไม่ใช้สีอย่างเดียว
const badge = (ok, n) => {
  const yes = passOk(ok, n);
  return `<span class="badge ${yes ? 'ok' : 'no'}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${yes ? 'M3 8.5l3.2 3.2L13 5' : 'M4 4l8 8M12 4l-8 8'}"/></svg>${yes ? 'ผ่าน 60%' : 'ยังไม่ผ่าน'}</span>`;
};
const groupsHtml = r => r.secs.filter(s => s.done).map(sec => {
  const n = filterPositions(sec, resFilter).length;
  return n ? `<details class="rgroup" data-sid="${sec.id}" ${r.all ? '' : 'open'}>
    <summary>${esc(SUBJECTS[sec.id - 1])} ${n} ข้อ</summary><div class="rlist"></div></details>` : '';
}).join('') || '<p class="empty">ไม่มีข้อในกลุ่มนี้</p>';

function showResult() {
  const r = store.r;
  if (!r) return navTo('#exam');
  const done = r.secs.filter(s => s.done), t = totals(r), single = !r.all;
  const passed = t.subjects > 0 && t.passed === t.subjects;
  const pct = t.n ? Math.round(t.ok * 100 / t.n) : 0;
  document.title = `ผลสอบ | ${SITE}`;
  const late = done.filter(s => s.out);
  const lateLine = late.length ? `<p class="xout">หมดเวลาแล้ว ระบบส่งข้อสอบให้${single ? '' : ` ในวิชา${late.map(s => esc(SHORT[s.id - 1])).join(' ')}`} ข้อที่ว่าง ${late.reduce((n, s) => n + blanks(s), 0)} ข้อนับว่าผิด</p>` : '';
  const scores = done.map(sec => ({sec, info: AREAS[sec.id], areas: areaScore(sec, AREAS[sec.id].map, AREAS[sec.id].names.length).filter(a => a.n)}));
  const axes = single
    ? scores[0].areas.map(a => ({name: scores[0].info.short[a.k], pct: a.n >= MIN_RESULT_AREA ? Math.round(a.ok * 100 / a.n) : null,
      act: 'scroll', v: `ra-${done[0].id}-${a.k}`, title: `${scores[0].info.names[a.k]} ได้ ${a.ok} จาก ${a.n} ข้อ`}))
    : done.map(s => ({name: SHORT[s.id - 1], pct: Math.round(s.ok * 100 / s.qs.length), act: 'scroll', v: `rs-${s.id}`,
      title: `${SUBJECTS[s.id - 1]} ได้ ${s.ok} จาก ${s.qs.length} ข้อ`}));
  const radar = axes.length >= 3 ? `<section class="rcard" aria-label="กราฟคะแนนครั้งนี้">
    ${radarHtml(axes, 'คะแนนครั้งนี้: ' + axes.map(a => `${a.title}`).join('; '))}<p class="rkey">เส้นประคือเกณฑ์ผ่าน 60%</p></section>` : '';
  const weak = weakAreas(scores.flatMap(x => x.areas.map(a => ({...a, sid: x.sec.id}))), MIN_RESULT_AREA);
  const areas = scores.map(({sec, info, areas}) => `<details class="rgroup" id="rs-${sec.id}" ${single ? 'open' : ''}>
    <summary><span>${esc(SUBJECTS[sec.id - 1])}</span><span class="sm">${sec.ok} จาก ${sec.qs.length} ข้อ</span>${badge(sec.ok, sec.qs.length)}</summary>
    <ul class="abars">${areas.map(a => `<li id="ra-${sec.id}-${a.k}">
      <div class="ah"><span>${esc(info.names[a.k])}</span><b>ได้ ${a.ok} จาก ${a.n} ข้อ</b></div>
      ${barHtml(Math.round(a.ok * 100 / a.n))}</li>`).join('')}</ul></details>`).join('');
  app.innerHTML = pageWrap(`<div class="rhead">
      <img class="face" src="img/${passed ? 'bunny-happy' : 'bunny'}.svg" alt="" width="110" height="110">
      <div><p class="rsub">${esc(single ? SUBJECTS[done[0].id - 1] : 'สอบครบ 8 วิชา')}</p>
      <h1>${single ? `ได้ ${t.ok} จาก ${t.n} ข้อ (${pct}%)` : `รวมได้ ${t.ok} จาก ${t.n} ข้อ (${pct}%)`}</h1>
      <p class="rpass">${single ? badge(t.ok, t.n) : `ผ่าน ${t.passed} จาก ${t.subjects} วิชา`}</p><p class="rtime">ใช้เวลา ${fmtDur(t.sec)}</p></div></div>
    ${lateLine}
    <p class="kind">${passed ? 'เก่งมาก ดูข้อที่พลาดแล้วฝึกต่อได้เลย' : 'ไม่เป็นไร ดูเฉลยข้อที่ผิด แล้วฝึกหมวดนั้นอีกครั้ง'}</p>
    <div class="rbtns"><a class="btn main" href="#exam">สอบอีกครั้ง</a><a class="btn" href="#stats">ดูสถิติ</a></div>
    <div class="rcols">${radar}
      <section class="rareas"><h2>${single ? 'คะแนนรายหมวด' : 'คะแนนรายวิชา'}</h2>${areas}</section></div>
    ${weakHtml(weak, false)}
    ${behaveHtml(sumBehaviour(done.map(s => s.b).filter(Boolean)), 'คิดจากการสอบครั้งนี้')}
    <h2 class="rh">ดูเฉลย</h2>
    <div class="pills" role="group" aria-label="เลือกข้อที่จะดู">${FILTERS.map(([k, label], i) =>
      `<button type="button" class="pill" data-act="rfilter" data-v="${i}" aria-pressed="${resFilter === k}">${label}</button>`).join('')}</div>
    <div class="rgroups" id="rgroups">${groupsHtml(r)}</div>`, 'result');
  document.querySelectorAll('.rgroup[open]').forEach(fillGroup);
  fillGuides(sid => {
    const sec = done.find(s => s.id === sid);
    return sec.qs.filter((_, p) => sec.c[p] !== 1);
  });
}

// ---------- คำแนะนำหลังสอบ ใช้ทั้งหน้าผลสอบและหน้าสถิติ ----------
// weak = [{sid, k, ok, n}] เรื่องที่ควรอ่านและหนังสือมาจากข้อสอบ จึงเติมทีหลังด้วย fillGuides
const courseHtml = id => `<p class="course"><b>หลักสูตร</b> <a href="https://www.tnmc.or.th/images/userfiles/files/${CODES[id]}.pdf" target="_blank" rel="noopener">วิชารหัส ${CODES[id]} ตามขอบเขตเนื้อหาสอบของสภาการพยาบาล</a></p>`;
const weakHtml = (weak, ro) => `<section class="weak"><h2>ควรอ่านเพิ่ม</h2>${weak.length ? `<ul>${weak.map(a => `<li class="c${a.sid}">
    <div class="wh"><h3>${esc(AREAS[a.sid].names[a.k])}</h3><b>${Math.round(a.ok * 100 / a.n)}%</b></div>
    <p class="sm">${esc(SUBJECTS[a.sid - 1])} ถูก ${a.ok} จาก ${a.n} ข้อ</p>
    <div class="guide" data-sid="${a.sid}" data-k="${a.k}"><p class="sm">กำลังหาเรื่องที่ควรอ่าน</p></div>
    ${courseHtml(a.sid)}
    ${ro ? '' : `<button type="button" class="btn" data-act="drillarea" data-sid="${a.sid}" data-v="${a.k}">ฝึกหมวดนี้</button>`}</li>`).join('')}</ul>`
  : '<p class="empty">ยังไม่มีหมวดที่ต่ำกว่า 60%</p>'}</section>`;
// wrongOf(วิชา) คืนเลขข้อที่ผิดของวิชานั้น เรียงข้อสำคัญก่อน
function fillGuides(wrongOf) {
  app.querySelectorAll('.guide').forEach(el => {
    const sid = Number(el.dataset.sid);
    const draw = () => {
      const {topics, books} = reading(cache.get(sid), AREAS[sid].map, Number(el.dataset.k), wrongOf(sid));
      el.innerHTML = `${topics.length ? `<h4>อ่านเรื่อง</h4><ul>${topics.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        <h4>หนังสือและแนวทาง</h4>${books.length ? `<ul class="books">${books.map(b => `<li>${esc(b)}</li>`).join('')}</ul>`
          : '<p class="sm">หมวดนี้ยังไม่มีเอกสารอ้างอิงในข้อสอบ</p>'}`;
    };
    if (cache.has(sid)) return draw();
    ensureItems(sid).then(() => { if (el.isConnected) draw(); },
      () => { if (el.isConnected) el.innerHTML = '<p class="sm">โหลดเรื่องที่ควรอ่านไม่สำเร็จ เปิดหน้านี้อีกครั้งเมื่อมีอินเทอร์เน็ต</p>'; });
  });
}
function behaveHtml(b, from) {
  const list = verdicts(b);
  if (!list) return `<section class="behave"><h2>จังหวะการทำข้อสอบ</h2><p class="empty">ต้องสอบจำลองอย่างน้อย 1 วิชาก่อน</p></section>`;
  const chg = changeOutcome(b);
  return `<section class="behave"><h2>จังหวะการทำข้อสอบ</h2>
    <p class="sm">${esc(from)} ใช้เวลาข้อละประมาณ ${b.med} วินาที</p>
    <ul>${list.map(v => `<li class="${v.k === 'good' || v.k === 'quick' ? 'fine' : ''}"><strong>${esc(v.title)}</strong><p>${esc(v.tip)}</p><p class="sm">${esc(v.fact)}</p></li>`).join('')}
      <li class="plain"><strong>การเปลี่ยนคำตอบ</strong>${chg.tip ? `<p>${esc(chg.tip)}</p>` : ''}<p class="sm">${esc(chg.text)}</p></li></ul>
    <details><summary>ดูเกณฑ์ที่ใช้</summary><ul class="rules">
      <li>เร่งเกินไป คือตอบเร็วกว่า ${FAST_SEC} วินาทีตั้งแต่ ${FAST_SHARE}% ของข้อทั้งหมด และข้อกลุ่มนั้นถูกไม่ถึง ${FAST_PASS}%</li>
      <li>ช้าเกินไป คือใช้เวลาเกิน ${SLOW_SEC} วินาทีตั้งแต่ ${SLOW_SHARE}% ของข้อทั้งหมด หรือหมดเวลาก่อนทำครบ</li>
      <li>ลังเลบ่อย คือเปลี่ยนคำตอบตั้งแต่ ${CHANGE_SHARE}% ของข้อทั้งหมด</li>
      <li>ต้องมีอย่างน้อย ${MIN_BEHAVE} ข้อ และนับเฉพาะเวลาที่ข้อนั้นอยู่บนจอ</li></ul>
      <p class="sm">เป็นเกณฑ์ที่เว็บนี้ตั้งเอง ใช้ดูแนวโน้มของตัวเอง</p></details></section>`;
}
function fillGroup(det) {
  const list = det.querySelector('.rlist'), sid = Number(det.dataset.sid);
  if (!list || list.dataset.done) return;
  const sec = store.r?.secs.find(s => s.id === sid && s.done);
  if (!sec) return;
  if (!cache.has(sid)) {
    list.innerHTML = '<p class="empty">กำลังโหลดเฉลย</p>';
    ensureItems(sid).then(() => { if (list.isConnected) fillGroup(det); },
      () => { list.innerHTML = '<p class="pmsg" role="alert">โหลดเฉลยไม่สำเร็จ ลองอีกครั้ง</p>'; });
    return;
  }
  list.dataset.done = '1';
  const {items, refs} = cache.get(sid);
  list.innerHTML = filterPositions(sec, resFilter).map(p => {
    const n = sec.qs[p], q = items[n], a = sec.a[p], right = sec.c[p] === 1, flag = !!sec.f[p];
    const ord = examOrder(store.r, n), L = o => LETTERS[ord.indexOf(o)]; // อักษรเดียวกับที่เห็นตอนสอบ
    const how = [sec.tm?.[p] ? `ใช้เวลา ${Math.max(1, Math.round(sec.tm[p]))} วินาที` : '', sec.ch?.[p] ? `เปลี่ยนคำตอบ ${sec.ch[p]} ครั้ง เลือก ${L(sec.fc[p])} ก่อน` : ''].filter(Boolean).join(' ');
    const tag = a === undefined ? 'ไม่ได้ตอบ' : right ? 'ตอบถูก' : 'ตอบผิด';
    return `<details class="ritem">
      <summary><b>ข้อ ${p + 1}</b><span class="stem1">${esc(q.s)}</span>
        <em class="rt ${right ? 'ok' : 'no'}">${tag}</em>${flag ? '<em class="rt flag">ปักธง</em>' : ''}</summary>
      <div class="rbody"><p class="stem">${esc(q.s)}</p>
        <p class="sm">รหัสข้อ ${n + 1} ${how}</p>
        <ol class="ropts">${ord.map((i, d) => `<li class="${i === q.a ? 'ok' : i === a ? 'no' : ''}">
          <span class="bub"><i>${LETTERS[d]}</i></span><span class="txt">${esc(q.o[i])}
          ${i === q.a ? '<small>คำตอบที่ถูก</small>' : ''}${i === a ? `<small>${i === q.a ? 'คุณตอบข้อนี้ ถูกแล้ว' : 'คุณตอบข้อนี้'}</small>` : ''}</span></li>`).join('')}</ol>
        ${whyHtml(q, refs, null, ord)}</div></details>`;
  }).join('') || '<p class="empty">ไม่มีข้อในกลุ่มนี้</p>';
}

// ---------- สถิติหน้าต่าง ๆ ----------
const pctText = p => p === null ? 'ยังไม่มีข้อมูล' : `${p}%`;
const barHtml = p => `<span class="bar" aria-hidden="true"><i style="--f:${p ?? 0}%"></i></span>`;
const modeHtml = () => `<div class="pills smode" role="group" aria-label="ข้อมูลที่ใช้">${['ทุกโหมด', 'เฉพาะสอบจำลอง'].map((label, i) =>
  `<button type="button" class="pill" data-act="smode" data-v="${i}" aria-pressed="${(statMode === 'exam') === !!i}">${label}</button>`).join('')}</div>`;
const noExamHtml = (ro, id) => `<div class="mcard notenough"><img class="face" src="img/bunny.svg" alt="">
  <p>${ro ? 'ยังไม่มีผลสอบจำลอง' : `ยังไม่ได้สอบจำลอง${id ? 'วิชานี้' : ''} สอบเสร็จแล้วผลจะขึ้นที่นี่`}</p>${ro ? '' : '<a class="btn main" href="#exam">ไปสนามสอบ</a>'}</div>`;
const PASS_KEY = '<p class="rkey">เส้นประคือเกณฑ์ผ่าน 60%</p>';
const notEnoughHtml = ro => `<div class="mcard notenough"><img class="face" src="img/bunny.svg" alt="">
  <p>ยังมีข้อมูลไม่พอ ทำข้อสอบอย่างน้อยวิชาละ 10 ข้อ แล้วกราฟจะขึ้น</p>${ro ? '' : '<a class="btn main" href="#">ฝึกทำ</a>'}</div>`;

const overviewHead = (ro, title) => `<h1>${esc(title)}</h1>${!ro && statsErr
  ? '<p class="pmsg" role="status">สถิติบันทึกไว้ในเครื่องนี้ก่อน ยังส่งขึ้นบัญชีไม่ได้</p>' : ''}${modeHtml()}`;
const behaveCard = S => { const {b, times} = recentBehaviour(S); return behaveHtml(b, `รวมสอบจำลอง ${times} ครั้งล่าสุด`); };
// ภาพรวมเฉพาะสอบจำลอง
function examOverviewHtml(S, base, ro, title) {
  const subs = SUBJECTS.map((name, j) => ({id: j + 1, name, ...examSummary(S, j + 1, AREAS[j + 1].names.length)}));
  const head = overviewHead(ro, title);
  if (!subs.some(x => x.n)) return pageWrap(head + noExamHtml(ro), 'stats');
  const axes = subs.map(x => ({name: SHORT[x.id - 1], pct: x.pct, href: `${base}/${x.id}`,
    title: x.n ? `${x.name} ถูก ${x.ok} จาก ${x.n} ข้อ (${x.pct}%)` : `${x.name} ยังไม่ได้สอบ`}));
  const weak = weakAreas(subs.flatMap(x => x.areas.map(a => ({...a, sid: x.id}))), MIN_EXAM_AREA);
  return pageWrap(`${head}
    <section class="rcard" aria-label="กราฟคะแนนสอบจำลองแต่ละวิชา">${radarHtml(axes, 'คะแนนสอบจำลอง: ' + axes.map(a => a.title).join('; '))}${PASS_KEY}</section>
    ${behaveCard(S)}
    ${weakHtml(weak, ro)}
    <section><h2>ทั้ง 8 วิชา</h2><ul class="srows">${subs.map(x => `<li><a href="${base}/${x.id}">
      <span class="tile c${x.id}"><svg aria-hidden="true"><use href="img/icons.svg#s${x.id}"/></svg></span>
      <span class="sbody"><strong>${esc(x.name)}</strong>${barHtml(x.pct)}
        <small>${x.last ? `ครั้งล่าสุดได้ ${x.last.ok} จาก ${x.last.n} ข้อ` : 'ยังไม่ได้สอบ'}</small>${x.last ? badge(x.last.ok, x.last.n) : ''}</span>
      <b>${x.n ? `${x.pct}%` : ''}</b></a></li>`).join('')}</ul></section>
    <p class="foot">รวมผลสอบจำลองไม่เกิน ${LAST_EXAMS} ครั้งล่าสุดของแต่ละวิชา ป้ายผ่านหรือยังไม่ผ่านดูจากครั้งล่าสุด</p>`, 'stats');
}
// หน้าภาพรวม S คือสถิติที่จะแสดง base คือที่อยู่ของหน้าวิชา ro คืออ่านอย่างเดียว
function overviewHtml(S, base, ro, title) {
  if (statMode === 'exam') return examOverviewHtml(S, base, ro, title);
  const subs = SUBJECTS.map((name, j) => ({id: j + 1, name, ...summary(S, j + 1)}));
  const total = subs.reduce((s, x) => s + x.answered, 0);
  const enough = subs.some(x => x.answered >= MIN_SUBJECT);
  const head = overviewHead(ro, title);
  if (!total) return pageWrap(head + (ro ? '<p class="empty">ยังไม่มีสถิติ</p>' : notEnoughHtml(ro)), 'stats');
  if (!enough) return pageWrap(head + notEnoughHtml(ro), 'stats');
  const axes = subs.map(x => {
    const ok = x.answered >= MIN_SUBJECT;
    return {name: SHORT[x.id - 1], pct: ok ? x.pct : null, href: `${base}/${x.id}`,
      title: ok ? `${x.name} ถูก ${x.right} จาก ${x.answered} ข้อ (${x.pct}%)` : `${x.name} ตอบไม่ถึง ${MIN_SUBJECT} ข้อ`};
  });
  const sumText = 'คะแนนแต่ละวิชา: ' + subs.map(x => `${x.name} ${pctText(x.answered >= MIN_SUBJECT ? x.pct : null)}`).join('; ');
  const strong = subs.filter(x => x.answered >= MIN_SUBJECT && x.pct >= PASS_PCT).sort((a, b) => b.pct - a.pct).slice(0, 3);
  const areas = subs.flatMap(x => {
    const info = AREAS[x.id];
    return areaSummary(S, x.id, info.map, info.names.length).filter(a => a.answered >= MIN_AREA)
      .map(a => ({...a, sid: x.id, subj: x.name, name: info.names[a.k]}));
  });
  const weak = areas.filter(a => a.pct < PASS_PCT).sort((a, b) => (a.pct - b.pct) || (b.answered - a.answered)).slice(0, 3);
  return pageWrap(`${head}
    <section class="rcard" aria-label="กราฟคะแนนแต่ละวิชา">${radarHtml(axes, sumText)}
      <p class="rkey">เส้นประคือเกณฑ์ผ่าน 60%</p></section>
    <div class="two">
      <section><h2>เก่งแล้ว</h2>${strong.length
        ? `<ul class="rows">${strong.map(x => `<li><a href="${base}/${x.id}"><span>${esc(x.name)}</span><b>${x.pct}%</b></a></li>`).join('')}</ul>`
        : '<p class="empty">ยังไม่มีวิชาที่ถึงเกณฑ์ ทำต่อไปเรื่อย ๆ</p>'}</section>
      <section><h2>ควรทบทวนก่อน</h2>${weak.length
        ? `<ul class="rows">${weak.map(a => `<li><div class="wtext"><b>${esc(a.name)}</b>
            <small>${esc(a.subj)} ถูก ${a.right} จาก ${a.answered} ข้อ</small></div>
            ${ro ? '' : `<button type="button" class="btn" data-act="drillarea" data-sid="${a.sid}" data-v="${a.k}">ฝึกหมวดนี้</button>`}</li>`).join('')}</ul>`
        : '<p class="empty">ยังไม่มีหมวดที่ต้องทบทวนมาก</p>'}
        <p class="advice">${weak.length ? 'เริ่มจากหมวดด้านบน ฝึกข้อที่ยังผิดให้ได้ก่อน แล้วค่อยไปหมวดถัดไป' : 'คะแนนอยู่ในเกณฑ์ดี ลองทำข้อใหม่ ๆ เพื่อให้ข้อมูลครบขึ้น'}</p></section>
    </div>
    ${behaveCard(S)}
    <section><h2>ทั้ง 8 วิชา</h2><ul class="srows">${subs.map(x => `<li><a href="${base}/${x.id}">
      <span class="tile c${x.id}"><svg aria-hidden="true"><use href="img/icons.svg#s${x.id}"/></svg></span>
      <span class="sbody"><strong>${esc(x.name)}</strong>${barHtml(x.answered >= MIN_SUBJECT ? x.pct : null)}
        <small>ตอบแล้ว ${x.answered} ข้อ ยังผิดอยู่ ${x.missed} ข้อ${S.r?.['s' + x.id]?.length ? ` ทำมาแล้ว ${S.r['s' + x.id].length} รอบ` : ''}</small></span>
      <b>${x.answered ? `${x.pct}%` : ''}</b></a></li>`).join('')}</ul></section>
    <p class="foot">คิดจากคำตอบล่าสุดของแต่ละข้อ ที่เคยทำทั้งโหมดฝึกและสอบจำลอง</p>`, 'stats');
}

function wrongReason(q, c) {
  const hit = q.w.find(w => w.startsWith(LETTERS[c]));
  const m = hit && hit.match(/^[กขคง]\s*(?:ผิด)?\s*(?:เพราะ)?\s*([\s\S]*)$/);
  return m ? m[1] : '';
}
const subjHead = (id, base, title) => `<p class="crumb"><a href="${base}">สถิติทั้งหมด</a></p>
    <h1 class="subj c${id}"><span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${id}"/></svg></span><span>${esc(SUBJECTS[id - 1])}${title ? `<small>${esc(title)}</small>` : ''}</span></h1>
    ${modeHtml()}`;
const hbars = rows => `<ul class="hbars">${rows.map(x => `<li><div class="ah"><span>${x.label}</span><b>${x.text}</b>${x.mark || ''}</div>${barHtml(x.pct)}</li>`).join('')}</ul>`;
// หน้าวิชาเฉพาะสอบจำลอง
function examSubjectHtml(S, id, base, ro, title) {
  const info = AREAS[id], e = examSummary(S, id, info.names.length), head = subjHead(id, base, title);
  if (!e.n) return pageWrap(head + noExamHtml(ro, id), 'stats');
  const ok = a => a.n >= MIN_EXAM_AREA;
  const axes = e.areas.map(a => ({name: info.short[a.k], pct: ok(a) ? a.pct : null, act: 'scroll', v: `area-${a.k}`,
    title: `${info.names[a.k]} ถูก ${a.ok} จาก ${a.n} ข้อ`}));
  return pageWrap(`${head}
    <p class="lead">สอบจำลอง ${e.list.length} ครั้งล่าสุด ถูก ${e.ok} จาก ${e.n} ข้อ (${e.pct}%) ครั้งล่าสุด ${badge(e.last.ok, e.last.n)}</p>
    <section class="rcard">${radarHtml(axes, 'คะแนนสอบจำลองแต่ละหมวด: ' + axes.map(a => a.title).join('; '))}${PASS_KEY}</section>
    ${weakHtml(weakAreas(e.areas.map(a => ({...a, sid: id})), MIN_EXAM_AREA), ro)}
    <section><h2>แต่ละครั้ง</h2>${hbars([...e.list].reverse().map(x => ({label: esc(shortDate(x.t)), text: `ได้ ${x.ok} จาก ${x.n} ข้อ`, pct: Math.round(x.ok * 100 / x.n), mark: badge(x.ok, x.n)})))}</section>
    <section><h2>หมวดในวิชานี้</h2><ul class="abars">${e.areas.map(a => `<li id="area-${a.k}">
      <div class="ah"><span>${esc(info.names[a.k])}</span><b>${ok(a) ? `${a.pct}%` : 'ยังไม่พอ'}</b></div>
      ${barHtml(ok(a) ? a.pct : null)}<small>ถูก ${a.ok} จาก ${a.n} ข้อที่ออกสอบ</small></li>`).join('')}</ul></section>
    <p class="foot">รวมผลสอบจำลองไม่เกิน ${LAST_EXAMS} ครั้งล่าสุด หมวดที่ออกสอบไม่ถึง ${MIN_EXAM_AREA} ข้อยังไม่คิดคะแนน</p>`, 'stats');
}
function roundsHtml(S, id, ro) {
  const {rows, text} = rounds(S.r?.['s' + id], ro ? S.p?.['s' + id] : store.s[id]);
  if (!rows.length) return '';
  return `<section><h2>แต่ละรอบ</h2>${text ? `<p class="kind">${text}</p>` : ''}${hbars(rows.slice(-10).map(x => (
    {label: `รอบที่ ${x.no}${x.now ? ' <em class="rt flag">กำลังทำ</em>' : ''}`, text: `ทำ ${x.done} ข้อ ถูก ${x.pct}%`, pct: x.pct})))}</section>`;
}
// หน้าวิชา S คือสถิติ items และ refs ของวิชานั้นถูกโหลดแล้ว
function subjectHtml(S, id, base, ro, title) {
  if (statMode === 'exam') return examSubjectHtml(S, id, base, ro, title);
  const info = AREAS[id], items = cache.get(id).items, refs = cache.get(id).refs;
  const s = summary(S, id), areas = areaSummary(S, id, info.map, info.names.length);
  const axes = areas.map(a => {
    const ok = a.answered >= MIN_AREA;
    return {name: info.short[a.k], pct: ok ? a.pct : null, act: 'scroll', v: `area-${a.k}`,
      title: ok ? `${info.names[a.k]} ถูก ${a.right} จาก ${a.answered} ข้อ` : `${info.names[a.k]} ตอบไม่ถึง ${MIN_AREA} ข้อ`};
  });
  const sumText = 'คะแนนแต่ละหมวด: ' + areas.map(a => `${info.names[a.k]} ${pctText(a.answered >= MIN_AREA ? a.pct : null)}`).join('; ');
  const wrong = wrongItems(S, id), drillN = wrongDrill(S, id).length, shown = wrong.slice(0, statsMore);
  return pageWrap(`${subjHead(id, base, title)}
    <p class="lead">ถูก ${s.right} จาก ${s.answered} ข้อที่ทำ</p>
    <section class="rcard">${radarHtml(axes, sumText)}${PASS_KEY}</section>
    ${roundsHtml(S, id, ro)}
    ${weakHtml(weakAreas(areas.map(a => ({sid: id, k: a.k, ok: a.right, n: a.answered})), MIN_AREA), ro)}
    <section><h2>หมวดในวิชานี้</h2><ul class="abars">${areas.map(a => `<li id="area-${a.k}">
      <div class="ah"><span>${esc(info.names[a.k])}</span><b>${a.answered >= MIN_AREA ? `${a.pct}%` : 'ยังไม่พอ'}</b></div>
      ${barHtml(a.answered >= MIN_AREA ? a.pct : null)}
      <small>ถูก ${a.right} จาก ${a.answered} ข้อที่ทำ หมวดนี้มี ${a.size} ข้อ</small>
      ${ro ? '' : `<button type="button" class="btn" data-act="drillarea" data-sid="${id}" data-v="${a.k}">ฝึกหมวดนี้</button>`}</li>`).join('')}</ul></section>
    <section><h2>ข้อที่ผิดบ่อย</h2>
      ${!ro && drillN ? `<button type="button" class="btn main wide" data-act="drillwrong" data-v="${id}">ฝึกข้อที่ผิด ${drillN} ข้อ</button>` : ''}
      ${wrong.length ? `<ul class="wlist">${shown.map(w => {
        const q = items[w.n];
        return `<li><details class="wrow"><summary><b>ข้อ ${w.n + 1}</b><span>${esc(q.t || 'ไม่ระบุหัวข้อ')}</span>
          <small>ผิด ${w.wrongs} จาก ${w.tries} ครั้ง${w.ok ? ' ล่าสุดทำถูกแล้ว' : ''}</small></summary>
          <div class="wbody"><p class="stem">${esc(q.s)}</p>
            ${w.lastWrong >= 0 ? `<p>ครั้งล่าสุดคุณตอบ ${LETTERS[w.lastWrong]}. ${esc(q.o[w.lastWrong])}</p>
              <p>ผิดเพราะ ${esc(wrongReason(q, w.lastWrong))}</p>` : '<p>ครั้งล่าสุดที่ผิดยังไม่ได้ตอบ</p>'}
            <p>ที่ถูกคือ ${LETTERS[q.a]}. ${esc(q.o[q.a])} เพราะ ${esc(q.r)}</p>
            <details class="full"><summary>เฉลยเต็ม</summary>${whyHtml(q, refs, null)}</details></div></details></li>`;
      }).join('')}</ul>
      ${wrong.length > statsMore ? '<button type="button" class="btn" data-act="more">ดูเพิ่ม</button>' : ''}`
        : '<p class="empty">ยังไม่มีข้อที่ผิด</p>'}</section>`, 'stats');
}

function showStats() {
  document.title = `สถิติ | ${SITE}`;
  if (!statsReady) return app.innerHTML = loadingHtml('กำลังโหลดสถิติ');
  app.innerHTML = overviewHtml(st, '#stats', false, 'สถิติของคุณ');
  fillGuides(id => wrongNs(st, id));
}
function showStatsSub(id) {
  if (!statsReady) return app.innerHTML = loadingHtml('กำลังโหลดสถิติ');
  withItems(id, () => {
    document.title = `${SUBJECTS[id - 1]} | ${SITE}`;
    app.innerHTML = subjectHtml(st, id, '#stats', false);
    fillGuides(sid => wrongNs(st, sid));
  });
}

// ---------- ฝึก (ไม่กระทบความคืบหน้าของโหมดฝึก) ----------
function startDrill(kind, id, area) {
  const list = kind === 'wrong' ? wrongDrill(st, id) : areaDrill(st, id, AREAS[id].map, area);
  if (!list.length) return;
  drill = {kind, id, area, list, seed: newSeed(), pos: 0, ans: {}, end: false, why: false};
  navTo('#drill');
}
const drillTitle = d => d.kind === 'wrong' ? 'ฝึกข้อที่ผิด' : AREAS[d.id].names[d.area];
function showDrill() {
  if (!drill) return navTo('#stats');
  withItems(drill.id, renderDrill);
}
function renderDrill() {
  const d = drill;
  if (!d) return navTo('#stats');
  const {items, refs} = cache.get(d.id), total = d.list.length, title = drillTitle(d);
  document.title = `${title} | ${SITE}`;
  if (d.end) {
    const right = d.list.filter((n, p) => d.ans[p] !== undefined && d.ans[p] === items[n].a).length;
    app.innerHTML = pageWrap(`<div class="msg"><div class="mcard"><img class="face" src="img/bunny-happy.svg" alt="">
      <p><strong>ถูก ${right} จาก ${total} ข้อ</strong></p>
      <p>${esc(SUBJECTS[d.id - 1])} ${esc(title)}</p>
      <a class="btn main" href="#stats">ดูสถิติ</a>
      <button type="button" class="btn" data-act="dagain">ฝึกอีกชุด</button></div></div>`, 'drill');
    return;
  }
  const p = d.pos, n = d.list[p], q = items[n], ans = d.ans[p], done = ans !== undefined;
  const oo = optOrder(d.seed, n); // การฝึกสลับตัวเลือกเสมอ
  app.innerHTML = `<div class="room"><div class="work c${d.id}">
    <div class="where"><span class="tag"><span class="tile"><svg aria-hidden="true"><use href="img/icons.svg#s${d.id}"/></svg></span><span>${esc(SUBJECTS[d.id - 1])}</span></span><span>${esc(title)}</span></div>
    <div class="bar" aria-hidden="true"><i style="--f:${Math.round(p * 100 / total)}%"></i></div>
    <div class="ask"><p class="qn"><span class="num">ข้อ ${p + 1}</span><span class="setno">จาก ${total} ข้อ ข้อที่ ${n + 1} ในวิชา</span></p>
      <h1 id="stem" tabindex="-1">${esc(q.s)}</h1></div>
    <div class="opts">${oo.map((i, slot) => {
      const ok = done && i === q.a, no = done && i === ans && !ok;
      return `<button type="button" class="opt ${ok ? 'on ok' : no ? 'on no' : ''}" data-act="dans" data-v="${i}" ${done ? 'disabled' : ''}>
        <span class="bub"><i>${LETTERS[slot]}</i></span><span class="txt">${esc(q.o[i])}</span></button>`;
    }).join('')}</div>
    ${done ? feedbackHtml(q, ans, false, oo) + triedHtml(d.id, n) : ''}
    ${done ? `<div class="after"><button type="button" class="btn ${d.why ? '' : 'main'}" data-act="dwhy" aria-expanded="${d.why}">${d.why ? 'ซ่อนเฉลย' : 'ดูเฉลย'}</button></div>` : ''}
    ${notesCard(d.id, currentItem(), false)}
    ${done && d.why ? whyHtml(q, refs, null, oo) : ''}
    <nav class="nav" aria-label="เปลี่ยนข้อ">
      <button type="button" class="btn" data-act="dgo" data-v="${p - 1}" ${p ? '' : 'disabled'}>ก่อนหน้า</button>
      <a class="btn" href="#stats">กลับไปสถิติ</a>
      <button type="button" class="btn main" data-act="dgo" data-v="${p + 1}">${p < total - 1 ? 'ถัดไป' : 'ดูผล'}</button>
    </nav></div><aside class="side" aria-label="โน้ต">${notesCard(d.id, currentItem(), true)}</aside></div>`;
  if (!done) return;
  refocus('[data-act=dwhy]');
}
function drillAnswer(i) {
  const d = drill;
  if (!d || d.end || !(i >= 0 && i <= 3) || d.ans[d.pos] !== undefined) return;
  const n = d.list[d.pos], q = cache.get(d.id).items[n];
  d.ans[d.pos] = i;
  recordAnswer(d.id, n, i, i === q.a);
  renderDrill();
}
function drillGo(v) {
  const d = drill;
  if (!d || v < 0 || v > d.list.length) return;
  notesFlush();
  d.why = false;
  if (v === d.list.length) d.end = true; else d.pos = v;
  renderDrill();
  $('stem')?.focus({preventScroll: true});
}
function drillAgain() {
  const d = drill;
  if (!d) return navTo('#stats');
  const list = d.kind === 'wrong' ? wrongDrill(st, d.id) : areaDrill(st, d.id, AREAS[d.id].map, d.area);
  if (!list.length) return navTo('#stats');
  drill = {...d, list, seed: newSeed(), pos: 0, ans: {}, end: false, why: false};
  renderDrill();
}

// ---------- นักศึกษา (ดูสถิติของนักศึกษาที่อนุมัติ อ่านอย่างเดียว) ----------
async function loadStudent(email) {
  const g = gen;
  studentBusy = true;
  let r = null, err = false;
  try { r = await loadStats(email); } catch { err = true; }
  studentBusy = false;
  if (g !== gen || email !== studentEmail) return;
  studentSt = r ? clean(r) : emptyStats();
  studentErr = err;
  if (err) studentSt = undefined;
  route();
}
function showStudent(id) {
  if (level !== 'owner') return navTo('');
  if (!studentEmail) return navTo('#people');
  if (studentSt === undefined) {
    if (studentErr) { app.innerHTML = `<div class="msg" role="alert"><div class="mcard">${OOPS}<p>โหลดสถิติไม่สำเร็จ ลองอีกครั้ง</p>
      <button type="button" class="btn main" data-act="viewstats" data-e="${esc(studentEmail)}">ลองอีกครั้ง</button></div></div>`; return; }
    app.innerHTML = loadingHtml('กำลังโหลดสถิติ');
    if (!studentBusy) loadStudent(studentEmail);
    return;
  }
  const head = `<p class="crumb"><a href="#people">นักศึกษา</a></p>`;
  if (!id) {
    document.title = `สถิติของนักศึกษา | ${SITE}`;
    app.innerHTML = head + overviewHtml(studentSt, '#student', true, studentEmail);
    fillGuides(sid => wrongNs(studentSt, sid));
    return;
  }
  withItems(id, () => {
    app.innerHTML = head + subjectHtml(studentSt, id, '#student', true, studentEmail);
    fillGuides(sid => wrongNs(studentSt, sid));
  });
}

// ---------- โน้ตของฉัน ----------
function showNotes() {
  document.title = `โน้ตของฉัน | ${SITE}`;
  notesPage(app);
  scrollTo(0, 0);
}

// ---------- เส้นทาง ----------
const TABS = [['#', 'ฝึกทำ', 't1', 'home'], ['#exam', 'สอบจำลอง', 't2', 'exam'], ['#stats', 'สถิติ', 't3', 'stats'], ['#notes', 'โน้ต', 't4', 'notes']];
// แถบเมนูแสดงเฉพาะหน้าระดับบนสุด ซ่อนระหว่างทำข้อ ระหว่างสอบ และหน้าผลสอบ
function renderTabs(h) {
  const el = $('tabs');
  const hidden = !inApp() || /^#(s[1-8]|drill|result|student)/.test(h) || (h === '#exam' && !!store.x);
  const active = h === '#exam' ? 'exam' : /^#stats/.test(h) ? 'stats' : h === '#notes' ? 'notes' : h === '#people' ? '' : 'home';
  el.hidden = hidden;
  document.body.classList.toggle('tabbed', !hidden);
  el.innerHTML = hidden ? '' : TABS.map(([href, label, icon, key]) =>
    `<a href="${href}" class="tab"${key === active ? ' aria-current="page"' : ''}><svg aria-hidden="true"><use href="img/icons.svg#${icon}"/></svg><span>${label}</span></a>`).join('');
}

function route() {
  markTime();
  if (dlg.open) dlg.close();
  notesFlush(); // เปลี่ยนหน้า ส่งโน้ตที่ค้างไว้ก่อน
  const h = location.hash;
  if (!runningNow()) hideWarn();
  renderHeader();
  subject = null; data = null;
  if (!inApp()) { stopTick(); renderTabs(h); return renderGate(); }
  if (store.x && timeUp(store.x, Date.now())) settle(); // หมดเวลาแล้ว ส่งให้เองแล้วจึงวาดหน้าใหม่
  renderTabs(h);
  syncTick();
  let m;
  if ((m = h.match(/^#s([1-8])$/))) return openSubject(Number(m[1]));
  if (h === '#people' && level === 'owner') return showPeople();
  if (h === '#exam') return examPage();
  if (h === '#result') return showResult();
  if (h === '#drill') return showDrill();
  if (h === '#stats') return showStats();
  if (h === '#notes') return showNotes();
  if ((m = h.match(/^#stats\/([1-8])$/))) return showStatsSub(Number(m[1]));
  if (h === '#student') return showStudent(0);
  if ((m = h.match(/^#student\/([1-8])$/))) return showStudent(Number(m[1]));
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
    const p = progress(subject), n = orderOf(p.sh)[p.i];
    delete p.a[n]; delete p.k[n];
    p.z[n] = (p.z[n] || 0) + 1; // เมื่อสลับอยู่ ตัวเลือกของข้อนี้จะเรียงใหม่
    touch(subject); scheduleUpload(); save(); showWhy = false; render(); $('stem').focus({preventScroll: true});
  },
  mix: () => mix(),
  unmix: () => unmix(),
  pick() { confirming = ''; setNo = Math.floor(progress(subject).i / SET); dlg.showModal(); drawPicker(); dlg.scrollTop = 0; },
  close: () => dlg.close(),
  leave: () => navTo('#'),
  set(v) { setNo = v; drawPicker(); refocus(`[data-act=set][data-v="${v}"]`); },
  wipeask(_, btn) { confirming = btn.dataset.w; drawPicker(); refocus(`[data-w=${confirming}] [data-act=keep]`); },
  keep() { const w = confirming; confirming = ''; drawPicker(); refocus(`[data-w=${w}] [data-act=wipeask]`); },
  wipe: v => newRound(v === 1),

  signin: (_, btn) => signInNow(btn),
  signout: () => signOutNow(),
  ask: (_, btn) => askNow(btn),
  recheck: () => checkAccess(),

  approve: (_, btn) => mutate(btn, () => approve([btn.dataset.e]), null, 'อนุมัติไม่สำเร็จ ลองอีกครั้ง'),
  decline: (_, btn) => mutate(btn, () => decline(btn.dataset.e), null, 'ไม่อนุมัติไม่สำเร็จ ลองอีกครั้ง'),
  revoke(_, btn) { revokeEmail = btn.dataset.e; renderPeople(); refocus('[data-act=revoke-yes]'); },
  'revoke-yes': (_, btn) => mutate(btn, () => revoke(btn.dataset.e), null, 'ยกเลิกสิทธิ์ไม่สำเร็จ ลองอีกครั้ง'),
  'revoke-no'() { revokeEmail = ''; renderPeople(); refocus('[data-act=revoke]'); },

  // สนามสอบจำลอง
  xstart: () => startExam(),
  xans: v => xAnswer(v),
  xflag: () => xFlag(),
  xgo: v => xGo(v),
  xover: () => xOpenOver(),
  xask() { xConfirm = 'submit'; redrawOver(); },
  xblank: () => xGo(firstBlank(store.x.secs[store.x.k])),
  xsubmit: () => submitCurrent(Date.now()),
  xquitask() { xConfirm = 'quit'; redrawOver(); },
  xquit: () => quitExam(),
  xback() { xConfirm = ''; redrawOver(); },
  xnext: () => beginSection(),
  xquitearly: () => finishSession(),
  rfilter(v) {
    resFilter = FILTERS[v][0];
    $('rgroups').innerHTML = groupsHtml(store.r);
    document.querySelectorAll('.rgroup[open]').forEach(fillGroup);
    app.querySelectorAll('[data-act=rfilter]').forEach((b, i) => b.setAttribute('aria-pressed', i === v));
  },

  // สถิติและการฝึก
  smode(v) { statMode = v ? 'exam' : 'all'; route(); refocus(`[data-act=smode][data-v="${v}"]`); },
  more() { statsMore += 10; route(); },
  scroll(_, btn) {
    const el = $(btn.dataset.v);
    if (el?.matches('details')) el.open = true;
    el?.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
  },
  drillwrong: v => startDrill('wrong', v),
  drillarea: (v, btn) => startDrill('area', Number(btn.dataset.sid), v),
  dans: v => drillAnswer(v),
  dgo: v => drillGo(v),
  dwhy() { drill.why = !drill.why; renderDrill(); },
  dagain: () => drillAgain(),
  viewstats(_, btn) {
    studentEmail = btn.dataset.e; studentSt = undefined; studentErr = false;
    navTo('#student');
  },
};
// ออกจากห้องสอบกลางคัน ถามก่อน เพราะเวลายังเดินต่อ
function askLeave() {
  const x = store.x;
  dlg.innerHTML = `<div class="leave"><img class="face" src="img/bunny-oops.svg" alt="">
    <h2>ออกจากห้องสอบไหม</h2>
    <p>${x.end ? 'คำตอบที่ทำไว้ยังอยู่ แต่นาฬิกาจะเดินต่อจนหมดเวลา' : 'ผลวิชาที่ส่งแล้วยังอยู่ กลับมาสอบวิชาต่อไปได้จากหน้าแรก'}</p>
    <button type="button" class="btn main" data-act="close">สอบต่อ</button>
    <button type="button" class="btn" data-act="leave">ไปหน้าแรก</button></div>`;
  dlg.showModal();
}
document.addEventListener('click', e => {
  if (e.target === dlg) return dlg.close();
  if (runningNow() && e.target.closest('#home')) { e.preventDefault(); return askLeave(); }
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
  else if (e.target.name === 'xsub' || e.target.name === 'xsrc') setupPick(e.target);
});
document.addEventListener('keydown', e => {
  if (dlg.open || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, textarea')) return;
  const h = location.hash;
  if (store.x && h === '#exam') {
    if (!store.x.end) return;
    if (/^[1-4]$/.test(e.key)) xAnswer(Number(e.key) - 1);
    else if (e.key === 'ArrowRight') xGo(store.x.i + 1);
    else if (e.key === 'ArrowLeft') xGo(store.x.i - 1);
    return;
  }
  if (drill && h === '#drill') {
    if (/^[1-4]$/.test(e.key)) drillAnswer(optOrder(drill.seed, drill.list[drill.pos])[Number(e.key) - 1]);
    else if (e.key === 'ArrowRight') drillGo(drill.pos + 1);
    else if (e.key === 'ArrowLeft') drillGo(drill.pos - 1);
    return;
  }
  if (!subject) return;
  if (e.key === 'ArrowRight') go(progress(subject).i + 1);
  else if (e.key === 'ArrowLeft') go(progress(subject).i - 1);
  else if (/^[1-4]$/.test(e.key)) { // เลข 1 ถึง 4 คือตัวเลือกตามที่เห็นจากบนลงล่าง
    const p = progress(subject);
    answer(optsOf(p, orderOf(p.sh)[p.i])[Number(e.key) - 1]);
  }
});
// ช่วงสอบ: กลับมาหน้าจอ ส่งสถิติที่ค้างอยู่ทันที และไม่วาดซ้ำเมื่อเปลี่ยนหน้าที่ซ่อน
// กลับมาหลังหายไปเกิน 1 นาที อ่านจากบัญชีใหม่ เพราะอาจทำต่อในเครื่องอื่นระหว่างนั้น
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  markTime();
  if (store.x && document.hidden) save();
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    if (statsDirty) uploadNow();
  } else if (hiddenAt && Date.now() - hiddenAt > 60000 && statsOwner && statsReady) {
    remoteOk = false; // ถ้าอ่านไม่ได้ การส่งครั้งถัดไปจะอ่านก่อนเขียน
    syncStats(statsOwner, gen);
  }
});
addEventListener('pagehide', () => { if (store.x) { markTime(); save(); } });
// รายการผลสอบ: เปิดกลุ่มไหนก็โหลดเฉลยของวิชานั้นตอนนั้น
document.addEventListener('toggle', e => {
  if (e.target.classList?.contains('rgroup') && e.target.open) fillGroup(e.target);
}, true);

notesInit({
  key: KEY, subjects: SUBJECTS, topicOf: (sid, n) => cache.get(sid)?.items[n]?.t ?? '', openItem,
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
