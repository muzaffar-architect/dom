import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { T, FLOORS, TYPES, ITEMS, SHEETS, PLAN } from './data.js';

const $ = id => document.getElementById(id), P = Math.PI;
const touch = matchMedia('(pointer:coarse)').matches, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const small = touch || Math.min(innerWidth, innerHeight) < 700;
let lang = 'ru'; try { lang = localStorage.getItem('lang') || lang } catch {}
const t = k => T[lang][k] ?? k, nm = o => lang === 'ru' ? o.ru : o.uz;
const V = (x, y, z) => new THREE.Vector3(x, z, -y);            // чертёж -> сцена
document.body.classList.toggle('touch', touch);

// ---------- сцена
let R;
try { R = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' }) }
catch { fail('nogl'); throw new Error('no webgl') }
let dpr = Math.min(devicePixelRatio || 1, small ? 1.75 : 2);
R.setPixelRatio(dpr); R.toneMapping = THREE.NeutralToneMapping; R.toneMappingExposure = 1.12; R.localClippingEnabled = true;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, .08, 420);
const U = { uN: { value: 0 }, uTime: { value: 0 } };
const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
scene.fog = new THREE.Fog(0xb9cbdc, 60, 170);

// небо: градиент и облака, вечером темнеет
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
  vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec3 d;uniform float uN;
  float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
  float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
  void main(){vec3 v=normalize(d);float y=max(v.y,0.);
  vec3 day=mix(vec3(.50,.66,.84),vec3(.075,.21,.50),pow(y,.52));
  vec3 ni=mix(vec3(.21,.185,.215),vec3(.016,.036,.105),pow(y,.42));
  vec2 q=v.xz/(y+.16)*1.15;float c=smoothstep(.50,.80,fb(q+vec2(3.1,1.7)));float s=fb(q*1.9+7.);
  float k=c*smoothstep(.015,.16,y)*.86;
  day=mix(day,mix(vec3(.62,.67,.75),vec3(1.05,1.02,.98),smoothstep(.3,.72,s)),k);ni=mix(ni,vec3(.075,.078,.115),k*.8);
  gl_FragColor=vec4(min(mix(day,ni,uN),1.),1.);
  #include <colorspace_fragment>
  }` });
const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), skyMat); sky.renderOrder = -10; scene.add(sky);

// ---------- материалы: свет заранее просчитан, в реальном времени только отражения
const lin = a => new THREE.Color().setRGB(a[0], a[1], a[2]);
const LK = `
#ifdef LM
 vec3 lA=texture2D(uLd,vL1,-1.).rgb,lB=texture2D(uLn,vL1,-1.).rgb;vec3 liX=mix(lA*lA*uS,lB*lB*uS*1.25,uN);
#else
 vec3 liX=mix(vLd,vLn*1.25,uN);
#endif
 irradiance+=liX*PI;
#if defined(USE_ENVMAP)&&defined(RE_IndirectSpecular)
 radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)
 #ifndef MIR
 *smoothstep(0.,.45,dot(liX,vec3(.4)))
 #endif
 ;
#endif
`;
function lit(par, o) {           // o: {day,night,scale} — карта света, иначе свет в вершинах
  const m = new THREE.MeshStandardMaterial(par);
  m.defines = { ...m.defines, ...(o.day ? { LM: 1 } : { VL: 1 }), ...(o.one ? { ONE: 1 } : {}), ...(par.metalness === 1 ? { MIR: 1 } : {}) };
  m.onBeforeCompile = s => {
    s.uniforms.uN = o.one ? { value: 0 } : U.uN;
    if (o.day) { s.uniforms.uLd = { value: o.day }; s.uniforms.uLn = { value: o.night || o.day }; s.uniforms.uS = { value: o.scale } }
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      #ifdef LM
      attribute vec2 aL1;centroid varying vec2 vL1;
      #else
      attribute vec3 aLd;centroid varying vec3 vLd;centroid varying vec3 vLn;
      #ifndef ONE
      attribute vec3 aLn;
      #endif
      #endif`).replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef LM
      vL1=aL1;
      #else
      vLd=aLd;vLn=aLd;
      #ifndef ONE
      vLn=aLn;
      #endif
      #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uN;
      #ifdef LM
      uniform sampler2D uLd,uLn;uniform float uS;centroid varying vec2 vL1;
      #else
      centroid varying vec3 vLd;centroid varying vec3 vLn;
      #endif`).replace('#include <lights_fragment_maps>', LK).replace('#include <opaque_fragment>', `#include <opaque_fragment>
      #ifdef MIR
      // днём стекло отражает небо и занавески видны слегка, вечером видно, что внутри
      if(metalnessFactor>.9&&roughnessFactor<.1)gl_FragColor.a=mix(.60,.95,pow(1.-abs(dot(normal,normalize(vViewPosition))),2.6))*(1.-.68*uN);
      #endif`);
  };
  m.customProgramCacheKey = () => JSON.stringify(m.defines);
  return m;
}
const MP = { // цвет (линейный), шероховатость, отражение, текстура
  plaster: { c: [.96, .97, .99], r: .8, e: .25, t: 'plaster' }, nbr: { c: [.93, .945, .97], r: .9, e: .1, t: 'plaster' },
  granite: { r: .2, e: .6, t: 'granite' }, roof: { c: [1, 1, 1.02], r: .6, e: .22, t: 'roof' }, marble: { r: .22, e: .7, t: 'marble' }, emper: { r: .3, e: .5, t: 'emper' },
  tile: { r: .75, e: .3, t: 'tile' }, grass: { c: [.95, .95, .95], r: 1, e: 0, t: 'grass' }, lawn: { c: [.92, .92, .92], r: 1, e: 0, t: 'grass' }, road: { r: 1, e: .75, t: 'road', rt: 'roadg' }, curb: { r: .7, e: .3, t: 'curb' },
  frame: { c: [.055, .055, .060], r: .42, e: .6 }, rail: { c: [.07, .066, .062], r: .4, e: .6 }, trim: { c: [.047, .042, .042], r: .45, e: .6 }, gate: { c: [.060, .060, .066], r: .42, e: .6 },
  metal: { c: [.62, .62, .62], r: .25, e: 1, m: 1 }, lamp: { c: [.03, .03, .032], r: .4, e: .6 }, cord: { c: [.5, .49, .47], r: .5, e: .3 }, vent: { c: [.06, .06, .064], r: .3, e: .8 }, drain: { c: [.05, .05, .05], r: .5, e: .4 },
  glass: { c: [.50, .55, .62], r: .02, e: 1.15, m: 1 },
  tarkett: { r: .5, e: .0, t: 'tarkett' }, kafel: { r: .35, e: .0, t: 'kafel' }, fmarble: { r: .3, e: .0, t: 'fmarble' }, smarble: { c: [.9, .9, .9], r: .4, e: 0, t: 'marble' }
};
MP.thin = MP.plaster;
const tl = new THREE.TextureLoader(), tex = {}, wait = [];
let need = 0, got = 0, late = []; const LATE = /_night|^l_[bfm]|tarkett|kafel|fmarble/;
function loadTex(n, srgb, rep = true) {
  if (tex[n]) return tex[n];
  let x;
  if (LATE.test(n)) {            // вечер и этажи догружаются после показа фасада
    x = new THREE.Texture; const go = () => new THREE.ImageLoader().load(`${n}.webp`, im => { x.image = im; x.needsUpdate = true; dirty = 3 });
    late ? late.push(go) : go();
  } else {
    need++; let ok; wait.push(new Promise(r => ok = r));
    x = tl.load(`${n}.webp`, () => { got++; prog(); ok() }, undefined, () => { got++; ok() });
  }
  x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (rep) x.wrapS = x.wrapT = THREE.RepeatWrapping;
  x.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy());
  return tex[n] = x;
}
const S2 = small || R.capabilities.maxTextureSize < 8192 ? '_s' : '';
const LMS = {};
function lmSet(n) {
  if (LMS[n]) return LMS[n];
  const f = x => { const q = loadTex(x + S2, false, false); q.generateMipmaps = true; q.anisotropy = 2; return q };
  return LMS[n] = n.length === 1 ? { day: f('l_' + n), scale: 1.5, one: 1 } : { day: f(`l_${n}_day`), night: f(`l_${n}_night`), scale: 2 };
}
const mats = {}; const envM = [];
function mat(k, lm, clipped, colors) {
  const id = [k, lm || '', clipped ? 1 : 0].join(); if (mats[id]) return mats[id];
  const p = MP[k] || { c: colors[k] || [.5, .5, .5], r: .7, e: 0 };
  const m = lit({ color: lin(p.c || [1, 1, 1]), roughness: p.r, metalness: p.m || 0, map: p.t ? loadTex(p.t, true) : null, roughnessMap: p.rt ? loadTex(p.rt, false) : null }, lm ? lmSet(lm) : { one: clipped === 'one' });
  if (clipped === true) { m.clippingPlanes = [clip]; }
  if (k === 'roof' || k === 'trim') { m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = k === 'trim' ? -2 : -1 }
  if (k === 'glass') { m.transparent = true; m.depthWrite = false }
  if (k === 'road') { m.roughness = 1 }
  m.userData.e = p.e; m.envMapIntensity = p.e; envM.push(m);
  return mats[id] = m;
}

