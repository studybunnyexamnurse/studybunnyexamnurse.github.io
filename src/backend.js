// ต้นฉบับของ js/firebase.js ใช้ esbuild รวมเป็นไฟล์เดียว (ดู README)
import {initializeApp} from 'firebase/app';
import {
  connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithCredential,
  signInWithPopup, signOut as fbSignOut,
} from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, increment, runTransaction,
  serverTimestamp, setDoc, writeBatch,
} from 'firebase/firestore/lite';
import {firebaseConfig} from './config.js';

const SUBJECTS = 8, TOTAL = 500, PER_DOC = 100, PARTS = TOTAL / PER_DOC, MAX_BATCH = 200;
const MAX_DOC_BYTES = 900000; // เพดานของ Firestore คือ 1 MiB ต่อเอกสาร

const emulator = location.hostname === 'localhost' && new URLSearchParams(location.search).get('emu') === '1';
const cfg = emulator ? {apiKey: 'demo', projectId: 'demo-exam'} : firebaseConfig;
export const configured = emulator || !!cfg.projectId;

const app = configured ? initializeApp(cfg) : null;
const auth = app ? getAuth(app) : null;
const db = app ? getFirestore(app) : null;

if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  // ใช้ตอนทดสอบอัตโนมัติเท่านั้น จะเข้าสู่ระบบด้วยบัญชีปลอมใน emulator
  window.__testSignIn = (email, name, verified = true) => signInWithCredential(auth,
    GoogleAuthProvider.credential(JSON.stringify({sub: email, email, email_verified: verified, name})));
}

const norm = email => String(email ?? '').trim().toLowerCase();
const clean = name => Array.from(String(name ?? '').trim()).slice(0, 100).join(''); // กฎตั้งไว้ไม่เกิน 100 ตัวอักษร
const missing = () => Object.assign(new Error('ยังไม่มีข้อสอบวิชานี้'), {code: 'missing'});
const invalid = message => { throw Object.assign(new Error(message), {code: 'invalid'}); };
const examRef = (id, k) => doc(db, 'exams', `s${id}_${k}`);
const refsRef = id => doc(db, 'exams', `s${id}_refs`);

// ---------- บัญชี ----------
export function onUser(cb) {
  return onAuthStateChanged(auth, user => cb(user
    ? {email: norm(user.email), name: user.displayName || ''}
    : null));
}

export function signIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  return signInWithPopup(auth, provider);
}

export function signOut() {
  return fbSignOut(auth);
}

// ---------- สิทธิ์ ----------
export async function access(email) {
  const e = norm(email);
  const [owner, allowed, asked] = await Promise.all([
    getDoc(doc(db, 'owner', e)),
    getDoc(doc(db, 'allow', e)),
    getDoc(doc(db, 'requests', e)),
  ]);
  if (owner.exists()) return 'owner';
  if (allowed.exists()) return 'approved';
  if (asked.exists()) return 'asked';
  return 'none';
}

export async function askAccess(email, name) {
  const ref = doc(db, 'requests', norm(email));
  if ((await getDoc(ref)).exists()) return; // ส่งไปแล้ว กฎไม่ให้แก้เอกสารเดิม
  await setDoc(ref, {name: clean(name), at: serverTimestamp()});
}

// ---------- ข้อสอบ ----------
export async function loadSubject(id) {
  const parts = [...Array(PARTS).keys()].map(k => examRef(id, k));
  const snaps = await Promise.all([...parts.map(ref => getDoc(ref)), getDoc(refsRef(id))]);
  const read = snap => {
    if (!snap.exists()) throw missing();
    try { return JSON.parse(snap.data().json); } catch { throw missing(); }
  };
  const items = [];
  for (let k = 0; k < PARTS; k++) items.push(...read(snaps[k]));
  const refs = read(snaps[PARTS]);
  if (!Array.isArray(items) || items.length !== TOTAL || !refs || typeof refs !== 'object') throw missing();
  return {items, refs};
}

// อ่านไฟล์ข้อสอบ ตรวจทั้งหมดก่อน แล้วค่อยเขียนทีละเอกสาร
function plan(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) invalid('ไฟล์ต้องเป็นอ็อบเจ็กต์ที่มีวิชา s1 ถึง s8');
  const jobs = [];
  for (let id = 1; id <= SUBJECTS; id++) {
    const sub = obj[`s${id}`];
    if (!sub || typeof sub !== 'object') invalid(`ไม่พบข้อมูลของวิชาที่ ${id}`);
    const items = sub.items;
    if (!Array.isArray(items) || items.length !== TOTAL) invalid(`วิชาที่ ${id} ต้องมี ${TOTAL} ข้อ`);
    items.forEach((q, i) => {
      const ok = q && typeof q.s === 'string' && Array.isArray(q.o) && q.o.length === 4
        && q.o.every(text => typeof text === 'string') && Number.isInteger(q.a) && q.a >= 0 && q.a <= 3;
      if (!ok) invalid(`วิชาที่ ${id} ข้อ ${i + 1} ไม่ถูกต้อง ต้องมีโจทย์ ตัวเลือก 4 ข้อ และคำตอบ 0 ถึง 3`);
    });
    if (!sub.refs || typeof sub.refs !== 'object' || Array.isArray(sub.refs)) invalid(`วิชาที่ ${id} ไม่มีเอกสารอ้างอิง`);
    for (let k = 0; k < PARTS; k++) {
      jobs.push({ref: examRef(id, k), json: JSON.stringify(items.slice(k * PER_DOC, (k + 1) * PER_DOC))});
    }
    jobs.push({ref: refsRef(id), json: JSON.stringify(sub.refs)});
  }
  const enc = new TextEncoder();
  for (const job of jobs) {
    if (enc.encode(job.json).length > MAX_DOC_BYTES) invalid('ข้อมูลบางส่วนใหญ่เกินกว่า Firestore รับได้');
  }
  return jobs;
}

