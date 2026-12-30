// Catalogue des épreuves malgaches. Les tracés sont fictifs : ils s'inspirent du relief, des paysages et de
// l'orientation générale des lieux, sans reproduire les routes réelles.
// Ajouter une épreuve = ajouter une ligne : [id, nom, distance en km, cap en degrés (0 = nord), paysages traversés,
//   relief, revêtements, ciel, difficulté, agglomérations traversées, options].
export const REGIONS = [
  { id: 'analamanga', name: 'Analamanga', house: 'merina' }, { id: 'vakinankaratra', name: 'Vakinankaratra', house: 'merina' }, { id: 'amoronimania', name: "Amoron'i Mania", house: 'merina' },
  { id: 'matsiatra', name: 'Haute Matsiatra', house: 'merina' }, { id: 'boeny', name: 'Boeny', house: 'ouest' }, { id: 'betsiboka', name: 'Betsiboka', house: 'ouest' }, { id: 'atsinanana', name: 'Atsinanana', house: 'est' },
  { id: 'alaotra', name: 'Alaotra-Mangoro', house: 'est' }, { id: 'menabe', name: 'Menabe', house: 'ouest' }, { id: 'ihorombe', name: 'Ihorombe', house: 'ouest' }, { id: 'atsimo', name: 'Atsimo-Andrefana', house: 'ouest' },
  { id: 'diana', name: 'Diana', house: 'est' }, { id: 'sava', name: 'Sava', house: 'est' }, { id: 'sofia', name: 'Sofia', house: 'ouest' }, { id: 'vatovavy', name: 'Vatovavy et Fitovinany', house: 'est' }, { id: 'sudest', name: 'Atsimo-Atsinanana et Anosy', house: 'est' },
];