// ---------- загрузка
let doneBytes = 0; const FULL = 4683476;
function prog() { const a = Math.min(1, doneBytes / FULL), b = need ? got / need : 0; $('bar').style.width = Math.round((a * .6 + b * .4) * 100) + '%' }
function fail(k) { $('load').classList.add('bad'); $('loadT').textContent = t(k) }
async function getModel() {
  for (const k of ['plaster', 'granite', 'roof', 'tile', 'road', 'grass', 'curb', 'marble', 'emper']) loadTex(MP[k].t, true); loadTex('roadg', false); lmSet('ext'); lmSet('far');
  const part = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); if (!r.body) return [new Uint8Array(await r.arrayBuffer())];
    const rd = r.body.getReader(), q = []; for (;;) { const { done, value } = await rd.read(); if (done) return q; q.push(value); doneBytes += value.length; prog() } };
  const [D, p1, p2] = await Promise.all([fetch('model.json').then(x => { if (!x.ok) throw new Error(x.status); return x.json() }), part('model1.bin'), part('model2.bin')]);
  const parts = [...p1, ...p2]; D.bin = new Uint8Array(await new Blob(parts).arrayBuffer()); return unpack(D);
}
async function unpack(D) {   // распаковка геометрии
  const gz = D.bin; D.bin = null;
  const s = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), o = new Uint8Array(s.length);
  for (const [at, len, st, dl] of D.z) {
    const n = len / st; for (let b = 0; b < st; b++) for (let i = 0, q = at + b * n, w = at + b; i < n; i++, w += st) o[w] = s[q++];
    if (dl) { const v = dl === 4 ? new Uint32Array(o.buffer, at, n) : new Uint16Array(o.buffer, at, n); for (let i = 1; i < n; i++) v[i] += v[i - 1] }
  }
  D.buf = o.buffer; return D;
}
const G = { house: new THREE.Group, ceil: new THREE.Group, yard: new THREE.Group, far: new THREE.Group, gateL: new THREE.Group, gateR: new THREE.Group, wicket: new THREE.Group, b: new THREE.Group, f: new THREE.Group, m: new THREE.Group, bulbs: new THREE.Group, cur0: new THREE.Group, cur1: new THREE.Group, cur2: new THREE.Group };
const PIV = { gateL: V(-7.80, -5.50, 0), gateR: V(-3.79, -5.50, 0), wicket: V(8.80, -5.44, 0) };
for (const k in G) { scene.add(G[k]); if (PIV[k]) G[k].position.copy(PIV[k]) }
for (const k of 'bfm') G[k].visible = false;

function build(D) {
  const bin = D.buf; D.buf = null;
  const pl = {};
  const arr = (C, a) => new C(bin, a[0], a[1]);
  for (const c of D.chunks) {
    const g = new THREE.BufferGeometry(), A = (n, a, s, norm) => g.setAttribute(n, new THREE.BufferAttribute(a, s, norm));
    A('position', arr(Int16Array, c.p), 4, true); A('normal', arr(Int8Array, c.nn), 4, true);
    if (c.u) A('uv', arr(Float32Array, c.u), 2);
    if (c.u1) A('aL1', arr(Uint16Array, c.u1), 2, true);
    const hf = (n, a) => g.setAttribute(n, new THREE.Float16BufferAttribute(arr(Uint16Array, a), 4));
    if (c.ld) hf('aLd', c.ld); if (c.ln) hf('aLn', c.ln);
    g.setIndex(new THREE.BufferAttribute(arr(c.i32 ? Uint32Array : Uint16Array, c.i), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3, 1.75);
    if (c.set === 'plant') { pl[c.g] = { g, c }; continue }
    const interior = c.set[1] === '_';
    let m;
    if (c.k === 'iglass') m = new THREE.MeshBasicMaterial({ color: 0xcfe0ea, transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide });
    else if (interior) m = mat(c.k, c.set[0] === 'W' ? c.g : null, c.set[0] === 'W' ? false : 'one', D.colors);
    else m = mat(c.k, c.set === 'small' ? null : c.set, c.g === 'house' || c.g === 'ceil' || c.g.startsWith('gate') || c.g === 'wicket', D.colors);
    const o = new THREE.Mesh(g, m), gr = G[c.g];
    o.scale.setScalar(c.s); o.position.set(...c.c); if (PIV[c.g]) o.position.sub(PIV[c.g]);
    o.updateMatrix(); o.matrixAutoUpdate = false; gr.add(o);
  }
  // растения: одна геометрия на вид, много копий
  const leaf = loadTex('leaves', true, false);
  const pm = new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: leaf }, uN: U.uN },
    vertexShader: `attribute vec3 aLd;attribute vec3 aLn;varying vec2 u;varying vec3 a;varying vec3 b;
    #include <fog_pars_vertex>
    void main(){u=uv;a=aLd;b=aLn;vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.);gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
    }`,
    fragmentShader: `uniform sampler2D map;uniform float uN;varying vec2 u;varying vec3 a;varying vec3 b;
    #include <fog_pars_fragment>
    void main(){vec3 c;float al=1.;if(a.r<0.){c=mix(abs(a),abs(b),uN);}else{vec4 q=texture2D(map,u);al=q.a;c=q.rgb*mix(a,b,uN)*1.25;}
    #ifdef ALPHA_TO_COVERAGE
    al=clamp((al-.42)/max(fwidth(al),1e-4)+.5,0.,1.);if(al<=0.)discard;
    #else
    if(al<.42)discard;
    #endif
    gl_FragColor=vec4(c,al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    }` });
  const by = {}; for (const p of D.plants) { const k = p[0] === 'treeC' ? 'treeB' : p[0]; (by[k] ||= []).push(p) }
  const M = new THREE.Matrix4, Q = new THREE.Quaternion, Y = new THREE.Vector3(0, 1, 0);
  for (const k in by) {
    const { g, c } = pl[k], L = by[k], o = new THREE.InstancedMesh(g, pm, L.length);
    const base = new THREE.Matrix4().compose(new THREE.Vector3(...c.c), new THREE.Quaternion, new THREE.Vector3().setScalar(c.s));
    L.forEach((p, i) => { M.compose(V(p[1], p[2], p[3]), Q.setFromAxisAngle(Y, p[5]), new THREE.Vector3().setScalar(p[4])).multiply(base); o.setMatrixAt(i, M) });
    o.frustumCulled = false; (['treeA', 'treeB', 'pine'].includes(k) ? G.far : G.yard).add(o);
  }
  // свечи люстр
  const cg = new THREE.CylinderGeometry(.011, .013, .09, 6), cm = new THREE.MeshBasicMaterial({ color: 0xf4ead6 }), fg = new THREE.SphereGeometry(.016, 6, 5), fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 1.1) });
  const ci = new THREE.InstancedMesh(cg, cm, D.bulbs.length), fi = new THREE.InstancedMesh(fg, fm, D.bulbs.length);
  D.bulbs.forEach((b, i) => { M.makeTranslation(b[0], b[2] - .03, -b[1]); ci.setMatrixAt(i, M); M.makeTranslation(b[0], b[2] + .035, -b[1]); fi.setMatrixAt(i, M) });
  G.bulbs.add(ci, fi);
  // дальний газон
  const lg = new THREE.RingGeometry(50, 260, 64, 1); lg.rotateX(-P / 2);
  const gt = loadTex('grass', true).clone(); gt.repeat.set(190, 190); gt.needsUpdate = true;
  const far = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: gt, color: 0xffffff })); far.position.y = -.12; far.name = 'far'; G.far.add(far); G.farDisc = far;
}

