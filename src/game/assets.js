import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadTrees } from './models.js';
import meta from '../assets/pbr/meta.json';

// Ciels HDRI et matériaux PBR photographiés (Poly Haven, licence CC0), chargés circuit par circuit.
const URLS = import.meta.glob(['../assets/pbr/*.webp', '../assets/hdri/*.{hdr,webp}'], { eager: true, import: 'default', query: '?url' });
const url = (path) => {
  const u = URLS[`../assets/${path}`];
  if (!u) throw new Error(`Ressource absente : ${path}`);
  return u;
};
const textures = new THREE.TextureLoader(), hdrs = new HDRLoader();

async function image(path, srgb) {
  const t = await textures.loadAsync(url(path));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Couleur, relief et « ARM » (occlusion, rugosité, métal dans les canaux R, V, B).
async function material(name) {
  const [map, normal, arm] = await Promise.all([image(`pbr/${name}_diff.webp`, true), image(`pbr/${name}_nor.webp`), image(`pbr/${name}_arm.webp`)]);
  return { map, normal, arm, average: new THREE.Color(...meta[name]) };
}

export async function loadAssets(map) {
  const names = { road: map.pbr.road, ground: map.pbr.ground, rock: 'rock_face_03', bark: 'bark_brown_02', tar: 'asphalt_04', ...(map.stage && { soil: 'red_dirt_mud_01' }) };
  const [trees, sky, light, ...sets] = await Promise.all([
    loadTrees(),
    image(`hdri/${map.hdri}.webp`, true), hdrs.loadAsync(url(`hdri/${map.hdri}.hdr`)), ...Object.values(names).map(material),
  ]);
  // Le soleil est rendu par la lumière directionnelle : on plafonne celui du HDRI pour ne pas le compter deux fois.
  const max = THREE.DataUtils.toHalfFloat(14), data = light.image.data;
  for (let i = 0; i < data.length; i++) if (data[i] > max) data[i] = max;
  light.wrapS = THREE.RepeatWrapping;
  light.needsUpdate = true;
  const out = { trees, sky, light, info: meta[map.hdri] };
  Object.keys(names).forEach((k, i) => { out[k] = sets[i]; });
  out.dispose = () => {
    sky.dispose(); light.dispose();
    for (const s of sets) { s.map.dispose(); s.normal.dispose(); s.arm.dispose(); }
  };
  return out;
}
