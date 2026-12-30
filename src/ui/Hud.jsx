import { memo, useMemo } from 'react';
import { CONE_GOAL, LAPS } from '../game/race.js';
import { SLOTS } from '../game/garage.js';
import { outline } from '../game/track.js';
import { stageShape } from './Stages.jsx';
import Gauge from './Gauge.jsx';

export function formatTime(t) {
  const cs = Math.floor(t * 100), p = (n) => String(n).padStart(2, '0');
  return `${Math.floor(cs / 6000)}:${p(Math.floor(cs / 100) % 60)}:${p(cs % 100)}`;
}

const Outline = memo(function Outline({ track, d }) {
  return (
    <>
      <path d={d} className="map-shadow" />
      <path d={d} className="map-line" />
      <rect x={track.px[0] - 3} y={track.pz[0] - 16} width="6" height="32" fill="#fff" />
    </>
  );
});

function Minimap({ map, track, dots, me, kit }) {
  const o = useMemo(() => outline(map), [map]);
  // Le joueur de cette vue est dessiné en dernier, au-dessus des autres.
  const order = dots.map((_, i) => i).sort((a, b) => (a === me) - (b === me));
  return (
    <svg className="map" viewBox={o.box} aria-label="Carte du circuit">
      <Outline track={track} d={o.path} />
      {kit && <path d={`M${kit[0] - 13} ${kit[1]}h26M${kit[0]} ${kit[1] - 13}v26`} style={{ stroke: '#3dff8f', strokeWidth: 9 }} />}
      {order.map((i) => (
        <circle key={i} cx={dots[i][0]} cy={dots[i][1]} r={i === me ? 18 : 12} fill={SLOTS[i].color} stroke="#fff" strokeWidth="5" />
      ))}
    </svg>
  );
}

// Épreuve longue : carte complète avec contrôles, positions et part déjà parcourue.
function StageMap({ s, me }) {
  const o = stageShape(s.map.def), k = o.size / 100, T = s.track, order = s.dots.map((_, i) => i).sort((a, b) => (a === me) - (b === me));
  return (
    <svg className="map" viewBox={o.box} aria-label="Carte de l’épreuve">
      <path d={o.path} className="map-shadow" style={{ strokeWidth: 3.6 * k }} /><path d={o.path} className="map-line" style={{ strokeWidth: 1.7 * k }} />
      {T.checkpoints.map((i, n) => <circle key={i} cx={T.px[i]} cy={T.pz[i]} r={1.7 * k} fill={i === T.finish ? '#ff4d4d' : n < s.players[me].stage.cp ? '#3ddc84' : '#e6a817'} />)}
      {order.map((i) => <circle key={i} cx={s.dots[i][0]} cy={s.dots[i][1]} r={(i === me ? 3.4 : 2.3) * k} fill={SLOTS[i].color} stroke="#fff" strokeWidth={0.9 * k} />)}
    </svg>
  );
}
const dec = (v) => v.toFixed(1).replace('.', ',');
const Split = ({ g }) => (g ? <div className="split" role="status">Contrôle {g.cp} <b>{formatTime(g.time)}</b>{g.delta !== null && <em className={g.delta <= 0 ? 'ahead' : ''}>{g.delta <= 0 ? '−' : '+'}{Math.abs(g.delta).toFixed(2).replace('.', ',')} s</em>}</div> : null);

function Goal({ done, children }) {
  return <li className={done ? 'done' : ''}><span aria-hidden="true">{done ? '✓' : '•'}</span> {children}</li>;
}

function View({ s, i, race }) {
  const p = s.players[i], goal = s.map.goalSpeed;
  return (
    <div className="view">
      <div className="hud">
        <div className="hud-left">
          <div className="label">TIME</div>
          <div className="value">{formatTime(p.time)}</div>
          {p.stage ? <><ul className="goals">
            <li>{dec(p.stage.km)} / {p.stage.total} km</li>
            <li>Contrôle {Math.min(p.stage.cp + 1, p.stage.cps)}/{p.stage.cps} dans {dec(p.stage.next)} km</li>
            <li>{p.stage.surface}{Math.abs(p.stage.slope) > 3 ? `, ${p.stage.slope > 0 ? 'montée' : 'descente'} ${Math.abs(p.stage.slope)} %` : ''}</li>
            {p.stage.town && <li>{p.stage.town}</li>}
          </ul><StageMap s={s} me={i} /></> : <><ul className="goals">
            <Goal done={p.cones >= CONE_GOAL}>HIT {CONE_GOAL} CONES <em>{Math.min(p.cones, CONE_GOAL)}/{CONE_GOAL}</em></Goal>
            <Goal done={p.topSpeed >= goal}>TOP SPEED {goal}KM/H <em>{Math.round(p.topSpeed)}</em></Goal>
          </ul>
          <Minimap map={s.map} track={s.track} dots={s.dots} me={i} kit={s.kit} /></>}
        </div>
        <div className="hud-right">
          <div className="label">POSITION</div>
          <div className="value big">{p.position}/{s.total}</div>
          {!p.stage && <div className="lap">LAP {p.lap}/{LAPS}</div>}
          {p.damage > 0.02 && <div className={`damage ${p.damage > 0.5 ? 'bad' : ''}`}>DAMAGE {Math.round(p.damage * 100)}%<span><i style={{ width: `${p.damage * 100}%` }} /></span></div>}
          <Gauge speed={p.speed} rpm={p.rpm} gear={p.gear} />
          <div className={`nitro ${p.boosting ? 'on' : ''}`}>NOS<span><i style={{ width: `${p.nitro * 100}%` }} /></span></div>
        </div>
        {(s.humans === 2 || race) && (
          <div className="who">{s.humans === 2 && <><i style={{ background: SLOTS[i].color }} />Joueur {i + 1}</>}{race && <span>{race}</span>}</div>
        )}
        {p.stage && <Split g={p.stage.gap} />}
        {p.drift > 3 && !p.done && <div className="drift">DRIFT {Math.round(p.drift)}M</div>}
        {s.count && !s.paused && <div className="count" key={s.count}>{s.count}</div>}
        {p.done && s.phase === 'race' && <div className="arrived">Arrivée : {p.position}{p.position === 1 ? 'er' : 'e'}<small>En attente de l’autre joueur</small></div>}
      </div>
    </div>
  );
}