const S = {
  analamanga: [
    ['tana-centre', 'Antananarivo, haute ville', 6, 20, 'ville', 'collines', 'paves goudron', 'clair', 3, 'Antananarivo'],
    ['analakely', 'Analakely, nuit des marchés', 5, 350, 'ville', 'doux', 'goudron paves', 'nuit', 3, 'Analakely'],
    ['anosy', 'Autour du lac Anosy', 7, 200, 'ville bourg riziere ville', 'doux', 'goudron', 'matin', 2, 'Anosy'],
    ['ivandry', 'Ivandry et les digues', 9, 30, 'ville riziere bourg riziere', 'doux', 'goudron degrade', 'clair', 2, 'Ivandry'],
    ['ambohitrarahaba', 'Côtes d’Ambohitrarahaba', 11, 15, 'ville bourg hauts riziere', 'collines', 'degrade laterite', 'soir', 3, 'Ambohitrarahaba'],
    ['ambohidratrimo', 'Ambohidratrimo par la RN4', 16, 315, 'ville riziere hauts bourg', 'collines', 'goudron goudron laterite', 'matin', 2, 'Ambohidratrimo'],
    ['ambohimanga', 'Colline royale d’Ambohimanga', 14, 25, 'bourg hauts foret hauts', 'montagne', 'degrade laterite paves', 'brume', 4, 'Ambohimanga'],
    ['ilafy', 'Ankadikely Ilafy', 8, 40, 'bourg hauts riziere', 'collines', 'laterite degrade', 'clair', 3, 'Ilafy'],
    ['anjozorobe', 'Forêt d’Anjozorobe', 38, 40, 'bourg hauts riziere foret foret hauts', 'montagne', 'goudron laterite boue laterite', 'brume', 4, 'Talata Volonondry|Anjozorobe'],
  ],
  vakinankaratra: [
    ['rn7-antsirabe', 'RN7, de Tana à Antsirabe', 72, 200, 'ville riziere hauts hauts bourg hauts riziere hauts bourg', 'collines', 'goudron goudron goudron degrade', 'clair', 3, 'Behenjy|Ambatolampy|Antanifotsy|Antsirabe'],
    ['antsirabe', 'Antsirabe, ville d’eaux', 12, 250, 'ville bourg riziere hauts', 'doux', 'goudron paves laterite', 'matin', 2, 'Antsirabe'],
    ['betafo', 'Rizières de Betafo', 24, 270, 'bourg riziere riziere hauts bourg', 'collines', 'goudron laterite', 'soir', 3, 'Betafo'],
    ['antanifotsy', 'Plateau d’Antanifotsy', 28, 30, 'bourg hauts hauts riziere', 'montagne', 'laterite degrade', 'clair', 3, 'Antanifotsy'],
    ['faratsiho', 'Piste haute de Faratsiho', 46, 330, 'bourg hauts pins hauts riziere pins bourg', 'montagne', 'laterite gravier boue', 'brume', 5, 'Faratsiho'],
    ['tritriva', 'Lac Tritriva', 18, 240, 'bourg hauts pins hauts', 'montagne', 'laterite gravier', 'orage', 4, 'Tritriva'],
  ],
  amoronimania: [
    ['ambositra', 'Ambositra, pays zafimaniry', 34, 120, 'bourg riziere hauts foret foret bourg', 'montagne', 'goudron laterite boue', 'brume', 5, 'Ambositra|Antoetra'],
    ['ambositra-fianar', 'Ambositra – Fianarantsoa', 64, 190, 'bourg riziere hauts pins hauts riziere foret hauts bourg', 'montagne', 'goudron goudron degrade', 'clair', 4, 'Ambositra|Ambohimahasoa|Fianarantsoa'],
  ],
  matsiatra: [
    ['fianarantsoa', 'Fianarantsoa, trois villes', 9, 160, 'ville bourg hauts', 'collines', 'goudron paves', 'clair', 3, 'Fianarantsoa'],
    ['vieille-ville', 'Vieille ville de Fianarantsoa', 5, 60, 'ville', 'montagne', 'paves laterite', 'soir', 4, 'Fianarantsoa'],
    ['ambalavao', 'Ambalavao et l’Andringitra', 42, 200, 'bourg riziere hauts canyon hauts bourg', 'montagne', 'goudron laterite gravier', 'clair', 4, 'Ambalavao'],
    ['ambohimahasoa', 'Ambohimahasoa', 26, 10, 'bourg pins riziere foret hauts', 'montagne', 'degrade laterite', 'pluie', 4, 'Ambohimahasoa'],
    ['ikalamavony', 'Piste d’Ikalamavony', 56, 280, 'bourg hauts riziere hauts savane savane bourg', 'montagne', 'laterite laterite gravier', 'poussiere', 5, 'Ikalamavony'],
    ['rurales-betsileo', 'Chemins betsileo', 17, 130, 'riziere hauts riziere bourg', 'collines', 'laterite boue', 'matin', 3, 'Sahambavy'],
  ],
  boeny: [
    ['mahajanga', 'Mahajanga, bord de mer', 10, 20, 'ville cote cote bourg', 'plat', 'goudron sable', 'soir', 2, 'Mahajanga', { sea: -1 }],
    ['cirque-rouge', 'Cirque Rouge', 15, 10, 'bourg savane canyon cote', 'doux', 'goudron laterite sable', 'clair', 3, 'Amborovy', { sea: -1 }],
    ['katsepy', 'Phare de Katsepy', 32, 260, 'bourg cote savane baobab cote', 'doux', 'laterite sable', 'clair', 3, 'Katsepy', { sea: 1 }],
    ['marovoay', 'Plaine de Marovoay', 44, 130, 'bourg savane riziere riziere savane bourg', 'plat', 'goudron degrade laterite', 'poussiere', 2, 'Marovoay'],
    ['ambato-boeny', 'Ambato-Boeny', 36, 150, 'bourg savane savane riziere bourg', 'doux', 'laterite boue laterite', 'orage', 3, 'Ambato-Boeny'],
  ],
  betsiboka: [
    ['maevatanana', 'Maevatanana, terres brûlantes', 52, 340, 'bourg savane canyon savane savane bourg', 'collines', 'goudron degrade laterite', 'poussiere', 3, 'Maevatanana'],
  ],
  atsinanana: [
    ['toamasina', 'Toamasina, port et boulevard', 8, 10, 'ville cote bourg', 'plat', 'goudron', 'pluie', 2, 'Toamasina', { sea: 1 }],
    ['brickaville', 'Brickaville par la RN2', 40, 210, 'bourg cote foret plantation foret bourg', 'collines', 'goudron degrade', 'pluie', 3, 'Brickaville'],
    ['vatomandry', 'Vatomandry', 30, 190, 'bourg foret plantation cote bourg', 'doux', 'laterite boue', 'orage', 4, 'Vatomandry', { sea: 1 }],
    ['mahanoro', 'Pangalanes, vers Mahanoro', 48, 195, 'bourg cote plantation foret cote cote bourg', 'doux', 'boue sable laterite', 'pluie', 4, 'Mahanoro', { sea: 1 }],
  ],
  alaotra: [
    ['moramanga', 'Moramanga – Andasibe', 27, 95, 'bourg pins foret foret bourg', 'montagne', 'goudron laterite boue', 'brume', 4, 'Moramanga|Andasibe'],
  ],
  menabe: [
    ['morondava', 'Morondava', 11, 90, 'bourg cote savane baobab', 'plat', 'goudron sable', 'clair', 2, 'Morondava', { sea: 1 }],
    ['baobabs', 'Avenue des Baobabs', 22, 5, 'bourg baobab baobab savane baobab', 'plat', 'laterite sable', 'soir', 2, 'Bekonazy'],
    ['belo', 'Belo-sur-Tsiribihina', 60, 10, 'bourg baobab savane foretseche savane baobab savane bourg', 'plat', 'laterite sable laterite', 'poussiere', 3, 'Marofandilia|Belo-sur-Tsiribihina'],
    ['miandrivazo', 'Descente de Miandrivazo', 50, 260, 'hauts hauts canyon savane savane bourg', 'montagne', 'goudron degrade', 'clair', 4, 'Miandrivazo'],
  ],
  ihorombe: [
    ['ihosy', 'Ihosy, porte du Sud', 20, 230, 'bourg savane canyon savane', 'collines', 'goudron laterite', 'clair', 3, 'Ihosy'],
    ['ihosy-ranohira', 'Plateau de l’Horombe', 78, 245, 'bourg savane savane savane canyon savane canyon bourg', 'doux', 'goudron goudron laterite', 'poussiere', 3, 'Ihosy|Ranohira'],
    ['isalo', 'Canyons de l’Isalo', 25, 330, 'bourg canyon canyon savane canyon', 'montagne', 'gravier sable laterite', 'soir', 5, 'Ranohira'],
  ],
  atsimo: [
    ['sakaraha', 'Sakaraha, piste des saphirs', 35, 240, 'bourg savane foretseche savane bourg', 'doux', 'degrade laterite', 'poussiere', 3, 'Ilakaka|Sakaraha'],
    ['toliara', 'Toliara', 12, 340, 'ville cote epineux', 'plat', 'goudron sable', 'clair', 2, 'Toliara', { sea: -1 }],
    ['betioky', 'Betioky-Sud', 54, 170, 'bourg epineux epineux savane epineux bourg', 'doux', 'sable laterite sable', 'poussiere', 4, 'Betioky-Sud'],
  ],
  diana: [
    ['diego', 'Diego-Suarez, trois baies', 16, 80, 'ville cote savane cote', 'collines', 'goudron laterite sable', 'clair', 3, 'Antsiranana', { sea: 1 }],
    ['ambilobe', 'Ambilobe, tsingy rouges', 45, 205, 'bourg savane canyon plantation bourg', 'collines', 'degrade laterite boue', 'poussiere', 4, 'Ambilobe'],
    ['ambanja', 'Cacaoyères d’Ambanja', 29, 215, 'bourg plantation foret plantation bourg', 'collines', 'goudron laterite boue', 'orage', 4, 'Ambanja'],
    ['nosy-be', 'Tour de Nosy Be', 19, 0, 'bourg cote plantation foret cote', 'collines', 'goudron laterite', 'clair', 3, 'Hell-Ville', { sea: -1 }],
  ],
  sava: [
    ['sambava', 'Sambava, route vanille', 21, 170, 'bourg cote plantation cote', 'doux', 'goudron sable', 'matin', 2, 'Sambava', { sea: 1 }],
    ['antalaha', 'Antalaha', 33, 180, 'bourg plantation cote foret cote bourg', 'collines', 'goudron laterite boue', 'pluie', 4, 'Antalaha', { sea: 1 }],
    ['andapa', 'Cuvette d’Andapa', 41, 250, 'bourg plantation foret foret riziere bourg', 'montagne', 'goudron degrade', 'brume', 4, 'Andapa'],
  ],
  sofia: [['antsohihy', 'Antsohihy', 47, 20, 'bourg savane savane foretseche riziere savane bourg', 'collines', 'degrade laterite', 'clair', 3, 'Antsohihy']],
  vatovavy: [
    ['mananjary', 'Mananjary', 39, 100, 'bourg foret plantation foret cote bourg', 'collines', 'degrade boue', 'orage', 4, 'Mananjary', { sea: 1 }],
    ['manakara', 'Manakara, le long du rail', 37, 130, 'hauts foret plantation foret cote bourg', 'montagne', 'degrade laterite', 'pluie', 4, 'Manakara', { sea: 1 }],
  ],
  sudest: [
    ['farafangana', 'Farafangana', 31, 190, 'bourg cote plantation cote bourg', 'doux', 'goudron sable boue', 'pluie', 3, 'Farafangana', { sea: 1 }],
    ['fort-dauphin', 'Fort-Dauphin (Tolagnaro)', 23, 60, 'ville cote foret hauts cote', 'montagne', 'goudron laterite', 'clair', 4, 'Tolagnaro', { sea: 1 }],
  ],
};

