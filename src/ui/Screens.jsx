import { CONE_GOAL, LAPS } from '../game/race.js';
import { MAPS } from '../game/maps.js';
import { CARS, SLOTS } from '../game/garage.js';
import { LEVELS } from '../game/ai.js';
import { outline } from '../game/track.js';
import { POINTS, RACES } from '../game/championship.js';
import { carName } from './Championship.jsx';
import { formatTime } from './Hud.jsx';
import { STAGES, getStage } from '../game/stages/catalog.js';
import { all as allRecords } from '../game/stages/records.js';
import { StageBrief, StagePicker } from './Stages.jsx';

// Photos des circuits : captures du jeu lui-même.
const PHOTOS = import.meta.glob('../assets/*.jpg', { eager: true, import: 'default', query: '?url' });
const CARDS = MAPS.map((m) => ({ ...m, ...outline(m), photo: PHOTOS[`../assets/${m.id}.jpg`] }));

const Keys = ({ list }) => list.map((k) => <kbd key={k}>{k}</kbd>);
function Controls({ humans }) {
  const rows = humans === 2
    ? [['Joueur 1', ['Z', 'Q', 'S', 'D'], ['Espace'], ['E'], ['R']], ['Joueur 2', ['↑', '←', '↓', '→'], ['Entrée'], ['Ctrl droit'], ['Retour arr.']]]
    : [['Conduite', ['Z', 'Q', 'S', 'D', '↑', '←', '↓', '→'], ['Espace'], ['E'], ['R']]];
  return (
    <table className="controls">
      <thead><tr><td /><th>Conduire</th><th>Frein à main</th><th>NOS</th><th>Remise en piste</th><th>Caméra</th></tr></thead>
      <tbody>{rows.map(([name, ...keys]) => <tr key={name}><th>{name}</th>{keys.map((k, i) => <td key={i}><Keys list={k} /></td>)}<td><kbd>C</kbd></td></tr>)}</tbody>
    </table>
  );
}

function Cars({ humans, garage, onCar }) {
  return Array.from({ length: humans }, (_, i) => (
    <label key={i} className="graphics">{humans === 2 ? `Voiture J${i + 1}` : 'Voiture'}
      <select value={garage[i]} onChange={(e) => onCar(i, e.target.value)}>{CARS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
    </label>
  ));
}

// Modèles 3D importés : la licence CC-BY demande de citer leurs auteurs.
const Credits = () => (
  <details className="credits"><summary>Crédits des modèles 3D ({CARS.length - 1} auteurs sous licence Creative Commons)</summary>{CARS.filter((c) => c.credit).map((c) => `${c.credit.titre} par ${c.credit.auteur.normalize('NFKC').replace(/ \(.*/, '')} (${c.credit.licence.replace(/ \(.*/, '')})`).join(' ; ')}. Modèles modifiés pour le jeu. Projet de fan, sans lien avec les constructeurs.</details>
);

function Level({ value, onChange }) {
  return (
    <fieldset className="level">
      <legend className="sr">Niveau des adversaires</legend><span className="tag">Adversaires</span>
      {Object.entries(LEVELS).map(([id, l]) => <label key={id}><input type="radio" name="level" checked={value === id} onChange={() => onChange(id)} /><span>{l.name}</span></label>)}
    </fieldset>
  );
}

function Camera({ value, onChange }) {
  return (
    <label className="graphics">Caméra
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="exterieure">Extérieure</option>
        <option value="cockpit">Cockpit</option>
      </select>
    </label>
  );
}

function Graphics({ value, onChange }) {
  return (
    <label className="graphics">Graphismes
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="auto">Automatique</option>
        <option value="low">Low</option>
        <option value="medium">Medium</option>
        <option value="high">High</option>
        <option value="ultra">Ultra</option>
      </select>
    </label>
  );
}

const Choice = ({ legend, name, value, options, onChange }) => (
  <fieldset className="modes">
    <legend className="sr">{legend}</legend>
    {options.map(([v, title, detail]) => (
      <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} /><span><b>{title}</b><small>{detail}</small></span></label>
    ))}
  </fieldset>
);

