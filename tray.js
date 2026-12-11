// Salon Venice: the marbling tray.
// Ink is computed exactly: every drop, comb pass and curl is an invertible map (closed-form marbling, after
// Aubrey Jaffer's mathematical marbling). Each pixel walks the operations backwards to find which drop of ink it
// came from, so edges stay crisp at any size and scrolling back un-combs the ink exactly.
import * as THREE from './three.module.min.js';

const MAXOPS = 72;
// their card's inks (sRGB): deep teal, teal, aqua, white, gold, near-black teal, pale mist. The shader works in linear light.
export const PAL_HEX = ['#0d5d5b','#2e8781','#a6d4cd','#f7f8f5','#c39b52','#06393a','#dbeae6'];
const lin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const PAL = PAL_HEX.map(h => [1, 3, 5].map(i => lin(parseInt(h.substr(i, 2), 16) / 255)));

const patternFrag = /* glsl */`
precision highp float;
uniform vec4 uA[${MAXOPS}]; uniform vec4 uB[${MAXOPS}]; uniform vec4 uC[${MAXOPS}];
uniform int uN; uniform vec2 uSize; uniform vec3 uPal[7]; uniform sampler2D uBase; uniform float uHasBase;
varying vec2 vUv;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1,0)), f.x), mix(hash12(i + vec2(0,1)), hash12(i + vec2(1,1)), f.x), f.y); }
vec2 combInv(vec2 q, vec4 A, vec4 B, vec4 C){
  // A: point on line, direction M. B: z (shift), s (tooth spacing, 0 = one tine), lambda. C: comb position along M, ramp, half width (0 = endless)
  vec2 M = A.zw; vec2 N = vec2(-M.y, M.x);
  float sd = dot(q - A.xy, N);
  float dn = abs(sd);
  if (B.y > 0.0) dn = abs(sd - B.y * floor(sd / B.y + 0.5));
  float across = B.z / (dn + B.z);
  if (C.z > 0.0) across *= 1.0 - smoothstep(C.z, C.z + B.y * 0.6 + 0.02, abs(sd));
  float k = B.x * across;
  if (k < 1e-5) return q;
  vec2 p = q;
  for (int j = 0; j < 7; j++) {
    float u = dot(p - A.xy, M);
    float S = smoothstep(-C.y * 0.5, C.y * 0.5, C.x - u);
    p = q - M * k * S;
  }
  return p;
}
void main(){
  vec2 p = vUv * uSize;
  float col = -1.0; vec2 pq = vec2(0.0);
  for (int i = ${MAXOPS - 1}; i >= 0; i--) {
    if (i >= uN) continue;
    vec4 A = uA[i]; vec4 B = uB[i]; vec4 C = uC[i];
    if (B.w < 0.5) {
      float r = A.z * B.x; vec2 q = p - A.xy; float d2 = dot(q, q); float r2 = r * r;
      if (d2 < r2) { col = A.w; pq = q / max(A.z, 1e-4); break; }
      if (r2 > 0.0) p = A.xy + q * sqrt(1.0 - r2 / d2);
    } else if (B.w < 1.5) {
      p = combInv(p, A, B, C);
    } else if (B.w > 2.5) {
      // a drop laid as rings (several drops at one centre): one op, same push as a single drop of the total size
      float r = A.z * B.x; vec2 q = p - A.xy; float d2 = dot(q, q); float r2 = r * r;
      if (d2 < r2) {
        float f = sqrt(d2) / max(r, 1e-5);
        float band = f > B.y ? 0.0 : f > B.z ? 1.0 : f > C.x ? 2.0 : 3.0;
        col = mod(floor(A.w / pow(8.0, band)), 8.0); pq = q / max(A.z, 1e-4); break;
      }
      if (r2 > 0.0) p = A.xy + q * sqrt(1.0 - r2 / d2);
    } else {
      vec2 q = p - A.xy; float d = length(q);
      float a = -A.z * exp(-d * d / (A.w * A.w));
      float c = cos(a), s = sin(a);
      p = A.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    }
  }
  vec4 o;
  if (col < -0.5) {
    if (uHasBase > 0.5) o = texture2D(uBase, clamp(p / uSize, 0.0, 1.0));
    else o = vec4(uPal[6], 0.0);
  } else {
    int ci = int(col + 0.5);
    vec3 c = uPal[0];
    for (int k = 0; k < 7; k++) if (k == ci) c = uPal[k];
    // pigment is never perfectly even: a slow density variation carried along with the ink (smooth, no speckle)
    float dens = vnoise(pq * 2.3 + col * 3.7) * 0.6 + vnoise(pq * 5.1 - col) * 0.4;
    c *= 0.93 + 0.12 * dens;
    o = vec4(c, ci == 4 ? 1.0 : 0.0);
  }
  gl_FragColor = o;
}`;

