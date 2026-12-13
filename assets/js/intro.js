/*!
 * Intro: a swarm of cursors rebuilds this page while it auto-scrolls.
 * Original code. Inspired by "Swarm" by Joel Califa and the Swarm Rebuild extension; none of their code is used.
 *
 * How it works: the page is measured once, every visual element is hidden, then named cursors reveal the REAL
 * elements one by one (box drawn with a crosshair, text typed with a caret, repeated items drag-duplicated).
 * Because the real DOM is revealed, the finished page is identical to the normal page and fully interactive.
 */
(() => {
'use strict';
const btn = document.getElementById('intro');
if (!btn) return;

const DOC = document, ROOT = DOC.documentElement, BODY = DOC.body;
const CFG = {
  music: btn.dataset.music || 'assets/audio/my-addiction.mp3',
  volume: 0.85,
  names: ['AI Engineer', 'Data Analyst', 'Prompt Engineer', 'NASA Scientist', 'Researcher', 'Hackathon', 'GDSC', 'IIT Madras'],
  scale: Number(window.__INTRO_SCALE) || 1, // test hook only, keep at 1
};
const MONO = '600 11px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const HAS_HL = !!(window.CSS && CSS.highlights && window.Highlight);
// Pacing, in show seconds at 1x speed (2x halves them, 0.5x doubles them):
//   OPENING       the swarm builds the first screen while the page stays put; the scroll starts after this
//   SCROLL_SPEED  after that the page scrolls at about this many px per second (bigger = faster scroll)
//   TAIL          rest at the bottom before the cursors leave
const OPENING = 7, SCROLL_SPEED = 140, TAIL = 2.2;
const SPEEDS = [-2, -1, .5, 1, 1.5, 2, 3]; // negative = rewind
const fmtSp = v => (v < 0 ? '−' : '') + Math.abs(v) + '×';
const IC_PAUSE = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="2.5" width="3.6" height="11" rx="1.2" fill="currentColor"/><rect x="9.4" y="2.5" width="3.6" height="11" rx="1.2" fill="currentColor"/></svg>';
const IC_PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.6 2.9v10.2c0 .6.7 1 1.2.6l7.6-5.1c.4-.3.4-.9 0-1.2L5.8 2.3c-.5-.3-1.2 0-1.2.6z" fill="currentColor"/></svg>';
const BASE = Object.freeze([0, 0, 0, 0, 0]); // visual state of a task right after the wipe: hidden, no clip, nothing typed
let S = null;                 // run state, null while idle

// ---------- small helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const eio = t => { t = clamp(t, 0, 1); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const eout = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const mulberry = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rnd = mulberry(20261118);
const isLocal = () => /^(localhost|127\.|\[::1\])/.test(location.hostname) || location.protocol === 'file:';

function parseColor(s) {
  s = (s || '').trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1]; if (h.length < 6) h = h.split('').map(c => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = s.match(/rgba?\(([^)]+)\)/i);
  if (m) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); return [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 && !isNaN(p[3]) ? p[3] : 1]; }
  m = s.match(/color\(srgb\s+([^)]+)\)/i); // computed color-mix() results
  if (m) { const q = m[1].split(/[ \/]+/).filter(Boolean).map(parseFloat); return [q[0] * 255, q[1] * 255, q[2] * 255, q.length > 3 ? q[3] : 1]; }
  return [0, 0, 0, 0];
}
const lum = c => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

function readTheme() {
  const cs = getComputedStyle(ROOT), v = (n, f) => cs.getPropertyValue(n).trim() || f;
  const t = { bg: v('--bg', '#070b14'), fg: v('--fg', '#e8eefc'), mut: v('--mut', '#8a97b5'), acc: v('--acc', '#ff4d7d'),
              acc2: v('--acc2', '#22e6c9'), acc3: v('--acc3', '#ffb454'), on: v('--on', '#14000a'), card: v('--card', '#0e1526'), ln: v('--ln', '#1d2a45') };
  t.dark = lum(parseColor(t.bg)) < .5;
  return t;
}
const paletteOf = t => [t.acc, t.acc2, t.acc3, '#8b5cf6', t.dark ? '#5aa9ff' : '#2563eb', t.dark ? '#a3e635' : '#4d8f0a', t.fg, t.dark ? '#ff8fb1' : '#c026d3'];

// ---------- music ----------
let audio = null, fadeRaf = 0, fadeTimer = 0, fadeGoal = 0;
function initAudio() {
  try {
    audio = new Audio();
    audio.preload = 'metadata';
    audio.preservesPitch = audio.mozPreservesPitch = audio.webkitPreservesPitch = true; // faster or slower, never chipmunk or growl
    audio.src = CFG.music;
    audio.addEventListener('error', () => {
      if (isLocal()) console.warn('[intro] music file not found: ' + CFG.music + ' (the intro runs silently until you add it)');
      if (S && S.bar) S.bar.classList.add('sw-nomusic'); // no song: hide the music controls
    });
    audio.load();
  } catch (e) { audio = null; }
}
function fadeTo(v, sec, done) {
  cancelAnimationFrame(fadeRaf); clearTimeout(fadeTimer);
  fadeGoal = v;
  if (!audio) return;
  const v0 = audio.volume, t0 = performance.now();
  const step = now => {
    const k = clamp((now - t0) / (sec * 1000), 0, 1);
    try { audio.volume = lerp(v0, v, k); } catch (e) {}
    if (k < 1) fadeRaf = requestAnimationFrame(step);
  };
  step(t0);
  fadeTimer = setTimeout(() => { try { audio.volume = v; } catch (e) {} if (done) done(); }, sec * 1000 + 60);
}
function startMusic() { // must run inside the click handler (autoplay rules)
  if (!audio) return;
  try { audio.currentTime = 0; audio.volume = 0; audio.playbackRate = 1; } catch (e) {}
  const p = audio.play(); if (p && p.catch) p.catch(() => {});
  fadeTo(CFG.volume, 1.8);
}
function stopMusic(sec) { fadeTo(0, sec, () => { try { audio.pause(); audio.currentTime = 0; audio.playbackRate = 1; } catch (e) {} }); }
const musicOk = () => !!audio && !audio.error;
const wantPlay = () => !!S && S.stage !== 'outro' && !S.mute && !DOC.hidden && S.speed > 0 && S.hold <= 0 && musicOk();
function syncAudio(seek) { // the one place that decides whether the song plays, where it is and how fast
  if (!S || S.stage === 'outro' || !musicOk()) return;
  const want = wantPlay();
  S.bar.classList.toggle('sw-mut', !want);
  try { audio.playbackRate = S.speed > 0 ? S.speed : 1; } catch (e) {}
  if (want) {
    if (seek && S.stage === 'run' && isFinite(audio.duration)) { try { audio.currentTime = clamp(S.aoff + S.time, 0, Math.max(0, audio.duration - .05)); } catch (e) {} }
    if (audio.paused) { const p = audio.play(); if (p && p.catch) p.catch(() => {}); }
    if (fadeGoal !== CFG.volume) fadeTo(CFG.volume, .3);
  } else if (!audio.paused) {
    if (DOC.hidden) { try { audio.pause(); } catch (e) {} } // timers crawl in a hidden tab, so stop at once
    else fadeTo(0, .15, () => { if (!wantPlay()) { try { audio.pause(); } catch (e) {} } });
  }
}

