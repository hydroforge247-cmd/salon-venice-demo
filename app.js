/* Salon Venice: page behaviour (loader, light switch, scroll story, services, reviews, visit). Works without WebGL. */
(function(){
'use strict';
var D = document, H = D.documentElement;
var SV = window.SV = window.SV || {};
var $ = function(s, r){ return (r || D).querySelector(s); };
var $$ = function(s, r){ return Array.prototype.slice.call((r || D).querySelectorAll(s)); };
// house rule: full motion for everyone, also with reduce-motion switched on by a phone's battery saver
var REDUCED = false;

/* ---------- the same marbling maths as the tray shader, in plain JS (loader dish, chips/poster fallback) ---------- */
var PAL_HEX = ['#0d5d5b','#2e8781','#a6d4cd','#f7f8f5','#c39b52','#06393a','#dbeae6'];
var PAL = PAL_HEX.map(function(h){ return [parseInt(h.substr(1,2),16), parseInt(h.substr(3,2),16), parseInt(h.substr(5,2),16)]; });
function sstep(a, b, x){ var t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function marbleAt(ops, x, y){
  for (var i = ops.length - 1; i >= 0; i--) {
    var o = ops[i];
    if (o.type === 0) {
      var r = o.r * o.t, qx = x - o.x, qy = y - o.y, d2 = qx * qx + qy * qy;
      if (d2 < r * r) return o.c;
      if (r > 0) { var f = Math.sqrt(1 - r * r / d2); x = o.x + qx * f; y = o.y + qy * f; }
    } else if (o.type === 1) {
      var Nx = -o.my, Ny = o.mx, sd = (x - o.x) * Nx + (y - o.y) * Ny, dn = Math.abs(sd);
      if (o.s > 0) dn = Math.abs(sd - o.s * Math.floor(sd / o.s + 0.5));
      var across = o.l / (dn + o.l);
      if (o.hw > 0) across *= 1 - sstep(o.hw, o.hw + o.s * 0.6 + 0.02, Math.abs(sd));
      var k = o.z * o.t * across;
      if (k > 1e-5) {
        var px = x, py = y;
        for (var j = 0; j < 7; j++) { var u = (px - o.x) * o.mx + (py - o.y) * o.my; var S = sstep(-o.ramp * 0.5, o.ramp * 0.5, o.u - u); px = x - o.mx * k * S; py = y - o.my * k * S; }
        x = px; y = py;
      }
    } else {
      var cx = x - o.x, cy = y - o.y, d = Math.sqrt(cx * cx + cy * cy), a = -o.a * o.t * Math.exp(-d * d / (o.R * o.R)), c = Math.cos(a), s = Math.sin(a);
      x = o.x + c * cx - s * cy; y = o.y + s * cx + c * cy;
    }
  }
  return 6;
}
SV.marbleAt = marbleAt; SV.PAL = PAL;
// self-check: a drop pushes a point outward, and the inverse brings it back onto the original ring
(function(){ var ops = [{ type: 0, x: 0, y: 0, r: 0.5, c: 0, t: 1 }, { type: 0, x: 0, y: 0, r: 0.3, c: 3, t: 1 }];
  console.assert(marbleAt(ops, 0.1, 0) === 3 && marbleAt(ops, 0.45, 0) === 0 && marbleAt(ops, 0.7, 0) === 6, 'marbling maths'); })();

function paintMarble(cv, ops, W, Hh, opts){
  opts = opts || {};
  var w = cv.width, h = cv.height, x = cv.getContext('2d'), id = x.createImageData(w, h), d = id.data;
  var round = opts.round;
  for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
    var u = (i + 0.5) / w, v = (j + 0.5) / h, o = (j * w + i) * 4;
    var px = opts.x0 + u * W, py = opts.y0 + v * Hh;
    if (round) { var rr = Math.sqrt(px * px + py * py); if (rr > 1.0) { d[o + 3] = 0; continue; } }
    var c = PAL[marbleAt(ops, px, py)];
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    if (round) { var e = (1.0 - Math.sqrt(px * px + py * py)) * w / 2; if (e < 1.2) d[o + 3] = Math.max(0, e / 1.2) * 255; }
  }
  x.putImageData(id, 0, 0);
}
SV.paintMarble = paintMarble;

/* ---------- loader: one drop of ink per real milestone, then a comb tooth draws through ---------- */
var steps = ['dom', 'fonts', 'logo', 'three', 'tray', 'chips', 'images'];
var doneSteps = {}, real = 0, shown = 0, loaderStart = performance.now(), loaderOut = false;
var ldCv = $('#ldCanvas'), ldNum = $('#ldNum');
var dish = [
  { type: 0, x: 0, y: 0.05, r: 0.62, c: 0 }, { type: 0, x: -0.05, y: 0, r: 0.5, c: 3 }, { type: 0, x: 0.08, y: -0.04, r: 0.2, c: 4 },
  { type: 0, x: 0, y: 0.02, r: 0.44, c: 1 }, { type: 0, x: -0.32, y: 0.36, r: 0.25, c: 2 }, { type: 0, x: 0.36, y: -0.3, r: 0.22, c: 2 },
  { type: 0, x: 0.02, y: 0, r: 0.3, c: 3 }, { type: 0, x: 0.03, y: -0.02, r: 0.12, c: 4 }, { type: 0, x: 0, y: 0, r: 0.2, c: 0 }
];
dish.forEach(function(o){ o.t = 0; o.start = -1; });
var dishComb = { type: 1, x: 0, y: -1.25, mx: 0, my: 1, z: 0.62, t: 1, s: 0, l: 0.07, u: -0.4, ramp: 1.2, hw: 0 };
var combStart = -1;
function sizeLoader(){ if (!ldCv) return; var s = ldCv.clientWidth || 220, dpr = Math.min(window.devicePixelRatio || 1, 2); ldCv.width = Math.round(s * dpr); ldCv.height = Math.round(s * dpr); }
sizeLoader();
SV.milestone = function(name){ if (doneSteps[name]) return; doneSteps[name] = 1; real = Object.keys(doneSteps).length / steps.length; };
function loaderFrame(now){
  if (loaderOut) return;
  // shown % never runs ahead of the real work, and never flashes through in a blink
  var target = Math.min(real, (now - loaderStart) / 1600);
  shown += (target - shown) * 0.12; if (target - shown < 0.004) shown = target;
  ldNum.textContent = Math.round(shown * 100);
  var want = Math.ceil(shown * dish.length - 0.001), moving = false;
  for (var i = 0; i < dish.length; i++) {
    var o = dish[i];
    if (i < want && o.start < 0) o.start = now;
    if (o.start >= 0) { var t = Math.min(1, (now - o.start) / 650); var e = 1 - Math.pow(1 - t, 3); if (o.t !== e) { o.t = e; moving = true; } }
  }
  var ops = dish.slice();
  var allIn = shown >= 0.999 && dish[dish.length - 1].t >= 1;
  if (allIn) {
    if (combStart < 0) combStart = now;
    var ct = Math.min(1, (now - combStart) / 900); var ce = ct * ct * (3 - 2 * ct);
    dishComb.u = -0.4 + ce * 3.2; ops.push(dishComb); moving = true;
    if (ct >= 1 && now - combStart > 1050) { finishLoader(); }
  }
  if (moving || !ldCv._painted) { paintMarble(ldCv, ops, 2, 2, { x0: -1, y0: -1, round: true }); ldCv._painted = true; }
  requestAnimationFrame(loaderFrame);
}
function finishLoader(){
  if (loaderOut) return; loaderOut = true;
  var L = $('#loader'); L.classList.add('out'); H.classList.remove('pg-loading');
  SV.loaded = true; if (SV.onLoaded) SV.onLoaded();
  setTimeout(function(){ L.hidden = true; }, 700);
}
requestAnimationFrame(loaderFrame);
setTimeout(function(){ steps.forEach(SV.milestone); }, 60000); // safety net for a broken connection only
SV.milestone('dom');
if (D.fonts && D.fonts.ready) {
  Promise.race([Promise.all([D.fonts.load('400 40px Cardo'), D.fonts.load('italic 400 20px Cardo'), D.fonts.load('600 16px "Albert Sans"')]), new Promise(function(r){ setTimeout(r, 6000); })]).then(function(){ SV.milestone('fonts'); });
} else SV.milestone('fonts');
function decodeAll(urls, cap){
  return Promise.race([Promise.all(urls.map(function(u){ var im = new Image(); im.src = u; return (im.decode ? im.decode() : Promise.resolve()).catch(function(){}); })), new Promise(function(r){ setTimeout(r, cap); })]);
}
decodeAll(['img/mono-teal.svg', 'img/mono-gold.svg', 'img/word.svg'].map(function(u){ return SV.asset ? SV.asset(u) : u; }), 8000).then(function(){ SV.milestone('logo'); });
// every <img> on the page (none of the site needs more than the logo masks, which are CSS masks)
decodeAll($$('img[src]').map(function(i){ return i.currentSrc || i.src; }), 4000).then(function(){ SV.milestone('images'); });
SV.trayFailed = function(err){
  if (err) console.warn('Tray falls back to a still print:', err && err.message);
  var cv = $('#tray'), poster = $('#trayPoster');
  cv.hidden = true; poster.hidden = false;
  var w = poster.clientWidth || 360, h = poster.clientHeight || 360, s = Math.min(w, h) * 0.86;
  poster.width = Math.round(w); poster.height = Math.round(h);
  var tmp = D.createElement('canvas'); tmp.width = Math.round(s); tmp.height = Math.round(s);
  var ink = [], r = 1961;
  for (var j = 0; j < 4; j++) for (var i = 0; i < 4; i++) { r = (r * 16807) % 2147483647; var cx = (i + 0.5) / 4 + ((r / 2147483647) - 0.5) * 0.15, cy = (j + 0.5) / 4; [0, 4, 2, 3].forEach(function(c, k){ ink.push({ type: 0, x: cx, y: cy, r: (c === 4 ? 0.06 : 0.14 - k * 0.025), c: c, t: 1 }); }); }
  ink.push({ type: 1, x: 0, y: 0.5, mx: 1, my: 0, z: 0.25, t: 1, s: 0.12, l: 0.015, u: 2, ramp: 0.6, hw: 0 });
  paintMarble(tmp, ink, 1, 1, { x0: 0, y0: 0 });
  var px = poster.getContext('2d'); px.clearRect(0, 0, w, h); px.save(); px.shadowColor = 'rgba(8,50,48,.35)'; px.shadowBlur = 30; px.shadowOffsetY = 14;
  px.fillStyle = '#f3f4f1'; px.fillRect((w - s) / 2 - 12, (h - s) / 2 - 12, s + 24, s + 24); px.restore(); px.drawImage(tmp, (w - s) / 2, (h - s) / 2);
  $$('.chip').forEach(function(c, n){ c.width = 144; c.height = 144; var o = ink.slice(); o.push({ type: 2, x: 0.5, y: 0.5, a: 1 + n * 0.4, R: 0.3, t: 1 }); paintMarble(c, o, 1, 1, { x0: 0, y0: 0 }); });
  ['three', 'tray', 'chips'].forEach(SV.milestone);
  $('#trayHint').hidden = true;
};

/* ---------- day / evening: the comb pulls the new light across in tongues ---------- */
var themeBtn = $('#themeBtn'), metaTheme = D.querySelector('meta[name="theme-color"]');
function applyTheme(t){
  H.setAttribute('data-theme', t);
  try { localStorage.setItem('sv-theme', t); } catch (e) {}
  if (metaTheme) metaTheme.setAttribute('content', t === 'night' ? '#071a1b' : '#f6f7f4');
  if (SV.tray) SV.tray.setNight(t === 'night');
}
function combFrames(W, Hh, fromRight){
  // the wipe edge is a real comb tine profile: every tooth drags a tongue of the new light ahead of the gaps
  var sp = Math.max(46, Math.min(72, W / 12)), lam = sp * 0.12, wid = sp * 0.2, A = Math.min(240, W * 0.4), N = Math.ceil(Hh / 4) + 1, frames = [];
  for (var f = 0; f <= 16; f++) {
    var t = f / 16, X = (W + A + 20) * (1 - t) - 10 * t, pts = [];
    var edge = function(y){ var dn = Math.abs(((y - sp / 2) % sp + sp) % sp - sp / 2); var g = 0.62 * Math.exp(-(dn / wid) * (dn / wid)) + 0.38 * lam / (dn + lam); var x = X - A * g; return fromRight ? x : W - x; };
    if (fromRight) { pts.push((W + A + 40) + 'px 0px', (W + A + 40) + 'px ' + Hh + 'px'); for (var k = N - 1; k >= 0; k--) { var y = Math.min(Hh, k * 4); pts.push(edge(y).toFixed(1) + 'px ' + y + 'px'); } }
    else { pts.push((-A - 40) + 'px 0px', (-A - 40) + 'px ' + Hh + 'px'); for (var k2 = N - 1; k2 >= 0; k2--) { var y2 = Math.min(Hh, k2 * 4); pts.push(edge(y2).toFixed(1) + 'px ' + y2 + 'px'); } }
    frames.push({ clipPath: 'polygon(' + pts.join(',') + ')' });
  }
  return frames;
}
themeBtn.addEventListener('click', function(){
  var next = H.getAttribute('data-theme') === 'night' ? 'day' : 'night';
  themeBtn.classList.remove('combing'); void themeBtn.offsetWidth; themeBtn.classList.add('combing');
  var r = themeBtn.getBoundingClientRect(), fromRight = r.left + r.width / 2 > window.innerWidth / 2;
  if (!D.startViewTransition) { applyTheme(next); return; }
  var vt = D.startViewTransition(function(){ applyTheme(next); });
  vt.ready.then(function(){
    H.animate(combFrames(window.innerWidth, window.innerHeight, fromRight), { duration: 1500, easing: 'cubic-bezier(.5,.05,.3,1)', pseudoElement: '::view-transition-new(root)' });
  }).catch(function(){});
});
if (metaTheme) metaTheme.setAttribute('content', H.getAttribute('data-theme') === 'night' ? '#071a1b' : '#f6f7f4');

/* ---------- phone menu ---------- */
var menuBtn = $('#menuBtn'), sheet = $('#sheet');
function setMenu(open){
  H.classList.toggle('pg-navopen', open); menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  menuBtn.setAttribute('aria-label', open ? 'Close the menu' : 'Open the menu');
  if (open) sheet.removeAttribute('inert'); else sheet.setAttribute('inert', '');
}
menuBtn.addEventListener('click', function(){ setMenu(!H.classList.contains('pg-navopen')); });
D.addEventListener('keydown', function(e){ if (e.key === 'Escape') setMenu(false); });
D.addEventListener('click', function(e){ if (H.classList.contains('pg-navopen') && !sheet.contains(e.target) && !menuBtn.contains(e.target)) setMenu(false); });

/* ---------- every in-page link glides ---------- */
var glide = null;
function glideTo(y){
  var from = window.scrollY, dist = y - from, dur = Math.min(1100, 600 + Math.abs(dist) * 0.06), t0 = performance.now();
  if (glide) glide.stop = true;
  var g = glide = { stop: false };
  var stop = function(){ g.stop = true; };
  window.addEventListener('wheel', stop, { passive: true, once: true }); window.addEventListener('touchstart', stop, { passive: true, once: true });
  (function step(now){
    if (g.stop) return;
    var t = Math.min(1, (now - t0) / dur), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    window.scrollTo({ top: from + dist * e, behavior: 'instant' });
    if (t < 1) requestAnimationFrame(step);
  })(t0);
}
D.addEventListener('click', function(e){
  var a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
  var id = a.getAttribute('href').slice(1), el = id ? D.getElementById(id) : null; if (!el) return;
  e.preventDefault(); setMenu(false);
  var bar = $('#bar').offsetHeight;
  var y = id === 'top' ? 0 : el.getBoundingClientRect().top + window.scrollY - bar - 12;
  glideTo(Math.max(0, y));
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  setTimeout(function(){ el.focus({ preventScroll: true }); }, 900);
});

/* ---------- open now? (South African time, their real hours) ---------- */
var HOURS = { 2: [8, 17], 3: [8, 17], 4: [8, 17], 5: [8, 17], 6: [8, 13] };
var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function saNow(){
  var p = {}; new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date()).forEach(function(x){ p[x.type] = x.value; });
  var wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { d: wd, h: (+p.hour % 24) + (+p.minute) / 60, y: +p.year, m: +p.month, day: +p.day };
}
function statusText(){
  var n = saNow(), today = HOURS[n.d];
  if (today && n.h >= today[0] && n.h < today[1]) return { open: true, text: 'Open now, until ' + today[1] + ':00' };
  for (var k = 0; k < 8; k++) {
    var dd = (n.d + k) % 7, hrs = HOURS[dd];
    if (!hrs) continue;
    if (k === 0 && n.h >= hrs[0]) continue;
    var when = k === 0 ? 'today' : k === 1 ? 'tomorrow' : DAYS[dd];
    return { open: false, text: 'Closed now, opens ' + when + ' at ' + hrs[0] + ':00' };
  }
  return { open: false, text: 'Closed now' };
}
function paintStatus(){
  var s = statusText();
  $$('[data-status]').forEach(function(el){ el.classList.toggle('open', s.open); el.querySelector('span').textContent = s.text; });
  var n = saNow(); $$('#hours tr').forEach(function(tr){ tr.classList.toggle('today', +tr.getAttribute('data-d') === n.d); });
}
paintStatus(); setInterval(paintStatus, 60000);

/* ---------- services + the message composer ---------- */
var chosen = [], svcRows = $$('.svc-row'), askSvc = $('#askSvc'), askDay = $('#askDay'), askTime = $('#askTime'), askName = $('#askName'), askMsg = $('#askMsg'), askWa = $('#askWa');
svcRows.forEach(function(b){
  var name = b.getAttribute('data-svc');
  var pill = D.createElement('button'); pill.type = 'button'; pill.className = 'pill'; pill.textContent = name; pill.setAttribute('aria-pressed', 'false'); pill.setAttribute('data-svc', name);
  askSvc.appendChild(pill);
  var toggle = function(){ var i = chosen.indexOf(name); if (i < 0) chosen.push(name); else chosen.splice(i, 1); sync(); };
  b.addEventListener('click', toggle); pill.addEventListener('click', toggle);
});
var day = null, time = 'morning';
(function buildDays(){
  var n = saNow(), base = Date.UTC(n.y, n.m - 1, n.day), first = null;
  for (var k = 0; k < 8; k++) {
    var dt = new Date(base + k * 864e5), wd = dt.getUTCDay(), hrs = HOURS[wd];
    var b = D.createElement('button'); b.type = 'button'; b.className = 'pill';
    var label = k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : DAYS[wd].slice(0, 3) + ' ' + dt.getUTCDate();
    b.innerHTML = label + (hrs ? '' : '<small>closed</small>');
    var long = DAYS[wd] + ' ' + dt.getUTCDate() + ' ' + dt.toLocaleString('en-ZA', { month: 'long', timeZone: 'UTC' });
    b.setAttribute('data-long', k === 0 ? 'today' : k === 1 ? 'tomorrow (' + long + ')' : long); b.setAttribute('data-wd', wd);
    if (!hrs || (k === 0 && n.h >= hrs[1] - 1)) { b.disabled = true; b.setAttribute('aria-pressed', 'false'); }
    else { b.setAttribute('aria-pressed', 'false'); if (!first) first = b; }
    b.addEventListener('click', function(){ day = this; sync(); });
    askDay.appendChild(b);
  }
  day = first;
})();
$$('.pill', askTime).forEach(function(b){ b.addEventListener('click', function(){ if (b.disabled) return; time = b.getAttribute('data-v'); sync(); }); });
askName.addEventListener('input', sync);
function listJoin(a){ return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
function sync(){
  svcRows.forEach(function(b){ b.setAttribute('aria-pressed', chosen.indexOf(b.getAttribute('data-svc')) >= 0 ? 'true' : 'false'); });
  $$('.pill', askSvc).forEach(function(p){ p.setAttribute('aria-pressed', chosen.indexOf(p.getAttribute('data-svc')) >= 0 ? 'true' : 'false'); });
  $$('.pill', askDay).forEach(function(p){ if (!p.disabled) p.setAttribute('aria-pressed', p === day ? 'true' : 'false'); });
  var sat = day && +day.getAttribute('data-wd') === 6, aft = $('.pill[data-v="afternoon"]', askTime);
  aft.disabled = !!sat; if (sat && time === 'afternoon') time = 'morning';
  $$('.pill', askTime).forEach(function(p){ p.setAttribute('aria-pressed', p.getAttribute('data-v') === time ? 'true' : 'false'); });
  var name = askName.value.trim().replace(/[<>]/g, '');
  var what = chosen.length ? listJoin(chosen.map(function(s){ return s === "Women's haircut" ? 'a haircut' : s.toLowerCase(); })) : 'an appointment';
  var msg = 'Hi Salon Venice' + (name ? ', this is ' + name : '') + '. I would like to ask about ' + what + (day ? ' on ' + day.getAttribute('data-long') : '') + ', in the ' + time + '. Do you have a gap?';
  askMsg.textContent = msg;
  askWa.href = 'https://wa.me/27736116577?text=' + encodeURIComponent(msg);
  var c = $('#svcCount'); c.textContent = chosen.length ? 'has ' + chosen.length + (chosen.length === 1 ? ' service' : ' services') : 'is empty';
}
sync();

/* ---------- map only when asked (no Google request before the tap) ---------- */
$('#mapBtn').addEventListener('click', function(){
  var f = D.createElement('iframe'); f.title = 'Map: Salon Venice, 175 Jan Neethling Rd, Riversdale, Meyerton'; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer-when-downgrade';
  f.src = 'https://www.google.com/maps?q=' + encodeURIComponent('Salon Venice, 175 Jan Neethling Rd, Riversdale, Meyerton') + '&output=embed';
  var m = $('#map'); m.innerHTML = ''; m.appendChild(f);
});

/* ---------- reviews rail: crafted ink-drop arrows, gold vein progress, swipe, drag, keys ---------- */
var rail = $('#rail'), fill = $('#railFill'), prev = $('.drop-arrow.prev'), next = $('.drop-arrow.next');
function railStep(dir){ var card = rail.querySelector('.rv'); var w = card ? card.getBoundingClientRect().width + 14 : 300; rail.scrollBy({ left: dir * w, behavior: 'smooth' }); }
[prev, next].forEach(function(b){ b.addEventListener('click', function(){ railStep(+b.getAttribute('data-dir')); }); });
rail.addEventListener('keydown', function(e){ if (e.key === 'ArrowRight') { e.preventDefault(); railStep(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); railStep(-1); } });
function railPaint(){
  var max = rail.scrollWidth - rail.clientWidth, p = max > 0 ? rail.scrollLeft / max : 1, vis = Math.min(1, rail.clientWidth / rail.scrollWidth);
  fill.style.transform = 'scaleX(' + (vis + (1 - vis) * p).toFixed(3) + ')';
  prev.disabled = rail.scrollLeft < 4; next.disabled = rail.scrollLeft > max - 4;
}
rail.addEventListener('scroll', railPaint, { passive: true });
(function(){ var down = false, sx = 0, sl = 0, moved = 0;
  rail.addEventListener('pointerdown', function(e){ if (e.pointerType !== 'mouse') return; down = true; moved = 0; sx = e.clientX; sl = rail.scrollLeft; rail.classList.add('dragging'); rail.setPointerCapture(e.pointerId); });
  rail.addEventListener('pointermove', function(e){ if (!down) return; moved = Math.abs(e.clientX - sx); rail.scrollLeft = sl - (e.clientX - sx); });
  var up = function(){ if (!down) return; down = false; rail.classList.remove('dragging'); var card = rail.querySelector('.rv'); if (card) { var w = card.getBoundingClientRect().width + 14; rail.scrollTo({ left: Math.round(rail.scrollLeft / w) * w, behavior: 'smooth' }); } };
  rail.addEventListener('pointerup', up); rail.addEventListener('pointercancel', up);
})();

/* ---------- one scroll loop: progress vein, scroll spy, hero chapters, dock, tray ---------- */
var bar = $('#bar'), prog = $('.pg-progress i'), hero = $('#top'), stage = $('.stage'), dock = $('#dock');
var chs = $$('.ch'), steps4 = $$('.ch-steps li'), navLinks = $$('.nav a'), secIds = ['services', 'reviews', 'visit'];
var layout = {}, heroP = 0, heroPs = 0, curCh = -1, lastT = performance.now(), dirty = true;
function measure(){
  layout.vh = window.innerHeight; layout.docH = D.documentElement.scrollHeight;
  layout.heroTop = hero.offsetTop; layout.heroLen = hero.offsetHeight - stage.offsetHeight;
  layout.secs = secIds.map(function(id){ var el = D.getElementById(id); return { id: id, top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight }; });
  if (SV.tray && SV.tray.size) SV.tray.size();
  sizeLoader(); railPaint(); dirty = true;
}
window.addEventListener('resize', function(){ clearTimeout(measure.t); measure.t = setTimeout(measure, 120); });
window.addEventListener('scroll', function(){ dirty = true; }, { passive: true });
function setChapter(i){
  if (i === curCh) return;
  chs.forEach(function(c, k){ var on = k === i; c.classList.toggle('is-on', on); c.classList.toggle('was', k < i); c.setAttribute('aria-hidden', on ? 'false' : 'true'); });
  steps4.forEach(function(s, k){ s.classList.toggle('on', k === i); });
  curCh = i;
  var hint = $('#trayHint'); if (hint && !SV.combed) hint.classList.toggle('gone', i < 3);
}
function frame(now){
  var dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
  if (dirty) {
    dirty = false;
    var y = window.scrollY; // one read pass
    var max = Math.max(1, layout.docH - layout.vh);
    prog.style.transform = 'scaleX(' + Math.min(1, y / max).toFixed(4) + ')';
    bar.classList.toggle('scrolled', y > 8);
    heroP = Math.min(1, Math.max(0, (y - layout.heroTop) / Math.max(1, layout.heroLen)));
    setChapter(heroP < 0.17 ? 0 : heroP < 0.45 ? 1 : heroP < 0.72 ? 2 : 3);
    dock.classList.toggle('show', y > layout.vh * 0.6);
    var mid = y + layout.vh * 0.4, cur = '';
    layout.secs.forEach(function(s){ if (mid >= s.top && mid < s.bottom) cur = s.id; });
    navLinks.forEach(function(a){ if (a.getAttribute('href') === '#' + cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }
  // the ink follows the scroll with a gentle glide (about 9/s), so big flicks do not jump
  heroPs += (heroP - heroPs) * (1 - Math.exp(-9 * dt)); if (Math.abs(heroP - heroPs) < 1e-4) heroPs = heroP;
  if (SV.tray) SV.tray.update(dt, heroPs);
  requestAnimationFrame(frame);
}
SV.onTrayReady = function(){ measure(); };
var rises = [];
$$('.sec-head, .svc li, .rv, .v-main, .ask, .foot-grid > div').forEach(function(el){ el.classList.add('rise'); rises.push(el); });
$$('.svc li').forEach(function(el, i){ el.style.setProperty('--d', i % 2 + Math.floor(i / 2)); });
$$('.rv').forEach(function(el, i){ el.style.setProperty('--d', i); });
if ('IntersectionObserver' in window) {
  var io = new IntersectionObserver(function(es){ es.forEach(function(e){ if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
  rises.forEach(function(el){ io.observe(el); });
} else rises.forEach(function(el){ el.classList.add('in'); });
measure();
requestAnimationFrame(frame);
window.addEventListener('load', measure);
})();
