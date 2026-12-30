// Un circuit = un tracé (x, z en mètres, départ au premier point), un relief et une ambiance.
// `grip` : adhérence relative (1 = gravier). `props` : trois sortes d'obstacles plantés autour de la piste.
import { CIRCUITS } from './circuits.js';
import { SKIES, SURFACES, getStage } from './stages/catalog.js';

const BASE = [
  {
    id: 'foret', hdri: 'kloofendal_48d_partly_cloudy_puresky', pbr: { road: 'gravel_road', ground: 'leafy_grass' }, name: 'Forêt', surface: 'Gravier', weather: 'Beau temps', level: 'Facile', goalSpeed: 180,
    halfWidth: 6, grip: 1, seed: 7,
    points: [
      [-60, 120], [40, 125], [140, 115], [230, 90], [275, 20], [240, -50], [165, -65], [110, -110],
      [140, -180], [90, -240], [0, -235], [-40, -170], [-20, -95], [-70, -40], [-150, -60],
      [-190, -130], [-270, -140], [-310, -70], [-270, 0], [-205, 35], [-185, 95], [-130, 118],
    ],
    relief: 1, hills: 'collines', props: ['tree', 'tree', 'tree'], density: 1,
    leaf: [46, 98, 82, 100, 20, 40], leafTint: [0.15, 0.1, 0.32, 0.6], bushes: 520,
    tuft: [74, 84, 104, 72, 34, 40], tuftTint: [0.14, 0.07, 0.28, 0.7], tufts: 9000,
    ground: { base: '#63803a', spots: ['rgba(64,92,32,.16)', 'rgba(134,150,72,.14)', 'rgba(120,112,66,.1)'], blade: [60, 100, 90, 90, 26, 50] },
    tone: [0.86, 0.8, 0.84], cliff: null,
    road: { base: '#c9c4b8', light: '232,228,218', dark: '140,130,112', rut: '118,108,92', rutAlpha: 0.2, speck: [90, 160, 0.97, 0.89], speckSize: 0.6, specks: 24000, soft: 60 },
    sky: { stops: ['#4d86c6', '#93b9dc', '#dde6e6'], ground: '#71844f', cloud: '255,255,255', clouds: 20, range: ['#8fa79a', '#7d9672'], peaks: 0.5 },
    fog: ['#cfdcd8', 90, 620], hemi: ['#d6e6f5', '#7c8455', 1.7], sun: ['#fff0d4', 3.1, [55, 88, -38]], exposure: 0.76,
    dust: '#d8d0bf', dustPower: 1,
  },
  {
    id: 'desert', hdri: 'qwantani_late_afternoon_puresky', pbr: { road: 'sandy_gravel_02', ground: 'red_sand' }, name: 'Canyon', surface: 'Sable et terre', weather: 'Chaleur sèche', level: 'Rapide', goalSpeed: 180,
    halfWidth: 7, grip: 0.92, seed: 21,
    points: [
      [-80, 150], [40, 155], [160, 150], [270, 110], [310, 20], [250, -50], [160, -40], [80, 10],
      [0, 30], [-60, -20], [-30, -100], [50, -150], [40, -230], [-60, -260], [-170, -240],
      [-250, -180], [-230, -90], [-290, -10], [-300, 80], [-220, 145],
    ],
    relief: 0.8, hills: 'mesas', props: ['cactus', 'rock', 'rock'], village: 'adobe', decor: 'desert', density: 0.34,
    leaf: [120, 70, 104, 60, 58, 34], leafTint: [0.1, 0.05, 0.25, 0.72], bushes: 260,
    tuft: [150, 70, 124, 60, 66, 40], tuftTint: [0.1, 0.04, 0.2, 0.8], tufts: 3200,
    ground: { base: '#c48f5d', spots: ['rgba(160,98,56,.16)', 'rgba(226,184,130,.16)', 'rgba(140,84,52,.1)'], blade: [150, 90, 104, 80, 62, 60] },
    tone: [0.92, 0.88, 0.84], cliff: [[0.86, 0.5, 0.36], [0.62, 0.33, 0.25]],
    road: { base: '#c9a07a', light: '236,204,164', dark: '150,104,70', rut: '128,84,54', rutAlpha: 0.24, speck: [100, 130, 0.8, 0.62], speckSize: 0.65, specks: 18000, soft: 90 },
    sky: { stops: ['#3f7dbb', '#9cc0d6', '#f0dfc4'], ground: '#b98a5c', cloud: '255,250,240', clouds: 9, range: ['#c79c80', '#b07a5a'], peaks: 0.8, flat: true },
    fog: ['#ecd9bd', 120, 720], hemi: ['#dbe8f2', '#b07d50', 1.5], sun: ['#ffe6bd', 3.5, [60, 74, -48]], exposure: 0.74,
    dust: '#d9b48c', dustPower: 1.35,
  },
  {
    id: 'neige', hdri: 'kloofendal_overcast_puresky', pbr: { road: 'snow_field_aerial', ground: 'snow_02' }, name: 'Col enneigé', surface: 'Neige tassée', weather: 'Chutes de neige', level: 'Difficile', goalSpeed: 165,
    halfWidth: 6, grip: 0.72, seed: 33,
    points: [
      [-100, 130], [0, 130], [100, 125], [190, 100], [200, 30], [130, 0], [50, 20], [-10, -20],
      [30, -80], [120, -90], [200, -120], [210, -190], [130, -220], [40, -190], [-50, -200],
      [-110, -140], [-90, -60], [-130, 10], [-210, 10], [-260, 60], [-200, 122],
    ],
    relief: 1.3, hills: 'massif', props: ['pine', 'pine', 'pine'], density: 1.05,
    leaf: [150, 90, 156, 90, 160, 90], leafTint: [0.58, 0.02, 0.1, 0.86], bushes: 120,
    tuft: [150, 60, 136, 60, 104, 60], tuftTint: [0.1, 0.05, 0.15, 0.85], tufts: 1500,
    ground: { base: '#e9eef3', spots: ['rgba(190,206,222,.14)', 'rgba(255,255,255,.22)', 'rgba(204,216,228,.12)'], blade: [214, 41, 222, 33, 232, 23] },
    tone: [0.9, 0.93, 0.98], cliff: [[0.36, 0.37, 0.4], [0.5, 0.5, 0.53]],
    road: { base: '#cdd5dd', light: '244,248,252', dark: '150,162,176', rut: '104,104,108', rutAlpha: 0.3, speck: [130, 125, 1, 1.03], speckSize: 0.6, specks: 9000, soft: 80 },
    sky: { stops: ['#8fa6bd', '#b9c7d4', '#dfe5ea'], ground: '#dfe5ea', cloud: '240,244,248', clouds: 60, range: ['#b3c0cd', '#99a9b9'], peaks: 1.7, snow: true },
    fog: ['#c9d3de', 45, 820], hemi: ['#cfdcec', '#a9b5c4', 1.45], sun: ['#ffeed8', 2.5, [70, 46, -44]], exposure: 0.74,
    dust: '#f1f5fa', dustPower: 2.1, stone: '#eef3f8', rays: 0, skid: [0.3, 0.33, 0.38], snow: true, snowfall: true, overcast: true, village: 'chalet', decor: 'nord',
  },
  {
    id: 'automne', hdri: 'belfast_sunset_puresky', pbr: { road: 'asphalt_04', ground: 'forest_leaves_03' }, name: 'Route d’automne', surface: 'Asphalte', weather: 'Coucher de soleil', level: 'Moyen', goalSpeed: 165,
    halfWidth: 5.5, grip: 1.3, seed: 52,
    points: [
      [-40, 110], [60, 110], [160, 100], [240, 60], [260, -20], [200, -80], [120, -60], [60, -110],
      [90, -190], [30, -250], [-60, -230], [-90, -150], [-150, -100], [-230, -130], [-300, -90],
      [-290, 0], [-210, 30], [-140, 90],
    ],
    relief: 1.4, hills: 'collines', props: ['tree', 'tree', 'pine'], density: 1,
    decor: 'industriel', species: ['aspen', 'oak1', 'aspen'], recolor: 0.85, leaf: [150, 100, 72, 90, 18, 24], leafTint: [0.02, 0.13, 0.35, 0.68], bushes: 420,
    tuft: [130, 80, 106, 70, 44, 40], tuftTint: [0.09, 0.05, 0.25, 0.75], tufts: 7500,
    ground: { base: '#7d7238', spots: ['rgba(150,84,30,.2)', 'rgba(176,132,54,.16)', 'rgba(84,88,40,.14)'], blade: [110, 110, 80, 80, 26, 40] },
    tone: [0.9, 0.84, 0.8], cliff: null,
    road: { base: '#55555a', light: '104,103,106', dark: '48,48,52', rut: '34,34,38', rutAlpha: 0.2, speck: [52, 62, 1, 1.02], speckSize: 0.45, specks: 22000, soft: 10, lines: true },
    sky: { stops: ['#4a6699', '#c79a8c', '#ffc98a'], ground: '#8a6a44', cloud: '255,206,170', clouds: 26, range: ['#a98682', '#7f6560'], peaks: 0.8, glow: '255,214,140' },
    fog: ['#e6b98e', 80, 560], hemi: ['#c3bfd8', '#8a6640', 1.35], sun: ['#ffbe78', 3.9, [84, 44, -52]], exposure: 0.92,
    dust: '#cfc8c2', dustPower: 0.4, stone: '#7a6f66', rays: 1.3, skid: [0.012, 0.012, 0.014],
  },
];