export const SURFACES = {
  goudron: { name: 'Asphalte', tar: 1, grip: 1.14, color: '#58575a', bump: 0.007 }, degrade: { name: 'Route dégradée', tar: 1, worn: 1, grip: 1.05, color: '#6a645c', bump: 0.018 }, paves: { name: 'Pavés', tar: 1, stone: 1, grip: 1.02, color: '#7d7468', bump: 0.014 },
  laterite: { name: 'Terre rouge', grip: 0.94, color: '#b0593a', bump: 0.022, dust: '#c97b55' }, gravier: { name: 'Gravier', grip: 0.97, color: '#b39f83', bump: 0.024, dust: '#cbbda6' }, boue: { name: 'Boue', grip: 0.84, color: '#7a4730', bump: 0.028, mud: 1, dust: '#7a4a34' }, sable: { name: 'Sable', grip: 0.86, color: '#d6b98a', bump: 0.016, dust: '#e0caa2' },
};
export const SKIES = { clair: 'Plein soleil', matin: 'Matin doré', soir: 'Fin d’après-midi', brume: 'Brume du matin', pluie: 'Pluie tropicale', orage: 'Orage', poussiere: 'Chaleur et poussière', nuit: 'Nuit' };
const SCENERY = { ville: 'ville', bourg: 'villages', hauts: 'Hautes Terres', riziere: 'rizières', pins: 'pinèdes', foret: 'forêt humide', foretseche: 'forêt sèche', savane: 'savane', baobab: 'baobabs', cote: 'littoral', canyon: 'canyons', epineux: 'bush épineux', plantation: 'plantations' };
const LEVEL = ['', 'Facile', 'Moyen', 'Soutenu', 'Difficile', 'Expert'], unique = (l) => [...new Set(l)];

