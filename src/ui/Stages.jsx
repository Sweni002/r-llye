import { useMemo } from 'react';
import { REGIONS, STAGES } from '../game/stages/catalog.js';
import { stageOutline } from '../game/stages/route.js';
import { formatTime } from './Hud.jsx';

const outlines = new Map();
export const stageShape = (s) => { if (!outlines.has(s.id)) outlines.set(s.id, stageOutline(s)); return outlines.get(s.id); };
export const checkpoints = (s) => Math.max(3, Math.round(s.km / 3.4)) - 1;
const km = (v) => `${v} km`;

function Shape({ s }) {
  const o = stageShape(s), r = o.size * 0.022;
  return (
    <svg viewBox={o.box} aria-hidden="true">
      <path d={o.path} style={{ strokeWidth: o.size * 0.017 }} />
      <circle cx={o.start[0]} cy={o.start[1]} r={r} fill="#3ddc84" /><circle cx={o.end[0]} cy={o.end[1]} r={r} fill="#ff4d4d" />
    </svg>
  );
}

// Choix d'une épreuve longue : une région, puis ses épreuves. Seuls les tracés affichés sont calculés.
export function StagePicker({ region, onRegion, mapId, onMap, records }) {
  const list = useMemo(() => STAGES.filter((s) => s.region === region), [region]);
  return (
    <div className="stages">
      <fieldset className="regions">
        <legend>Région ({STAGES.length} épreuves)</legend>
        {REGIONS.map((r) => <label key={r.id}><input type="radio" name="region" checked={region === r.id} onChange={() => onRegion(r.id)} /><span>{r.name}<small>{STAGES.filter((s) => s.region === r.id).length}</small></span></label>)}
      </fieldset>
      <fieldset className="maps long">
        <legend>Épreuve</legend>
        {list.map((s) => (
          <label key={s.id}>
            <input type="radio" name="stage" checked={mapId === s.id} onChange={() => onMap(s.id)} />
            <span className={`card long sky-${s.skyKind}`}>
              <Shape s={s} /><i>{km(s.km)}</i><b>{s.name}<small>{s.type}, {s.level.toLowerCase()}{records[s.id] ? `. Record ${formatTime(records[s.id].time)}` : ''}</small></b>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

export function StageBrief({ s, record }) {
  if (!s) return <p className="hint">Choisissez une épreuve.</p>;
  return (
    <dl className="stage-brief">
      <div><dt>Distance</dt><dd>{km(s.km)}</dd></div>
      <div><dt>Contrôles</dt><dd>{checkpoints(s)}</dd></div>
      <div><dt>Difficulté</dt><dd>{s.level}</dd></div>
      <div><dt>Surface</dt><dd>{s.surface}</dd></div>
      <div><dt>Paysages</dt><dd>{s.scenery}</dd></div>
      <div><dt>Conditions</dt><dd>{s.weather}</dd></div>
      <div><dt>Record</dt><dd>{record ? formatTime(record.time) : 'Aucun'}</dd></div>
    </dl>
  );
}