// занавески за стёклами: белый тюль и светло-бежевые шторы, вечером подсвечены изнутри
function curtains() {
  const W = [[1,.21,-5.52,4.07,2.5,2,'y',1],[1,6.22,-5.53,4.07,2,2,'y',1],[1,.21,5.15,4.07,2.5,2,'y',-1],[1,6.01,5.15,3.67,2,2.8,'y',-1],[1,-3.28,-.13,2.15,2.8,2.7,'x',1],
    [2,.21,-5.47,7.85,2.5,2.5,'y',1],[2,-5.79,-5.36,7.5,2,1.8,'y',1],[2,6.21,-5.39,7.5,2,1.8,'y',1],[2,.02,4.94,7.85,2.5,2.5,'y',-1],[2,-5.98,5.07,7.5,2.1,1.8,'y',-1],[2,6.01,5.14,7.02,2,2.6,'y',-1],
    [0,6.21,-5.47,1.71,2,.6,'y',1],[0,6.01,5.15,1.7,2,.6,'y',-1],[0,-.58,5.17,1.7,1.4,.6,'y',-1],[0,-3.2,-3.53,1.7,1.4,.6,'x',1],[0,-3.21,3.17,1.7,1.4,.6,'x',1],[0,3.42,4.96,.6,1,2.6,'y',-1]];
  const D = [0, 1, 2].map(() => ({ p: [], a: [], b: [], i: [] }));
  const sheet = (o, w, u0, u1, h0, h1, off, amp, step, day, nig) => {
    const [, x, y, z, W2, H2, ax, inw] = w, n = Math.max(2, Math.round((u1 - u0) / step * 6)), base = o.p.length / 3, R2 = 3;
    for (let j = 0; j <= R2; j++) for (let i = 0; i <= n; i++) {
      const u = u0 + (u1 - u0) * i / n, ph = u / step * P * 2, d = off + Math.sin(ph) * amp, t2 = j / R2, top = w[0] < 2 ? 99 : W2 === 2.5 ? 7.98 + Math.sqrt(Math.max(0, 2.3 - u * u)) : w[5] > 2 ? 99 : 8.70 - .40 * Math.abs(u), zz = z - H2 / 2 + h0 + (Math.min(z - H2 / 2 + h1, top) - z + H2 / 2 - h0) * t2, f = amp ? .80 + .20 * Math.sin(ph + 1) : 1, c = 1 - .35 * Math.abs(u) / (W2 / 2);
      const q = ax === 'y' ? V(x + u, y + inw * d, zz) : V(x + d, y + u, zz); o.p.push(q.x, q.y, q.z);
      const kd = f * (.42 + .22 * (1 - t2)), kn = f * c * (.62 + .55 * t2); o.a.push(day[0] * kd, day[1] * kd, day[2] * kd); o.b.push(nig[0] * kn, nig[1] * kn, nig[2] * kn);
    }
    for (let j = 0; j < R2; j++) for (let i = 0; i < n; i++) { const k = base + j * (n + 1) + i; o.i.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1) }
  };
  for (const w of W) {
    const o = D[w[0]], hw = w[4] / 2 + .14, h = w[5] + (w[0] === 2 ? .13 : .30);
    if (!w[0]) { sheet(o, w, -hw, hw, -.12, h, .05, 0, .5, [.05, .05, .055], [.95, .60, .30]); continue }
    sheet(o, w, -hw, hw, -.12, h, .075, .015, .13, [.80, .80, .78], [1.25, .84, .50]);
    const s = w[4] * .17; for (const g of [-1, 1]) sheet(o, w, g < 0 ? -hw : hw - s, g < 0 ? -hw + s : hw, -.12, h, .038, .016, .105, [.56, .48, .38], [.62, .36, .18]);
  }
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uN: U.uN }, vertexShader: 'attribute vec3 aA;attribute vec3 aB;varying vec3 a;varying vec3 b;void main(){a=aA;b=aB;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform float uN;varying vec3 a;varying vec3 b;void main(){gl_FragColor=vec4(mix(a,b,uN),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` });
  D.forEach((o, i) => { const g = new THREE.BufferGeometry; g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('aA', new THREE.Float32BufferAttribute(o.a, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(o.b, 3)); g.setIndex(o.i); G['cur' + i].add(new THREE.Mesh(g, m)) });
}

// отражения неба
const env = [];
function makeEnv() {
  const pg = new THREE.PMREMGenerator(R), s = new THREE.Scene, k = sky.clone(); s.add(k);
  const g = new THREE.Mesh(new THREE.CircleGeometry(290, 32), new THREE.MeshBasicMaterial({ color: 0x3c3a34 })); g.rotation.x = -P / 2; g.position.y = -6; s.add(g);
  const tm = R.toneMapping; R.toneMapping = THREE.NoToneMapping;
  for (const v of [0, 1]) { U.uN.value = v; g.material.color.setHex(v ? 0x0c0c10 : 0x8f8c84); env.push(pg.fromScene(s, 0, .1, 400).texture) }
  U.uN.value = 0; R.toneMapping = tm; scene.environment = env[0]; pg.dispose();
}
let nightT = 0;
const fogD = new THREE.Color().setRGB(.50, .66, .84), fogN = new THREE.Color().setRGB(.21, .185, .215);
function applyNight(v) {
  U.uN.value = v; scene.environment = env[v > .5 ? 1 : 0];
  scene.fog.color.copy(fogD).lerp(fogN, v);
  if (G.farDisc) G.farDisc.material.color.setRGB(1.36 * (1 - v) + .16 * v, 1.3 * (1 - v) + .18 * v, 1.12 * (1 - v) + .24 * v);
  dirty = 3;
}

