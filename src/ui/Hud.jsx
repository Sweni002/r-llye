import { memo, useMemo } from 'react';
import { CONE_GOAL, LAPS } from '../game/race.js';
import { LIVERIES } from '../game/carModel.js';
import { outline } from '../game/track.js';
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

function Minimap({ map, track, dots, me }) {
  const o = useMemo(() => outline(map), [map]);
  // Le joueur de cette vue est dessiné en dernier, au-dessus des autres.
  const order = dots.map((_, i) => i).sort((a, b) => (a === me) - (b === me));
  return (
    <svg className="map" viewBox={o.box} aria-label="Carte du circuit">
      <Outline track={track} d={o.path} />
      {order.map((i) => (
        <circle key={i} cx={dots[i][0]} cy={dots[i][1]} r={i === me ? 18 : 12} fill={i === 0 ? '#2f6bff' : LIVERIES[i].base} stroke="#fff" strokeWidth="5" />
      ))}
    </svg>
  );
}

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
          <ul className="goals">
            <Goal done={p.cones >= CONE_GOAL}>HIT {CONE_GOAL} CONES <em>{Math.min(p.cones, CONE_GOAL)}/{CONE_GOAL}</em></Goal>
            <Goal done={p.topSpeed >= goal}>TOP SPEED {goal}KM/H <em>{Math.round(p.topSpeed)}</em></Goal>
          </ul>
          <Minimap map={s.map} track={s.track} dots={s.dots} me={i} />
        </div>
        <div className="hud-right">
          <div className="label">POSITION</div>
          <div className="value big">{p.position}/{s.total}</div>
          <div className="lap">LAP {p.lap}/{LAPS}</div>
          <Gauge speed={p.speed} rpm={p.rpm} gear={p.gear} />
        </div>
        {(s.humans === 2 || race) && (
          <div className="who">{s.humans === 2 && <><i style={{ background: LIVERIES[i].base }} />Joueur {i + 1}</>}{race && <span>{race}</span>}</div>
        )}
        {p.drift > 3 && !p.done && <div className="drift">DRIFT {Math.round(p.drift)}M</div>}
        {s.count && !s.paused && <div className="count" key={s.count}>{s.count}</div>}
        {p.done && s.phase === 'race' && <div className="arrived">Arrivée : {p.position}{p.position === 1 ? 'er' : 'e'}<small>En attente de l’autre joueur</small></div>}
      </div>
    </div>
  );
}

export default function Hud({ s, race }) {
  return <div className={`views n${s.humans}`}>{s.players.map((_, i) => <View key={i} s={s} i={i} race={race} />)}</div>;
}
