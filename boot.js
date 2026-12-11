// Starts the marbling tray once three.js is in, warms it up (compile + first frame) before the loader lifts.
import { Tray, storyOps } from './tray.js';
const SV = window.SV;
const H = document.documentElement;
SV.milestone('three');
try {
  const canvas = document.getElementById('tray');
  const wrap = canvas.parentElement;
  const phone = matchMedia('(max-width: 899px)').matches;
  const portrait = true; // the comb always runs toward you, so it is seen face-on (a side-on pass read as a stick)
  const lowMem = (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.connection && navigator.connection.saveData);
  // 11 Dec (Quest 3S: pixel lines across the headset while scrolling): headsets and tablets report a desktop width but have a mobile GPU,
  // so they get a screen-sized marbling texture, a lower pixel ratio and ~30 fps marbling repaints while scrolling
  const mobileGpu = phone || /Android|Mobile|Quest|OculusBrowser|Pacific/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  const tray = new Tray(canvas, { phone, mobileGpu, portrait, night: H.getAttribute('data-theme') === 'night', dpr: lowMem ? 1 : mobileGpu ? 1.25 : 1.5 });
  let visible = true, lost = false, drift = 0, lastStory = '';
  new IntersectionObserver(es => { visible = es[0].isIntersecting; }, { rootMargin: '25% 0px' }).observe(wrap);
  document.addEventListener('visibilitychange', () => { if (document.hidden) visible = false; });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; SV.trayFailed(new Error('context lost')); });

  // the story: three comb passes + curls, scrubbed by scroll (pure functions of progress, so it rewinds exactly)
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t; };
  function story(P){
    const t1 = sm(0.16, 0.44, P), t2 = sm(0.46, 0.70, P), t3 = sm(0.73, 0.95, P);
    const key = t1.toFixed(4) + t2.toFixed(4) + t3.toFixed(4);
    if (key === lastStory) return;
    lastStory = key;
    const s = storyOps(tray.W, tray.H, t1, t2, t3, tray.portrait, tray.combHalf);
    tray.setScrollOps(s.ops);
    if (!tray.took && !dragging) {
      if (s.comb) { tray.comb.tx = s.comb.x; tray.comb.ty = s.comb.y; tray.comb.ta = s.comb.a; tray.comb.tlift = s.comb.lift; }
      else tray.comb.tlift = 1;
    }
  }

  // comb it yourself: horizontal drags on phones (vertical still scrolls the page), any direction with a mouse
  let dragging = false, last = null, sx = 0, sy = 0, decided = false;
  const toNdc = e => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1]; };
  canvas.addEventListener('pointerdown', e => {
    const [nx, ny] = toNdc(e); const h = tray.hit(nx, ny); if (!h || !h.inside) return;
    dragging = true; decided = e.pointerType === 'mouse'; last = h; sx = e.clientX; sy = e.clientY;
    if (decided) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    if (!decided) { const dx = Math.abs(e.clientX - sx), dy = Math.abs(e.clientY - sy); if (dx + dy < 8) return; if (dy > dx) { dragging = false; return; } decided = true; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} }
    const [nx, ny] = toNdc(e); const h = tray.hit(nx, ny); if (!h) return;
    h.x = Math.min(tray.W + 0.05, Math.max(-0.05, h.x)); h.y = Math.min(tray.H + 0.05, Math.max(-0.05, h.y));
    tray.stroke(last, h); last = h;
    if (!SV.combed) { SV.combed = true; document.getElementById('trayHint').classList.add('gone'); document.getElementById('freshBtn').hidden = false; }
  });
  const end = () => { if (!dragging) return; dragging = false; tray.endStroke(); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); canvas.addEventListener('lostpointercapture', end);
  document.getElementById('freshBtn').addEventListener('click', () => { tray.freshInk(); lastStory = ''; });
  // the view leans a touch toward the pointer (desktop) for depth
  if (matchMedia('(hover:hover) and (pointer:fine)').matches) window.addEventListener('pointermove', e => { tray.setLook((e.clientX / innerWidth - 0.5) * 2, (e.clientY / innerHeight - 0.5) * 2); }, { passive: true });

  let acc = 0, storyAcc = 1;
  SV.tray = {
    size: () => tray.size(),
    setNight: on => tray.setNight(on),
    update(dt, P){
      if (lost) return;
      storyAcc += dt;
      if (!mobileGpu || storyAcc >= 1 / 30) { story(P); storyAcc = 0; }
      if (!visible) return;
      const moving = tray.tick(dt);
      drift += dt; acc += dt;
      // still bath: redraw ~24 fps for the window light drifting slowly on the surface; moving: every frame
      if (moving || acc > 1 / 24) { tray.render(); acc = 0; }
    }
  };
  // warm up: compile every shader and draw the first frame before the loader lifts
  tray.size(); story(0); tray.tick(0.016); tray.renderer.compile(tray.scene, tray.camera); tray.render();
  SV.milestone('tray');
  // print a marbled chip for each service from the same shader
  const chipPasses = seed => (W, Hh) => {
    const r = n => ((Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
    const kind = seed % 4; // stone, combed, feathered, curled: every service its own sheet
    const s = storyOps(W, Hh, kind > 0 ? 1 : 0, kind > 1 ? 1 : 0, kind === 3 || kind === 0 ? 0.9 : 0, r(7) > 0.5, 0);
    s.ops.forEach(o => { if (o.type === 1) { o.s = 0.12 + r(3) * 0.1; o.z *= 0.8; } if (o.type === 2) { o.x = 0.3 + r(4) * 0.4; o.y = 0.3 + r(5) * 0.4; } });
    return s.ops;
  };
  document.querySelectorAll('.chip').forEach(c => {
    const seed = +c.dataset.seed, size = 144;
    const img = tray.chip(seed, size, size, chipPasses(seed));
    c.width = size; c.height = size; c.getContext('2d').drawImage(img, 0, 0);
  });
  SV.milestone('chips');
  if (SV.onTrayReady) SV.onTrayReady();
} catch (err) {
  SV.trayFailed(err);
}
