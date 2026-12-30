import * as THREE from 'three';
import { canvas } from './textures.js';

// Lumières réelles de la nuit. Leur nombre est fixe : à chaque image elles vont aux sources les plus proches de la caméra,
// et la dernière s'éteint en douceur avant d'être déplacée.
export const LED = '#e6eeff', HALOGEN = '#ffdcae', SODIUM = '#ffc68c';

// Répartition d'un feu de croisement : deux points chauds, coupure nette en haut, relevée du côté du bas-côté.
let pattern;
export function beamPattern() {
  return (pattern ??= (() => {
    const N = 256, c = canvas(N, N, (g) => {
      const img = g.createImageData(N, N), s = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = (x / N) * 2 - 1, v = 1 - (y / N) * 2, cut = 0.05 + Math.max(0, Math.min(0.13, (u - 0.02) * 0.45)), spot = (a, b, w, h) => Math.exp(-(((u - a) / w) ** 2) - ((v - b) / h) ** 2);
        const l = (0.95 * spot(-0.1, -0.04, 0.2, 0.13) + 0.95 * spot(0.12, -0.02, 0.2, 0.13) + 0.5 * spot(0, -0.16, 0.62, 0.26) + 0.12 * spot(0, -0.45, 0.8, 0.5)) * (1 - 0.94 * s(cut - 0.03, cut + 0.05, v)) * (1 - s(0.72, 1, Math.hypot(u, v))), k = (y * N + x) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = 255 * Math.min(1, l) ** (1 / 2.2); img.data[k + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })());
}

const V = () => new THREE.Vector3(), a = V(), b = V();
export const BEAMS = 8;

export class NightLights {
  constructor(scene, track, night, count) {
    this.night = night; this.lamps = night ? track.lamps ?? [] : []; this.scene = scene;
    const spot = (o) => { const l = new THREE.SpotLight('#fff', 0, 60, 1, 1, 2); Object.assign(l, o); scene.add(l, l.target); return l; };
    this.street = Array.from({ length: night && this.lamps.length ? count.lamps : 0 }, () => spot({ angle: 1.12, penumbra: 0.9, distance: 30, decay: 1.7 }));
    this.heads = Array.from({ length: night ? count.heads : 0 }, () => spot({ angle: 0.5, penumbra: 0.9, distance: 80, decay: 1.2 }));
    this.tails = Array.from({ length: night ? count.tails : 0 }, () => { const l = new THREE.PointLight('#ff1a08', 0, 11, 1.8); scene.add(l); return l; });
    // Faisceaux visibles dans l'air : position, direction, couleur, ouverture, portée.
    this.volume = Array.from({ length: BEAMS }, () => ({ p: V(), d: V(), c: V(), cos: 0.8, range: 0 }));
  }

  assign(lights, items, place) {
    const n = lights.length; if (!n) return;
    items.sort((p, q) => p.d - q.d); const edge = items[n]?.d ?? Infinity;
    lights.forEach((l, i) => { const it = items[i]; if (!it) { l.intensity = 0; return; } const near = edge === Infinity ? 1 : 1 - THREE.MathUtils.smoothstep(it.d, edge * 0.72, edge * 0.98); place(l, it, near); });
  }

  // cam : vue rendue ; own : voiture du joueur (déjà éclairée par son propre projecteur).
  update(cam, models, cars, own, haze) {
    cam.getWorldDirection(b); const cx = cam.position.x + b.x * 16, cz = cam.position.z + b.z * 16, near = []; let k = 0;
    const beam = (c, power, cos, range) => { if (k >= BEAMS) return; const v = this.volume[k++]; v.p.copy(a); v.d.copy(b); v.c.set(c.r, c.g, c.b).multiplyScalar(power * haze); v.cos = cos; v.range = range; };
    const all = cars.map((c, i) => ({ c, i, m: models[i], d: models[i] ? Math.hypot(models[i].root.position.x - cam.position.x, models[i].root.position.z - cam.position.z) : 1e9 })).filter((q) => q.m?.root.visible);
    const colour = new THREE.Color(), broken = (m, s, z) => m.wear?.uHits.value.some((h) => h.w > 0.35 && Math.sign(h.x) === s && Math.abs(h.z - z) < 0.8);
    for (const q of [...all].sort((x, y) => (x.i === own ? -1 : y.i === own ? 1 : x.d - y.d)).slice(0, 2)) for (const s of [1, -1]) {
      const [x, y, z] = q.m.lights.head; if (broken(q.m, s, z)) continue; colour.set(q.m.id === 'subaru' ? HALOGEN : LED);
      a.set(s * x, y, z + 0.1).applyMatrix4(q.m.body.matrixWorld); b.set(s * 0.03, -0.035, 1).normalize().transformDirection(q.m.body.matrixWorld); beam(colour, 1, 0.955, 42);
    }
    if (!this.night) { for (; k < BEAMS; k++) this.volume[k].range = 0; return; }
    for (const l of this.lamps) { const d = Math.hypot(l.x - cx, l.z - cz); if (d < 130) near.push({ l, d }); }
    this.assign(this.street, near, (o, { l }, f) => { o.color.set(l.cold ? '#fff1dc' : SODIUM); o.intensity = (l.cold ? 45 : 85) * f; o.position.set(l.x, l.y, l.z); o.target.position.set(l.x, l.y - 5, l.z); o.target.updateMatrixWorld(); });
    for (const { l } of near.slice(0, BEAMS - k)) { a.set(l.x, l.y, l.z); b.set(0, -1, 0); beam(colour.set(l.cold ? '#fff1dc' : SODIUM), 0.75, 0.5, l.cold ? 5 : 11); }
    this.assign(this.heads, all.filter((q) => q.i !== own).map((q) => ({ ...q })), (o, { m, d }, f) => { const [, y, z] = m.lights.head; o.color.set(m.id === 'subaru' ? HALOGEN : LED); o.intensity = 60 * f * (1 - THREE.MathUtils.smoothstep(d, 80, 130)); o.position.set(0, y + 0.15, z + 0.15).applyMatrix4(m.root.matrixWorld); o.target.position.set(0, -0.25, z + 14).applyMatrix4(m.root.matrixWorld); o.target.updateMatrixWorld(); });
    this.assign(this.tails, all.map((q) => ({ ...q })), (o, { m, c }, f) => { const [, y, z] = m.lights.tail; o.intensity = (c.braking ? 13 : 3.6) * f; o.position.set(0, y, z - 0.45).applyMatrix4(m.root.matrixWorld); });
    for (; k < BEAMS; k++) this.volume[k].range = 0;
  }

  dispose() { for (const l of [...this.street, ...this.heads]) { l.target.removeFromParent(); l.removeFromParent(); l.dispose(); } for (const l of this.tails) { l.removeFromParent(); l.dispose(); } }
}
