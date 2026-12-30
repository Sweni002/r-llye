import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvas, toTexture } from './textures.js';
import { mulberry32 } from './track.js';
import { box, merge, tube, truss } from './hardsurface.js';

// Décor urbain : immeubles alignés sur la rue, trottoirs, lampadaires, vitrines, feux et tours à l'horizon.
const STYLES = [
  { floor: 3.4, bay: 3, wall: '#b9a88f', frame: '#efe9dc', kind: 'pierre' },
  { floor: 3.2, bay: 2.8, wall: '#8d4b3a', frame: '#e8e2d6', kind: 'brique' },
  { floor: 3.6, bay: 2, wall: '#39444e', frame: '#8fa0ad', kind: 'verre' },
  { floor: 3.3, bay: 3.2, wall: '#c9c6bf', frame: '#4a4f55', kind: 'beton' },
];

// Façade de 4 travées × 4 étages : couleur, relief, rugosité et fenêtres éclairées, dessinés ensemble.
function facade(style, seed) {
  const rnd = mulberry32(seed), N = 1024, c = N / 4, lit = [];
  for (let i = 0; i < 16; i++) lit.push(rnd() < 0.46 ? ['#ffd79a', '#ffe9c4', '#bcd6ff', '#ffc070'][Math.floor(rnd() * 4)] : null);
  const glassy = style.kind === 'verre', wx = glassy ? 0.05 : 0.24, wy = glassy ? 0.1 : 0.2, ww = 1 - wx * 2, wh = glassy ? 0.82 : 0.6;
  const each = (f) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) f(x * c, y * c, y * 4 + x); };
  const color = canvas(N, N, (g) => {
    g.fillStyle = style.wall; g.fillRect(0, 0, N, N);
    if (style.kind === 'brique') for (let y = 0; y < N; y += 11) for (let x = (y / 11) % 2 ? -13 : 0; x < N; x += 26) { const v = rnd(); g.fillStyle = `rgba(${v > 0.5 ? '255,190,160' : '30,10,5'},${0.05 + v * 0.13})`; g.fillRect(x + 1, y + 1, 24, 9); }
    else for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},.035)`; g.fillRect(rnd() * N, rnd() * N, 10 + rnd() * 90, 4 + rnd() * 40); }
    if (style.kind === 'pierre') for (let y = 0; y < N; y += 64) { g.fillStyle = 'rgba(60,45,30,.28)'; g.fillRect(0, y, N, 3); for (let x = (y / 64) % 2 ? 64 : 0; x < N; x += 128) g.fillRect(x, y, 3, 64); }
    each((x, y, i) => {
      const X = x + wx * c, Y = y + wy * c, W = ww * c, H = wh * c;
      // Coulures sous l'appui.
      const s = g.createLinearGradient(0, Y + H, 0, y + c); s.addColorStop(0, 'rgba(20,18,16,.32)'); s.addColorStop(1, 'rgba(20,18,16,0)'); g.fillStyle = s; g.fillRect(X, Y + H, W, y + c - Y - H);
      g.fillStyle = style.frame; g.fillRect(X - 9, Y - 9, W + 18, H + 18);
      const f = g.createLinearGradient(X, Y, X + W, Y + H); f.addColorStop(0, '#4d6275'); f.addColorStop(0.5, '#1d2832'); f.addColorStop(1, '#33424f'); g.fillStyle = f; g.fillRect(X, Y, W, H);
      if (lit[i] && !glassy) { g.fillStyle = 'rgba(230,215,190,.35)'; g.fillRect(X, Y, W * 0.22, H); g.fillRect(X + W * 0.78, Y, W * 0.22, H); }
      g.fillStyle = style.frame; g.fillRect(X + W / 2 - 4, Y, 8, H); if (!glassy) g.fillRect(X, Y + H * 0.36, W, 6);
    });
  });
  const height = canvas(512, 512, (g) => {
    g.scale(0.5, 0.5); g.fillStyle = '#b0b0b0'; g.fillRect(0, 0, N, N);
    if (style.kind === 'brique') { g.fillStyle = '#8a8a8a'; for (let y = 0; y < N; y += 11) g.fillRect(0, y, N, 2); }
    if (style.kind === 'pierre') { g.fillStyle = '#707070'; for (let y = 0; y < N; y += 64) g.fillRect(0, y, N, 5); }
    each((x, y) => { const X = x + wx * c, Y = y + wy * c, W = ww * c, H = wh * c; g.fillStyle = '#fff'; g.fillRect(X - 12, Y - 12, W + 24, H + 24); g.fillStyle = '#303030'; g.fillRect(X, Y, W, H); g.fillStyle = '#dcdcdc'; g.fillRect(X + W / 2 - 5, Y, 10, H); g.fillRect(X - 18, Y + H + 8, W + 36, 16); });
  });
  const h = height.getContext('2d').getImageData(0, 0, 512, 512).data, at = (x, y) => h[(((y + 512) % 512) * 512 + ((x + 512) % 512)) * 4] / 255;
  const normal = canvas(512, 512, (g) => { const m = g.createImageData(512, 512); for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const a = (at(x - 1, y) - at(x + 1, y)) * 2.2, b = (at(x, y + 1) - at(x, y - 1)) * 2.2, l = Math.hypot(a, b, 1), i = (y * 512 + x) * 4; m.data[i] = (a / l * 0.5 + 0.5) * 255; m.data[i + 1] = (b / l * 0.5 + 0.5) * 255; m.data[i + 2] = (0.5 / l + 0.5) * 255; m.data[i + 3] = 255; } g.putImageData(m, 0, 0); });
  // Vert = rugosité (verre lisse, mur mat), bleu = métal.
  const rough = canvas(256, 256, (g) => { g.scale(0.25, 0.25); g.fillStyle = '#00e600'; g.fillRect(0, 0, N, N); each((x, y) => { g.fillStyle = '#001a00'; g.fillRect(x + wx * c, y + wy * c, ww * c, wh * c); }); });
  const glow = canvas(256, 256, (g) => { g.scale(0.25, 0.25); g.fillStyle = '#000'; g.fillRect(0, 0, N, N); each((x, y, i) => { if (!lit[i]) return; g.fillStyle = lit[i]; g.globalAlpha = 0.55 + rnd() * 0.45; g.fillRect(x + wx * c + 6, y + wy * c + 6, ww * c - 12, wh * c - 12); g.globalAlpha = 1; }); });
  const T = (q, srgb) => { const t = srgb ? toTexture(q) : new THREE.CanvasTexture(q); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  return { map: T(color, true), normalMap: T(normal), roughnessMap: T(rough), emissiveMap: T(glow, true) };
}

function shopTexture() {
  const names = ['CAFÉ', 'GARAGE', 'HÔTEL', 'CINÉMA', 'BOULANGERIE', 'LIBRAIRIE', 'PIZZA', 'FLEURS'], tones = ['#e23b3b', '#2f7df0', '#f2b233', '#d94fd0', '#38c172', '#ff7a2f', '#ffe14d', '#4fd6e0'];
  return toTexture(canvas(1024, 512, (g) => names.forEach((n, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 256;
    g.fillStyle = '#15171b'; g.fillRect(x, y, 256, 256); g.fillStyle = '#1d2024'; g.fillRect(x + 6, y + 6, 244, 60);
    g.fillStyle = tones[i]; g.font = `900 ${n.length > 8 ? 27 : 38}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x + 128, y + 38);
    const f = g.createLinearGradient(0, y + 80, 0, y + 250); f.addColorStop(0, '#fff1cf'); f.addColorStop(1, '#a9762f'); g.fillStyle = f; g.fillRect(x + 12, y + 78, 148, 168); g.fillRect(x + 176, y + 78, 66, 172);
    g.fillStyle = 'rgba(60,35,15,.6)'; for (let k = 0; k < 6; k++) g.fillRect(x + 20 + k * 23, y + 190 - ((k * 37) % 40), 15, 56 + ((k * 37) % 40));
    g.fillStyle = '#2a2d32'; g.fillRect(x + 84, y + 78, 5, 168); g.fillRect(x + 207, y + 78, 4, 172);
  })));
}

