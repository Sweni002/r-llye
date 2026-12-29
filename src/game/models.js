import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import averages from '../assets/arbres/moyennes.json';

const URLS = import.meta.glob(['../assets/arbres/*.{glb,webp}', '../assets/cars/*.glb'], { eager: true, import: 'default', query: '?url' });
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), textures = new THREE.TextureLoader();

// Sommets compressés → flottants, transformation du nœud appliquée : prêts à être déformés ou instanciés.
function plain(mesh) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(mesh.geometry.attributes)) {
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.setIndex(mesh.geometry.index);
  mesh.updateWorldMatrix(true, false);
  return g.applyMatrix4(mesh.matrixWorld);
}

// Fichier GLB → { pièces: [nom, géométrie, texture], infos }.
export async function loadParts(path) {
  const gltf = await loader.loadAsync(URLS[`../assets/${path}`]);
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ name: gltf.parser.json.materials?.[gltf.parser.associations.get(o.material)?.materials]?.name || o.userData.name || o.name, geometry: plain(o), map: o.material.map }); });
  return { parts, info: gltf.scene.userData };
}

let trees;
// Arbres (générés avec EZ-Tree, licence MIT) : géométries à deux niveaux de détail et textures de feuilles.
export function loadTrees() {
  return (trees ??= (async () => {
    const gltf = await loader.loadAsync(URLS['../assets/arbres/arbres.glb']), shapes = {};
    gltf.parser.json.nodes.forEach((n) => { if (n.name?.includes(':')) shapes[n.name] = null; });
    for (const node of await gltf.parser.getDependencies('node')) {
      node.traverse((o) => { if (o.isMesh) { const i = gltf.parser.associations.get(o)?.nodes ?? gltf.parser.associations.get(o.parent)?.nodes; const name = gltf.parser.json.nodes[i]?.name; if (name in shapes) shapes[name] = plain(o); } });
    }
    const leaves = {};
    await Promise.all(['oak', 'ash', 'aspen', 'pine'].map(async (k) => {
      const [map, normal] = await Promise.all([k, `${k}_nor`].map((f) => textures.loadAsync(URLS[`../assets/arbres/${f}.webp`])));
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      leaves[k] = { map, normal, average: new THREE.Vector3(...averages[k]) };
    }));
    return { shapes, leaves };
  })());
}