// Ambiances dérivées des quatre circuits d'origine : seules les différences sont décrites.
const THEMES = Object.fromEntries(BASE.map((m) => [m.id, m]));
const derive = (from, o) => ({ ...THEMES[from], ...o, road: { ...THEMES[from].road, ...o.road }, sky: { ...THEMES[from].sky, glow: undefined, ...o.sky } });
Object.assign(THEMES, {
  brume: derive('foret', {
    hdri: 'kloofendal_misty_morning_puresky',
    weather: 'Brume matinale', village: 'chalet', leaf: [52, 80, 78, 80, 40, 44], leafTint: [0.2, 0.08, 0.2, 0.62], props: ['pine', 'tree', 'pine'],
    ground: { base: '#66774d', spots: ['rgba(70,90,50,.16)', 'rgba(130,140,100,.14)', 'rgba(110,106,80,.1)'], blade: [70, 80, 90, 74, 46, 50] },
    sky: { stops: ['#a9b4bd', '#cfd0cb', '#ecd9c6'], ground: '#c9c8bb', cloud: '236,226,214', clouds: 30, range: ['#cdcdc6', '#b3bab2'], glow: '255,226,190' },
    fog: ['#d6d3c9', 18, 230], hemi: ['#dfe3e6', '#8c8f74', 1.7], sun: ['#ffe2b8', 1.7, [80, 46, -50]], exposure: 0.76, rays: 1.2,
  }),
  nuit: derive('foret', { skyPower: 0.3, skyTint: '#8fb0ff',
    hdri: 'qwantani_night_puresky',
    weather: 'Nuit claire', night: true, skid: [0.02, 0.02, 0.026], discPower: 3, leafTint: [0.24, 0.08, 0.22, 0.6],
    sky: { stops: ['#050a18', '#0c1730', '#1b2b4a'], ground: '#0b1220', cloud: '60,80,120', clouds: 8, range: ['#0e1a30', '#091221'], stars: 1400 },
    fog: ['#101b30', 40, 420], hemi: ['#6483c0', '#2a3546', 1.0], sun: ['#a9c2ff', 0.75, [62, 70, -50]], exposure: 1.05, dust: '#8d8c90', rays: 0.25,
  }),
  pluie: derive('foret', { skyPower: 0.62,
    hdri: 'kloofendal_overcast_puresky',
    surface: 'Gravier détrempé', weather: 'Pluie battante', rain: true, overcast: true, wet: true, grip: 0.84,
    road: { base: '#8f8a7e', light: '160,158,150', dark: '92,86,74', rut: '66,60,50', rutAlpha: 0.34, speck: [70, 110, 0.97, 0.9] },
    leafTint: [0.2, 0.08, 0.3, 0.5], tone: [0.7, 0.72, 0.74],
    sky: { stops: ['#596470', '#7b868f', '#a3abb0'], ground: '#7f898c', cloud: '70,78,88', clouds: 70, range: ['#8b969c', '#74817f'] },
    fog: ['#98a2a8', 25, 330], hemi: ['#b9c6d2', '#5c6350', 1.5], sun: ['#d6dfe8', 0.9, [50, 90, -40]], exposure: 0.8, dust: '#a9b0b5', dustPower: 0.7, stone: '#77736a', rays: 0, skid: [0.05, 0.045, 0.035],
  }),
  savane: derive('foret', {
    hdri: 'mpumalanga_veld_puresky', pbr: { road: 'red_dirt_mud_01', ground: 'sparse_grass' },
    surface: 'Terre battue', village: 'case', decor: 'tropiques', weather: 'Plein soleil', density: 0.42, bushes: 380, tufts: 9000,
    species: ['ash', 'oak2', 'ash'], leaf: [92, 70, 100, 64, 38, 34], leafTint: [0.14, 0.06, 0.25, 0.66], tuft: [168, 60, 138, 56, 62, 44], tuftTint: [0.11, 0.04, 0.25, 0.8],
    ground: { base: '#b0943f', spots: ['rgba(150,112,46,.18)', 'rgba(208,180,96,.16)', 'rgba(122,110,48,.12)'], blade: [150, 80, 124, 70, 50, 50] }, tone: [0.92, 0.88, 0.84],
    road: { base: '#b9835a', light: '222,176,130', dark: '132,84,54', rut: '104,62,40', rutAlpha: 0.24, speck: [96, 120, 0.8, 0.62] },
    sky: { stops: ['#3f86c8', '#a3c9de', '#f3e6c6'], ground: '#b39a5c', cloud: '255,252,244', clouds: 14, range: ['#b9ac84', '#a08f5e'] },
    fog: ['#eadfbd', 110, 700], hemi: ['#dcebf5', '#a88b48', 1.6], sun: ['#fff0cc', 3.5, [48, 92, -36]], exposure: 0.74, dust: '#cf9d72', dustPower: 1.35,
  }),
  tropiques: derive('foret', {
    hdri: 'kloofendal_43d_clear_puresky', pbr: { road: 'coast_sand_01', ground: 'leafy_grass' },
    surface: 'Sable tassé', village: 'case', decor: 'tropiques', power: false, weather: 'Soleil tropical', props: ['palm', 'palm', 'tree'], density: 0.8, grip: 0.95,
    leaf: [30, 80, 104, 90, 34, 40], leafTint: [0.24, 0.07, 0.35, 0.6], bushes: 640, tuft: [60, 80, 124, 80, 44, 44],
    ground: { base: '#6f9a45', spots: ['rgba(60,112,44,.18)', 'rgba(214,200,140,.2)', 'rgba(120,150,70,.14)'], blade: [70, 100, 116, 80, 40, 46] },
    road: { base: '#ddc79a', light: '244,230,192', dark: '170,144,100', rut: '150,122,82', rutAlpha: 0.24, speck: [120, 125, 0.93, 0.76] },
    sky: { stops: ['#1f7fd0', '#7cc4ea', '#dff2f2'], ground: '#7fb5b8', cloud: '255,255,255', clouds: 16, range: ['#8cb9b4', '#6a9f7c'] },
    fog: ['#cfe9ec', 110, 680], hemi: ['#d6f0ff', '#8c9a58', 1.8], sun: ['#fff4da', 3.4, [44, 96, -40]], exposure: 0.74, dust: '#ead9b4', dustPower: 1.1,
  }),
  volcan: derive('desert', { skyPower: 0.8, skyTint: '#ff9a6a',
    hdri: 'industrial_sunset_puresky', pbr: { road: 'rock_ground_02', ground: 'rock_ground_02' },
    surface: 'Cendre volcanique', village: 'adobe', decor: 'mine', houses: 6, weather: 'Ciel de cendres', hills: 'montagnes', props: ['rock', 'rock', 'rock'], density: 0.5, grip: 0.9, rockColor: '#3b3534',
    bushes: 60, tufts: 500, tuft: [90, 50, 78, 40, 60, 30], leaf: [80, 50, 66, 40, 50, 30],
    ground: { base: '#3d3837', spots: ['rgba(24,20,20,.2)', 'rgba(96,80,74,.14)', 'rgba(120,58,34,.1)'], blade: [44, 60, 40, 54, 38, 50] },
    tone: [0.95, 0.92, 0.92], cliff: [[0.2, 0.17, 0.17], [0.5, 0.17, 0.07]],
    road: { base: '#5d5654', light: '132,120,116', dark: '40,34,34', rut: '30,26,26', rutAlpha: 0.3, speck: [50, 90, 0.94, 0.9] },
    sky: { stops: ['#2e2529', '#7c4335', '#f08a42'], ground: '#4a3230', cloud: '60,42,42', clouds: 46, range: ['#5a3a38', '#3a2829'], peaks: 1.8, flat: false, glow: '255,150,70' },
    fog: ['#8d5642', 60, 520], hemi: ['#e0b8a4', '#6a4a42', 2.1], sun: ['#ff9a58', 3.2, [84, 40, -52]], exposure: 1.25, dust: '#7a6f6c', dustPower: 1.3, stone: '#4a4341', rays: 1.2, skid: [0.03, 0.025, 0.025],
  }),
  cerisiers: derive('automne', {
    hdri: 'qwantani_morning_puresky', pbr: { road: 'asphalt_04', ground: 'leafy_grass' },
    weather: 'Matin de printemps', props: ['tree', 'tree', 'tree'], species: ['oak2', 'ash', 'oak1'], recolor: 1, leaf: [206, 48, 122, 84, 156, 72], leafTint: [0.93, 0.04, 0.3, 0.78], bushes: 260,
    tuft: [80, 80, 124, 70, 50, 40], tuftTint: [0.2, 0.06, 0.25, 0.75],
    ground: { base: '#6f9448', spots: ['rgba(80,120,52,.16)', 'rgba(236,176,196,.24)', 'rgba(150,170,90,.14)'], blade: [84, 100, 116, 80, 46, 50] }, tone: [0.9, 0.86, 0.88],
    sky: { stops: ['#5e9ad6', '#b3d2ea', '#fbe6ea'], ground: '#9db08a', cloud: '255,246,250', clouds: 18, range: ['#b7b8cf', '#94a59a'], peaks: 1.3 },
    fog: ['#f0dfe4', 90, 600], hemi: ['#e6effa', '#8f9468', 1.7], sun: ['#fff1e0', 3, [60, 82, -42]], exposure: 0.76, stone: '#a49c94', rays: 0.8,
  }),
  glacier: derive('neige', {
    hdri: 'kloofendal_43d_clear_puresky',
    surface: 'Glace et neige', weather: 'Grand soleil', snowfall: false, overcast: false, grip: 0.66, density: 0.55,
    road: { base: '#b7d0df', light: '236,247,252', dark: '120,158,184', rut: '96,132,158', rutAlpha: 0.24 }, wet: true,
    sky: { stops: ['#1c5fae', '#6fb0e0', '#dcf0f8'], ground: '#dfeaf0', cloud: '255,255,255', clouds: 10, range: ['#a9c4da', '#86a9c6'] },
    fog: ['#d9ebf5', 110, 700], hemi: ['#cfe6ff', '#b3c8da', 1.5], sun: ['#fff6e6', 2.7, [66, 62, -46]], exposure: 0.66, rays: 0.6,
  }),
  nuitdesert: derive('desert', { skyPower: 0.32, skyTint: '#a9b4ff',
    hdri: 'qwantani_night_puresky',
    weather: 'Nuit étoilée', night: true, skid: [0.02, 0.02, 0.026], discPower: 3,
    sky: { stops: ['#04071a', '#121a3c', '#33305a'], ground: '#1a1a30', cloud: '50,50,90', clouds: 4, range: ['#1c1d3a', '#12132a'], stars: 2200 },
    fog: ['#1b1c38', 60, 520], hemi: ['#6d79c4', '#4a383c', 1.0], sun: ['#b9c6ff', 0.85, [62, 64, -50]], exposure: 1.05, dust: '#9a8580', rays: 0.25,
  }),
  ville: derive('automne', {
    hdri: 'kloofendal_43d_clear_puresky', pbr: { road: 'asphalt_04', ground: 'asphalt_04' }, weather: 'Ciel dégagé', city: true, power: false, hills: 'plat', relief: 0.12, grip: 1.25,
    props: ['tree', 'tree', 'tree'], species: ['oak1', 'ash', 'oak2'], recolor: 0.35, leaf: [46, 98, 82, 100, 20, 40], bushes: 0,
    ground: { base: '#6d6c6a' }, tone: [1, 1, 1], road: { base: '#4c4c50' },
    sky: { range: ['#a9bccb', '#8ea3b3'], peaks: 0.9, ground: '#8a8f92' }, fog: ['#c9d7e0', 120, 760], hemi: ['#d5e4f2', '#8b8a86', 1.7], sun: ['#fff1da', 3.2, [62, 88, -40]], exposure: 0.76, dust: '#c5c2bd', dustPower: 0.35, rays: 0.6,
  }),
});
Object.assign(THEMES, {
  villenuit: { ...THEMES.ville, hdri: 'qwantani_night_puresky', skyPower: 0.3, skyTint: '#7f95e8', weather: 'Nuit, sol mouillé', night: true, wet: true, discPower: 3, grip: 1.12, skid: [0.01, 0.01, 0.013],
    sky: { ...THEMES.ville.sky, range: ['#161b33', '#0e1226'] }, fog: ['#171a30', 60, 560], hemi: ['#6d7dbb', '#4b3a36', 1.0], sun: ['#aebcff', 0.6, [58, 72, -46]], exposure: 1.05, dust: '#8b94a4', dustPower: 0.8, rays: 0.2 },
});