// Affichage du mode cockpit : notes de copilote, progression sur la gauche, compteur rond en bas à droite.
const TURN = { 1: 'M26 60V34a15 15 0 0 1 30 0v16', 2: 'M22 60V36q0-16 16-16h16', 3: 'M22 60q0-30 28-40', 4: 'M24 60q2-28 22-44', 5: 'M27 60q3-26 16-46', 6: 'M31 60q2-24 10-48' };
const HEAD = { 1: 'M46 44l10 14 10-14z', 2: 'M50 10l15 10-15 10z', 3: 'M44 12l18 2-9 15z', 4: 'M38 14l16-6-1 17z', 5: 'M34 15l14-10 3 17z', 6: 'M31 14l13-12 6 16z' };
function Note({ q, next }) {
  return (
    <div className={`note ${next ? 'next' : ''}`} aria-label={`${q.dir === 'L' ? 'Gauche' : 'Droite'} ${q.grade}`}>
      <svg viewBox="0 0 76 68"><g transform={q.dir === 'L' ? 'translate(80 0) scale(-1 1)' : 'translate(-4 0)'}><path d={TURN[q.grade]} /><path d={HEAD[q.grade]} className="tip" /></g><text x={q.dir === 'L' ? 20 : 56} y="58">{q.grade}</text></svg>
      {q.d > 0 && <b>{q.d}</b>}
    </div>
  );
}
const ring = (a, b, r) => { const p = (d) => [60 + r * Math.cos((d * Math.PI) / 180), 60 + r * Math.sin((d * Math.PI) / 180)], [x, y] = p(a), [u, v] = p(b); return `M${x} ${y}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${u} ${v}`; };
function Cockpit({ s, i, race }) {
  const p = s.players[i];
  return (
    <div className="view"><div className="hud pit">
      <div className="stage-bar" aria-label={`Progression ${Math.round(p.done01 * 100)} %`}><span className="flag" /><i style={{ height: `${p.done01 * 100}%` }} />
        {p.gap01.map((q, k) => (k === i ? <em key={k} className="me" style={{ bottom: `${q * 100}%` }} /> : <em key={k} style={{ bottom: `${q * 100}%`, color: SLOTS[k].color }} />))}
      </div>
      <div className="pit-info"><b>{p.position}/{s.total}</b><span>{p.stage ? `${dec(p.stage.km)} / ${p.stage.total} km` : `Tour ${p.lap}/${LAPS}`}</span>{race && <span>{race}</span>}{s.humans === 2 && <span><i style={{ background: SLOTS[i].color }} />Joueur {i + 1}</span>}<span>{p.stage ? `Contrôle ${Math.min(p.stage.cp + 1, p.stage.cps)}/${p.stage.cps}` : `Cônes ${Math.min(p.cones, CONE_GOAL)}/${CONE_GOAL}`}</span></div>
      <div className="pit-time">{formatTime(p.time)}</div>
      <div className="notes">{p.notes?.map((q, k) => <Note key={k} q={q} next={k > 0} />)}</div>
      <svg className="round" viewBox="0 0 120 120" role="img" aria-label={`${Math.round(p.speed)} km/h, rapport ${p.gear}`}>
        <circle cx="60" cy="60" r="50" className="disc" />
        <path d={ring(135, 405, 54)} className="track" /><path d={ring(135, 135 + 270 * Math.max(0.01, p.rpm), 54)} className={p.rpm > 0.88 ? 'rpm hot' : 'rpm'} />
        <path d={ring(150, 210, 46)} className="track thin" /><path d={ring(150, 150 + 60 * Math.max(0.01, p.nitro), 46)} className={p.boosting ? 'nos on' : 'nos'} />
        <path d={ring(-30, 30, 46)} className="track thin" />{p.damage > 0.02 && <path d={ring(30 - 60 * p.damage, 30, 46)} className="hurt" />}
        <text x="60" y="50" className="g">{p.gear}</text><path d="M28 57H92" className="sep" /><text x="57" y="78" className="v">{Math.round(p.speed)}</text><text x="80" y="70" className="u">km/h</text><text x="60" y="91" className="t">NOS {Math.round(p.nitro * 100)} %</text><text x="60" y="100" className={`t ${p.damage > 0.5 ? 'bad' : ''}`}>DÉGÂTS {Math.round(p.damage * 100)} %</text>
      </svg>
      {p.stage && <Split g={p.stage.gap} />}
      {p.drift > 3 && <div className="pit-drift">Dérive {Math.round(p.drift)} m</div>}
      {s.count && !s.paused && <div className="count" key={s.count}>{s.count}</div>}
    </div></div>
  );
}

export default function Hud({ s, race }) {
  return <div className={`views n${s.humans}`}>{s.players.map((p, i) => (s.camera === 'cockpit' && s.phase !== 'finished' && !p.done ? <Cockpit key={i} s={s} i={i} race={race} /> : <View key={i} s={s} i={i} race={race} />))}</div>;
}