const surfaceVert = /* glsl */`
varying vec2 vUv; varying vec3 vW;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const surfaceFrag = /* glsl */`
precision highp float;
uniform sampler2D uInk; uniform vec2 uSize; uniform float uNight; uniform float uTime;
uniform vec3 uLamp; uniform vec4 uComb; uniform float uCombLift;
varying vec2 vUv; varying vec3 vW;
float box(vec2 p, vec2 b, float soft){ vec2 d = abs(p) - b; float o = length(max(d,0.0)) + min(max(d.x,d.y),0.0); return 1.0 - smoothstep(-soft, soft, o); }
void main(){
  vec4 ink = texture2D(uInk, vUv);
  vec3 base = ink.rgb; float metal = ink.a;
  vec3 V = normalize(cameraPosition - vW);
  vec3 R = reflect(-V, vec3(0.0,1.0,0.0));
  float fres = 0.02 + 0.98 * pow(1.0 - max(V.y, 0.0), 5.0);
  // DAY: north window above and behind the tray, seen in the bath
  float wt = (2.6 - vW.y) / max(R.y, 0.05);
  vec2 wh = vW.xz + R.xz * wt;
  float drift = 0.06 * sin(uTime * 0.11);
  float win = box(wh - vec2(-0.4 + drift, -2.1), vec2(1.9, 0.8), 0.6);
  float bars = 1.0 - 0.55 * box(vec2(fract((wh.x + 0.4 - drift) / 0.75) - 0.5, wh.y + 2.1), vec2(0.018, 0.55), 0.02);
  vec3 sky = mix(vec3(0.80,0.86,0.86), vec3(1.0), win * bars);
  vec3 dayDiffuse = base * (0.93 + 0.07 * win);
  vec3 day = dayDiffuse * (1.0 - metal * 0.35) + sky * fres * (1.0 - metal) * 1.7;
  vec3 goldSpec = base * (0.55 + 0.9 * win * bars) + vec3(1.0,0.9,0.7) * win * 0.25;
  day = mix(day, goldSpec, metal * 0.85);
  // EVENING: one warm station lamp pooling on the tray
  vec3 L = uLamp - vW; float ld = length(L); L /= ld;
  float pool = exp(-pow(length(vW.xz - uLamp.xz) / 0.62, 2.0));
  vec3 lampC = vec3(1.0, 0.72, 0.42);
  vec3 H = normalize(L + V);
  float spec = pow(max(H.y, 0.0), 260.0);
  float specM = pow(max(H.y, 0.0), 38.0);
  vec3 night = base * (0.09 + 1.0 * pool * lampC);
  night += lampC * spec * 0.55 * (1.0 - metal);
  night = mix(night, base * lampC * (0.18 + 1.9 * pool) + lampC * specM * 1.2, metal);
  vec3 c = mix(day, night, uNight);
  // meniscus: the bath climbs the enamel wall and catches light along the edge
  vec2 e = min(vUv, 1.0 - vUv) * uSize;
  float ed = min(e.x, e.y);
  c *= 0.86 + 0.14 * smoothstep(0.0, 0.035, ed);
  c += mix(vec3(0.22), lampC * 0.35 * pool, uNight) * (1.0 - smoothstep(0.0, 0.006, ed));
  // the comb's soft shadow on the bath
  vec2 cp = vW.xz - uComb.xy - vec2(0.05, 0.07) * (1.0 + uCombLift * 3.0);
  float ca = uComb.z; vec2 cr = vec2(cos(ca) * cp.x + sin(ca) * cp.y, -sin(ca) * cp.x + cos(ca) * cp.y);
  float sh = box(cr, vec2(uComb.w, 0.025), 0.05 + uCombLift * 0.25) * (1.0 - uCombLift * 0.7);
  c *= 1.0 - sh * mix(0.28, 0.5, uNight);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

function rng(seed){ let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The ink laid in the bath: stones of teal with thin gold veins (a small gold drop, then a bigger drop pushes it into a ring).
export function layInk(W, H, seed, scale = 1){
  const r = rng(seed), ops = [];
  const cols = Math.max(3, Math.round(W / 0.25)), rows = Math.max(3, Math.round(H / 0.25));
  const cells = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) cells.push([(i + 0.5 + (r() - 0.5) * 0.9) * W / cols, (j + 0.5 + (r() - 0.5) * 0.9) * H / rows]);
  for (let i = cells.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [cells[i], cells[k]] = [cells[k], cells[i]]; }
  // rings from outside in, with where each ring ends (fraction of the radius): their card's teal, aqua, white and thin gold veins
  const recipes = [
    { c: [0, 4, 2, 3], f: [0.8, 0.74, 0.42] }, { c: [1, 3, 0, 0], f: [0.72, 0.5, 0.0] }, { c: [2, 0, 4, 3], f: [0.86, 0.52, 0.47] },
    { c: [5, 1, 2, 2], f: [0.74, 0.38, 0.0] }, { c: [3, 1, 4, 1], f: [0.62, 0.3, 0.24] }, { c: [0, 2, 0, 3], f: [0.7, 0.62, 0.3] },
    { c: [2, 4, 1, 3], f: [0.94, 0.88, 0.5] }, { c: [6, 0, 3, 3], f: [0.8, 0.45, 0.0] }
  ];
  const unit = Math.sqrt(W * H / cells.length) * scale;
  cells.forEach(([x, y], n) => {
    const rec = recipes[Math.floor(r() * recipes.length)];
    const code = rec.c[0] + rec.c[1] * 8 + rec.c[2] * 64 + rec.c[3] * 512;
    ops.push({ type: 3, x, y, r: unit * (0.6 + r() * 0.14), code, f: rec.f, t: 1 });
  });
  // a sprinkle of small drops last, the way a marbler flicks the brush
  const sprinkle = Math.round(cells.length * 0.5);
  for (let i = 0; i < sprinkle; i++) ops.push({ type: 0, x: r() * W, y: r() * H, r: unit * (0.08 + r() * 0.1), c: [4, 3, 0, 2, 4][i % 5], t: 1 });
  return ops;
}

export class Tray {
  constructor(canvas, opts){
    this.canvas = canvas; this.opts = opts;
    const phone = opts.phone;
    this.portrait = opts.portrait;
    this.W = this.portrait ? 1.0 : 1.6; this.H = this.portrait ? 1.34 : 1.0;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: true }); // software-only WebGL (blocklisted GPU) gets the still print: live marbling would stall the page
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.dpr || 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.setClearColor(0x000000, 0);
    this.maxAniso = r.capabilities.getMaxAnisotropy();
    const rtW = phone ? (this.portrait ? 768 : 1024) : opts.mobileGpu ? 1280 : 2048;
    const rtH = Math.round(rtW * this.H / this.W);
    const rtOpts = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false };
    this.rt = new THREE.WebGLRenderTarget(rtW, rtH, rtOpts);
    this.rt.texture.anisotropy = this.maxAniso;
    this.baseRT = new THREE.WebGLRenderTarget(rtW, rtH, rtOpts);
    this.baseRT.texture.anisotropy = this.maxAniso;

    const A = [], B = [], C = [];
    for (let i = 0; i < MAXOPS; i++) { A.push(new THREE.Vector4()); B.push(new THREE.Vector4()); C.push(new THREE.Vector4()); }
    this.pMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: patternFrag,
      uniforms: { uA: { value: A }, uB: { value: B }, uC: { value: C }, uN: { value: 0 }, uSize: { value: new THREE.Vector2(this.W, this.H) },
        uPal: { value: PAL.map(c => new THREE.Vector3(...c)) }, uBase: { value: this.baseRT.texture }, uHasBase: { value: 0 } },
      depthTest: false, depthWrite: false
    });
    this.pScene = new THREE.Scene(); this.pCam = new THREE.Camera();
    this.pScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.pMat));
    // copy material for baking
    this.copyMat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }', uniforms: { t: { value: null } }, depthTest: false });
    this.copyScene = new THREE.Scene(); this.copyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMat));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.portrait ? 34 : 27, 1, 0.05, 30);
    this.buildTray();
    this.buildComb();
    this.buildLights();

    this.ink = layInk(this.W, this.H, 1961);
    this.user = []; this.scrollOps = []; this.took = false;
    this.progress = 0; this.shown = 0;
    this.night = opts.night ? 1 : 0; this.nightTarget = this.night;
    this.look = { x: 0, y: 0, tx: 0, ty: 0 };
    this.comb = { x: 0, y: 0, a: 0, lift: 1, tx: 0, ty: 0, ta: 0, tlift: 1 };
    this.dirty = true; this.visible = true; this.time = 0;
    this.size();
  }

  buildTray(){
    const W = this.W, H = this.H, rim = 0.075, rad = 0.06;
    const rr = (s, w, h, r) => { const x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
    const outer = rr(new THREE.Shape(), W + rim * 2, H + rim * 2, rad + rim);
    const hole = rr(new THREE.Path(), W, H, 0.012);
    outer.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(outer, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 10 });
    g.rotateX(-Math.PI / 2); g.translate(0, -0.045, 0);
    this.enamel = new THREE.MeshPhysicalMaterial({ color: 0xf3f4f1, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.18, sheen: 0 });
    const tray = new THREE.Mesh(g, this.enamel);
    this.scene.add(tray);
    // the bath
    this.sMat = new THREE.ShaderMaterial({ vertexShader: surfaceVert, fragmentShader: surfaceFrag,
      uniforms: { uInk: { value: this.rt.texture }, uSize: { value: new THREE.Vector2(W, H) }, uNight: { value: 0 }, uTime: { value: 0 },
        uLamp: { value: new THREE.Vector3(-0.25, 1.35, -0.1) }, uComb: { value: new THREE.Vector4(9, 9, 0, 0.4) }, uCombLift: { value: 1 } } });
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(W, H), this.sMat);
    surf.rotation.x = -Math.PI / 2; surf.position.y = 0.0;
    this.surface = surf; this.scene.add(surf);
    // soft contact shadow on the page under the tray
    const sc = document.createElement('canvas'); sc.width = 256; sc.height = 256; const x = sc.getContext('2d');
    const grd = x.createRadialGradient(128, 128, 30, 128, 128, 128); grd.addColorStop(0, 'rgba(0,0,0,.55)'); grd.addColorStop(0.55, 'rgba(0,0,0,.22)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grd; x.fillRect(0, 0, 256, 256);
    const st = new THREE.CanvasTexture(sc);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, color: 0x0a2a29, opacity: 0.55 });
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.32, H * 1.3), this.shadowMat);
    sh.rotation.x = -Math.PI / 2; sh.position.set(0.04, -0.062, 0.08); this.scene.add(sh);
  }

  buildComb(){
    // a wide-tooth styling comb in black acetate. Teeth spacing = the tine spacing of the ink passes.
    const n = 9, s = this.toothS = 0.1, L = (n - 1) * s + 0.07, spineH = 0.085, T = 0.15, tw = 0.026;
    const sh = new THREE.Shape();
    const x0 = -L / 2, x1 = L / 2;
    sh.moveTo(x0 + 0.02, spineH); sh.lineTo(x1 - 0.02, spineH); sh.quadraticCurveTo(x1, spineH, x1, spineH - 0.02); sh.lineTo(x1, 0);
    for (let i = n - 1; i >= 0; i--) {
      const cx = -((n - 1) * s) / 2 + i * s;
      const r = cx + tw / 2, l = cx - tw / 2;
      sh.lineTo(Math.min(x1, r + 0.012), 0);
      sh.quadraticCurveTo(r, 0, r - 0.002, -0.02);
      sh.lineTo(r - 0.005, -T + 0.012);
      sh.quadraticCurveTo(cx, -T - 0.006, l + 0.005, -T + 0.012);
      sh.lineTo(l + 0.002, -0.02);
      sh.quadraticCurveTo(l, 0, Math.max(x0, l - 0.012), 0);
    }
    sh.lineTo(x0, 0); sh.lineTo(x0, spineH - 0.02); sh.quadraticCurveTo(x0, spineH, x0 + 0.02, spineH);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, 0, -0.006);
    this.combMat = new THREE.MeshPhysicalMaterial({ color: 0x050606, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.08, metalness: 0, envMapIntensity: 0.55 });
    const m = new THREE.Mesh(g, this.combMat);
    const holder = new THREE.Group(); const tilt = new THREE.Group();
    tilt.add(m); holder.add(tilt);
    m.position.y = T - 0.035; // tips dip just under the bath
    this.combTilt = tilt; this.combObj = holder; this.combHalf = L / 2;
    this.scene.add(holder);
  }

  buildLights(){
    this.hemi = new THREE.HemisphereLight(0xf2f7f6, 0x9aa7a4, 1.25); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6); this.sun.position.set(-1.2, 3, -2.4); this.scene.add(this.sun);
    this.lamp = new THREE.SpotLight(0xffc690, 0, 6, 0.62, 0.8, 1.4); this.lamp.position.set(-0.25, 1.35, -0.1); this.lamp.target.position.set(-0.1, 0, 0.1);
    this.scene.add(this.lamp, this.lamp.target);
    // reflections for the enamel and acetate: a soft room with bright strip lights (day) or one lamp (evening)
    const pm = new THREE.PMREMGenerator(this.renderer);
    const room = (night) => {
      const s = new THREE.Scene();
      const box = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: night ? 0x050909 : 0xd9e2e0, side: THREE.BackSide }));
      s.add(box);
      const strip = (w, h, x, y, z, c) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c })); p.position.set(x, y, z); p.lookAt(0, 0, 0); s.add(p); };
      if (night) { strip(0.9, 0.9, -0.5, 2.8, -0.4, 0xffc58a); strip(4, 0.2, 0, 2.9, 3, 0x2a3a38); }
      else { strip(4, 1.6, -1, 2.2, -4.5, 0xffffff); strip(0.5, 4, 4.5, 2, 0, 0xf4fbfa); strip(5, 0.3, 0, 2.9, 2, 0xffffff); }
      return pm.fromScene(s, 0.02).texture;
    };
    this.envDay = room(false); this.envNight = room(true);
    this.scene.environment = this.night > 0.5 ? this.envNight : this.envDay;
    pm.dispose();
  }

  size(){
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    if (w === this.cw && h === this.ch) return;
    this.cw = w; this.ch = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.frame();
    this.dirty = true;
  }
  frame(){
    // keep the whole tray in view at any aspect, seen from a stylist's height
    // fit the whole tray (rim included) inside the canvas at any aspect: project its corners and back off until they fit
    const cam = this.camera; this.elev = 0.98; // ~56 degrees down
    const hw = this.W * 0.6 + 0.04, hh = this.H * 0.58 + 0.06, pts = []; // tray rim plus most of its soft shadow
    for (const x of [-hw, hw]) for (const z of [-hh, hh]) for (const y of [-0.06, 0.04]) pts.push(new THREE.Vector3(x, y, z));
    let d = 3;
    for (let k = 0; k < 6; k++) {
      cam.position.set(0, Math.sin(this.elev) * d, Math.cos(this.elev) * d); cam.lookAt(0, -0.02, 0.03); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      let m = 0; for (const p of pts) { const v = p.clone().project(cam); m = Math.max(m, Math.abs(v.x), Math.abs(v.y)); }
      d *= m / 0.9;
    }
    this.dist = d;
  }

  // ---- ink operations ----
  setScrollOps(ops){ this.scrollOps = ops; if (!this.took) this.dirty = true; }
  opsList(){ return this.took ? this.user : this.ink.concat(this.scrollOps, this.user); }
  upload(){
    const ops = this.opsList(); const u = this.pMat.uniforms;
    const n = Math.min(ops.length, MAXOPS);
    for (let i = 0; i < n; i++) {
      const o = ops[i];
      if (o.type === 0) { u.uA.value[i].set(o.x, o.y, o.r, o.c); u.uB.value[i].set(o.t, 0, 0, 0); u.uC.value[i].set(0, 0, 0, 0); }
      else if (o.type === 3) { u.uA.value[i].set(o.x, o.y, o.r, o.code); u.uB.value[i].set(o.t, o.f[0], o.f[1], 3); u.uC.value[i].set(o.f[2], 0, 0, 0); }
      else if (o.type === 1) { u.uA.value[i].set(o.x, o.y, o.mx, o.my); u.uB.value[i].set(o.z * o.t, o.s, o.l, 1); u.uC.value[i].set(o.u, o.ramp, o.hw || 0, 0); }
      else { u.uA.value[i].set(o.x, o.y, o.a * o.t, o.R); u.uB.value[i].set(0, 0, 0, 2); u.uC.value[i].set(0, 0, 0, 0); }
    }
    u.uN.value = n;
    u.uHasBase.value = this.took ? 1 : 0;
  }
  renderPattern(){
    this.upload();
    const r = this.renderer; const prevT = r.toneMapping; const prevCS = r.outputColorSpace;
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.setRenderTarget(this.rt); r.render(this.pScene, this.pCam); r.setRenderTarget(null);
    r.toneMapping = prevT; r.outputColorSpace = prevCS;
  }
  bake(){
    // the user takes over the bath: freeze what is there as the new base
    this.renderPattern();
    this.copyMat.uniforms.t.value = this.rt.texture;
    const r = this.renderer; r.setRenderTarget(this.baseRT); r.render(this.copyScene, this.pCam); r.setRenderTarget(null);
    this.took = true; this.user = [];
  }
  freshInk(seed){
    this.took = false; this.user = []; this.ink = layInk(this.W, this.H, seed || (Math.random() * 1e9) | 0); this.dirty = true;
  }

  // pointer on the bath (NDC) -> tray coords
  hit(nx, ny){
    this.ray = this.ray || new THREE.Raycaster();
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const t = -this.ray.ray.origin.y / this.ray.ray.direction.y;
    if (!(t > 0)) return null;
    const p = this.ray.ray.origin.clone().addScaledVector(this.ray.ray.direction, t);
    return { x: p.x + this.W / 2, y: p.z + this.H / 2, inside: Math.abs(p.x) < this.W / 2 && Math.abs(p.z) < this.H / 2 };
  }
  stroke(a, b){
    // one short drag of the comb: a finite comb pass from a to b
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    if (L < 0.004) return;
    if (!this.took) this.bake();
    const mx = dx / L, my = dy / L;
    const last = this.user[this.user.length - 1];
    if (last && last.live && Math.abs(last.mx * mx + last.my * my) > 0.94 && last.u < 0.16) {
      // keep growing the same segment while the comb runs straight
      const ux = b.x - last.x, uy = b.y - last.y; last.u = ux * last.mx + uy * last.my; last.z = Math.max(last.z, last.u * 0.9); last.ramp = Math.max(0.05, last.z * 2.6);
    } else {
      if (last) last.live = false;
      this.user.push({ type: 1, x: a.x, y: a.y, mx, my, z: L * 0.9, t: 1, s: this.toothS, l: 0.012, u: L, ramp: Math.max(0.05, L * 2.6), hw: this.combHalf, live: true });
      if (this.user.length > MAXOPS - 4) { this.bake(); }
    }
    this.comb.tx = b.x - this.W / 2; this.comb.ty = b.y - this.H / 2; this.comb.ta = Math.atan2(my, mx); this.comb.tlift = 0;
    this.dirty = true;
  }
  endStroke(){ const last = this.user[this.user.length - 1]; if (last) last.live = false; this.comb.tlift = 1; this.dirty = true; }

  setNight(on){ this.nightTarget = on ? 1 : 0; this.dirty = true; }
  setLook(x, y){ this.look.tx = x; this.look.ty = y; }

  tick(dt){
    this.time += dt;
    let moving = false;
    const ease = (cur, tgt, k) => { const d = tgt - cur; if (Math.abs(d) < 1e-4) return tgt; moving = true; return cur + d * (1 - Math.exp(-k * dt)); };
    this.night = ease(this.night, this.nightTarget, 2.2);
    this.look.x = ease(this.look.x, this.look.tx, 3); this.look.y = ease(this.look.y, this.look.ty, 3);
    const c = this.comb;
    // a comb never swings round in the bath: a new direction (or a fast flick into the next pass) lifts it out,
    // and a lifted comb goes straight to its next spot, then drops back in
    let turn = c.ta - c.a; while (turn > Math.PI) turn -= Math.PI * 2; while (turn < -Math.PI) turn += Math.PI * 2;
    if (Math.abs(turn) > 0.6) c.lift = Math.max(c.lift, 1);
    if (c.lift > 0.5) { c.x = c.tx; c.y = c.ty; c.a = c.ta; }
    c.lift = ease(c.lift, c.tlift, 7);
    c.x = ease(c.x, c.tx, 14); c.y = ease(c.y, c.ty, 14);
    let da = c.ta - c.a; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2; c.a = Math.abs(da) < 1e-4 ? c.ta : c.a + da * (1 - Math.exp(-10 * dt)); if (Math.abs(da) > 1e-4) moving = true;
    if (this.dirty) { this.renderPattern(); this.dirty = false; moving = true; }
    // camera
    const cam = this.camera, el = this.elev + this.look.y * 0.06, az = this.look.x * 0.12;
    cam.position.set(Math.sin(az) * Math.cos(el) * this.dist, Math.sin(el) * this.dist, Math.cos(az) * Math.cos(el) * this.dist);
    cam.lookAt(0, -0.02, 0.03);
    // comb pose: stands across its direction of travel, teeth leaning back a little as it drags
    const o = this.combObj; o.position.set(c.x, c.lift * 0.3, c.y); o.rotation.set(0, -c.a + Math.PI / 2, 0);
    o.children[0].rotation.x = -0.16 * (1 - c.lift); // lean against the drag
    o.visible = c.lift < 0.55;
    // lights by theme
    const n = this.night;
    this.hemi.intensity = 1.25 * (1 - n) + 0.08 * n; this.sun.intensity = 1.6 * (1 - n);
    this.lamp.intensity = 3.2 * n;
    this.enamel.color.setRGB(0.95 - 0.3 * n, 0.955 - 0.29 * n, 0.945 - 0.27 * n);
    this.scene.environment = n > 0.5 ? this.envNight : this.envDay;
    this.shadowMat.opacity = 0.55 * (1 - n) + 0.85 * n;
    const su = this.sMat.uniforms; su.uNight.value = n; su.uTime.value = this.time;
    su.uComb.value.set(c.x, c.y, -c.a + Math.PI / 2, this.combHalf); su.uCombLift.value = c.lift;
    return moving;
  }
  render(){ this.renderer.render(this.scene, this.camera); }

  // small marbled paper chips for the service list, printed from the same shader
  chip(seed, w = 240, h = 150, passes){
    const saveInk = this.ink, saveScroll = this.scrollOps, saveUser = this.user, saveTook = this.took;
    const u = this.pMat.uniforms; const sz = u.uSize.value.clone();
    const W = 1.0, H = 1.0; u.uSize.value.set(W, H);
    this.ink = layInk(W, H, seed, 0.8); this.scrollOps = passes(W, H); this.user = []; this.took = false;
    const rt = new THREE.WebGLRenderTarget(w * 2, h * 2, { depthBuffer: false });
    this.upload();
    const r = this.renderer; const prevT = r.toneMapping, prevCS = r.outputColorSpace;
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.setRenderTarget(rt); r.render(this.pScene, this.pCam);
    const px = new Uint8Array(w * 2 * h * 2 * 4); r.readRenderTargetPixels(rt, 0, 0, w * 2, h * 2, px);
    r.setRenderTarget(null); r.toneMapping = prevT; r.outputColorSpace = prevCS; rt.dispose();
    this.ink = saveInk; this.scrollOps = saveScroll; this.user = saveUser; this.took = saveTook; u.uSize.value.copy(sz);
    // downsample 2x (crisp, anti-aliased), linear -> sRGB, gold gets a soft sheen
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const id = x.createImageData(w, h);
    const toS = v => { v /= 255; return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); };
    for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) {
      let r0 = 0, g0 = 0, b0 = 0, m = 0;
      for (let k = 0; k < 4; k++) { const sx = X * 2 + (k & 1), sy = (h - 1 - y) * 2 + (k >> 1); const i = (sy * w * 2 + sx) * 4; r0 += px[i]; g0 += px[i + 1]; b0 += px[i + 2]; m += px[i + 3]; }
      const o = (y * w + X) * 4; const sheen = (m / 1020) * (0.85 + 0.3 * (X / w));
      id.data[o] = toS(r0 / 4) * (1 - sheen * 0.1) + sheen * 18; id.data[o + 1] = toS(g0 / 4) + sheen * 8; id.data[o + 2] = toS(b0 / 4); id.data[o + 3] = 255;
    }
    x.putImageData(id, 0, 0);
    this.dirty = true;
    return c;
  }
  dispose(){ this.renderer.dispose(); }
}