// `theme` donne le décor ; le circuit garde son nom, son tracé et sa largeur.
export const MAPS = [...BASE, ...CIRCUITS.map((c) => ({ ...THEMES[c.theme], ...c }))];

// Épreuves malgaches : ambiance d'un thème existant (ciel, brume, lumière), le reste vient du catalogue.
const AMBIENCE = { clair: 'tropiques', matin: 'cerisiers', soir: 'desert', brume: 'brume', pluie: 'pluie', orage: 'pluie', poussiere: 'savane', nuit: 'villenuit' };
const stages = new Map();
function stageMap(d) {
  const { hdri, skyPower, skyTint, night, rain, wet, overcast, discPower, sky, fog, hemi, sun, exposure, rays } = THEMES[AMBIENCE[d.skyKind]], dry = ['savane', 'epineux', 'baobab', 'canyon', 'foretseche'].filter((b) => d.flow.includes(b)).length > 1, first = SURFACES[d.surfaces.find((s) => !SURFACES[s].tar) ?? d.surfaces[0]];
  const veil = { brume: [30, 420], pluie: [40, 620], orage: [30, 520], nuit: [70, 700], poussiere: [90, 900] }[d.skyKind] ?? [130, 960];
  return {
    ...d, def: d, hdri, skyPower, skyTint, night, rain, wet, overcast, discPower, hemi, sun, exposure, rays, sky: { ...sky, range: sky.range, flat: false, snow: false, peaks: { plat: 0.22, doux: 0.4, collines: 0.75, montagne: 1.15 }[d.relief] }, fog: [fog[0], ...veil],
    ...(d.skyKind === 'orage' && { skyPower: 0.42, exposure: 0.86 }), weather: SKIES[d.skyKind], pbr: { road: first.tar ? 'gravel_road' : { gravier: 'gravel_road', sable: 'coast_sand_01' }[d.surfaces.find((s) => !SURFACES[s].tar)] ?? 'red_dirt_mud_01', ground: dry ? 'sparse_grass' : 'leafy_grass' },
    grip: 1, halfWidth: 5, goalSpeed: 190, leaf: [52, 80, 88, 80, 30, 36], ground: { base: dry ? '#a8864a' : '#66803a' }, road: { base: first.color, lines: false }, dust: first.dust ?? '#c9a888', dustPower: wet ? 0.8 : 1.2, stone: '#9a6248', skid: [0.06, 0.035, 0.025],
  };
}
export function getMap(id) {
  const d = getStage(id); if (!d) return MAPS.find((m) => m.id === id) ?? MAPS[0];
  if (!stages.has(id)) stages.set(id, stageMap(d)); return stages.get(id);
}