const uvBox = (w, h, d, style) => {
  // Boîte dont les UV comptent les travées et les étages (une texture = 4 × 4).
  const g = new THREE.BoxGeometry(w, h, d), n = g.attributes.normal, p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) { const s = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) + d / 2 : p.getX(i) + w / 2; uv.setXY(i, Math.abs(n.getY(i)) > 0.5 ? 0.02 : Math.round((Math.abs(n.getX(i)) > 0.5 ? d : w) / style.bay) * (s / (Math.abs(n.getX(i)) > 0.5 ? d : w)) / 4, Math.abs(n.getY(i)) > 0.5 ? 0.02 : (p.getY(i) + h / 2) / style.floor / 4); }
  return g.toNonIndexed();
};

// Emplacements : façades alignées des deux côtés, sans mordre sur la chaussée ni se chevaucher.
export function placeBuildings(track) {
  const rnd = mulberry32(track.map.seed + 9), list = [], corners = (b, m = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => { const x = a * (b.w / 2 + m), z = c * (b.d / 2 + m), s = Math.sin(b.rot), k = Math.cos(b.rot); return [b.x + x * k + z * s, b.z - x * s + z * k]; });
  const inside = (b, [x, z], m) => { const s = Math.sin(b.rot), k = Math.cos(b.rot), dx = x - b.x, dz = z - b.z; return Math.abs(dx * k - dz * s) < b.w / 2 + m && Math.abs(dx * s + dz * k) < b.d / 2 + m; };
  const free = (b) => {
    const pts = [...corners(b), [b.x, b.z], ...corners({ ...b, w: 0.1 }), ...corners({ ...b, d: 0.1 })];
    return pts.every(([x, z]) => track.distance(x, z) > track.halfWidth + 6.4 && !track.structures.some((s) => s.open && Math.hypot(s.x - x, s.z - z) < s.r + 1.2)) && !list.some((o) => Math.hypot(o.x - b.x, o.z - b.z) < 40 && (pts.some((p) => inside(o, p, 0.4)) || [...corners(o), [o.x, o.z]].some((p) => inside(b, p, 0.4))));
  };
  for (const row of [0, 1]) for (const side of [1, -1]) for (let i = 0; i < track.n;) {
    const style = Math.floor(rnd() * 4), S = STYLES[style], w = S.bay * (4 + Math.floor(rnd() * 3)), d = S.bay * 4, floors = row ? 9 + Math.floor(rnd() * 14) : 3 + Math.floor(rnd() * 6);
    const p = track.at(i + w / 2 / track.step, side * (track.halfWidth + 6.9 + d / 2 + row * 26)), b = { x: p.x, z: p.z, rot: p.heading - (side * Math.PI) / 2, w, d, h: floors * S.floor + 1, floors, style, row, tint: rnd(), shop: Math.floor(rnd() * 8), seed: rnd() };
    if (free(b)) { list.push(b); i += (w + 0.6) / track.step; } else i += 2;
  }
  return list;
}