const Card = ({ m, order }) => (
  <span className="card">
    <img src={m.photo} alt="" />
    <svg viewBox={m.box} aria-hidden="true"><path d={m.path} /></svg>
    {order > 0 && <em>{order}</em>}
    <b>{m.name}</b>
  </span>
);

export function Menu({ region, onRegion, mapId, humans, format, calendar, saved, loading, quality, camera, onCamera, garage, level, onLevel, onCar, onQuality, onMap, onHumans, onFormat, onCalendar, onDraw, onStart, onChampionship, onResume }) {
  const map = CARDS.find((m) => m.id === mapId) ?? CARDS[0], series = format === 'series', long = format === 'stage', stage = getStage(mapId), records = long ? allRecords() : null, missing = RACES - calendar.length;
  // Championnat : un clic retire le circuit du calendrier ou l'ajoute à la suite.
  const toggle = (id) => onCalendar(calendar.includes(id) ? calendar.filter((c) => c !== id) : [...calendar, id]);
  const km = calendar.reduce((t, id) => t + CARDS.find((m) => m.id === id).km * LAPS, 0);
  return (
    <section className="screen menu">
      <header>
        <h1>RALLYE</h1>
        <div className="choices">
          <Choice legend="Type de partie" name="format" value={format} onChange={(f) => { onFormat(f); if (f === 'single' && stage) onMap(CARDS[0].id); }} options={[['stage', 'Épreuves de Madagascar', `${STAGES.length} épreuves, de 5 à 78 km`], ['single', 'Course simple', 'Un circuit au choix'], ['series', 'Championnat', `${RACES} courses, points cumulés`]]} />
          <Choice legend="Nombre de joueurs" name="mode" value={humans} onChange={onHumans} options={[[1, '1 joueur', 'Contre 3 adversaires'], [2, '2 joueurs', 'Écran partagé + 3 adversaires']]} />
        </div>
      </header>
      <div className="tray">
        {long ? <StagePicker region={region} onRegion={onRegion} mapId={mapId} onMap={onMap} records={records} /> : <fieldset className={`maps ${series ? 'series' : ''}`}>
          <legend>{series ? `Calendrier : ${calendar.length}/${RACES} circuits. Cliquez pour retirer ou ajouter.` : `Choisir le circuit (${CARDS.length})`}</legend>
          {CARDS.map((m) => {
            const order = calendar.indexOf(m.id) + 1;
            return (
              <label key={m.id}>
                {series
                  ? <input type="checkbox" checked={order > 0} disabled={!order && !missing} onChange={() => toggle(m.id)} />
                  : <input type="radio" name="map" checked={mapId === m.id} onChange={() => onMap(m.id)} />}
                <Card m={m} order={series ? order : 0} />
              </label>
            );
          })}
        </fieldset>}
        <div className="brief">
          {long ? <StageBrief s={stage} record={stage && records[stage.id]} /> : series ? (
            <dl>
              <div><dt>Distance totale</dt><dd>{km.toFixed(0)} km</dd></div>
              <div><dt>Points par course</dt><dd>{POINTS.slice(0, humans + 3).join(' · ')}</dd></div>
            </dl>
          ) : (
            <dl>
              <div><dt>Longueur</dt><dd>{map.km.toFixed(2).replace('.', ',')} km × {LAPS}</dd></div>
              <div><dt>Surface</dt><dd>{map.surface}</dd></div>
              <div><dt>Conditions</dt><dd>{map.weather}</dd></div>
              <div><dt>Piste</dt><dd>{map.level}</dd></div>
            </dl>
          )}
          <div className="buttons">
            {series && <button onClick={onDraw}>Tirer au sort</button>}
            {series && saved && <button onClick={onResume} disabled={loading}>Reprendre : course {saved.history.length + 1}/{RACES}, {saved.humans} joueur{saved.humans > 1 ? 's' : ''}</button>}
            {series
              ? <button className="primary" disabled={loading || missing > 0} onClick={onChampionship}>{missing > 0 ? `Encore ${missing} circuit${missing > 1 ? 's' : ''}` : 'Démarrer le championnat'}</button>
              : <button className="primary" disabled={loading || (long && !stage)} onClick={onStart}>{loading ? 'Chargement…' : 'Démarrer la course'}</button>}
          </div>
        </div>
        <div className="options"><Cars humans={humans} garage={garage} onCar={onCar} /><Level value={level} onChange={onLevel} /><Camera value={camera} onChange={onCamera} /><Graphics value={quality} onChange={onQuality} /></div>
        <div className="foot"><Controls humans={humans} /></div>
        <Credits />
      </div>
    </section>
  );
}