// ---------- режимы и камера
let mode = 'facade', dirty = 3, tw = null, sel = null, room = null;
const oc = new OrbitControls(cam, $('gl')); oc.enableDamping = true; oc.dampingFactor = .08; oc.maxPolarAngle = 1.52; oc.minDistance = 7; oc.maxDistance = 62; oc.addEventListener('change', () => dirty = 2);
oc.zoomSpeed = .8; oc.rotateSpeed = .6; oc.panSpeed = .6;
const off = { x: 0, y: 0 };
function fit() {
  const w = innerWidth, h = innerHeight; R.setSize(w, h, false); cam.aspect = w / h;
  cam.fov = mode === 'walk' ? (w < h ? 74 : 62) : (w < h ? 58 : 42);
  off.x = off.y = 0;
  if (!$('plan').hidden) { if (w > 720) off.x = $('plan').offsetWidth + 24; else off.y = $('plan').offsetHeight + 60 }
  if (off.x || off.y) cam.setViewOffset(w, h, off.x / 2, off.y / 2 - 10, w, h); else cam.clearViewOffset();
  cam.updateProjectionMatrix(); dirty = 3;
}
const ease = x => x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
function fly(p, q, ms = 1500, end) {
  if (calm || ms === 0) { cam.position.copy(p); oc.target.copy(q); oc.update(); dirty = 3; end?.(); return }
  tw = { a: cam.position.clone(), b: p, c: oc.target.clone(), d: q, t: performance.now(), ms, end }; oc.enabled = false;
}
const VIEWS = {
  street: () => portrait() ? [V(-17, -29, 4.2), V(.6, -3, 3.9)] : [V(-12.5, -20.5, 2.6), V(1.0, -4.2, 4.15)],
  yard: () => portrait() ? [V(3, 33, 9), V(.2, 3, 3.6)] : [V(4.8, 18.6, 5.4), V(-.4, 3, 3.9)],
  top: () => portrait() ? [V(20, 42, 34), V(0, 5, 0)] : [V(15, 30, 22), V(0, 4.5, 1)]
};
const portrait = () => innerWidth < innerHeight;
function floorView(k) {
  const F = FLOORS[k], w = innerWidth - off.x, h = innerHeight - off.y - (off.y ? 40 : 130), vf = cam.fov * P / 180;
  const dW = F.w / 2 / (Math.tan(vf / 2) * (w / innerHeight)), dH = 12.6 / 2 / (Math.tan(vf / 2) * (h / innerHeight)), d = Math.max(dW * 1.06, dH) + 1.4;
  const q = V(F.cx, k === 'b' ? -.4 : -.25, F.z + .4); return [q.clone().add(new THREE.Vector3(0, Math.cos(.50) * d, Math.sin(.50) * d)), q];
}
function setMode(m, ms) {
  const was = mode; mode = m; closeCard(); setRoom(null);
  if (document.pointerLockElement) document.exitPointerLock();
  document.body.classList.toggle('walk', m === 'walk');
  const fl = FLOORS[m];
  $('plan').hidden = !fl; $('views').hidden = m !== 'facade';
  for (const k of 'bfm') G[k].visible = k === m;
  clip.constant = fl ? fl.cut : 100;
  G.ceil.visible = m !== 'm'; G.bulbs.visible = !fl; G.cur0.visible = m !== 'b'; G.cur1.visible = !fl || m === 'm'; G.cur2.visible = !fl;
  $('tag').style.display = 'none'; document.body.classList.toggle('fl', !!fl);
  if (fl) drawPlan(m);
  fit(); labels(); nav();
  oc.enabled = m !== 'walk';
  if (m === 'walk') {
    if (was !== 'walk') { me.x = -5.8; me.y = -14.5; me.h = 0; me.yaw = Math.atan2(-6.5, 1) * 0; me.pitch = .10; me.yaw = -.32 }
    tw = null; oc.enabled = false; hint(touch ? 'hintTouch' : 'hintPc', 9000);
  } else if (fl) { oc.minDistance = 4; oc.maxPolarAngle = 1.2; fly(...floorView(m), ms); hint('hintFloor', 5000) }
  else { oc.minDistance = 7; oc.maxPolarAngle = 1.52; fly(...VIEWS.street(), ms); hint('hintOrbit', 7000) }
  dirty = 3;
  try { history.replaceState(null, '', '#' + ({ facade: 'fasad', walk: 'sayr', b: 'podval', f: 'qavat-1', m: 'mansarda' })[m]) } catch {}
}

// ---------- прогулка
const me = { x: -5.8, y: -14.5, h: 0, yaw: -.32, pitch: .1, vx: 0, vy: 0 }, keys = {}, joy = { x: 0, y: 0 };
const door = { gate: { o: 0, t: 0 }, wicket: { o: 0, t: 0 } };
function heights(x, y) {
  if (y < -10.23) return [0];
  if (y < -5.5) return x > -8.08 && x < -3.49 ? [y > -8.5 ? .5 : Math.max(0, .5 * (y + 10.23) / 1.73)] : [.02];
  const r = [];
  if (y > 5.17 && y < 6.3) {
    if (x > 2.9 && x < 7.14) r.push(2.32); else if (x > -.42 && x <= 2.9) r.push(.5 + (x + .42) / 3.32 * 1.82);
    if (y < 6.17 && x > 2.51 && x < 6.71) { r.push(x < 4.01 ? -.7 : -.7 + (x - 4.01) / 2.7 * 1.2); return r }
  }
  if (x > -4.48 && x < -2.9 && y > -1.53 && y < 1.27) return [x < -4.18 ? .65 : .8];
  if (y > 15.3 && y < 18.37 && ((x > -6.14 && x < -.02) || (x > 2.48 && x < 7.87))) return [.1];
  r.push(.5); return r;
}
const WALLS = [[-9.2, -5.6, -8.15, 20.3], [-8.7, -5.72, -7.66, -5.1], [-3.94, -5.72, -3.1, -5.1], [-3.43, -5.76, 8.9, 5.2], [9.86, -5.6, 10.6, 20.3], [-9, 19.8, 10.6, 20.4], [-70, -5.6, -8.6, -5.2], [10.3, -5.6, 70, -5.0], [-2.2, -8.62, 7.96, -6.83], [2.26, 6.17, 6.71, 6.46, .4, 1.7], [2.2, 5.2, 2.5, 6.46, .4, 1.7], [-70, -30, 70, -24.6], [-36, -30, -34, 0], [50, -30, 52, 0]];
function blocked(x, y, h) {
  const r = .27, L = WALLS.slice();
  if (door.gate.o < .8) L.push([-7.8, -5.66, -3.8, -5.42]); if (door.wicket.o < .8) L.push([8.7, -5.66, 9.95, -5.4]);
  for (const [a, b, c, d, z0 = -1, z1 = 9] of L) if (x > a - r && x < c + r && y > b - r && y < d + r && h + .35 < z1 && h + 1.6 > z0) return true;
  return false;
}
function step(x, y) {
  let b = null; for (const c of heights(x, y)) if (c - me.h <= .46 && me.h - c <= .62 && (b === null || c > b)) b = c;
  if (b === null || blocked(x, y, b)) return false;
  me.x = x; me.y = y; me.g = b; return true;
}
function walk(dt) {
  let f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joy.y, s = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joy.x;
  const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l }
  const v = keys.ShiftLeft || keys.ShiftRight ? 5.6 : 2.9, k = 1 - Math.exp(-dt * 10);
  // yaw 0 — взгляд к двору (+y)
  const tx = (Math.sin(-me.yaw) * f + Math.cos(me.yaw) * s) * v, ty = (Math.cos(me.yaw) * f + Math.sin(me.yaw) * s) * v;
  me.vx += (tx - me.vx) * k; me.vy += (ty - me.vy) * k;
  if (Math.abs(me.vx) + Math.abs(me.vy) > .01) {
    const n = Math.max(1, Math.ceil(Math.hypot(me.vx, me.vy) * dt / .12));
    for (let i = 0; i < n; i++) { const dx = me.vx * dt / n, dy = me.vy * dt / n; if (!step(me.x + dx, me.y + dy)) { if (!step(me.x + dx, me.y)) me.vx = 0; if (!step(me.x, me.y + dy)) me.vy = 0 } }
    dirty = 2;
  }
  if (me.g !== undefined && Math.abs(me.g - me.h) > .001) { me.h += (me.g - me.h) * (1 - Math.exp(-dt * 12)); dirty = 2 }
  cam.position.copy(V(me.x, me.y, me.h + 1.66)); cam.rotation.set(me.pitch, me.yaw, 0, 'YXZ');
}
function doors(dt) {
  for (const k in door) {
    const d = door[k]; if (Math.abs(d.t - d.o) < .002) { d.o = d.t; continue }
    d.o += Math.sign(d.t - d.o) * Math.min(Math.abs(d.t - d.o), dt / 1.5); const a = ease(d.o) * 1.62; dirty = 2;
    if (k === 'gate') { G.gateL.rotation.y = a; G.gateR.rotation.y = -a } else G.wicket.rotation.y = a;
  }
}

