// Prépare les modèles du dossier « voitures » pour le jeu : npm run voitures
// Mise à l'échelle, orientation, séparation des roues, tri des matériaux, allègement et compression.
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3d';
import sharp from 'sharp';

const IN = 'voitures', OUT = 'src/assets/cars', BUDGET = 95000;
// Réglages propres à un fichier : longueur réelle (m), demi-tour éventuel, règles « nom de matériau → famille ».
const RULES = fs.existsSync(`${IN}/reglages.json`) ? JSON.parse(fs.readFileSync(`${IN}/reglages.json`, 'utf8')) : {};
const DEFAULT = [
  ['tire', 'tire|tyre|pneu|rubber'], ['caliper', 'caliper|etrier'], ['disc', 'disc|rotor'], ['rim', 'rim|wheel|jante'],
  ['glass', 'glass|window|windshield|vitre'], ['tail', 'tail|brake.?light|stop|redlight'], ['head', 'head.?light|lamp|led|phare|running'],
  ['chrome', 'chrome|mirror|metal|exhaust|steel|alum'], ['interior', 'interior|leather|seat|dash|carpet|alcantara|steer|engine|cockpit'],
  ['logo', 'logo|badge|plate|decal|sticker'], ['paint', 'paint|body|carpaint|coloured|livery'], ['gloss', 'gloss|carbon|piano'], ['plastic', 'plastic|rubber|black'],
];
const KEEP = { paint: 1, glass: 0.7, gloss: 0.75, plastic: 0.5, head: 0.4, tail: 0.6, chrome: 0.32, logo: 0.35, interior: 0.05, caliper: 0.3, disc: 0.6, rim: 0.8, tire: 0.95, brut: 0.7 };
const family = (name, rules) => (rules.find(([, re]) => new RegExp(re, 'i').test(name)) ?? ['brut'])[0];
// Matériau non reconnu : on garde l'aspect d'origine (les valeurs 1 / 1 du format signifient « non renseigné »).
const raw = (m, name) => { let r = m?.getRoughnessFactor() ?? 0.7, k = m?.getMetallicFactor() ?? 0; if (r > 0.95 && k > 0.95 && !/metal|alu|chrome|silver|steel|mirror/i.test(name)) { r = 0.72; k = 0; } return [Math.max(0.12, r), k, m?.getAlphaMode() === 'BLEND' ? m.getBaseColorFactor()[3] : 1, m?.getAlphaMode() === 'MASK' ? 1 : 0].map((v) => +v.toFixed(2)); };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function collect(root) {
  const parts = [];
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue;
    const w = node.getWorldMatrix(), det = w[0] * (w[5] * w[10] - w[6] * w[9]) - w[4] * (w[1] * w[10] - w[2] * w[9]) + w[8] * (w[1] * w[6] - w[2] * w[5]);
    for (const prim of node.getMesh().listPrimitives()) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices();
      if (!P || prim.getMode() !== 4) continue;
      const n = P.getCount(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), v = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        P.getElement(i, v);
        for (let c = 0; c < 3; c++) pos[i * 3 + c] = w[c] * v[0] + w[4 + c] * v[1] + w[8 + c] * v[2] + w[12 + c];
        if (N) { N.getElement(i, v); const q = [0, 1, 2].map((c) => w[c] * v[0] + w[4 + c] * v[1] + w[8 + c] * v[2]), l = Math.hypot(...q) || 1; q.forEach((x, c) => { nor[i * 3 + c] = x / l; }); }
        if (U) { U.getElement(i, v); uv[i * 2] = v[0]; uv[i * 2 + 1] = v[1]; }
      }
      const idx = I ? Uint32Array.from(I.getArray()) : Uint32Array.from({ length: n }, (_, i) => i);
      if (det < 0) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
      parts.push({ name: prim.getMaterial()?.getName() ?? '', material: prim.getMaterial(), pos, nor, uv, idx });
    }
  }
  return parts;
}
const each = (p, f) => { for (let i = 0; i < p.pos.length; i += 3) f(p.pos, i); };
function bounds(parts) {
  const b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
  for (const p of parts) each(p, (a, i) => { for (let c = 0; c < 3; c++) { b.min[c] = Math.min(b.min[c], a[i + c]); b.max[c] = Math.max(b.max[c], a[i + c]); } });
  return b;
}

