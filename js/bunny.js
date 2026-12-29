// กระต่ายที่ลูบได้ (หน้าแรกและหน้าเข้าสู่ระบบ)
// วาดเป็น SVG ตำแหน่งเดียวกับ img/bunny.svg แล้วแทนที่ <img class="bunny"> ตัวเดิม
// ถ้าโค้ดนี้ไม่ทำงาน รูป img ยังอยู่และยังดูได้เหมือนเดิม
// ทุกการเคลื่อนไหวอยู่ใน rAF เดียว ทำงานเฉพาะตอนกระต่ายอยู่บนจอ
// และหยุด เลิกฟังเหตุการณ์ทั้งหมด ทันทีที่ element ถูกลบออกจากหน้า

const HEART = 'M0 5C-8-1-6-8-3-7-1.5-6.5 0-4.5 0-3 0-4.5 1.5-6.5 3-7 6-8 8-1 0 5Z';
const NAV = 'http://www.w3.org/2000/svg';
const MAX_HEARTS = 14;
const BLINK_MS = 130;

// หน้าตาหลักเหมือน img/bunny.svg ทุกจุด แยกเป็นกลุ่มเพื่อขยับ เอียง กระพริบ และโบกมือ
const SVG = `<svg viewBox="20 0 220 290" width="220" height="290" aria-hidden="true" focusable="false"><g class="b-all">
<g class="b-hand"><g class="b-arm"><path d="M172 226c18-6 30-22 36-46" stroke="#24506b" stroke-width="28" stroke-linecap="round" fill="none"/><path d="M172 226c18-6 30-22 36-46" stroke="#1689b8" stroke-width="20" stroke-linecap="round" fill="none"/><circle cx="210" cy="172" r="16" fill="#fff" stroke="#24506b" stroke-width="4"/></g></g>
<path d="M62 290c0-62 16-98 58-98s58 36 58 98Z" fill="#1689b8" stroke="#24506b" stroke-width="4"/>
<path d="M96 192l24 34 24-34Z" fill="#fff" stroke="#24506b" stroke-width="4" stroke-linejoin="round"/>
<path d="M88 200c-4 22 2 38 14 46M152 200c4 18 0 30-6 38" stroke="#123a50" stroke-width="4.5" stroke-linecap="round" fill="none"/><circle cx="105" cy="251" r="8" fill="#dbe9f0" stroke="#123a50" stroke-width="4"/>
<path d="M134 254h30v26h-30Z" fill="#0f7099"/><path d="M144 256l5-22q8-2 10 5l-6 17Z" fill="#ff8a3d" stroke="#24506b" stroke-width="3" stroke-linejoin="round"/><path d="M151 235q-6-9-3-14M154 235q1-9 7-12" stroke="#3fae6a" stroke-width="5" stroke-linecap="round" fill="none"/>
<path d="M68 230c-12 8-16 20-10 34" stroke="#24506b" stroke-width="28" stroke-linecap="round" fill="none"/><path d="M68 230c-12 8-16 20-10 34" stroke="#1689b8" stroke-width="20" stroke-linecap="round" fill="none"/>
<g class="b-head"><g class="b-earl"><g transform="rotate(-10 92 96)"><ellipse cx="92" cy="54" rx="19" ry="48" fill="#fff" stroke="#24506b" stroke-width="4"/><ellipse cx="92" cy="58" rx="9" ry="34" fill="#ffc4d3"/></g></g>
<g class="b-earr"><g transform="rotate(14 150 96)"><ellipse cx="150" cy="54" rx="19" ry="48" fill="#fff" stroke="#24506b" stroke-width="4"/><ellipse cx="150" cy="58" rx="9" ry="34" fill="#ffc4d3"/></g></g>
<path d="M120 74c46 0 74 27 74 62s-30 56-74 56-74-21-74-56 28-62 74-62Z" fill="#fff" stroke="#24506b" stroke-width="4"/>
<ellipse class="b-cheek" cx="72" cy="150" rx="13" ry="8.5" fill="#ffc4d3"/><ellipse class="b-cheek" cx="168" cy="150" rx="13" ry="8.5" fill="#ffc4d3"/>
<g class="b-eyes"><g class="b-open"><ellipse cx="92" cy="130" rx="6.5" ry="8.5" fill="#24506b"/><ellipse cx="148" cy="130" rx="6.5" ry="8.5" fill="#24506b"/><circle cx="94.5" cy="126.5" r="2.3" fill="#fff"/><circle cx="150.5" cy="126.5" r="2.3" fill="#fff"/></g><path class="b-arcs" d="M83 133q9-12 18 0M139 133q9-12 18 0" stroke="#24506b" stroke-width="4.5" stroke-linecap="round" fill="none"/></g>
<path d="M113 146.5q7-5 14 0-2 7-7 7t-7-7Z" fill="#f28aa5"/>
<path class="b-mouth-n" d="M120 154v4M107 158q6 8 13 0 7 8 13 0" stroke="#24506b" stroke-width="4.5" stroke-linecap="round" fill="none"/>
<path class="b-mouth-h" d="M106 158h28q-2 17-14 17t-14-17Z" fill="#c8455f" stroke="#24506b" stroke-width="4" stroke-linejoin="round"/>
<path d="M83 86c-3-14-4-23-2-31 24-9 54-9 78 0 2 8 1 17-2 31-23-8-51-8-74 0Z" fill="#fff" stroke="#24506b" stroke-width="4" stroke-linejoin="round"/>
<path d="M82 77c24-8 52-8 76 0" fill="none" stroke="#1689b8" stroke-width="5"/>
<path d="M116.5 55.5h7v5h5v7h-5v5h-7v-5h-5v-7h5Z" fill="#ff8a3d"/></g>
<g class="b-hearts"></g>
</g></svg>`;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ใส่กระต่ายที่ลูบได้แทน <img class="bunny"> ที่เรนเดอร์แล้ว
export function mountBunny(img) {
  if (!img || !img.isConnected) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bunny';
  btn.setAttribute('aria-label', 'ลูบหัวกระต่าย');
  btn.innerHTML = SVG;
  img.replaceWith(btn);

  const q = s => btn.querySelector(s);
  const svg = q('svg'), all = q('.b-all'), head = q('.b-head'), arm = q('.b-arm');
  const earL = q('.b-earl'), earR = q('.b-earr'), eyes = q('.b-open'), heartsG = q('.b-hearts');

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const ctl = new AbortController();
  const {signal} = ctl;
  const pointer = {x: 0, y: 0, on: false};
  const stroke = {dist: 0, last: null};
  let alive = true, visible = true, raf = 0;
  let gx = 0, gy = 0, tx = 0, ty = 0;
  let blinkAt = performance.now() + 2000, blinkEnd = 0;
  let waveUntil = 0, jumpAt = -1, happyUntil = 0, happyTimer = 0;
  let lastPet = -1e9, streak = 0;
  let hearts = [];

  // เรียก rAF ใหม่ ถ้ายังมีชีวิตและอยู่บนจอ
  function kick() {
    if (alive && visible && !raf) raf = requestAnimationFrame(frame);
  }

  function spawn(n, now) {
    for (let i = 0; i < n && hearts.length < MAX_HEARTS; i++) {
      const el = document.createElementNS(NAV, 'path');
      el.setAttribute('d', HEART);
      el.setAttribute('class', 'b-heart');
      el.setAttribute('opacity', '0');
      heartsG.append(el);
      const left = Math.random() < 0.5;
      hearts.push({
        el, t0: now + i * 120, dur: 1300 + Math.random() * 400,
        x0: left ? 32 + Math.random() * 8 : 198 + Math.random() * 10,
        y0: 118 + Math.random() * 30,
        dx: left ? -4 + Math.random() * 3 : 1 + Math.random() * 3,
      });
    }
  }

  function clearHearts() {
    for (const h of hearts) h.el.remove();
    hearts = [];
  }

  // ลูบ: หน้ามีความสุข หูกระดิก ถ้าลูบถี่ ครบห้าครั้งจะกระโดด
  function pet(now) {
    if (now - lastPet < 350) return; // ลูบต่อเนื่องนับเป็นครั้งเดียว
    streak = now - lastPet < 3000 ? streak + 1 : 1;
    lastPet = now;
    happyUntil = now + 2000;
    clearTimeout(happyTimer);
    happyTimer = setTimeout(kick, 2050);
    if (!reduce.matches) {
      if (streak % 5 === 0) {
        jumpAt = now;
        spawn(6, now);
      } else {
        spawn(2 + (streak % 2), now);
      }
    }
    kick();
  }

  // โบกมือ เฉพาะตอนไม่ใช่โหมดลดการเคลื่อนไหว
  function wave(now) {
    if (reduce.matches) return;
    waveUntil = Math.max(waveUntil, now + 1400);
    kick();
  }

  // ทุกเฟรม: คำนวณท่าทางแล้วเขียนลง SVG
  function update(now) {
    const calm = reduce.matches;
    if (calm) {
      clearHearts();
      jumpAt = -1;
    }
    // มองตามเมาส์หรือนิ้ว
    let rx = 0, ry = 0;
    if (!calm && pointer.on) {
      const r = svg.getBoundingClientRect();
      const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.45;
      rx = clamp((pointer.x - cx) / (r.width * 0.9), -1, 1);
      ry = clamp((pointer.y - cy) / (r.height * 0.9), -1, 1);
    }
    tx = rx; ty = ry;
    gx += (tx - gx) * 0.12;
    gy += (ty - gy) * 0.12;
    if (calm) gx = gy = 0;

    // กระพริบเป็นครั้งคราว
    // ตอนลูบหน้าเปลี่ยนในทุกโหมด ส่วนการขยับทำเฉพาะโหมดปกติ
    const happy = now < happyUntil;
    if (!calm && !happy && now >= blinkAt) {
      blinkEnd = now + BLINK_MS;
      blinkAt = now + 2600 + Math.random() * 3200;
    }
    const k = now < blinkEnd ? 0.1 : 1;

    // โบกมือ มุมแกว่งและค่อย ๆ หายไป
    const waving = now < waveUntil && !calm;
    const amp = waving ? Math.min(1, (waveUntil - now) / 300) : 0;
    const armA = amp * 9 * Math.sin(now * 2 * Math.PI / 400);

    // หูกระดิกตอนมีความสุข
    const earA = happy && !calm ? 6 * Math.sin(now * 2 * Math.PI / 160) : 0;

    // กระโดด
    let jump = 0;
    if (jumpAt >= 0) {
      const p = (now - jumpAt) / 520;
      if (p < 1 && !calm) jump = -9 * Math.sin(Math.PI * p);
      else jumpAt = -1;
    }

    btn.classList.toggle('is-happy', happy);
    all.setAttribute('transform', `translate(0 ${jump.toFixed(2)})`);
    head.setAttribute('transform', `rotate(${(gx * 3).toFixed(2)} 120 150)`);
    eyes.setAttribute('transform', `translate(${(gx * 3).toFixed(2)} ${(gy * 3).toFixed(2)}) translate(0 130) scale(1 ${k}) translate(0 -130)`);
    arm.setAttribute('transform', `rotate(${armA.toFixed(2)} 172 226)`);
    earL.setAttribute('transform', `rotate(${(-earA).toFixed(2)} 92 96)`);
    earR.setAttribute('transform', `rotate(${earA.toFixed(2)} 150 96)`);

    // หัวใจลอยขึ้น
    for (const h of hearts) {
      const p = (now - h.t0) / h.dur;
      if (p < 0) continue;
      if (p >= 1) {
        h.el.remove();
        h.dead = true;
        continue;
      }
      const x = h.x0 + h.dx * p + Math.sin(p * 6) * 3;
      const y = h.y0 - 52 * p;
      h.el.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(0.9 + 0.3 * p).toFixed(2)})`);
      h.el.setAttribute('opacity', (1 - p * p).toFixed(2));
    }
    hearts = hearts.filter(h => !h.dead);
  }

  function frame(now) {
    raf = 0;
    if (!alive) return;
    if (!btn.isConnected) {
      teardown();
      return;
    }
    update(now);
    // โหมดลดการเคลื่อนไหวทำเฟรมเดียวพอ แล้วหยุด
    if (visible && !reduce.matches) raf = requestAnimationFrame(frame);
  }

  // หยุดทุกอย่าง: rAF ตัวจับเวลา เหตุการณ์ และตัวสังเกตการณ์
  function teardown() {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(happyTimer);
    mo.disconnect();
    io.disconnect();
    ctl.abort();
  }

  const io = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) kick();
  });
  io.observe(btn);

  // ถ้า element ถูกลบออกจากหน้า (เปลี่ยนหน้า) ให้หยุดทันที
  const mo = new MutationObserver(() => {
    if (!btn.isConnected) teardown();
  });
  mo.observe(document.body, {childList: true, subtree: true});

  btn.addEventListener('click', e => {
    const now = performance.now();
    if (e.target.closest && e.target.closest('.b-hand')) wave(now);
    else pet(now);
  }, {signal});

  btn.addEventListener('pointerover', e => {
    if (e.target.closest && e.target.closest('.b-hand')) wave(performance.now());
  }, {signal});

  // เมาส์หรือนิ้วที่ผ่านหัวเกิน 60 px ถือว่าลูบ (ไม่ปิดการเลื่อนหน้า)
  const onPointer = e => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.on = true;
    if (e.type !== 'pointermove') return;
    const r = svg.getBoundingClientRect();
    const s = r.width / 220;
    const vx = (e.clientX - r.left) / s + 20;
    const vy = (e.clientY - r.top) / s;
    const overHead = vx >= 46 && vx <= 194 && vy >= 40 && vy <= 192;
    if (!overHead) {
      stroke.dist = 0;
      stroke.last = null;
      return;
    }
    // นิ้วที่ลากแนวตั้งคือการเลื่อนหน้า จึงนับเฉพาะการลากแนวนอน
    if (stroke.last) {
      const dx = e.clientX - stroke.last.x, dy = e.clientY - stroke.last.y;
      if (e.pointerType !== 'touch' || Math.abs(dx) > Math.abs(dy)) stroke.dist += Math.hypot(dx, dy);
    }
    stroke.last = {x: e.clientX, y: e.clientY};
    if (stroke.dist >= 60) {
      stroke.dist = 0;
      pet(performance.now());
    }
  };
  window.addEventListener('pointermove', onPointer, {passive: true, signal});
  window.addEventListener('pointerdown', onPointer, {passive: true, signal});
  window.addEventListener('pointerout', e => {
    if (!e.relatedTarget) pointer.on = false;
  }, {passive: true, signal});

  reduce.addEventListener('change', kick, {signal});

  kick();
}