export async function importExams(obj, onProgress) {
  const jobs = plan(obj);
  let done = 0;
  for (const job of jobs) {
    await setDoc(job.ref, {json: job.json});
    onProgress(++done, jobs.length);
  }
}

// ---------- นักศึกษา ----------
// บันทึกการเข้าใช้ของนักศึกษาที่อนุมัติแล้ว: ครั้งแรกสร้างด้วย n = 1 ครั้งต่อไปเพิ่มทีละ 1 ตามกฎ
export function noteVisit(email) {
  return setDoc(doc(db, 'seen', norm(email)), {at: serverTimestamp(), n: increment(1)}, {merge: true});
}

export async function listPeople() {
  const [allowSnap, reqSnap, seenSnap] = await Promise.all([
    getDocs(collection(db, 'allow')),
    getDocs(collection(db, 'requests')),
    getDocs(collection(db, 'seen')),
  ]);
  const when = snap => snap.data().at?.toDate?.() ?? null;
  const newest = (a, b) => (b?.getTime() ?? 0) - (a?.getTime() ?? 0); // null ถือว่าเก่าที่สุด
  const seen = new Map(seenSnap.docs.map(d => [d.id, {at: when(d), n: Number(d.data().n) || 0}]));
  const allowed = allowSnap.docs.map(d => {
    const s = seen.get(d.id);
    return {email: d.id, at: when(d), seen: s?.at ?? null, visits: s?.n ?? 0};
  }).sort((a, b) => newest(a.seen, b.seen)); // เข้าใช้ล่าสุดก่อน ยังไม่เคยเข้าใช้อยู่ท้าย
  const asking = reqSnap.docs.map(d => ({email: d.id, name: d.data().name || '', at: when(d)}))
    .sort((a, b) => newest(a.at, b.at));
  return {allowed, asking};
}

export async function approve(emails) {
  const list = [...new Set(emails.map(norm))];
  for (let i = 0; i < list.length; i += MAX_BATCH) {
    const batch = writeBatch(db);
    for (const e of list.slice(i, i + MAX_BATCH)) {
      batch.set(doc(db, 'allow', e), {at: serverTimestamp()});
      batch.delete(doc(db, 'requests', e));
    }
    await batch.commit();
  }
}

// ยกเลิกสิทธิ์: ลบสิทธิ์กับการเข้าใช้ในชุดเดียวกันก่อน แล้วลบสถิติและโน้ตทีละเอกสาร
// permission-denied แปลว่ากฎใหม่ยังไม่ได้เผยแพร่ ข้ามไป ส่วนความล้มเหลวอื่นโยน code 'cleanup'
// เมื่อได้ 'cleanup' สิทธิ์ถูกยกเลิกแล้ว แต่ข้อมูลบางส่วนยังลบไม่หมด เรียกซ้ำได้
export async function revoke(email) {
  const e = norm(email);
  const batch = writeBatch(db);
  batch.delete(doc(db, 'allow', e));
  batch.delete(doc(db, 'seen', e));
  await batch.commit();
  const refs = [doc(db, 'stats', e)];
  for (let id = 1; id <= SUBJECTS; id++) refs.push(notesRef(e, id));
  const results = await Promise.allSettled(refs.map(ref => deleteDoc(ref)));
  const bad = results.find(r => r.status === 'rejected' && r.reason?.code !== 'permission-denied');
  if (bad) throw Object.assign(new Error('ยกเลิกสิทธิ์แล้ว แต่ลบสถิติหรือโน้ตไม่ครบ'), {code: 'cleanup', cause: bad.reason});
}

export function decline(email) {
  return deleteDoc(doc(db, 'requests', norm(email)));
}

// ---------- เอกสารแบบ {at, json} ----------
// คืน null ถ้ายังไม่มีข้อมูลหรือข้อมูลอ่านไม่ได้ ความล้มเหลวของเครือข่ายหรือกฎโยนออกไป
function parseJson(snap) {
  if (!snap.exists()) return null;
  try { return JSON.parse(snap.data().json); } catch { return null; }
}
// อ่าน รวม แล้วเขียนในธุรกรรมเดียว เครื่องอื่นหรือแท็บอื่นที่เขียนแทรกจะไม่ถูกทับ
// build(remote) อาจถูกเรียกหลายครั้งเมื่อมีการเขียนชนกัน จึงห้ามมีผลข้างเคียง คืนค่าที่เขียนจริง
function mergeJson(ref, build) {
  return runTransaction(db, async tx => {
    const out = build(parseJson(await tx.get(ref)));
    tx.set(ref, {at: serverTimestamp(), json: JSON.stringify(out)});
    return out;
  });
}

// ---------- สถิติ ----------
const statsRef = email => doc(db, 'stats', norm(email));
export const loadStats = async email => parseJson(await getDoc(statsRef(email)));
export const saveStats = (email, build) => mergeJson(statsRef(email), build);

// ---------- โน้ต (อ่านได้เฉพาะเจ้าของบัญชี อาจารย์ลบได้แต่อ่านไม่ได้) ----------
// notes/{อีเมล}/subjects/s{วิชา} = {at, json} โดย json เป็นข้อความ JSON ของ {"ข้อ": {x, t}}
const notesRef = (email, id) => doc(db, 'notes', norm(email), 'subjects', `s${id}`);
export const loadNotes = async (email, id) => parseJson(await getDoc(notesRef(email, id)));
export const saveNotes = (email, id, build) => mergeJson(notesRef(email, id), build);