// Pneus reconnus à leur forme : morceaux d'un seul tenant, ronds de profil, étroits, posés au sol.
function roundIslands(parts) {
  const all = bounds(parts), L = all.max[2] - all.min[2], found = [];
  for (const p of parts) {
    const id = new Map(), n = p.pos.length / 3, up = new Int32Array(n), weld = new Int32Array(n), find = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
    for (let i = 0; i < n; i++) { up[i] = i; const k = `${Math.round(p.pos[i * 3] / L * 8000)},${Math.round(p.pos[i * 3 + 1] / L * 8000)},${Math.round(p.pos[i * 3 + 2] / L * 8000)}`; if (!id.has(k)) id.set(k, i); weld[i] = id.get(k); }
    for (let t = 0; t < p.idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => find(weld[p.idx[t + k]])); up[b] = a; up[find(c)] = find(a); }
    const boxes = new Map();
    for (let i = 0; i < n; i++) { const k = find(weld[i]); let q = boxes.get(k); if (!q) boxes.set(k, q = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }); for (let c = 0; c < 3; c++) { q.min[c] = Math.min(q.min[c], p.pos[i * 3 + c]); q.max[c] = Math.max(q.max[c], p.pos[i * 3 + c]); } }
    for (const q of boxes.values()) { const d = [0, 1, 2].map((c) => q.max[c] - q.min[c]); if (Math.abs(d[1] - d[2]) < 0.07 * d[1] && d[1] > 0.11 * L && d[1] < 0.22 * L && d[0] < 0.62 * d[1] && q.min[1] < all.min[1] + 0.035 * L) found.push(q); }
  }
  // Dans chaque coin, seuls comptent les plus grands ronds : disques et moyeux sont écartés.
  const cx = (all.min[0] + all.max[0]) / 2, cz = (all.min[2] + all.max[2]) / 2, corner = (q) => (q.min[0] + q.max[0] > 2 * cx ? 1 : 0) + (q.min[2] + q.max[2] > 2 * cz ? 2 : 0), size = (q) => q.max[1] - q.min[1];
  const best = [0, 0, 0, 0]; for (const q of found) best[corner(q)] = Math.max(best[corner(q)], size(q));
  return best.every(Boolean) ? found.filter((q) => size(q) > best[corner(q)] * 0.93) : [];
}

// Soude les sommets identiques puis réduit le nombre de facettes en gardant la silhouette.
function reduce({ pos, nor, uv, col, idx }, ratio) {
  const key = new Map(), map = new Uint32Array(pos.length / 3), P = [], N = [], U = [], C = [];
  for (let i = 0; i < map.length; i++) {
    const k = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]].map((v) => Math.round(v * 4000)).join() + '|' + [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]].map((v) => Math.round(v * 12)).join() + '|' + Math.round(uv[i * 2] * 2000) + ',' + Math.round(uv[i * 2 + 1] * 2000) + '|' + col[i];
    let j = key.get(k);
    if (j === undefined) { j = P.length / 3; key.set(k, j); P.push(...pos.slice(i * 3, i * 3 + 3)); N.push(...nor.slice(i * 3, i * 3 + 3)); U.push(uv[i * 2], uv[i * 2 + 1]); C.push(col[i]); }
    map[i] = j;
  }
  let I = Uint32Array.from(idx, (i) => map[i]);
  I = I.filter((_, i) => { const t = i - (i % 3); return I[t] !== I[t + 1] && I[t + 1] !== I[t + 2] && I[t] !== I[t + 2]; });
  if (ratio < 0.98 && I.length > 60) {
    const V = new Float32Array(P), want = Math.max(12, Math.floor((I.length * ratio) / 3) * 3);
    let [out] = MeshoptSimplifier.simplifyWithAttributes(I, V, 3, new Float32Array(N), 3, [0.4, 0.4, 0.4], null, want, 0.02, ['Prune']);
    if (out.length > want * 1.6) [out] = MeshoptSimplifier.simplifySloppy(I, V, 3, null, want, 0.02);
    I = out;
  }
  const used = new Map(), J = Uint32Array.from(I, (i) => { if (!used.has(i)) used.set(i, used.size); return used.get(i); }), g = { pos: [], nor: [], uv: [], col: [], idx: J };
  for (const i of used.keys()) { g.pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); g.nor.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); g.uv.push(U[i * 2], U[i * 2 + 1]); g.col.push(C[i]); }
  return g;
}