// ---------- размеры: невидимые мишени и заслоны
const hits = [], ray = new THREE.Raycaster, ndc = new THREE.Vector2;
const bx = (x, y, z, a, b, c, it) => { const o = new THREE.Mesh(new THREE.BoxGeometry(a, c, b)); o.position.copy(V(x, y, z)); o.updateMatrixWorld(); o.userData.it = it; hits.push(o); return o };
for (const i of ITEMS) bx(...i.slice(1), i);
for (const [x, y, z, a, b, c] of [[2.72, -.18, 3.1, 11.7, 10.2, 6.3], [.12, -.18, 7.3, 16.6, 9.9, 1.9], [-8.4, 7.3, 2.1, .4, 25.6, 4.2], [10.1, 7.3, 2.1, .4, 25.6, 4.2], [.9, 20, 2.1, 19, .4, 4.2], [-16.5, 7, 2.5, 15.6, 25, 5], [17, -5.3, 1.5, 13, .4, 3]]) bx(x, y, z, a, b, c, null);
const mark = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffd9a0, depthTest: false, transparent: true })); mark.visible = false; mark.renderOrder = 9; scene.add(mark);
function pick(x, y, far = 200) {
  ndc.set(x, y); cam.updateMatrixWorld(); ray.setFromCamera(ndc, cam); ray.far = far;
  const h = ray.intersectObjects(hits, false).filter(q => !(q.object.userData.it && opened(q.object.userData.it[0])))[0];
  return h?.object.userData.it || null;
}
const opened = k => door[k]?.o > .5;
const tName = k => { const y = TYPES[k]; return y.ru ? nm(y) : lang === 'ru' ? k : y.uz };
function markOn(it) { mark.visible = !!it; if (it) { mark.position.copy(V(it[1], it[2], it[3])); mark.scale.set(it[4] + .03, it[6] + .03, it[5] + .03) } dirty = 2 }
function schema(k) {
  const y = TYPES[k], W = y.w, H = y.h, m = 420, s = [];
  const top = x => y.arch ? H - y.arch + Math.sqrt(Math.max(0, y.arch ** 2 - (x - W / 2) ** 2)) : y.side ? y.side + (H - y.side) * (1 - Math.abs(x - W / 2) / (W / 2)) : H;
  const f = v => H - v, L = (a, b, c, d) => s.push(`<path d="M${a} ${f(b)}L${c} ${f(d)}"/>`);
  const out = y.arch ? `M0 ${H}V${y.arch}A${y.arch} ${y.arch} 0 0 1 ${W} ${y.arch}V${H}Z` : y.side ? `M0 ${H}V${H - y.side}L${W / 2} 0L${W} ${H - y.side}V${H}Z` : `M0 0H${W}V${H}H0Z`;
  let x = 0; for (const c of y.c.slice(0, -1)) { x += c; L(x, 0, x, y.arch ? y.arch : top(x)) }
  let z = 0; for (const r of y.r) { z += r; if (z < H - 1) L(0, z, W, z) }
  if (y.arch) { s.push(`<path d="M${W / 2 - y.in} ${H - y.arch}A${y.in} ${y.in} 0 0 1 ${W / 2 + y.in} ${H - y.arch}"/>`); for (const a of [.96, 2.18]) L(W / 2 + Math.cos(a) * y.in, y.arch + Math.sin(a) * y.in, W / 2 + Math.cos(a) * y.arch, y.arch + Math.sin(a) * y.arch) }
  const k2 = Math.max(W, H) / 1000, fs = 135 * k2, g = m * k2 * .62, tk = 45 * k2;
  return `<svg viewBox="${-g * 1.25} ${-g * .25} ${W + g * 1.6} ${H + g * 1.45}" fill="none" stroke="#f3eadd" stroke-width="${16 * k2}"><path d="${out}" fill="${y.solid ? 'rgba(211,178,136,.14)' : 'rgba(150,190,225,.20)'}"/>${s.join('')}
  <g stroke="#d3b288" stroke-width="${8 * k2}"><path d="M0 ${H + g * .45}H${W}M${-g * .45} 0V${H}"/><path d="M${-tk} ${H + g * .45 + tk}L${tk} ${H + g * .45 - tk}M${W - tk} ${H + g * .45 + tk}L${W + tk} ${H + g * .45 - tk}M${-g * .45 - tk} ${H + tk}L${-g * .45 + tk} ${H - tk}M${-g * .45 - tk} ${tk}L${-g * .45 + tk} ${-tk}"/></g>
  <g fill="#f3eadd" stroke="none" font-size="${fs}" text-anchor="middle"><text x="${W / 2}" y="${H + g * .98}">${W}</text><text transform="translate(${-g * .68} ${H / 2}) rotate(-90)">${H}</text></g></svg>`;
}
function openCard(it) {
  sel = it; const k = it[0], y = TYPES[k], ap = y.model ? '≈ ' : '';
  $('card').innerHTML = `<button class="x" type="button" aria-label="${t('close')}">×</button><h2>${tName(k)}</h2><p>${lang === 'ru' ? y.ru2 : y.uz2}${y.model ? ', ' + t('byModel') : ''}</p>${schema(k)}
  <dl><dt>${t('w')}</dt><dd>${ap}${y.w} ${t('mm')}</dd><dt>${t('h')}</dt><dd>${ap}${y.h} ${t('mm')}</dd><dt>${t('ar')}</dt><dd>${ap}${num(y.a)} ${t('m2')}</dd>${y.q > 1 ? `<dt>${t('qty')}</dt><dd>${y.q} ${t('pcs')}</dd>` : ''}</dl>
  <div class="act">${y.act ? `<button type="button" class="main" id="cAct">${t(door[y.act].t ? 'shut' : 'open')}</button>` : ''}${y.s ? `<button type="button" id="cSh">${t('onSheet')}</button>` : ''}</div>`;
  $('card').hidden = false; $('hint').classList.add('off'); markOn(it);
  $('card').querySelector('.x').onclick = closeCard; if ($('cSh')) $('cSh').onclick = () => openSheet(y.s);
  if ($('cAct')) $('cAct').onclick = () => { toggle(y.act); closeCard() };
}
function closeCard() { sel = null; $('card').hidden = true; markOn(null) }
function toggle(k) { door[k].t = door[k].t ? 0 : 1; dirty = 2 }
function use(it) { if (!it) return closeCard(); const a = TYPES[it[0]].act; if (mode === 'walk' && a) toggle(a); openCard(it) }
const num = v => v.toFixed(1).replace('.', ',');