export function Loading({ number, map }) {
  const card = CARDS.find((m) => m.id === map.id);
  return (
    <section className="screen loading" style={{ backgroundImage: `url(${card.photo})` }}>
      <div><p>Course {number}/{RACES}</p><h2>{map.name}</h2><p>{map.surface}, {map.weather.toLowerCase()}</p></div>
    </section>
  );
}

export function Pause({ s, championship, onResume, onRestart, onMute, onQuit, onQuality, onCamera }) {
  return (
    <section className="screen veil">
      <div className="panel">
        <h2>Pause</h2>
        <p>{s.map.name}</p>
        <div className="buttons">
          <button className="primary" autoFocus onClick={onResume}>Reprendre</button>
          {!championship && <button onClick={onRestart}>Recommencer</button>}
          <button onClick={onMute}>{s.muted ? 'Activer le son' : 'Couper le son'}</button>
          <button onClick={onQuit}>{championship ? 'Quitter (course à refaire)' : 'Changer de circuit'}</button>
        </div>
        <Controls humans={s.humans} />
        <div className="options"><Camera value={s.camera} onChange={onCamera} /><Graphics value={s.quality} onChange={onQuality} /></div>
      </div>
    </section>
  );
}

export function Finish({ s, onRestart, onQuit }) {
  const duo = s.humans === 2, best = s.results.find((r) => r.id < s.humans);
  const place = s.players[0].position;
  const title = duo ? `Joueur ${best.id + 1} devant` : place === 1 ? 'Victoire' : `${place}e place`;
  const lead = s.results[0].time;
  const name = (id) => carName(id, s.humans);
  const gap = (r, i) => (r.time === null ? 'En course' : i ? `+${(r.time - lead).toFixed(2).replace('.', ',')} s` : formatTime(r.time));
  return (
    <section className="screen veil">
      <div className="panel">
        <h2>{title}</h2>
        <p>{s.map.name}, {s.map.stage ? `${s.map.km} km` : `${LAPS} tours`}</p>
        {s.record && <p className="record">{s.record.beaten ? (s.record.old === null ? 'Premier temps enregistré sur cette épreuve.' : `Nouveau record. L’ancien : ${formatTime(s.record.old)}.`) : `Record à battre : ${formatTime(s.record.old)}.`}</p>}
        <ol className="results">
          {s.results.map((r, i) => (
            <li key={r.id} className={r.id < s.humans ? 'me' : ''}>
              <b>{i + 1}</b><i style={{ background: SLOTS[r.id].color }} /><span>{name(r.id)}</span><time>{gap(r, i)}</time>
            </li>
          ))}
        </ol>
        <table className="stats">
          <thead><tr><td /><th>{s.map.stage ? 'Vitesse moyenne' : 'Cônes'}</th><th>Vitesse max</th><th>Dérive</th></tr></thead>
          <tbody>
            {s.players.map((p, i) => (
              <tr key={i}>
                <th>{name(i)}</th>
                {s.map.stage ? <td>{Math.round((s.map.km / p.time) * 3600)} km/h</td> : <td className={p.cones >= CONE_GOAL ? 'done' : ''}>{p.cones}/{CONE_GOAL}</td>}
                <td className={p.topSpeed >= s.map.goalSpeed ? 'done' : ''}>{Math.round(p.topSpeed)} km/h</td>
                <td>{Math.round(p.driftTotal)} m</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="buttons">
          <button className="primary" autoFocus onClick={onRestart}>Rejouer</button>
          <button onClick={onQuit}>Changer de circuit</button>
        </div>
      </div>
    </section>
  );
}