// Recalcule les normales d'une pièce très allégée : lisses sous 40°, arêtes vives au-delà.
function creased(g) {
  const F = [], at = new Map(), n = g.idx.length, key = (i) => [0, 1, 2].map((c) => Math.round(g.pos[i * 3 + c] * 5000)).join();
  for (let t = 0; t < n; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => g.pos.slice(g.idx[t + k] * 3, g.idx[t + k] * 3 + 3)), u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    F.push([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
    for (let k = 0; k < 3; k++) { const q = key(g.idx[t + k]); at.set(q, [...(at.get(q) ?? []), t / 3]); }
  }
  const len = F.map((v) => Math.hypot(...v) || 1e-9), out = { pos: [], nor: [], uv: [], col: [], idx: new Uint32Array(n) }, seen = new Map();
  for (let i = 0; i < n; i++) {
    const v = g.idx[i], t = (i / 3) | 0, m = [0, 0, 0];
    for (const o of at.get(key(v))) if ((F[o][0] * F[t][0] + F[o][1] * F[t][1] + F[o][2] * F[t][2]) / (len[o] * len[t]) > 0.766) for (let k = 0; k < 3; k++) m[k] += F[o][k];
    const l = Math.hypot(...m) || 1, nn = m.map((x) => x / l), id = `${v}|${nn.map((x) => Math.round(x * 50))}`;
    if (!seen.has(id)) { seen.set(id, out.pos.length / 3); out.pos.push(...g.pos.slice(v * 3, v * 3 + 3)); out.nor.push(...nn); out.uv.push(g.uv[v * 2], g.uv[v * 2 + 1]); out.col.push(g.col[v]); }
    out.idx[i] = seen.get(id);
  }
  return out;
}

for (const file of fs.readdirSync(IN).filter((f) => /\.gl(b|tf)$/i.test(f) && (process.argv.length < 3 || process.argv.slice(2).includes(path.parse(f).name)))) {
  const id = path.parse(file).name, conf = RULES[id] ?? {}, rules = [...(conf.familles ?? []), ...DEFAULT];
  const src = await io.read(`${IN}/${file}`), root = src.getRoot(), extras = root.getAsset().extras ?? {};
  let parts = collect(root).filter((p) => !(conf.ignorer && new RegExp(conf.ignorer, 'i').test(p.name)) && !(p.material?.getAlphaMode() === 'BLEND' && !p.material.getBaseColorTexture() && p.material.getBaseColorFactor()[3] < 0.06));
  for (const p of parts) p.family = family(p.name, rules);

  // 1. Orientation : longueur sur z, avant vers +z.
  let b = bounds(parts);
  const turn = (f) => parts.forEach((p) => { for (const a of [p.pos, p.nor]) for (let i = 0; i < a.length; i += 3) [a[i], a[i + 2]] = f(a[i], a[i + 2]); });
  if (b.max[0] - b.min[0] > b.max[2] - b.min[2]) turn((x, z) => [-z, x]);
  const mean = (fam) => { let s = 0, n = 0; for (const p of parts) if (p.family === fam) each(p, (a, i) => { s += a[i + 2]; n++; }); return n ? s / n : 0; };
  if (conf.demiTour ?? mean('tail') > mean('head')) turn((x, z) => [-x, -z]);

  // 2. Roues : quatre groupes de pneus → centre, rayon, largeur.
  let tb, mid, quad;
  for (let pass = 0; pass < 2; pass++) {
  let tires = parts.filter((p) => p.family === 'tire');
  const round = roundIslands(parts), byShape = round.length >= 4 && !conf.pneusParNom, wheelsFrom = byShape ? round.map((q) => ({ pos: [...q.min, ...q.max] })) : tires;
  tires = wheelsFrom;
  if (!tires.length) { if (!pass) console.warn(`${file} : pneus introuvables, indiquez leur matériau dans voitures/reglages.json`); break; }
  tb = bounds(tires); mid = [(tb.min[0] + tb.max[0]) / 2, 0, (tb.min[2] + tb.max[2]) / 2];
  quad = {};
  for (const p of tires) each(p, (a, i) => { const k = (a[i] > mid[0] ? 'L' : 'R') + (a[i + 2] > mid[2] ? 'F' : 'B'), q = (quad[k] ??= { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }); for (let c = 0; c < 3; c++) { q.min[c] = Math.min(q.min[c], a[i + c]); q.max[c] = Math.max(q.max[c], a[i + c]); } });
    if (Object.keys(quad).length < 4) break;
    // Modèle enregistré de travers : on aligne les essieux sur l'axe de la voiture, puis on remesure.
    const c = (k, i) => (quad[k].min[i] + quad[k].max[i]) / 2, dx = (c('LF', 0) + c('RF', 0) - c('LB', 0) - c('RB', 0)) / 2, dz = (c('LF', 2) + c('RF', 2) - c('LB', 2) - c('RB', 2)) / 2, yaw = Math.atan2(dx, dz);
    if (Math.abs(yaw) < 0.008) break;
    const co = Math.cos(yaw), si = Math.sin(yaw);
    turn((x, z) => [x * co - z * si, x * si + z * co]);
  }
  if (!quad || Object.keys(quad).length < 4) continue;

  // 3. Échelle réelle, voiture centrée, pneus au sol.
  b = bounds(parts);
  const scale = (conf.longueur ?? 4.5) / (b.max[2] - b.min[2]), shift = [-mid[0], -tb.min[1], -(b.min[2] + b.max[2]) / 2];
  for (const p of parts) for (let i = 0; i < p.pos.length; i++) p.pos[i] = (p.pos[i] + shift[i % 3]) * scale;
  const wheel = (k) => { const q = quad[k], c = [0, 1, 2].map((i) => ((q.min[i] + q.max[i]) / 2 + shift[i]) * scale); return { x: c[0], y: c[1], z: c[2], r: ((q.max[1] - q.min[1]) / 2) * scale, w: (q.max[0] - q.min[0]) * scale }; };
  const wheels = { F: wheel('LF'), B: wheel('LB'), RF: wheel('RF'), RB: wheel('RB') };

  // 4. Répartition des facettes : caisse ou roues (les roues de droite sont le miroir de celles de gauche).
  const groups = new Map(), textures = new Map(), looks = new Map(), images = new Map();
  for (const p of parts) {
    const m = p.material, tex = m?.getBaseColorTexture(), c = m?.getBaseColorFactor() ?? [1, 1, 1, 1];
    const color = tex && p.family !== 'tire' ? 0xffffff : c.slice(0, 3).reduce((s, v) => s * 256 + Math.round(255 * Math.min(1, v) ** (1 / 2.2)), 0);
    const useTex = tex && !['tire', 'glass', 'caliper', 'disc'].includes(p.family);
    const look = p.family === 'brut' ? raw(m, p.name) : null, lookKey = look ? JSON.stringify(look) : '';
    if (look && !looks.has(lookKey)) looks.set(lookKey, looks.size);
    if (useTex && !textures.has(tex)) textures.set(tex, textures.size);
    for (let t = 0; t < p.idx.length; t += 3) {
      const V = [0, 1, 2].map((k) => { const i = p.idx[t + k] * 3; return [p.pos[i], p.pos[i + 1], p.pos[i + 2]]; });
      let zone = 'body', kind = p.family;
      // Verre commun aux phares et aux feux : la partie arrière devient un feu rouge.
      if (conf.feuxArriere && new RegExp(conf.feuxArriere).test(p.name) && V[0][2] < 0) kind = 'tail';
      if (p.family !== 'caliper') for (const [k, q] of Object.entries(wheels)) if (V.every((v) => Math.hypot(v[1] - q.y, v[2] - q.z) < q.r * 1.015 && Math.abs(v[0] - q.x) < q.w * 0.62)) zone = k;
      if (zone[0] === 'R') continue;
      const key = `${zone}:${kind}${look ? `~${looks.get(lookKey)}` : ''}${useTex ? `:${textures.get(tex)}` : ''}`, g = groups.get(key) ?? { pos: [], nor: [], uv: [], col: [], idx: [], tex: useTex ? tex : null };
      groups.set(key, g);
      const o = wheels[zone] ?? { x: 0, y: 0, z: 0 };
      for (let k = 0; k < 3; k++) { const i = p.idx[t + k]; g.idx.push(g.pos.length / 3); g.pos.push(V[k][0] - o.x, V[k][1] - o.y, V[k][2] - o.z); g.nor.push(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]); g.uv.push(p.uv[i * 2], p.uv[i * 2 + 1]); g.col.push(color); }
    }
  }

  // 5. Allègement, puis écriture d'un GLB compressé.
  const weight = (k) => KEEP[k.split(':')[1].split('~')[0]] ?? 0.5, total = [...groups].reduce((s, [k, g]) => s + (g.idx.length / 3) * weight(k), 0), f = Math.min(1, BUDGET / total);
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(id);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  let count = 0;
  for (const [key, g] of groups) {
    let r = reduce(g, Math.min(1, f * weight(key)));
    if (r.idx.length < 3) continue;
    if (/:(gloss|plastic|interior)/.test(key) && f * weight(key) < 0.5) r = creased(r);
    count += r.idx.length / 3;
    const acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf), mat = doc.createMaterial(key);
    if (g.tex) {
      // Une image partagée par plusieurs pièces n'est écrite qu'une fois.
      if (!images.has(g.tex)) images.set(g.tex, doc.createTexture(key).setImage(g.tex.getImage()).setMimeType(g.tex.getMimeType()));
      mat.setBaseColorTexture(images.get(g.tex));
    }
    const lin = r.col.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255].map((v) => (v / 255) ** 2.2));
    const prim = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', r.idx)).setAttribute('POSITION', acc('VEC3', new Float32Array(r.pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(r.nor))).setAttribute('COLOR_0', acc('VEC3', new Float32Array(lin)));
    if (g.tex) prim.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(r.uv)));
    scene.addChild(doc.createNode(key).setMesh(doc.createMesh(key).addPrimitive(prim)));
  }
  b = bounds(parts);
  scene.setExtras({ looks: [...looks.keys()].map((k) => JSON.parse(k)), wheels, size: b.max.map((v, i) => +(v - b.min[i]).toFixed(3)), min: b.min, max: b.max });
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 84 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(`${OUT}/${id}.glb`, doc);
  const credit = { titre: extras.title ?? id, auteur: extras.author ?? 'inconnu', licence: extras.license ?? 'à vérifier', source: extras.source ?? '' };
  const list = fs.existsSync(`${OUT}/credits.json`) ? JSON.parse(fs.readFileSync(`${OUT}/credits.json`, 'utf8')) : {};
  list[id] = { ...credit, ...(conf.credit ?? {}), nom: conf.nom ?? extras.title ?? id, couleur: conf.couleur ?? '#c9ccd0', echappements: conf.echappements };
  fs.writeFileSync(`${OUT}/credits.json`, JSON.stringify(list, null, 2));
  console.log(`${id} : ${Math.round(count)} facettes, ${(fs.statSync(`${OUT}/${id}.glb`).size / 1e6).toFixed(1)} Mo, roue ${wheels.F.r.toFixed(2)} m, empattement ${(wheels.F.z - wheels.B.z).toFixed(2)} m`);
}