// the scroll story: comb passes and curls, each a pure function of its progress t (0..1), so scrolling back un-combs.
// Returns the ink operations and where the comb is (centre coords), so the 3D comb is always where the ink is moving.
export function storyOps(W, H, t1, t2, t3, portrait, combHalf){
  const ops = [], s = 0.1;
  const L = portrait ? H : W;
  const pass = (t, off, dir, z, ramp) => {
    // a comb run along the long axis of the tray, from outside one end to outside the other
    const len = L + 0.6, u = -0.3 + t * len;
    const A = portrait ? { x: W / 2 + off, y: dir > 0 ? 0 : H, mx: 0, my: dir } : { x: dir > 0 ? 0 : W, y: H / 2 + off, mx: dir, my: 0 };
    ops.push({ type: 1, x: A.x, y: A.y, mx: A.mx, my: A.my, z, t: t > 0 ? 1 : 0, s, l: 0.014, u, ramp, hw: combHalf });
    return { x: A.x + A.mx * u - W / 2, y: A.y + A.my * u - H / 2, a: Math.atan2(A.my, A.mx), lift: (u < 0.02 || u > L - 0.02) ? 1 : 0, active: t > 0 && t < 1 };
  };
  const c1 = pass(t1, 0, 1, 0.3, 0.8);
  const c2 = pass(t2, s / 2, -1, 0.17, 0.5);
  const e = t3 * t3 * (3 - 2 * t3);
  ops.push({ type: 2, x: W * 0.32, y: H * 0.38, a: 1.8, R: 0.22, t: e });
  ops.push({ type: 2, x: W * 0.68, y: H * 0.64, a: -1.6, R: 0.2, t: e });
  const comb = c2.active ? c2 : c1.active ? c1 : null;
  return { ops, comb };
}