// ---------- snapshot: measure the live page once and turn it into tasks ----------
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'BR', 'TEMPLATE', 'LINK', 'META']);
const MEDIA = new Set(['img', 'canvas', 'svg', 'video', 'picture']);
const hasFill = cs => parseColor(cs.backgroundColor)[3] > .02 || (cs.backgroundImage && cs.backgroundImage !== 'none') || (cs.boxShadow && cs.boxShadow !== 'none');
const isGrad = cs => (cs.webkitBackgroundClip || cs.backgroundClip) === 'text';
function sidesOf(cs) {
  const o = {};
  for (const s of ['Top', 'Right', 'Bottom', 'Left']) {
    const w = parseFloat(cs['border' + s + 'Width']) || 0, st = cs['border' + s + 'Style'];
    if (w > 0 && st !== 'none' && st !== 'hidden' && parseColor(cs['border' + s + 'Color'])[3] > .02) o[s.toLowerCase()] = w;
  }
  return o;
}
function radiusOf(cs, w, h) {
  const v = cs.borderTopLeftRadius || '0px', m = Math.min(w, h);
  return Math.min(v.endsWith('%') ? parseFloat(v) / 100 * m : parseFloat(v) || 0, m / 2);
}
// an element whose text belongs to the text run of its block ancestor (plain inline, or gradient text)
function inlineFlow(el, cs) {
  if (MEDIA.has(el.localName) || cs.display !== 'inline' || el.hasAttribute('data-n')) return false;
  if (isGrad(cs)) return true;
  return !hasFill(cs) && !Object.keys(sidesOf(cs)).length;
}
function collectText(el, out, grad) {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) out.push({ node: n, len: n.nodeValue.length, grad }); }
    else if (n.nodeType === 1 && !SKIP.has(n.tagName)) {
      const cs = getComputedStyle(n);
      if (cs.display !== 'none' && inlineFlow(n, cs)) collectText(n, out, isGrad(cs) ? n : grad);
    }
  }
}
function pseudoOf(el, r) { // painted ::before/::after boxes and textual ones
  const out = { big: null, dot: null, text: false };
  for (const p of ['::before', '::after']) {
    const cs = getComputedStyle(el, p), ct = cs.content;
    if (!ct || ct === 'none' || ct === 'normal') continue;
    if (ct.replace(/["']/g, '').trim()) { out.text = true; continue; }
    if (!(hasFill(cs) || Object.keys(sidesOf(cs)).length) || cs.position !== 'absolute') continue;
    const w = parseFloat(cs.width), h = parseFloat(cs.height), l = parseFloat(cs.left), t = parseFloat(cs.top);
    if (![w, h, l, t].every(Number.isFinite)) continue;
    const q = { x: r.left + l, y: r.top + t, w, h, rad: radiusOf(cs, w, h) };
    if (w >= 40 && h >= 40) out.big = q; else out.dot = q;
  }
  return out;
}
function makeTask(el, cs, r, o, sx, sy) {
  const ox = o.fixed ? 0 : sx, oy = o.fixed ? 0 : sy;
  const t = { el, parent: o.parent, kids: [], fixed: o.fixed, state: 0, by: null, phases: [], text: null, line: null, dot: null, src: null, dupped: false, shown: false, id: 0,
    cla: 0, clx: 0, cly: 0, tk: 0,                                // what is currently shown: clip corner, typed characters (see tstate)
    rs: BASE, av: BASE, want: BASE, cs: -1, ms: 0,                // rewind bookkeeping: last recorded state, applied state, stamps
    x: r.left + ox, y: r.top + oy, w: r.width, h: r.height,       // painted rect: doc coords (viewport coords when fixed)
    ex: r.left + ox, ey: r.top + oy, ew: r.width, eh: r.height,   // the element's own border box
    rad: radiusOf(cs, r.width, r.height), dupKey: null,
    hero: false, est: 0 };                                        // part of the first screen? / rough seconds of cursor work (see launch)
  if (o.nodes.length && !o.wipe) {
    let start = 0;
    t.text = { nodes: o.nodes.map(n => { const m = { node: n.node, len: n.len, grad: n.grad, start, range: null }; start += n.len; return m; }), total: start, cur: 0, m: null };
  }
  const ph = [];
  if (o.wipe) ph.push('wipe');
  else {
    const big = o.ps.big;
    if (o.media || o.fill || o.ns > 1 || big) {
      ph.push('box');
      if (big) { // e.g. the gradient ring around the photo is larger than its element
        const x0 = Math.min(t.x, big.x + ox), y0 = Math.min(t.y, big.y + oy), x1 = Math.max(t.x + t.w, big.x + ox + big.w), y1 = Math.max(t.y + t.h, big.y + oy + big.h);
        t.x = x0; t.y = y0; t.w = x1 - x0; t.h = y1 - y0; t.rad = big.rad;
      }
    } else if (o.ns === 1) { // a single border and nothing else: drawn with the pen
      const side = Object.keys(o.sides)[0], bw = o.sides[side];
      ph.push('line'); t.line = { side, v: side === 'left' || side === 'right' };
      if (side === 'left') t.w = bw; else if (side === 'right') { t.x += t.w - bw; t.w = bw; } else if (side === 'top') t.h = bw; else { t.y += t.h - bw; t.h = bw; }
    }
    if (o.ps.dot) { const d = o.ps.dot; ph.push('stamp'); t.dot = { x: d.x + ox, y: d.y + oy, w: d.w, h: d.h }; }
    if (t.text) ph.push(HAS_HL ? 'type' : 'wipe');
  }
  if (!ph.length) ph.push('wipe');
  t.phases = ph;
  // repeated, similar boxes (chips, tags, cards, buttons) are drag-duplicated from an earlier one
  if (ph[0] === 'box' && !o.media && !o.ps.big && t.w * t.h < 120000)
    t.dupKey = el.localName + '.' + String(el.className).replace(/\b(in|on|rv|sw-\S+)\b/g, '').replace(/\s+/g, ' ').trim() + '@' + Math.round(t.h / 8);
  return t;
}

function snapshot() {
  const sx = window.pageXOffset, sy = window.pageYOffset, tasks = [];
  const walk = (el, parent, fixed) => {
    if (el.nodeType !== 1 || SKIP.has(el.tagName)) return;
    const id = el.id || '';
    if (id === 'intro' || id === 'bg' || id === 'pr' || id === 'toast' || id.startsWith('sw-') || id.startsWith('tidio') || el.hasAttribute('data-n') || el.classList.contains('back-to-top')) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const isFixed = fixed || cs.position === 'fixed';
    if (isFixed) { const q = el.getBoundingClientRect(); if (q.right <= 0 || q.left >= innerWidth || q.bottom <= 0 || q.top >= innerHeight) return; }   // e.g. the sidebar parked off-screen on phones
    if (inlineFlow(el, cs)) { for (const k of el.children) walk(k, parent, isFixed); return; }
    const r = el.getBoundingClientRect(), media = MEDIA.has(el.localName);
    const fill = hasFill(cs), sides = sidesOf(cs), ns = Object.keys(sides).length, ps = pseudoOf(el, r);
    const nodes = []; collectText(el, nodes, null);
    const wipe = ps.text || id === 'role' || el.classList.contains('typed'); // text that changes by itself (typewriter) cannot be typed again
    let task = null;
    if ((media || fill || ns || nodes.length || ps.big || ps.dot || wipe) && (r.width > 1 || r.height > 1)) {
      task = makeTask(el, cs, r, { media, fill, sides, ns, ps, nodes, wipe, fixed: isFixed, parent }, sx, sy);
      tasks.push(task); if (parent) parent.kids.push(task);
    }
    if (media) return; // never look inside svg / canvas
    for (const k of el.children) walk(k, task || parent, isFixed);
  };
  for (const k of BODY.children) walk(k, null, false);
  tasks.sort((a, b) => a.y - b.y || a.x - b.x);
  tasks.forEach((t, i) => (t.id = i));
  return tasks;
}

// per-character caret geometry, measured lazily right before a block is typed
function measure(t) {
  const tx = t.text; if (tx.m) return tx.m;
  const L = [], R = [], T = [], B = [], ox = t.fixed ? 0 : window.pageXOffset, oy = t.fixed ? 0 : window.pageYOffset;
  const rg = DOC.createRange(); let last = { r: t.x, t: t.y, b: t.y + 18 };
  for (const n of tx.nodes) {
    const s = n.node.nodeValue;
    for (let i = 0; i < n.len; i++) {
      let ok = false;
      if (/\S/.test(s.charAt(i))) {
        rg.setStart(n.node, i); rg.setEnd(n.node, i + 1);
        const q = rg.getClientRects();
        if (q.length) { const a = q[0]; last = { r: a.right + ox, t: a.top + oy, b: a.bottom + oy }; L.push(a.left + ox); R.push(last.r); T.push(last.t); B.push(last.b); ok = true; }
      }
      if (!ok) { L.push(last.r); R.push(last.r); T.push(last.t); B.push(last.b); }
    }
  }
  return (tx.m = { L, R, T, B });
}

// rough seconds of cursor work a task needs (used to pace the whole swarm to the available time)
function estimate(t) {
  let d = .35;
  for (const p of t.phases) {
    if (p === 'box') d += .4 + Math.min(.7, Math.sqrt(t.w * t.h) / 900);
    else if (p === 'type') d += clamp(t.text.total / 40, .35, 2.3);
    else if (p === 'line') d += .8; else if (p === 'stamp') d += .3; else d += .6;
  }
  return d;
}
// how fast a task's animations run (1 = natural, smaller = quicker). The first screen is paced to fill the opening:
// slower while the swarm is ahead of schedule, quicker when it falls behind. Everything else uses the page-wide pace.
function kOf(t) {
  if (!t.hero || S.time >= OPENING) return S.k;
  const left = Math.max(.6, OPENING - .6 - S.time);
  return clamp(Math.min(left * S.N * .62 / Math.max(.4, S.heroLeft), left / t.est), .7, 1.7);
}
// ---------- renderer: all cursor visuals are drawn on ONE overlay canvas ----------
const ARROW = new Path2D('M0 0L0 17L4.3 13.1L7.2 19.7L9.8 18.6L6.9 12.2L12.6 12.2Z');
const VY = (t, y) => (t.fixed ? y : y - S.view);   // doc y -> viewport y
function rrect(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function tagAt(g, x, y, text, bg, ink, w) {
  g.font = MONO; w = w || Math.ceil(g.measureText(text).width) + 14;
  rrect(g, x, y, w, 18, 9); g.fillStyle = bg; g.fill();
  g.fillStyle = ink; g.textBaseline = 'middle'; g.fillText(text, x + 7, y + 9.5);
  return w;
}
function drawCursor(g, c) {
  g.save(); g.translate(c.x, c.y);
  if (c.mode === 'cross') { // crosshair while drawing boxes and lines
    g.lineCap = 'round';
    for (const [w, s] of [[3.6, 'rgba(255,255,255,.92)'], [1.6, c.color]]) {
      g.lineWidth = w; g.strokeStyle = s; g.beginPath();
      g.moveTo(-10, 0); g.lineTo(-3, 0); g.moveTo(3, 0); g.lineTo(10, 0); g.moveTo(0, -10); g.lineTo(0, -3); g.moveTo(0, 3); g.lineTo(0, 10); g.stroke();
    }
  } else {
    g.translate(1, 2); g.fillStyle = 'rgba(0,0,0,.22)'; g.fill(ARROW); g.translate(-1, -2);
    g.lineJoin = 'round'; g.lineWidth = 2.2; g.strokeStyle = 'rgba(255,255,255,.96)'; g.stroke(ARROW);
    g.fillStyle = c.color; g.fill(ARROW);
    if (c.mode === 'copy') { // alt-drag duplicate badge
      g.fillStyle = '#fff'; g.beginPath(); g.arc(14, 15, 6.5, 0, 6.2832); g.fill();
      g.strokeStyle = c.color; g.lineWidth = 1.8; g.beginPath(); g.moveTo(11, 15); g.lineTo(17, 15); g.moveTo(14, 12); g.lineTo(14, 18); g.stroke();
    }
  }
  const cr = c.mode === 'cross', tx = cr ? 11 : 14, ty = cr ? 11 : 19;
  const fl = c.tagW && c.x + tx + c.tagW > S.vw - 4;   // near the right edge: put the name tag on the cursor's left so it is never cut off
  c.tagW = tagAt(g, fl ? -c.tagW - 4 : tx, ty, c.name, c.color, c.ink, c.tagW);
  g.restore();
}
function drawSel(g, x, y, w, h, rad, c, alpha, label) {
  g.save(); g.globalAlpha *= alpha;
  rrect(g, x, y, w, h, rad); g.fillStyle = rgba(c.rgb, .08); g.fill();
  g.lineWidth = 1.5; g.strokeStyle = c.color; g.stroke();
  if (w > 18 && h > 18) {
    g.fillStyle = '#fff'; g.lineWidth = 1.2;
    for (const [hx, hy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) { g.fillRect(hx - 3, hy - 3, 6, 6); g.strokeRect(hx - 3, hy - 3, 6, 6); }
  }
  if (label && w > 44 && h > 10) { const ty = y + h + 26 > S.vh ? y - 26 : y + h + 8; tagAt(g, x + w / 2 - 30, ty, Math.round(w) + ' × ' + Math.round(h), c.color, c.ink); }
  g.restore();
}
function drawGuides(g, c, x, y, w, h) { // ruler guides through the box edges
  g.save(); g.strokeStyle = rgba(c.rgb, .26); g.lineWidth = 1; g.beginPath();
  for (const gx of [x, x + w]) { const px = Math.round(gx) + .5; g.moveTo(px, 0); g.lineTo(px, S.vh); }
  for (const gy of [y, y + h]) { const py = Math.round(gy) + .5; g.moveTo(0, py); g.lineTo(S.vw, py); }
  g.stroke(); g.restore();
}
function drawBoxPhase(g, c) {
  const a = c.a, t = a.task, x = t.x, y = VY(t, t.y), w = Math.max(0, a.fx - t.x), h = Math.max(0, a.fy - t.y);
  if (t.w * t.h > 6000) drawGuides(g, c, x, y, w, h);
  drawSel(g, x, y, w, h, t.rad * Math.min(1, w / Math.max(1, t.w)), c, 1, true);
}
function drawType(g, c) { const a = c.a; if (a.cy1 != null) { g.fillStyle = c.color; g.fillRect(a.cx - 1, a.cy0, 2, a.cy1 - a.cy0); } }
function drawWipe(g, c) { const a = c.a; if (a.wy1 != null) { g.fillStyle = c.color; g.fillRect(a.wx - 1, a.wy0, 2, a.wy1 - a.wy0); } }
function drawDup(g, c) { // dashed ghost of the element being dragged out of its twin
  const q = c.a.gh; if (!q) return;
  g.save(); g.setLineDash([6, 4]); g.lineWidth = 1.5; g.strokeStyle = c.color; rrect(g, q.x, q.y, q.w, q.h, q.rad);
  g.fillStyle = rgba(c.rgb, .1); g.fill(); g.stroke(); g.restore();
}
const fxAdd = f => { f.s = S.time - S.dt; S.fx.push(f); if (S.rec) S.rec.fx.push(f); }; // s = when it was born (the rewind redraws it by age)
const fxRing = (x, y, fixed, c) => fxAdd({ k: 'ring', x, y, fixed, c, t: 0, d: .55 });
const fxRect = (t, c) => fxAdd({ k: 'rect', t0: t, c, t: 0, d: .4 });
function drawFx(g, f) {
  const p = f.t / f.d;
  if (f.k === 'ring') {
    g.save(); g.globalAlpha = (1 - p) * .9; g.strokeStyle = f.c.color; g.lineWidth = 2;
    g.beginPath(); g.arc(f.x, f.fixed ? f.y : f.y - S.view, 4 + 26 * eout(p), 0, 6.2832); g.stroke(); g.restore();
  } else { const t = f.t0; drawSel(g, t.x, VY(t, t.y), t.w, t.h, t.rad, f.c, (1 - p) * .9, false); }
}
function render() {
  const g = S.ctx; g.clearRect(0, 0, S.vw, S.vh);
  for (const c of S.cursors) if (c.a && c.a.draw) c.a.draw(g, c);
  for (const f of S.fx) drawFx(g, f);
  for (const c of S.cursors) if (c.alpha > .01) { g.globalAlpha = c.alpha; drawCursor(g, c); }
  g.globalAlpha = 1;
}
function makeCursors(n, theme) {
  const pal = paletteOf(theme), out = [];
  for (let i = 0; i < n; i++) {
    const color = pal[i % pal.length], rgb = parseColor(color), edge = i % 4;
    out.push({ i, name: CFG.names[i % CFG.names.length], color, rgb, ink: lum(rgb) > .58 ? '#0b1220' : '#fff',
      x: edge === 0 ? -50 : edge === 1 ? S.vw + 50 : rnd() * S.vw, y: edge === 2 ? -50 : edge === 3 ? S.vh + 50 : rnd() * S.vh,
      mode: 'arrow', a: null, idle: .12 * i, alpha: 1, tagW: 0, exit: null });
  }
  return out;
}
// ---------- reveal helpers (only cheap style writes, never layout reads) ----------
function showEl(t) { if (!t.shown) { t.shown = true; t.el.classList.remove('sw-off'); } }
const clipStr = (t, fx, fy) => 'inset(-24px ' + (t.ew - (fx - t.ex)).toFixed(1) + 'px ' + (t.eh - (fy - t.ey)).toFixed(1) + 'px -24px)';
function clipSet(t, fx, fy) { // reveal the element up to the front corner (fx, fy), given in the same coords as t.x / t.y
  t.cla = 1; t.clx = fx; t.cly = fy; t.el.style.clipPath = clipStr(t, fx, fy);
}
const clipClear = t => { t.cla = 0; t.el.style.clipPath = ''; };
function endNode(n) { if (n.range && S.hl) S.hl.delete(n.range); n.range = null; if (n.grad) n.grad.classList.remove('sw-off'); }
function typedTo(t, k) { // the first k characters of the block are visible
  t.tk = k;
  const tx = t.text;
  while (tx.cur < tx.nodes.length) {
    const n = tx.nodes[tx.cur], local = k - n.start;
    if (local >= n.len) { endNode(n); tx.cur++; continue; }
    if (local > 0) { if (n.grad) n.grad.classList.remove('sw-off'); else if (n.range) n.range.setStart(n.node, local); }
    break;
  }
}
function settle(t) { showEl(t); clipClear(t); if (t.text) typedTo(t, t.text.total); }
function settleAll() { for (const t of S.tasks) if (t.state !== 2) { settle(t); t.state = 2; } for (const c of S.cursors) c.a = null; S.first = S.tasks.length; }

// ---------- cursor phases: move -> box/line/stamp/type/dup/wipe ----------
function startPt(t, name) { // where a cursor must be to begin a phase, in viewport coords
  switch (name) {
    case 'stamp': return [t.dot.x + t.dot.w / 2, VY(t, t.dot.y + t.dot.h / 2)];
    case 'wipe': return [t.x, VY(t, t.y + t.h / 2)];
    case 'type': { const m = measure(t); return [m.L[0] + 2, VY(t, m.B[0]) - 2]; }
    case 'dup': { const s = t.src; return [s.x + Math.min(14, s.w / 2), clamp(VY(s, s.y), 6, Math.max(6, S.vh - s.h - 6)) + Math.min(10, s.h / 2)]; }
  }
  return [t.x, VY(t, t.y)];
}
function enter(c, name) {
  const a = c.a, t = a.task, p = startPt(t, name), dist = Math.hypot(p[0] - c.x, p[1] - c.y);
  if (dist < 5) { begin(c, name); return; }
  a.ph = 'move'; a.next = name; a.t = 0; a.draw = null; c.mode = 'arrow';
  a.d = clamp(.2 + dist / 1900, .2, .8) * kOf(t);
  a.sx = c.x; a.sy = c.y; a.amp = (rnd() < .5 ? -1 : 1) * dist * (.07 + rnd() * .13);
}
function begin(c, name) {
  const a = c.a, t = a.task, k = kOf(t); a.ph = name; a.t = 0; a.draw = null;
  if (name === 'box' || name === 'line') {
    a.d = (name === 'line' ? .5 + Math.min(.8, Math.max(t.w, t.h) / 1000) : .34 + Math.min(.85, Math.sqrt(t.w * t.h) / 850)) * k;
    c.mode = 'cross'; a.fx = t.x; a.fy = t.y; clipSet(t, t.x, t.y); showEl(t); a.draw = drawBoxPhase;
  } else if (name === 'type') {
    a.d = clamp(t.text.total / 40, .35, 2.3) * k; c.mode = 'arrow'; showEl(t); a.cy1 = null; a.draw = drawType;
  } else if (name === 'stamp') {
    a.d = .3 * k; c.mode = 'arrow'; showEl(t); fxRing(t.dot.x + t.dot.w / 2, t.dot.y + t.dot.h / 2, t.fixed, c);
  } else if (name === 'dup') {
    const s = t.src, p = startPt(t, 'dup');
    a.d = clamp(.36 + Math.hypot(t.x - p[0], VY(t, t.y) - p[1]) / 2400, .36, .7) * k;
    a.s0 = { x: s.x, y: clamp(VY(s, s.y), 6, Math.max(6, S.vh - s.h - 6)), w: s.w, h: s.h, rad: s.rad };
    a.gh = { x: a.s0.x, y: a.s0.y, w: s.w, h: s.h, rad: s.rad };
    c.mode = 'copy'; a.draw = drawDup;
  } else if (name === 'wipe') {
    a.d = clamp(.4 + t.w / 1500, .4, .9) * k; c.mode = 'arrow'; a.wy1 = null; clipSet(t, t.x, t.y + t.h + 24); showEl(t); a.draw = drawWipe;
  }
}
function updMove(c, dt) {
  const a = c.a, p = startPt(a.task, a.next), tx = p[0], ty = p[1];
  a.t += dt; const s = eio(a.t / a.d), u = 1 - s;
  const dx = tx - a.sx, dy = ty - a.sy, len = Math.hypot(dx, dy) || 1;
  const cx = (a.sx + tx) / 2 - dy / len * a.amp, cy = (a.sy + ty) / 2 + dx / len * a.amp;
  c.x = u * u * a.sx + 2 * u * s * cx + s * s * tx;
  c.y = u * u * a.sy + 2 * u * s * cy + s * s * ty;
  if (a.t >= a.d) { c.x = tx; c.y = ty; begin(c, a.next); }
}
function updBox(c, dt) {
  const a = c.a, t = a.task, ln = t.line; a.t += dt;
  const p = clamp(a.t / a.d, 0, 1), px = eio(p), py = eio(clamp(p * 1.08, 0, 1));
  a.fx = ln && ln.v ? t.x + t.w : t.x + t.w * px;
  a.fy = ln && !ln.v ? t.y + t.h : t.y + t.h * py;
  clipSet(t, a.fx, a.fy);
  c.x = a.fx; c.y = VY(t, a.fy);
  if (p >= 1) { clipClear(t); fxRect(t, c); nextPhase(c); }
}
function updType(c, dt) {
  const a = c.a, t = a.task, tx = t.text, m = measure(t);
  a.t += dt; const p = clamp(a.t / a.d, 0, 1);
  const k = p >= 1 ? tx.total : Math.min(tx.total - 1, Math.floor(p * tx.total));
  typedTo(t, k);
  const j = Math.min(k, tx.total - 1);
  a.cx = k >= tx.total ? m.R[j] : m.L[j]; a.cy0 = VY(t, m.T[j]); a.cy1 = VY(t, m.B[j]);
  const f = 1 - Math.exp(-dt * 26);
  c.x += (a.cx + 2 - c.x) * f; c.y += (a.cy1 - 2 - c.y) * f;
  if (p >= 1) { a.cy1 = null; nextPhase(c); }
}
function updStamp(c, dt) { const a = c.a; a.t += dt; if (a.t >= a.d) nextPhase(c); }
function updDup(c, dt) {
  const a = c.a, t = a.task, g = a.gh; a.t += dt;
  const p = eio(a.t / a.d), s0 = a.s0;
  g.x = lerp(s0.x, t.x, p); g.y = lerp(s0.y, VY(t, t.y), p); g.w = lerp(s0.w, t.w, p); g.h = lerp(s0.h, t.h, p); g.rad = lerp(s0.rad, t.rad, p);
  c.x = g.x + Math.min(14, g.w / 2); c.y = g.y + Math.min(10, g.h / 2);
  if (a.t >= a.d) {
    settle(t); t.el.classList.add('sw-pop'); S.pops.push({ el: t.el, t: .6 });
    fxRing(t.x + t.w / 2, t.y + t.h / 2, t.fixed, c); a.gh = null; nextPhase(c);
  }
}
function updWipe(c, dt) {
  const a = c.a, t = a.task; a.t += dt;
  const p = clamp(a.t / a.d, 0, 1), fx = t.x + t.w * eio(p);
  clipSet(t, fx, t.y + t.h + 24);
  a.wx = fx; a.wy0 = VY(t, t.y); a.wy1 = VY(t, t.y + t.h);
  c.x = fx + 3; c.y = (a.wy0 + a.wy1) / 2 + 6;
  if (p >= 1) { clipClear(t); a.wy1 = null; nextPhase(c); }
}
function nextPhase(c) { const nx = c.a.q.shift(); if (nx) enter(c, nx); else complete(c); }
function complete(c) {
  const t = c.a.task; settle(t); t.state = 2; t.by = null; S.done++; S.lastProg = S.time;
  if (t.hero) S.heroLeft -= t.est;
  if (t.dupKey) (S.dupDone[t.dupKey] = S.dupDone[t.dupKey] || []).push(t);
  c.a = null; c.idle = .05 + rnd() * .2; c.mode = 'arrow';
}

// ---------- scheduling: who builds what next ----------
function nearest(list, t) { // closest finished twin, preferably one that is still on screen
  let best = list[0], bs = Infinity;
  for (const s of list) {
    const sy = VY(s, s.y), off = sy < -s.h || sy > S.vh ? 900 : 0, sc = Math.abs(s.y - t.y) + Math.abs(s.x - t.x) * .35 + off;
    if (sc < bs) { bs = sc; best = s; }
  }
  return best;
}
function pick(c) {
  let best = null, bs = Infinity, n = 0;
  const gate = S.view + S.vh * 1.03; // only things that are (nearly) on screen get built
  for (let i = S.first; i < S.tasks.length; i++) {
    const t = S.tasks[i];
    if (!t.fixed && t.y > gate) break;
    if (t.state !== 0 || (t.parent && t.parent.state !== 2)) continue;
    if (t.dupKey && S.dupBusy[t.dupKey] && !(S.dupDone[t.dupKey] && S.dupDone[t.dupKey].length)) continue; // wait for the first of its kind
    if (++n > 18) break;
    const score = n * 55 + Math.hypot(t.x - c.x, VY(t, t.y) - c.y) * .5 - (t.fixed ? 600 : 0); // the fixed nav goes first
    if (score < bs) { bs = score; best = t; }
  }
  return best;
}
function claim(c, t) {
  t.state = 1; t.by = c;
  const q = t.phases.slice();
  if (t.dupKey) {
    const list = S.dupDone[t.dupKey];
    if (list && list.length) { t.src = nearest(list, t); t.dupped = true; q.length = 0; q.push('dup'); }
    else S.dupBusy[t.dupKey] = true;
  }
  c.a = { task: t, q, ph: '', t: 0, d: 1, draw: null };
  enter(c, q.shift());
}
function idleMove(c, dt) { // waiting cursors drift around the lower part of the screen
  const n = S.cursors.length, hx = S.vw * (.1 + .8 * (c.i + .5) / n), hy = S.vh * (.55 + .3 * ((c.i * 5) % 7) / 7);
  const tx = hx + Math.sin(S.time * .7 + c.i * 1.9) * 34, ty = hy + Math.cos(S.time * .55 + c.i * 2.3) * 20, f = 1 - Math.exp(-dt * 2.6);
  c.x += (tx - c.x) * f; c.y += (ty - c.y) * f; c.mode = 'arrow';
}
function cursorStep(c, dt) {
  const a = c.a;
  if (!a) {
    c.idle -= dt;
    if (S.stage === 'run' && c.idle <= 0) { const t = pick(c); if (t) { claim(c, t); return; } }
    idleMove(c, dt); return;
  }
  switch (a.ph) {
    case 'move': updMove(c, dt); break;
    case 'box': case 'line': updBox(c, dt); break;
    case 'type': updType(c, dt); break;
    case 'stamp': updStamp(c, dt); break;
    case 'dup': updDup(c, dt); break;
    case 'wipe': updWipe(c, dt); break;
  }
}

// ---------- auto-scroll: starts after the opening, never outruns the builders ----------
const scroller = DOC.scrollingElement || ROOT;
function scrollStep(dt) {
  if (S.time < OPENING) return; // the page stays put while the swarm builds the first screen
  const rem = S.maxY - S.pos; let desired = 0;
  if (rem > .5) {
    const left = Math.max(2, S.T - S.time - TAIL), nominal = clamp(rem / left, S.base * .6, S.base * 1.6);
    const t0 = S.tasks[S.first], lim = t0 && !t0.fixed ? t0.y - 70 : Infinity; // never scroll past unbuilt content
    const u = clamp((S.time - OPENING) / .9, 0, 1); // eases in over the first 0.9 s so the start is not a jolt
    desired = nominal * clamp((lim - S.pos) / 170, 0, 1) * u * u * (3 - 2 * u);
  }
  S.vel += (desired - S.vel) * (1 - Math.exp(-dt * 5));
  if (desired === 0 && S.vel < .05) S.vel = 0;
  S.pos = Math.min(S.maxY, S.pos + S.vel * dt);
  scroller.scrollTop = S.pos;
  S.view = scroller.scrollTop; // what the browser really painted: keeps the overlay glued to the page
}
// ---------- lifecycle ----------
const mk = (tag, attrs) => { const e = DOC.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const clean = el => { // put an element back exactly as the page had it
  el.classList.remove('sw-off', 'sw-pop', 'sw-fade'); if (!el.classList.length) el.removeAttribute('class');
  el.style.clipPath = ''; if (!el.getAttribute('style')) el.removeAttribute('style');
};
const SCROLL_KEYS = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);
let busy = false;

function hideAll() { // the wipe: every visual element goes blank in one frame (the particle background stays)
  for (const t of S.tasks) {
    t.el.classList.add('sw-off');
    if (t.text) for (const n of t.text.nodes) if (n.grad) { n.grad.classList.add('sw-off'); S.grads.push(n.grad); }
  }
  if (HAS_HL) {
    const hl = new Highlight();
    for (const t of S.tasks) if (t.text) for (const n of t.text.nodes) if (!n.grad) {
      const r = DOC.createRange(); r.setStart(n.node, 0); r.setEnd(n.node, n.len); n.range = r; hl.add(r);
    }
    CSS.highlights.set('sw-hide', hl); S.hl = hl;
  }
  scroller.scrollTop = 0; S.pos = S.view = scroller.scrollTop;
  for (const e of S.fadeEls) e.classList.remove('sw-fade');
}
function fxStep(dt) {
  for (let i = S.fx.length - 1; i >= 0; i--) { const f = S.fx[i]; f.t += dt; if (f.t >= f.d) S.fx.splice(i, 1); }
  for (let i = S.pops.length - 1; i >= 0; i--) { const q = S.pops[i]; q.t -= dt; if (q.t <= 0) { q.el.classList.remove('sw-pop'); S.pops.splice(i, 1); } }
}
function uiStep(done, pos) {
  const p = S.stage === 'run' ? clamp(.5 * done / Math.max(1, S.tasks.length) + .5 * pos / Math.max(1, S.maxY), 0, 1) : S.stage === 'outro' ? 1 : 0;
  S.meter.style.transform = 'scaleX(' + p.toFixed(4) + ')';
  const sec = Math.floor(S.time);
  if (sec !== S.lastSec) { S.lastSec = sec; S.clock.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
}
function unstick() { // safety net: never let a single task freeze the show
  const t = S.tasks[S.first]; if (!t) return;
  if (t.by) t.by.a = null;
  settle(t); t.state = 2; S.done++; S.lastProg = S.time;
  if (t.hero) S.heroLeft -= t.est;
  if (S.xt) S.xt.push(t);
}
function checkEnd(dt) {
  if (S.first >= S.tasks.length && S.pos >= S.maxY - 1 && S.cursors.every(c => !c.a)) { S.endT += dt; if (S.endT > 1.2) endRun(true); } else S.endT = 0;
  if (S.time > S.T + 14) endRun(true);
  else if (S.time - S.lastProg > 7 && S.vel < 1) unstick();
}
function outroStep(dt) { // cursors fly off the screen
  for (const c of S.cursors) {
    if (!c.exit) c.exit = { x: c.x < S.vw / 2 ? -80 : S.vw + 80, y: c.y + (rnd() - .5) * 240 };
    const f = 1 - Math.exp(-dt * 3.4); c.x += (c.exit.x - c.x) * f; c.y += (c.exit.y - c.y) * f; c.mode = 'arrow';
  }
  if (S.stageT > 1.3) finalize();
}

// ---------- rewind: every live frame is recorded, so time can run backwards ----------
// The real simulation only ever moves forward. While it does, each frame's cursor snapshot and every change to an
// element's look (shown / clip / typed characters) is logged. Negative speeds replay that log backwards, forward
// speeds replay it again until the playhead catches up with the real simulation, which then carries on live.
const KINDS = [null, drawBoxPhase, drawType, drawWipe, drawDup], MODES = ['arrow', 'cross', 'copy'];
const SZ = 12, CH = 512; // floats per cursor per frame, frames per storage chunk
const sameSt = (a, b) => a === b || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4]);
const tstate = t => [t.shown ? 1 : 0, t.cla, t.cla ? t.clx : 0, t.cla ? t.cly : 0, t.tk];
function recStart() {
  const nc = S.cursors.length;
  S.rec = { nc, ch: [], ts: [], pos: [], dn: [], log: [], fx: [], n: 0, front: 0, p: 0, lp: 0, stamp: 1, tl: [],
            view: S.cursors.map(c => Object.create(c)), va: S.cursors.map(() => ({ gh: { x: 0, y: 0, w: 0, h: 0, rad: 0 } })) };
  for (const t of S.tasks) { t.rs = t.av = t.want = BASE; t.cs = -1; t.ms = 0; }
  S.pre = S.cursors.map(() => null); S.xt = [];
  recFrame();
}
function chk(t) { // log a task's look if it changed since it was last logged
  const R = S.rec; if (!t || t.cs === R.n) return; t.cs = R.n;
  const v = tstate(t);
  if (!sameSt(v, t.rs)) { R.log.push({ t: S.time, k: t, p: t.rs, n: v }); t.rs = t.av = v; }
}
function recFrame() {
  const R = S.rec, n = R.n;
  if (n && S.time <= R.ts[n - 1]) return; // nothing new happened
  R.n = n + 1;
  const W = R.nc * SZ, F = R.ch[n / CH | 0] || (R.ch[n / CH | 0] = new Float32Array(CH * W)), o = (n % CH) * W;
  R.ts.push(S.time); R.pos.push(S.pos); R.dn.push(S.done);
  for (let k = 0; k < R.nc; k++) {
    const c = S.cursors[k], a = c.a, b = o + k * SZ; let kind = 0;
    F[b] = c.x; F[b + 1] = c.y; F[b + 2] = c.mode === 'cross' ? 1 : c.mode === 'copy' ? 2 : 0;
    if (a && a.draw) {
      if (a.draw === drawBoxPhase) { kind = 1; F[b + 5] = a.fx; F[b + 6] = a.fy; }
      else if (a.draw === drawType) { if (a.cy1 != null) { kind = 2; F[b + 5] = a.cx; F[b + 6] = a.cy0; F[b + 7] = a.cy1; } }
      else if (a.draw === drawWipe) { if (a.wy1 != null) { kind = 3; F[b + 5] = a.wx; F[b + 6] = a.wy0; F[b + 7] = a.wy1; } }
      else if (a.draw === drawDup) { const q = a.gh; if (q) { kind = 4; F[b + 5] = q.x; F[b + 6] = q.y; F[b + 7] = q.w; F[b + 8] = q.h; F[b + 9] = q.rad; } }
    }
    F[b + 3] = kind; F[b + 4] = kind ? a.task.id : 0;
    const t = a ? a.task : null; chk(S.pre[k]); chk(t); S.pre[k] = t;
  }
  for (const t of S.xt) chk(t);
  S.xt.length = 0; R.lp = R.log.length; R.front = S.time;
  if (window.__INTRO_FRAME_HOOK) window.__INTRO_FRAME_HOOK(S.time); // test hook
}
// set an element's look from scratch (idempotent, so it works in both directions)
function setTyped(t, k) {
  const tx = t.text; let cur = 0;
  for (let i = 0; i < tx.nodes.length; i++) {
    const n = tx.nodes[i], local = k - n.start;
    if (local >= n.len) { if (n.range && S.hl) S.hl.delete(n.range); n.range = null; if (n.grad) n.grad.classList.remove('sw-off'); cur = i + 1; continue; }
    if (n.grad) n.grad.classList.toggle('sw-off', local <= 0);
    else if (S.hl) {
      if (!n.range) { n.range = DOC.createRange(); n.range.setEnd(n.node, n.len); n.range.setStart(n.node, Math.max(0, local)); S.hl.add(n.range); }
      else n.range.setStart(n.node, Math.max(0, local));
    }
  }
  tx.cur = cur;
}
function applyState(t, v) {
  const a = t.av;
  if (a[0] !== v[0]) { t.el.classList.toggle('sw-off', !v[0]); t.shown = v[0] === 1; }
  if (a[1] !== v[1] || a[2] !== v[2] || a[3] !== v[3]) { t.cla = v[1]; t.clx = v[2]; t.cly = v[3]; t.el.style.clipPath = v[1] ? clipStr(t, v[2], v[3]) : ''; }
  if (t.text && a[4] !== v[4]) { t.tk = v[4]; setTyped(t, v[4]); }
  t.av = v;
}
function drawReplay(p, q, w) {
  const R = S.rec, g = S.ctx, W = R.nc * SZ, A = R.ch[p / CH | 0], B = R.ch[q / CH | 0], o = (p % CH) * W, u = (q % CH) * W;
  g.clearRect(0, 0, S.vw, S.vh);
  for (let k = 0; k < R.nc; k++) {
    const i = o + k * SZ, j = u + k * SZ, v = R.view[k], a = R.va[k], kind = A[i + 3];
    const same = w > 0 && B[j + 3] === kind && B[j + 4] === A[i + 4], f = m => (same ? A[i + m] + (B[j + m] - A[i + m]) * w : A[i + m]);
    v.x = A[i] + (B[j] - A[i]) * w; v.y = A[i + 1] + (B[j + 1] - A[i + 1]) * w; v.mode = MODES[A[i + 2]];
    if (kind) {
      a.draw = KINDS[kind]; a.task = S.tasks[A[i + 4]];
      if (kind === 1) { a.fx = f(5); a.fy = f(6); }
      else if (kind === 2) { a.cx = f(5); a.cy0 = f(6); a.cy1 = f(7); }
      else if (kind === 3) { a.wx = f(5); a.wy0 = f(6); a.wy1 = f(7); }
      else { const h = a.gh; h.x = f(5); h.y = f(6); h.w = f(7); h.h = f(8); h.rad = f(9); }
    }
    v.a = kind ? a : null;
  }
  for (const v of R.view) if (v.a) v.a.draw(g, v);
  for (const f of R.fx) { const age = S.time - f.s; if (age > 0 && age < f.d) drawFx(g, { k: f.k, x: f.x, y: f.y, fixed: f.fixed, c: f.c, t0: f.t0, t: age, d: f.d }); }
  for (const v of R.view) if (v.alpha > .01) { g.globalAlpha = v.alpha; drawCursor(g, v); }
  g.globalAlpha = 1;
}
function replayTo(tau) { // put the page, cursors and scroll exactly where they were at sim time tau (0 <= tau <= front)
  const R = S.rec, L = R.log; tau = clamp(tau, 0, R.front);
  const mark = (t, v) => { t.want = v; if (t.ms !== R.stamp) { t.ms = R.stamp; R.tl.push(t); } };
  if (tau >= S.time) { while (R.lp < L.length && L[R.lp].t <= tau) { const e = L[R.lp++]; mark(e.k, e.n); } }
  else { while (R.lp > 0 && L[R.lp - 1].t > tau) { const e = L[--R.lp]; mark(e.k, e.p); } }
  for (const t of R.tl) if (!sameSt(t.av, t.want)) applyState(t, t.want);
  R.tl.length = 0; R.stamp++;
  S.time = tau;
  const ts = R.ts; let p = R.p;
  while (p > 0 && ts[p] > tau) p--;
  while (p < R.n - 1 && ts[p + 1] <= tau) p++;
  R.p = p;
  const q = Math.min(p + 1, R.n - 1), span = ts[q] - ts[p], w = span > 1e-9 ? clamp((tau - ts[p]) / span, 0, 1) : 0, pos = lerp(R.pos[p], R.pos[q], w);
  scroller.scrollTop = pos; S.view = scroller.scrollTop;
  drawReplay(p, q, w);
  uiStep(R.dn[p], pos);
}
function goLive() { scroller.scrollTop = S.pos; S.view = scroller.scrollTop; } // the playhead reached the real simulation again

// ---------- main loop ----------
function liveStep(dt) { // advance the real simulation by dt >= 0 seconds
  S.stageT += dt; S.dt = dt;
  if (S.stage === 'fade' && S.stageT >= .4) {
    hideAll(); S.stage = 'run'; S.time = 0;
    S.aoff = musicOk() && !audio.paused ? audio.currentTime : 0; // song position at show time 0: keeps the song aligned after rewinds
    try { recStart(); } catch (e) { S.rec = null; console.warn('[intro] rewind unavailable', e); }
  }
  if (S.stage === 'run') { S.time += dt; scrollStep(dt); }
  if (S.stage === 'outro') outroStep(dt); else for (const c of S.cursors) cursorStep(c, dt);
  if (!S) return;
  while (S.first < S.tasks.length && S.tasks[S.first].state === 2) S.first++;
  fxStep(dt); render(); uiStep(S.done, S.pos);
  if (S.stage === 'run') {
    if (S.rec) { try { recFrame(); } catch (e) { S.rec = null; S.bar.classList.add('sw-norew'); console.warn('[intro] rewind unavailable', e); } }
    checkEnd(dt);
  }
}
function runStep(dtw) { // the show is running: dtw is wall time, the playhead moves by dtw * speed (negative = rewind)
  if (S.hold > 0) { S.hold -= dtw; if (S.hold <= 0) { S.hold = 0; syncAudio(true); } return; }
  const R = S.rec, sp = S.speed, tgt = S.time + dtw * sp;
  if (!R) { liveStep(dtw * Math.max(sp, 0)); return; }
  if (sp < 0) {
    if (tgt > 0) { replayTo(tgt); return; }
    replayTo(0); S.speed = 1; S.hold = .45; paintSpeed(); refreshMenu(); syncAudio(); // back at the blank start: pause a beat, then play on
    return;
  }
  if (S.time < R.front - 1e-9) {
    if (tgt < R.front) { replayTo(tgt); return; }
    replayTo(R.front); goLive();
    if (tgt > R.front) liveStep(tgt - R.front);
    return;
  }
  liveStep(dtw * sp);
}
function frame(ts) {
  if (!S) return;
  S.raf = requestAnimationFrame(frame);
  try {
    let dt = S.last ? Math.min(.05, (ts - S.last) / 1000) : 1 / 60; S.last = ts;
    if (S.paused) return;
    dt *= CFG.scale;
    if (S.stage === 'run') runStep(dt); else liveStep(dt);
  } catch (e) { console.error('[intro]', e); abort(); }
}

// ---------- speed menu and music button ----------
const canRewind = () => !!(S && S.rec && S.rec.front > .2 && S.time > .15);
function paintSpeed() {
  const v = S.speed;
  S.spdTxt.textContent = fmtSp(v);
  S.spd.setAttribute('aria-label', 'Playback speed, ' + (v < 0 ? 'rewind ' + Math.abs(v) : v) + ' times');
  S.bar.classList.toggle('sw-rew', v < 0);
  for (const b of S.menu.querySelectorAll('button')) b.setAttribute('aria-checked', String(+b.dataset.v === v));
}
function refreshMenu() { // rewinding needs something recorded to rewind through
  const ok = canRewind() || S.speed < 0;
  for (const b of S.menu.querySelectorAll('button[data-v^="-"]')) b.disabled = !ok;
}
function setSpeed(v) {
  if (!S || S.stage === 'outro' || v === S.speed || (v < 0 && !canRewind())) return;
  const was = S.speed; S.speed = v; paintSpeed(); refreshMenu();
  syncAudio(was <= 0 && v > 0); // leaving a rewind: put the song where the show is
}
function openMenu() {
  if (!S || S.menuOpen || S.stage === 'outro') return;
  refreshMenu();
  S.menu.hidden = false; S.menuOpen = true; S.spd.setAttribute('aria-expanded', 'true');
  S.menu.style.bottom = Math.round(parseFloat(getComputedStyle(S.bar).bottom) + S.bar.offsetHeight + 10) + 'px';
  const cur = S.menu.querySelector('button[aria-checked="true"]:not(:disabled)') || S.menu.querySelector('button:not(:disabled)');
  if (cur) cur.focus({ preventScroll: true });
}
function closeMenu(refocus) {
  if (!S || !S.menuOpen) return;
  S.menu.hidden = true; S.menuOpen = false; S.spd.setAttribute('aria-expanded', 'false');
  if (refocus) S.spd.focus({ preventScroll: true });
}
function toggleMusic() {
  if (!S || S.stage === 'outro') return;
  S.mute = !S.mute;
  S.musIc.innerHTML = S.mute ? IC_PLAY : IC_PAUSE;
  const label = S.mute ? 'Play music' : 'Pause music';
  S.mus.setAttribute('aria-label', label); S.mus.title = label;
  syncAudio(!S.mute); // resuming: the song picks up where the show is
}
function uiList() { // focus order while the intro runs
  const l = S.menuOpen ? [...S.menu.querySelectorAll('button:not(:disabled)')] : [S.spd, S.mus, S.end];
  return l.filter(b => b.offsetParent !== null);
}
function cycleFocus(dir) {
  const l = uiList(); if (!l.length) return;
  let i = l.indexOf(DOC.activeElement);
  i = i < 0 ? (dir > 0 ? 0 : l.length - 1) : (i + dir + l.length) % l.length;
  l[i].focus({ preventScroll: true });
}

function launch() {
  const theme = readTheme();
  ROOT.classList.add('sw-run'); // neutralises scroll-reveal offsets so every rect is final
  const tasks = snapshot();
  if (!tasks.length) { ROOT.classList.remove('sw-run'); busy = false; stopMusic(.3); return; }
  S = { stage: 'fade', stageT: 0, time: 0, last: 0, paused: false, tasks, theme, first: 0, done: 0, lastProg: 0, endT: 0, lastSec: -1,
        dupDone: {}, dupBusy: {}, fx: [], pops: [], off: [], hl: null, grads: [], vel: 0, raf: 0, w0: innerWidth,
        speed: 1, mute: false, hold: 0, aoff: 0, rec: null, pre: null, xt: null, menuOpen: false, dt: 0, heroLeft: 0, k: 1,
        pos: scroller.scrollTop, view: scroller.scrollTop, maxY: Math.max(0, ROOT.scrollHeight - innerHeight) };
  // overlay: input shield, cursor canvas, control bar (speed, music, End) and the speed menu
  S.shield = mk('div', { id: 'sw-shield', 'aria-hidden': 'true' });
  S.cvs = mk('canvas', { id: 'sw-canvas', 'aria-hidden': 'true' });
  S.bar = mk('div', { id: 'sw-bar', role: 'group', 'aria-label': 'Intro controls' });
  S.bar.innerHTML = '<span class="sw-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span id="sw-clock">0:00</span>' +
    '<button id="sw-spd" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="sw-menu" aria-label="Playback speed, 1 times" title="Playback speed"><span class="sw-sp">1×</span></button>' +
    '<button id="sw-mus" type="button" aria-label="Pause music" title="Pause music"><span class="sw-ic">' + IC_PAUSE + '</span><span class="sw-ml">Music</span></button>' +
    '<button id="sw-end" type="button" aria-label="End the intro"><span class="sw-sq" aria-hidden="true"></span>End</button><span class="sw-meter" aria-hidden="true"><i></i></span>';
  S.menu = mk('div', { id: 'sw-menu', role: 'menu', 'aria-label': 'Playback speed', hidden: '' });
  S.menu.innerHTML = SPEEDS.map(v => (v === .5 ? '<i class="sw-div" aria-hidden="true"></i>' : '') +
    '<button type="button" role="menuitemradio" data-v="' + v + '" aria-checked="' + (v === 1) + '" aria-label="' + (v < 0 ? 'Rewind ' + Math.abs(v) + ' times' : v + ' times') + '">' + fmtSp(v) + '</button>').join('');
  BODY.append(S.shield, S.cvs, S.bar, S.menu);
  S.end = S.bar.querySelector('#sw-end'); S.clock = S.bar.querySelector('#sw-clock'); S.meter = S.bar.querySelector('.sw-meter i');
  S.spd = S.bar.querySelector('#sw-spd'); S.spdTxt = S.spd.firstChild; S.mus = S.bar.querySelector('#sw-mus'); S.musIc = S.mus.firstChild;
  if (!musicOk()) S.bar.classList.add('sw-nomusic');
  refreshMenu();
  const rc = S.cvs.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  S.vw = rc.width; S.vh = rc.height;
  S.cvs.width = Math.round(S.vw * d); S.cvs.height = Math.round(S.vh * d);
  S.ctx = S.cvs.getContext('2d'); S.ctx.setTransform(d, 0, 0, d, 0, 0);
  // pacing (show seconds at 1x). Opening: the page stays put while the swarm builds the first screen, i.e. whatever
  // pick() may build while the page is still at the top. Then the page scrolls at SCROLL_SPEED (never faster than the
  // swarm can keep up with); the cursors speed up as far as needed to stay ahead of it.
  S.N = innerWidth >= 1000 ? 8 : innerWidth >= 640 ? 6 : 4;
  let eHero = 0, eRest = 0;
  for (const t of tasks) { t.est = estimate(t); t.hero = t.fixed || t.y <= S.vh * 1.03; if (t.hero) eHero += t.est; else eRest += t.est; }
  S.heroLeft = eHero;
  const dur = audio && isFinite(audio.duration) ? audio.duration : 0;
  const floor = Math.max(8, eRest * .55 / (S.N * .8));                       // the least time the swarm needs for the rest of the page
  const speed = Math.min(SCROLL_SPEED, S.vh * .2);                           // short screens (a phone held sideways) scroll slower
  let W = clamp(S.maxY / speed, floor, Math.max(floor, 100));                // seconds of scrolling
  if (dur >= 45 && dur <= 120 && dur - OPENING - TAIL < W) W = Math.max(floor, dur - OPENING - TAIL); // a short song: end together with it
  S.T = OPENING + W + TAIL;
  S.base = S.maxY / W;
  S.k = clamp(S.N * W * .62 / Math.max(1, eRest), .5, 1);
  S.cursors = makeCursors(S.N, theme);
  S.fadeEls = [...BODY.children].filter(e => e.matches('#header, #hero, #main'));
  for (const e of S.fadeEls) e.classList.add('sw-fade');
  const on = (tg, ty, fn, o) => { tg.addEventListener(ty, fn, o); S.off.push(() => tg.removeEventListener(ty, fn, o)); };
  const stop = e => e.preventDefault();
  on(window, 'keydown', onKey, true); on(window, 'wheel', stop, { passive: false }); on(window, 'touchmove', stop, { passive: false });
  on(window, 'resize', onResize);
  on(DOC, 'visibilitychange', onVis); on(S.end, 'click', () => endRun(false));
  on(S.spd, 'click', () => (S.menuOpen ? closeMenu(false) : openMenu()));
  on(S.mus, 'click', toggleMusic);
  on(S.menu, 'click', e => { const b = e.target.closest('button[data-v]'); if (b && !b.disabled) { setSpeed(+b.dataset.v); closeMenu(true); } });
  on(S.shield, 'pointerdown', () => closeMenu(false));
  S.end.focus({ preventScroll: true });
  S.raf = requestAnimationFrame(frame);
}
function onKey(e) {
  if (!S) return;
  if (e.key === 'Escape') { e.preventDefault(); if (S.menuOpen) closeMenu(true); else endRun(false); return; } // Esc closes the menu first
  if (e.key === 'Tab') { e.preventDefault(); cycleFocus(e.shiftKey ? -1 : 1); return; }
  const inUi = S.bar.contains(e.target) || S.menu.contains(e.target);
  if (inUi && (e.key === 'Enter' || e.key === ' ')) return;
  if (S.menuOpen && inUi && e.key.startsWith('Arrow')) { e.preventDefault(); cycleFocus(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1); return; }
  if (SCROLL_KEYS.has(e.key)) e.preventDefault();
}
function onResize() { // a new width changes the layout (stop and hand the page back); a new height (phone toolbars) only resizes the overlay
  if (!S) return;
  if (Math.abs(innerWidth - S.w0) > 48) { abort(); return; } // a few px of jitter (phone zoom-to-fit) is fine, a real new width is not
  closeMenu(false); // its position depends on the bar
  const rc = S.cvs.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  if (rc.width === S.vw && rc.height === S.vh) return;
  S.vw = rc.width; S.vh = rc.height;
  S.cvs.width = Math.round(S.vw * d); S.cvs.height = Math.round(S.vh * d);
  S.ctx.setTransform(d, 0, 0, d, 0, 0);
  S.maxY = Math.max(0, ROOT.scrollHeight - innerHeight);
}
function onVis() { // a hidden tab freezes the show and the song together
  if (!S) return;
  S.paused = DOC.hidden; if (!DOC.hidden) S.last = 0;
  if (S.stage === 'outro') { if (DOC.hidden && audio) { try { audio.pause(); } catch (e) {} } return; } // the song is already fading out
  syncAudio(false);
}
function endRun(natural) {
  if (!S || S.stage === 'outro') return;
  closeMenu(false);
  if (natural) {
    settleAll(); S.stage = 'outro'; S.stageT = 0; S.bar.classList.add('sw-out'); S.menu.hidden = true;
    try { if (audio) audio.playbackRate = 1; } catch (e) {} // the song fades out at its normal tempo
    stopMusic(2.4); return;
  }
  stopMusic(.5); finalize();
}
function abort() { stopMusic(.4); if (S) finalize(); else { ROOT.classList.remove('sw-run'); busy = false; } }
function finalize() { // hand the untouched page back
  if (!S) return;
  const s = S;
  cancelAnimationFrame(s.raf); s.off.forEach(f => f());
  settleAll();
  if (HAS_HL) CSS.highlights.delete('sw-hide');
  for (const t of s.tasks) clean(t.el);
  for (const g of s.grads) clean(g);
  for (const e of s.fadeEls) clean(e);
  s.cvs.remove(); s.shield.remove(); s.bar.remove(); s.menu.remove();
  ROOT.classList.remove('sw-run');
  S = null; busy = false;
  try { btn.focus({ preventScroll: true }); } catch (e) {}
}
function start() {
  if (busy) return; busy = true;
  startMusic(); // first thing, inside the click: browsers only allow audio started by a gesture
  let ran = false;
  const go = () => { if (ran) return; ran = true; try { launch(); } catch (e) { console.error('[intro]', e); abort(); } };
  if (DOC.fonts && DOC.fonts.status === 'loading') { DOC.fonts.ready.then(go); setTimeout(go, 700); } else go();
}

initAudio();
btn.addEventListener('click', start);
window.swarmIntro = { start, end: () => endRun(false), get audio() { return audio; }, get running() { return !!S; },
  get speed() { return S ? S.speed : 1; }, setSpeed, toggleMusic };
if (window.__INTRO_TEST) { // test-only hooks (never set on the live site)
  window.swarmIntro.t = {
    get S() { return S; }, seek: tau => replayTo(tau),
    sig: () => S.tasks.map(t => (t.el.classList.contains('sw-off') ? 1 : 0) + '|' + t.el.style.clipPath + '|' +
      (t.text ? t.text.nodes.map(n => (n.range ? n.range.startOffset + '-' + n.range.endOffset : 'x') + (n.grad ? (n.grad.classList.contains('sw-off') ? 'h' : 's') : '')).join(',') : '')).join(';'),
  };
}
})();