// ---------- этажи: план, список, подписи
const hl = new THREE.Group; scene.add(hl);
const hlM = new THREE.MeshBasicMaterial({ color: 0xd3a25c, transparent: true, opacity: .42, depthWrite: false });
const steps = (k, sx, sy) => { const q = k === 'b' ? [[.92, -1.78, -1.53, -.13]] : k === 'f' ? [[-1.97, .73, -1.53, 1.27]] : [[-1.7, 1, -.13, 1.27], [-1.7, 1, -1.53, -.13]]; return q.map(([a, b, c, d]) => { let s = `M${sx(a)} ${sy(c)}`; const n = Math.round(Math.abs(b - a) / .27); for (let i = 0; i <= n; i++) { const x = a + (b - a) * i / n; s += `M${sx(x)} ${sy(c)}V${sy(d)}` } return s + (d - c > 2 ? `M${sx(a)} ${sy(-.13)}H${sx(b)}` : '') }).join('') };
const ctr = r => r.c || [(r.r[0][0] + r.r[0][2]) / 2, (r.r[0][1] + r.r[0][3]) / 2];
function drawPlan(k) {
  const F = FLOORS[k], pl = PLAN[k], x0 = k === 'b' ? -3.7 : -8.95, x1 = 9.1, y1 = k === 'm' ? 6.6 : 5.45, y0 = -5.8, sx = v => (v - x0).toFixed(3), sy = v => (y1 - v).toFixed(3), rc = a => `x="${sx(a[0])}" y="${sy(a[3])}" width="${(a[2] - a[0]).toFixed(3)}" height="${(a[3] - a[1]).toFixed(3)}"`;
  const col = { kafel: '#d9dedf', tarkett: '#e3c9a4', marble: '#ffffff', tile: '#cfc6b8' };
  const dr = pl.d.map(([ax, c, s, e, hg, sw, db]) => {
    const one = (h, o) => { const w = Math.abs(o - h); return ax === 'x' ? `M${sx(h)} ${sy(c)}L${sx(h)} ${sy(c + sw * w)}A${w} ${w} 0 0 ${(o > h) === (sw > 0) ? 1 : 0} ${sx(o)} ${sy(c)}` : `M${sx(c)} ${sy(h)}L${sx(c + sw * w)} ${sy(h)}A${w} ${w} 0 0 ${(o > h) === (sw > 0) ? 0 : 1} ${sx(c)} ${sy(o)}` };
    const m = (s + e) / 2; return db ? one(s, m) + one(e, m) : hg === 's' ? one(s, e) : one(e, s);
  }).join('');
  const gar = k === 'f' ? `<rect x="${sx(-8.58)}" y="${sy(5.17)}" width=".4" height="10.7"/>` : '';
  const svg = `<svg viewBox="0 0 ${(x1 - x0).toFixed(2)} ${(y1 - y0).toFixed(2)}">${F.rooms.map((r, i) => `<g class="rm" data-i="${i}" fill="${col[r.fl]}">${r.r.map(a => `<rect ${rc(a)}/>`).join('')}</g>`).join('')}
  <path d="${dr}" fill="none" stroke="#8a6a45" stroke-width=".045"/><g fill="#26211c">${pl.w.map(a => `<rect ${rc(a)}/>`).join('')}${gar}</g>
  <path d="${steps(k, sx, sy)}" stroke="#a79c8d" stroke-width=".03" fill="none"/><g fill="#fff" stroke="#3f6f96" stroke-width=".05">${pl.g.map(a => `<rect ${rc(a)}/>`).join('')}</g>
  <g text-anchor="middle" fill="#211a13" pointer-events="none">${F.rooms.map(r => { const [x, y] = ctr(r), nr = r.r[0][2] - r.r[0][0] < 2; return `<text x="${sx(x)}" y="${sy(y)}" font-size="${k === 'b' ? .5 : .56}" font-weight="600">${r.n}</text>${r.a ? `<text x="${sx(x)}" y="${(+sy(y) + .55).toFixed(2)}" font-size="${nr ? .42 : .48}">${num(r.a)}</text>` : ''}` }).join('')}</g></svg>`;
  $('plan').innerHTML = `<h2>${t(k)}</h2><div class="sum"><div><b>${num(F.area)} ${t('m2')}</b><span>${t('area')}</span></div><div><b>${F.approx ? '≈ ' : ''}${F.ceil.toFixed(2).replace('.', ',')} ${t('mt')}</b><span>${t('ceil')}</span></div></div>${svg}
  <ul>${F.rooms.map((r, i) => `<li data-i="${i}"><i>${r.n}</i><span>${nm(r)}</span><b>${r.a ? num(r.a) + ' ' + t('m2') : ''}</b><small>${r.d} ${t('mm')}, ${t(r.fl)}</small></li>`).join('')}</ul>`;
  $('plan').onclick = e => { const g = e.target.closest('[data-i]'); if (g) setRoom(+g.dataset.i === room ? null : +g.dataset.i) };
  if (!touch) $('plan').onmouseover = e => { const g = e.target.closest('[data-i]'); hot(g ? +g.dataset.i : room) };
  $('plan').onmouseleave = () => hot(room);
}
function hot(i) {
  hl.clear(); const F = FLOORS[mode]; dirty = 2;
  $('plan').querySelectorAll('li').forEach(l => l.classList.toggle('on', +l.dataset.i === i));
  $('plan').querySelectorAll('.rm').forEach(l => l.style.fill = +l.dataset.i === i ? '#d3a25c' : '');
  [...$('labels').children].forEach(l => l.classList.toggle('on', +l.dataset.i === i));
  if (!F || i === null || i === undefined) return;
  for (const a of F.rooms[i].r) { const o = new THREE.Mesh(new THREE.PlaneGeometry(a[2] - a[0], a[3] - a[1]), hlM); o.rotation.x = -P / 2; o.position.copy(V((a[0] + a[2]) / 2, (a[1] + a[3]) / 2, (F.rooms[i].fl === 'tile' ? .5 : F.z) + .03)); hl.add(o) }
}
function setRoom(i) {
  room = i; hot(i); const F = FLOORS[mode]; if (!F) return;
  if (i === null) return;
  const r = F.rooms[i], c = ctr(r), a = r.r[0], d = Math.max(7.5, Math.max(a[2] - a[0], a[3] - a[1]) * 1.9) * (portrait() ? 1.25 : 1), q = V(c[0], (a[1] + a[3]) / 2, F.z + .4);
  fly(q.clone().add(new THREE.Vector3(0, Math.cos(.62) * d, Math.sin(.62) * d)), q, 900);
  $('plan').querySelector(`li[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}
function labels() {
  const F = FLOORS[mode], L = $('labels'); L.innerHTML = F ? F.rooms.map((r, i) => r.a ? `<div data-i="${i}">${small ? r.n : nm(r)}<b>${num(r.a)} ${t('m2')}</b></div>` : '').join('') : ''; dirty = 2;
}
const v3 = new THREE.Vector3;
function placeLabels() {
  const F = FLOORS[mode]; if (!F) return;
  for (const l of $('labels').children) { const c = ctr(F.rooms[l.dataset.i]); v3.copy(V(c[0], c[1], F.z + .9)).project(cam); l.style.transform = `translate(${(v3.x * .5 + .5) * innerWidth}px,${(-v3.y * .5 + .5) * innerHeight}px) translate(-50%,-50%)`; l.style.opacity = tw ? .0 : 1 }
}
function roomAt(x, y) {
  const F = FLOORS[mode]; ndc.set(x, y); ray.setFromCamera(ndc, cam); const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(F.z + .35)), new THREE.Vector3); if (!p) return null;
  const i = F.rooms.findIndex(r => r.r.some(a => p.x > a[0] && p.x < a[2] && -p.z > a[1] && -p.z < a[3])); return i < 0 ? null : i;
}

// ---------- мини-карта
function map() {
  const c = $('map'), g = c.getContext('2d'), k = 9.2, X = x => (x + 15.6) * k, Y = y => (22 - y) * k; g.clearRect(0, 0, 300, 420);
  const r = (a, b, c2, d, f) => { g.fillStyle = f; g.fillRect(X(a), Y(d), (c2 - a) * k, (d - b) * k) };
  r(-8.2, -5.5, 9.9, 19.8, '#5b5247'); r(-15.6, -23.6, 17, -10.3, '#33302c'); r(-15.6, -10.2, 17, -5.5, '#474139'); r(-6.1, 15.3, 0, 18.4, '#54632f'); r(2.5, 15.3, 7.9, 18.4, '#54632f'); r(-3.4, -5.5, 8.8, 5.2, '#e9dfd0'); r(-8.6, -5.5, -8.2, 20.2, '#e9dfd0'); r(9.9, -5.5, 10.3, 20.2, '#e9dfd0'); r(-8.6, 19.8, 10.3, 20.2, '#e9dfd0'); r(2.5, 5.2, 7.1, 6.2, '#1d1a17');
  g.strokeStyle = '#d3b288'; g.lineWidth = 5; g.beginPath(); if (!door.gate.t) { g.moveTo(X(-7.7), Y(-5.5)); g.lineTo(X(-3.9), Y(-5.5)) } if (!door.wicket.t) { g.moveTo(X(8.8), Y(-5.5)); g.lineTo(X(9.9), Y(-5.5)) } g.stroke();
  g.save(); g.translate(X(me.x), Math.min(410, Y(me.y))); g.rotate(-me.yaw); g.fillStyle = '#ffce86'; g.strokeStyle = '#17120b'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 10); g.lineTo(0, 5); g.lineTo(-10, 10); g.closePath(); g.fill(); g.stroke(); g.restore();
}

// ---------- ввод
const gl = $('gl'), pt = new Map; let down = null;
gl.addEventListener('pointerdown', e => {
  $('hint').classList.contains('off') || (hintEnd = performance.now() + 2500);
  down = { x: e.clientX, y: e.clientY, t: performance.now() };
  if (mode !== 'walk') { if (tw) { tw = null; oc.enabled = true } return }
  const j = e.pointerType !== 'mouse' && e.clientX < innerWidth * .42 && e.clientY > innerHeight * .4;
  pt.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, j }); try { gl.setPointerCapture(e.pointerId) } catch {}
  if (j) { const b = $('joy'); b.style.left = e.clientX - 56 + 'px'; b.style.bottom = innerHeight - e.clientY - 56 + 'px' }
  if (e.pointerType === 'mouse' && !document.pointerLockElement) { try { gl.requestPointerLock()?.catch?.(() => {}) } catch {} }
});
gl.addEventListener('pointermove', e => {
  if (mode === 'walk') {
    if (document.pointerLockElement === gl) { look(e.movementX * .0022, e.movementY * .0022); return }
    const p = pt.get(e.pointerId); if (!p) return;
    if (p.j) { const dx = e.clientX - p.sx, dy = e.clientY - p.sy, l = Math.max(1, Math.hypot(dx, dy) / 48); joy.x = dx / l / 48; joy.y = dy / l / 48; $('joy').firstElementChild.style.transform = `translate(${joy.x * 40}px,${joy.y * 40}px)` }
    else look((e.clientX - p.x) * .0048, (e.clientY - p.y) * .0048);
    p.x = e.clientX; p.y = e.clientY; return;
  }
  if (e.pointerType === 'mouse' && !e.buttons && !tw) {
    const [x, y] = nd(e); if (mode === 'facade') { const it = pick(x, y); gl.style.cursor = it ? 'pointer' : 'grab'; if (!sel) markOn(it); tag(it, e) } else { const i = roomAt(x, y); gl.style.cursor = i !== null ? 'pointer' : 'grab'; if (i !== hotI) hot(hotI = i ?? room) }
  }
});
let hotI = null;
const nd = e => [e.clientX / innerWidth * 2 - 1 + (off.x ? off.x / innerWidth * 0 : 0), 1 - e.clientY / innerHeight * 2];
function look(x, y) { me.yaw -= x; me.pitch = Math.max(-1.35, Math.min(1.35, me.pitch - y)); dirty = 2 }
function up(e) {
  const p = pt.get(e.pointerId); pt.delete(e.pointerId);
  if (p?.j) { joy.x = joy.y = 0; $('joy').firstElementChild.style.transform = ''; $('joy').style.left = $('joy').style.bottom = '' }
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9 || performance.now() - down.t > 450) { down = null; return }
  down = null; if (e.type === 'pointercancel') return;
  const [x, y] = nd(e);
  if (mode === 'walk') { if (document.pointerLockElement === gl && lockT < performance.now() - 300) use(pick(0, 0, 22)); else if (e.pointerType !== 'mouse' || !document.pointerLockElement) { const it = pick(x, y, 22); if (it) use(it) } }
  else if (mode === 'facade') use(pick(x, y)); else setRoom(roomAt(x, y));
}
gl.addEventListener('pointerup', up); gl.addEventListener('pointercancel', up);
let lockT = 0; document.addEventListener('pointerlockchange', () => { lockT = performance.now(); for (const k in keys) keys[k] = 0 });
gl.addEventListener('pointerleave', () => { $('tag').style.display = 'none' });
addEventListener('keydown', e => {
  if (e.code === 'Escape') { if (!$('sheet').hidden) $('sheet').hidden = true; else if (!$('help').hidden) $('help').hidden = true; else closeCard(); return }
  if (mode !== 'walk' || !$('sheet').hidden) return; keys[e.code] = 1; if (/Arrow|Space/.test(e.code)) e.preventDefault(); if (e.code === 'KeyE') use(pick(0, 0, 22));
});
addEventListener('keyup', e => keys[e.code] = 0); addEventListener('blur', () => { for (const k in keys) keys[k] = 0 });
gl.addEventListener('contextmenu', e => e.preventDefault());
function tag(it, e) {
  const g = $('tag'); if (!it) { g.style.display = 'none'; return }
  const y = TYPES[it[0]]; g.style.display = 'block'; g.textContent = `${tName(it[0])}  ${y.model ? '≈ ' : ''}${y.w} × ${y.h} ${t('mm')}`;
  if (e) { g.style.left = Math.min(innerWidth - 120, Math.max(120, e.clientX)) + 'px'; g.style.top = e.clientY + 20 + 'px' } else { g.style.left = '50%'; g.style.top = 'calc(50% + 20px)' }
}

// ---------- кнопки, языки
function nav() {
  $('nav').innerHTML = [['facade'], ['walk'], 0, ['b'], ['f'], ['m']].map(a => a ? `<button type="button" id="n-${a[0]}" class="${a[0] === mode ? 'on' : ''}" aria-pressed="${a[0] === mode}">${t(a[0])}</button>` : '<i class="sep"></i>').join('');
  $('nav').querySelectorAll('button').forEach(b => b.onclick = () => setMode(b.id.slice(2)));
  $('views').innerHTML = ['street', 'yard', 'top'].map(k => `<button type="button" id="v-${k}">${t(k)}</button>`).join('');
  $('views').querySelectorAll('button').forEach(b => b.onclick = () => { closeCard(); fly(...VIEWS[b.id.slice(2)](), 1800) });
}
let hintEnd = 0;
function hint(k, ms) { $('hint').textContent = t(k); $('hint').classList.remove('off'); hintEnd = performance.now() + ms; hintK = k } let hintK = '';
function texts() {
  document.documentElement.lang = lang; $('title').textContent = document.title = t('title'); if ($('loadT')) $('loadT').textContent = t('loading');
  $('bNight').textContent = t(nightT ? 'day' : 'night'); $('bSheets').textContent = t('sheets'); $('bHelp').textContent = t('help'); $('shX').textContent = t('close');
  $('bLang').querySelectorAll('span').forEach(s => s.classList.toggle('on', s.dataset.l === lang));
  $('help').firstElementChild.innerHTML = [1, 2, 3, 4].map(i => `<div><h3>${t('h' + i)}</h3><p>${t('p' + i)}</p></div>`).join('') + `<button type="button" id="hX">${t('close')}</button>`; $('hX').onclick = () => $('help').hidden = true;
  nav(); if (FLOORS[mode]) { drawPlan(mode); labels(); hot(room) } if (sel) openCard(sel); if (hintK) $('hint').textContent = t(hintK); if (!$('sheet').hidden) openSheet(sh);
}
$('bLang').onclick = () => { lang = lang === 'ru' ? 'uz' : 'ru'; try { localStorage.setItem('lang', lang) } catch {} texts() };
$('bNight').onclick = () => { nightT = nightT ? 0 : 1; $('bNight').textContent = t(nightT ? 'day' : 'night') };
$('bHelp').onclick = () => $('help').hidden = false; $('help').onclick = e => { if (e.target === $('help')) $('help').hidden = true };

// ---------- чертежи
let sh = 'ar09'; const z = { s: 1, x: 0, y: 0, f: 1 }; const sp = new Map;
function openSheet(k) {
  if (document.pointerLockElement) document.exitPointerLock();
  sh = k; $('sheet').hidden = false; const s = SHEETS.find(a => a[0] === k); $('shT').textContent = `АР-${+k.slice(2)}  ${lang === 'ru' ? s[1] : s[2]}`;
  $('shL').innerHTML = SHEETS.map(a => `<button type="button" data-k="${a[0]}" class="${a[0] === k ? 'on' : ''}">${+a[0].slice(2)}. ${lang === 'ru' ? a[1] : a[2]}</button>`).join('');
  $('shL').querySelectorAll('button').forEach(b => b.onclick = () => openSheet(b.dataset.k)); $('shL').querySelector('.on').scrollIntoView({ block: 'nearest', inline: 'center' });
  const i = $('shI'); i.onload = () => { const v = $('shV'); z.f = z.s = Math.min(v.clientWidth / i.naturalWidth, v.clientHeight / i.naturalHeight); z.x = (v.clientWidth - i.naturalWidth * z.s) / 2; z.y = (v.clientHeight - i.naturalHeight * z.s) / 2; zs() }; i.src = `${k}.webp`; i.alt = $('shT').textContent; if (i.complete && i.naturalWidth) i.onload();
}
const zs = () => $('shI').style.transform = `translate(${z.x}px,${z.y}px) scale(${z.s})`;
function zoom(k, x, y) { const n = Math.max(z.f * .9, Math.min(z.f * 12, z.s * k)), q = n / z.s; z.x = x - (x - z.x) * q; z.y = y - (y - z.y) * q; z.s = n; zs() }
const sv = $('shV'), loc = e => { const b = sv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] };
sv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015), ...loc(e)) }, { passive: false });
sv.addEventListener('pointerdown', e => { sp.set(e.pointerId, loc(e)); try { sv.setPointerCapture(e.pointerId) } catch {} });
sv.addEventListener('pointermove', e => { const a = sp.get(e.pointerId); if (!a) return; const b = loc(e); if (sp.size === 1) { z.x += b[0] - a[0]; z.y += b[1] - a[1]; zs() } else { const o = [...sp].find(q => q[0] !== e.pointerId)[1], d0 = Math.hypot(a[0] - o[0], a[1] - o[1]), d1 = Math.hypot(b[0] - o[0], b[1] - o[1]); if (d0 > 8) zoom(d1 / d0, (b[0] + o[0]) / 2, (b[1] + o[1]) / 2) } sp.set(e.pointerId, b) });
for (const n of ['pointerup', 'pointercancel']) sv.addEventListener(n, e => sp.delete(e.pointerId));
$('shPlus').onclick = () => zoom(1.5, sv.clientWidth / 2, sv.clientHeight / 2); $('shMinus').onclick = () => zoom(1 / 1.5, sv.clientWidth / 2, sv.clientHeight / 2); $('shX').onclick = () => $('sheet').hidden = true; $('bSheets').onclick = () => openSheet(({ b: 'ar02', f: 'ar03', m: 'ar04' })[mode] || 'ar14');

// ---------- цикл: рисуем только когда что-то меняется
let last = performance.now(), frT = 0, frN = 0, aimT = 0;
function tick(now) {
  requestAnimationFrame(tick); const dt = Math.min(.05, (now - last) / 1000), raw = now - last; last = now;
  if (!$('sheet').hidden || document.hidden) return;
  if (tw) { const k = Math.min(1, (now - tw.t) / tw.ms), q = ease(k); cam.position.lerpVectors(tw.a, tw.b, q); oc.target.lerpVectors(tw.c, tw.d, q); cam.lookAt(oc.target); dirty = 2; if (k >= 1) { const e = tw.end; tw = null; oc.enabled = mode !== 'walk'; oc.update(); e?.() } }
  else if (mode === 'walk') walk(dt); else { oc.update(); if (mode === 'facade' && cam.position.y < .6) cam.position.y = .6 }
  doors(dt);
  if (Math.abs(nightT - U.uN.value) > .001) { const v = calm ? nightT : U.uN.value + Math.sign(nightT - U.uN.value) * Math.min(Math.abs(nightT - U.uN.value), dt / 1.4); applyNight(v) }
  if (hintEnd && now > hintEnd) { $('hint').classList.add('off'); hintEnd = 0 }
  if (mode === 'walk' && now - aimT > 90) { aimT = now; const it = touch ? null : pick(0, 0, 22); $('aim').classList.toggle('hot', !!it); if (!touch) { tag(it && !sel ? it : null); if (!sel) { const c = mark.userData.it; if (c !== it) { mark.userData.it = it; markOn(it) } } } map() }
  if (dirty > 0) {
    dirty--; sky.position.copy(cam.position); R.render(scene, cam); placeLabels();
    // если кадры идут медленно, снижаем чёткость, чтобы движение оставалось плавным
    if (raw < 200) { frT += raw; frN++ } if (frN > 40) { const f = frT / frN; frT = frN = 0; if (f > 26 && dpr > .8) { dpr = Math.max(.8, dpr * .82); R.setPixelRatio(dpr); fit() } }
  } else frT = frN = 0;
}
addEventListener('resize', () => { fit(); if (FLOORS[mode]) { const [a, b] = floorView(mode); fly(a, b, 0) } });

texts(); prog();
getModel().then(async D => {
  build(D); curtains(); for (const [k, z, z1] of [['m', 3.99, 5.7], ['f', .66, 2.3]]) {   // низ лестничного проёма
    const pl = (w, h, c, p, up) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); if (up) q.rotation.x = -P / 2; q.position.copy(p); G[k].add(q) };
    pl(4.1, 2.85, 0x9a8f82, V(-1.03, -.12, z), 1); pl(4.1, z1 - z, 0xcfc8be, V(-1.03, 1.31, (z + z1) / 2));
  } makeEnv(); applyNight(0); await Promise.all(wait);
  const h = { sayr: 'walk', podval: 'b', 'qavat-1': 'f', mansarda: 'm' }[location.hash.slice(1)] || 'facade';
  { const [a, b] = VIEWS.street(); cam.position.copy(a); oc.target.copy(b) } setMode(h, 0);
  R.compile(scene, cam); requestAnimationFrame(tick); { const q = late; late = null; q.forEach(f => f()) } setTimeout(() => $('load').classList.add('off'), 250); setTimeout(() => $('load').remove(), 1100);
  window.__app = { setMode, me, cam, oc, fly, V, R, door, pick, use, U, scene, get dpr() { return dpr } };
}).catch(e => { console.error(e); fail('err') });