export function buildCity(track, assets, instances) {
  const { map } = track, group = new THREE.Group(), night = !!map.night, rnd = mulberry32(5);
  const S = (o) => new THREE.MeshStandardMaterial(o), std = { envMapIntensity: 0.8 };
  const mats = STYLES.map((s, i) => S({ ...facade(s, 40 + i), roughness: 1, normalScale: new THREE.Vector2(1.4, 1.4), emissive: '#fff', emissiveIntensity: night ? 1.5 : 0, envMapIntensity: 0.9 }));
  // Tours lointaines : matériau simple, le relief n'y serait pas visible.
  const distant = mats.map((m) => new THREE.MeshLambertMaterial({ map: m.map, emissiveMap: m.emissiveMap, emissive: '#fff', emissiveIntensity: m.emissiveIntensity }));
  const shopMap = shopTexture(), shop = S({ map: shopMap, emissiveMap: shopMap, emissive: '#fff', emissiveIntensity: night ? 1.25 : 0.12, roughness: 0.3 });
  const metal = S({ color: '#5a6066', metalness: 0.9, roughness: 0.45 }), dark = S({ color: '#22252a', roughness: 0.6, metalness: 0.3 }), stone = S({ color: '#d2ccc0', normalMap: assets.rock.normal, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.88 });
  const lamp = S({ color: '#fff', emissive: night ? '#ffc98a' : '#fff4dc', emissiveIntensity: night ? 9 : 0.4 });
  const list = track.buildings;
  const awnings = [], extras = { stone: [], metal: [], dark: [] }, put = (k, g, b) => extras[k].push(g.rotateY(b.rot).translate(b.x, track.base(b.x, b.z), b.z));
  // Pièces simples à 12 facettes : à cette échelle un chanfrein ne se verrait pas.
  const slab = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const walls = {}, store = (k, g, b) => (walls[k] ??= []).push(g.rotateY(b.rot).translate(b.x, track.base(b.x, b.z), b.z));
  for (const b of list) {
    const st = STYLES[b.style], base = b.row ? 0 : 4.1;
    const g = uvBox(b.w, b.h, b.d, st).translate(0, base + b.h / 2, 0), uv = g.attributes.uv, off = [Math.floor(b.seed * 4) / 4, Math.floor(b.seed * 97) % 4 / 4];
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + off[0], uv.getY(i) + off[1]);
    store(b.row ? `loin${b.style}` : `mur${b.style}`, g, b);
    if (b.row) { put('metal', slab(b.w * 0.3, 2.2, b.d * 0.3, 0, b.h + 1.1, 0, 0.05), b); continue; }
    // Rez-de-chaussée : vitrines encadrées, piliers, bandeau et stores.
    put('stone', slab(b.w, base, b.d - 0.8, 0, base / 2, -0.4, 0.02), b); put('stone', slab(b.w + 0.5, 0.5, b.d + 0.5, 0, base, 0, 0.05), b); put('stone', slab(b.w + 0.7, 0.6, b.d + 0.7, 0, base + b.h, 0, 0.06), b);
    const n = Math.max(2, Math.round(b.w / 5.2)), w = b.w / n;
    for (let k = 0; k <= n; k++) put('stone', slab(0.55, base, 0.6, -b.w / 2 + k * w, base / 2, b.d / 2 - 0.2, 0.04), b);
    for (let k = 0; k < n; k++) {
      const id = (b.shop + k * 3) % 8, q = new THREE.PlaneGeometry(w - 0.55, base - 0.5).translate(-b.w / 2 + (k + 0.5) * w, base / 2 - 0.1, b.d / 2 - 0.35), u = q.attributes.uv;
      for (let i = 0; i < 4; i++) u.setXY(i, ((id % 4) + u.getX(i)) / 4, 1 - (Math.floor(id / 4) + 1 - u.getY(i)) / 2);
      store('vitrine', q.toNonIndexed(), b);
      if ((id + k) % 2) awnings.push({ g: [slab(w - 0.9, 0.05, 1.3, 0, 0, 0.6, 0.01).rotateX(0.34), ...[-1, 1].map((s) => tube([s * (w / 2 - 0.6), -0.4, 0], [s * (w / 2 - 0.6), -0.42, 1.1], 0.02, 5))], x: -b.w / 2 + (k + 0.5) * w, y: 3.05, z: b.d / 2 - 0.1, b, id });
    }
    // Balcons, climatiseurs, descentes et équipements de toiture.
    if (b.style !== 2) for (let f = 1; f < b.floors; f++) for (let k = 0; k < b.w / st.bay - 0.5; k++) {
      const x = -b.w / 2 + (k + 0.5) * st.bay, y = base + f * st.floor + 0.55;
      if ((k + f * 2 + Math.floor(b.seed * 9)) % 3 === 0) { put('stone', slab(st.bay * 0.78, 0.12, 0.95, x, y - 0.1, b.d / 2 + 0.45, 0.02), b); put('metal', slab(st.bay * 0.78, 0.05, 0.05, x, y + 0.85, b.d / 2 + 0.9, 0.01), b); for (let r = -3; r <= 3; r++) put('metal', slab(0.025, 0.88, 0.025, x + (r * st.bay * 0.76) / 6, y + 0.42, b.d / 2 + 0.9, 0.004), b); }
      else if ((k * 5 + f) % 7 === 2) put('metal', slab(0.8, 0.5, 0.32, x, y - 0.35, b.d / 2 + 0.16, 0.03), b);
    }
    put('dark', tube([b.w / 2 - 0.25, 0, b.d / 2 + 0.08], [b.w / 2 - 0.25, base + b.h, b.d / 2 + 0.08], 0.06, 6), b);
    put('metal', slab(2.2, 1.3, 1.6, b.w * 0.2, base + b.h + 0.9, -b.d * 0.15, 0.05), b); put('metal', tube([-b.w * 0.3, base + b.h, 0], [-b.w * 0.3, base + b.h + 4.5, 0], 0.04, 5), b);
    if (b.seed > 0.6) { put('dark', new THREE.CylinderGeometry(1.25, 1.25, 2.3, 16).translate(-b.w * 0.15, base + b.h + 2.4, -b.d * 0.2), b); put('dark', new THREE.ConeGeometry(1.4, 0.7, 16).translate(-b.w * 0.15, base + b.h + 3.9, -b.d * 0.2), b); for (const s of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) put('metal', tube([-b.w * 0.15 + s[0] * 0.8, base + b.h, -b.d * 0.2 + s[1] * 0.8], [-b.w * 0.15 + s[0] * 0.8, base + b.h + 1.3, -b.d * 0.2 + s[1] * 0.8], 0.06, 5), b); }
  }
  // Pièces fusionnées par secteur de 110 m, pour n'afficher que ce qui est visible.
  const sectors = (l) => { const cells = new Map(); for (const g of l) { g.computeBoundingSphere(); const c = g.boundingSphere.center, id = `${Math.floor(c.x / 110)},${Math.floor(c.z / 110)}`; if (!cells.has(id)) cells.set(id, []); cells.get(id).push(g); } return cells.values(); };
  for (const [k, l] of Object.entries(walls)) for (const part of sectors(l)) {
    const o = new THREE.Mesh(mergeGeometries(part), k === 'vitrine' ? shop : (k.startsWith('loin') ? distant : mats)[+k.at(-1)]);
    o.castShadow = k.startsWith('mur'); o.receiveShadow = !k.startsWith('loin'); group.add(o);
  }
  for (const [k, m] of [['stone', stone], ['metal', metal], ['dark', dark]]) {
    for (const l of sectors(extras[k])) { const g = merge(l), uv = new Float32Array(g.attributes.position.count * 2); for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = (g.attributes.position.getX(i) + g.attributes.position.getZ(i)) * 0.3; uv[i * 2 + 1] = g.attributes.position.getY(i) * 0.3; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); const o = new THREE.Mesh(g, m); o.castShadow = k === 'stone'; o.receiveShadow = true; group.add(o); }
  }
  const cloth = ['#a5232b', '#1f5f4a', '#22457e', '#c27a1e'].map((c) => S({ color: c, roughness: 0.92, side: THREE.DoubleSide }));
  cloth.forEach((m, i) => { const l = awnings.filter((a) => a.id % 4 === i).map((a) => merge(a.g).translate(a.x, a.y, a.z).rotateY(a.b.rot).translate(a.b.x, track.base(a.b.x, a.b.z), a.b.z)); if (l.length) { const o = new THREE.Mesh(merge(l), m); o.castShadow = true; group.add(o); } });

  // Trottoirs : dalles, bordure en granit.
  const pave = toTexture(canvas(512, 512, (g) => { g.fillStyle = '#8f8d88'; g.fillRect(0, 0, 512, 512); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 128 + rnd() * 28; g.fillStyle = `rgb(${v},${v - 2},${v - 7})`; g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122); } for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},.1)`; g.fillRect(rnd() * 512, rnd() * 512, 2, 2); } }), { repeat: true });
  for (const side of [1, -1]) {
    const pos = [], uv = [], idx = [], p = {}, rows = [[2.55, 0], [2.55, 0.17], [2.8, 0.19], [7.2, 0.2]];
    for (let i = 0; i <= track.n; i++) rows.forEach(([o, y], k) => { track.at(i, side * (track.halfWidth + o), p); pos.push(p.x, track.base(p.x, p.z) + y, p.z); uv.push((o + y) / 3, (i * track.step) / 3); if (i < track.n && k < 3) { const a = i * 4 + k, b = a + 4; idx.push(...(side > 0 ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1])); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); const f = g.toNonIndexed(); f.computeVertexNormals();
    const o = new THREE.Mesh(f, S({ map: pave, roughness: map.wet ? 0.45 : 0.85, side: THREE.DoubleSide, ...std })); o.receiveShadow = true; group.add(o);
  }
  // Lampadaires, halo au sol la nuit, feux tricolores, bancs et poubelles.
  const posts = [], lights = [], seats = [], p = {};
  for (let i = 4; i < track.n; i += 13) { const side = (i / 13) % 2 < 1 ? 1 : -1; track.at(i, side * (track.halfWidth + 3.3), p); posts.push({ ...p, side }); }
  for (let i = 12; i < track.n; i += 47) for (const side of [1, -1]) { track.at(i, side * (track.halfWidth + 3.1), p); lights.push({ ...p, side }); }
  for (let i = 9; i < track.n; i += 21) { const side = i % 2 ? 1 : -1; track.at(i, side * (track.halfWidth + 5.6), p); seats.push({ ...p, side }); }
  // Face avant du mobilier (+z) tournée vers la chaussée.
  const at = (q, o) => { o.position.set(q.x, track.base(q.x, q.z) + 0.18, q.z); o.rotation.y = q.heading - (q.side * Math.PI) / 2; };
  for (const q of posts) { const a = q.heading - (q.side * Math.PI) / 2; track.lamps.push({ x: q.x + Math.sin(a) * 1.9, y: track.base(q.x, q.z) + 7.95, z: q.z + Math.cos(a) * 1.9 }); }
  group.add(instances(merge(new THREE.CylinderGeometry(0.16, 0.22, 0.8, 12).translate(0, 0.4, 0), tube([0, 0.7, 0], [0, 7.4, 0], 0.075, 10), tube([0, 7.3, 0], [0, 7.9, 1.6], 0.05, 8), box(0.34, 0.14, 0.9, 0, 7.92, 1.9, 0.04)), metal, posts, at),
    instances(merge(box(0.26, 0.03, 0.75, 0, 7.84, 1.9, 0.01)), lamp, posts, at, { cast: false }),
    instances(merge(tube([0, 0, 0], [0, 4.6, 0], 0.07, 9), tube([0, 4.5, 0], [0, 4.6, 2], 0.05, 7), box(0.34, 0.98, 0.3, 0, 4.1, 2, 0.04), [0, 1, 2].map((k) => box(0.3, 0.04, 0.2, 0, 4.52 - k * 0.3, 2.22, 0.01))), dark, lights, at, { range: 170 }),
    instances(merge(new THREE.SphereGeometry(0.11, 12, 8).translate(0, 3.78, 2.12)), S({ color: '#1f6', emissive: '#18ff6a', emissiveIntensity: 5 }), lights, at, { cast: false, range: 170 }),
    instances(merge([0, 1, 2, 3].map((k) => box(1.7, 0.045, 0.1, 0, 0.45, -0.18 + k * 0.13, 0.01)), [0, 1, 2].map((k) => box(1.7, 0.1, 0.04, 0, 0.6 + k * 0.14, -0.27 - k * 0.03, 0.01)), [-0.7, 0.7].map((x) => box(0.06, 0.45, 0.45, x, 0.22, 0, 0.01)), new THREE.CylinderGeometry(0.24, 0.2, 0.75, 14).translate(1.4, 0.38, 0)), dark, seats, at, { range: 90 }));
  if (night) {
    const spot = toTexture(canvas(128, 128, (g) => { const f = g.createRadialGradient(64, 64, 0, 64, 64, 64); f.addColorStop(0, 'rgba(255,196,128,.62)'); f.addColorStop(0.5, 'rgba(255,170,96,.22)'); f.addColorStop(1, 'rgba(255,150,80,0)'); g.fillStyle = f; g.fillRect(0, 0, 128, 128); }));
    const pool = new THREE.MeshBasicMaterial({ map: spot, color: new THREE.Color(0.55, 0.5, 0.44), fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
    const m = instances(new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2).translate(0, -0.12, 3.6), pool, posts, at, { cast: false, receive: false });
    m.children.forEach((c) => { c.renderOrder = -1; }); group.add(m);
  }
  return group;
}

// Murets continus des deux côtés : le circuit urbain est fermé.
export function cityWalls(track, instances, wall, concrete, steel) {
  const items = [], count = Math.floor(track.length / 3);
  for (const side of [1, -1]) for (let k = 0; k < count; k++) items.push({ ...track.at((k * track.length) / count / track.step, side * (track.railOffset + 0.12)), k });
  const at = (q, o, c) => { o.position.set(q.x, track.base(q.x, q.z) - 0.02, q.z); o.rotation.y = q.heading; c?.set(q.k % 6 === 0 ? '#c43a34' : q.k % 6 === 3 ? '#f2f0ea' : '#b9b7b0'); };
  return [instances(wall.concrete, concrete, items, at, { cell: 60 }), instances(wall.steel, steel, items, (q, o) => at(q, o), { cell: 60, range: 45, cast: false })];
}