function category(flow, surf, km) {
  const has = (b) => flow.filter((f) => f === b).length / flow.length;
  if (has('ville') >= 0.5) return 'Rallye urbain'; if (has('cote') >= 0.3) return 'Rallye côtier'; if (has('foret') + has('foretseche') + has('plantation') + has('pins') >= 0.45) return has('pins') ? 'Rallye forestier' : 'Rallye tropical';
  if (surf.filter((s) => s === 'goudron').length / surf.length > 0.6 && km > 14) return 'Route nationale'; if (has('hauts') + has('canyon') >= 0.4) return has('canyon') >= 0.3 ? 'Rallye montagne' : 'Hautes Terres'; if (has('riziere') >= 0.3) return 'Rallye rural'; return 'Piste rouge';
}

export const STAGES = Object.entries(S).flatMap(([region, list]) => list.map(([id, name, km, cap, flow, relief, surf, sky, level, towns, o = {}], k) => {
  const f = flow.split(' '), s = surf.split(' '), reg = REGIONS.find((r) => r.id === region);
  let seed = 7; for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) % 1e6;
  return {
    stage: true, id: `mg-${id}`, name, region, regionName: reg.name, house: reg.house, km, cap, flow: f, relief, surfaces: s, skyKind: sky, level: LEVEL[level], hard: level, towns: towns.split('|'), sea: o.sea ?? 0, seed: seed + 11, order: k,
    type: category(f, s, km), length: km < 10 ? 'Courte' : km < 20 ? 'Moyenne' : km < 40 ? 'Longue' : 'Très longue', surface: unique(s).map((x) => SURFACES[x].name).join(', '), scenery: unique(f).map((x) => SCENERY[x]).join(', '), weather: SKIES[sky],
  };
}));
export const getStage = (id) => STAGES.find((s) => s.id === id);
