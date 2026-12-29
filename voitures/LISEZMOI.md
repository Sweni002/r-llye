# Ajouter une voiture

1. Téléchargez un modèle au format **GLB** dont la licence autorise l'usage (sur Sketchfab : filtre « Downloadable », licence CC-BY ou CC0 ; un compte gratuit suffit).
2. Déposez le fichier `.glb` dans ce dossier. Son nom devient l'identifiant de la voiture (exemple : `subaru_wrc.glb`).
3. Lancez `npm run voitures` : le modèle est mis à l'échelle, ses roues sont séparées, il est allégé puis rangé dans `src/assets/cars`.
4. Rechargez le jeu : la voiture est dans le menu, l'auteur est crédité.

Si les pneus ne sont pas trouvés ou si la voiture roule à l'envers, ajoutez une entrée dans `reglages.json` :
`nom`, `longueur` (en mètres), `demiTour` (true / false), `familles` (nom de matériau → `tire`, `rim`, `paint`, `glass`, `head`, `tail`, `chrome`, `gloss`, `interior`, `plastic`…).

## Modèles conseillés (CC-BY, à vérifier sur la page)

- Subaru Impreza WRC STI 2011 : https://sketchfab.com/3d-models/none-b554b5b392894c43911c2fbb81b289ee
- 2021 BMW M4 GT3 : https://sketchfab.com/3d-models/none-0bc3c533179f428db2838e573e0d0b92
- 2020 Toyota GR Yaris : https://sketchfab.com/3d-models/none-44cb958908b94aa5aad0d856994f35a3
- 2019 Porsche 911 GT2 RS Clubsport : https://sketchfab.com/3d-models/none-97947fc2a58b4e8b8ffa95e827a792e6
- 2013 Hyundai i20 WRC : https://sketchfab.com/3d-models/none-ebed05a17ac14cbdbd8f921864e68f2b
