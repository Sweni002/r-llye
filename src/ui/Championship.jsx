import { LIVERIES } from '../game/carModel.js';
import { getMap } from '../game/maps.js';
import { POINTS, RACES, isOver, standings } from '../game/championship.js';
import { formatTime } from './Hud.jsx';

export const carName = (id, humans) => (id >= humans ? `Voiture n° ${LIVERIES[id].num}` : humans === 2 ? `Joueur ${id + 1}` : 'Vous');
const Dot = ({ id }) => <i className="dot" style={{ background: LIVERIES[id].base }} />;

export function ChampionshipRace({ s, ch, onNext, onQuit }) {
  const table = standings(ch), over = isOver(ch), n = ch.history.length, lead = s.results[0].time;
  return (
    <section className="screen veil">
      <div className="panel wide">
        <h2>Course {n}/{RACES}</h2>
        <p>{s.map.name}</p>
        <div className="columns">
          <table className="board">
            <caption>Arrivée</caption>
            <thead><tr><th /><th>Voiture</th><th>Temps</th><th>Points</th></tr></thead>
            <tbody>{s.results.map((r, i) => (
              <tr key={r.id} className={r.id < ch.humans ? 'me' : ''}>
                <td>{i + 1}</td><td><Dot id={r.id} />{carName(r.id, ch.humans)}</td>
                <td>{r.time === null ? 'Non classé' : i ? `+${(r.time - lead).toFixed(2).replace('.', ',')} s` : formatTime(r.time)}</td><td>+{POINTS[i]}</td>
              </tr>
            ))}</tbody>
          </table>
          <table className="board">
            <caption>Championnat</caption>
            <thead><tr><th /><th>Voiture</th><th>Victoires</th><th>Total</th></tr></thead>
            <tbody>{table.map((r, i) => (
              <tr key={r.id} className={r.id < ch.humans ? 'me' : ''}>
                <td>{i + 1}</td><td><Dot id={r.id} />{carName(r.id, ch.humans)}</td><td>{r.counts[0]}</td><td className="total">{r.points}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="buttons">
          <button className="primary" autoFocus onClick={onNext}>{over ? 'Voir le classement final' : `Course suivante : ${getMap(ch.calendar[n]).name}`}</button>
          {!over && <button onClick={onQuit}>Arrêter et reprendre plus tard</button>}
        </div>
      </div>
    </section>
  );
}

export function ChampionshipFinal({ ch, onAgain, onQuit }) {
  const table = standings(ch), first = table[0];
  const title = first.id >= ch.humans ? `${carName(first.id, ch.humans)} championne` : ch.humans === 2 ? `Joueur ${first.id + 1} champion` : 'Vous êtes champion';
  return (
    <section className="screen veil">
      <div className="panel wide">
        <h2>{title}</h2>
        <p>{first.points} points en {RACES} courses, {first.counts[0]} victoire{first.counts[0] > 1 ? 's' : ''}</p>
        <div className="podium">
          {[1, 0, 2].map((k) => (
            <div key={k} className={`step s${k + 1}`}>
              <span><Dot id={table[k].id} />{carName(table[k].id, ch.humans)}</span>
              <div><b>{k + 1}</b><small>{table[k].points} pts</small></div>
            </div>
          ))}
        </div>
        <div className="scroll">
          <table className="board full">
            <thead><tr><th /><th>Voiture</th>{ch.calendar.map((id, i) => <th key={id} title={getMap(id).name}><abbr title={getMap(id).name}>{i + 1}</abbr></th>)}<th>Total</th></tr></thead>
            <tbody>{table.map((r, i) => (
              <tr key={r.id} className={r.id < ch.humans ? 'me' : ''}>
                <td>{i + 1}</td><td><Dot id={r.id} />{carName(r.id, ch.humans)}</td>
                {r.races.map((p, k) => <td key={k} className={p === POINTS[0] ? 'win' : ''}>{p}</td>)}
                <td className="total">{r.points}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="buttons">
          <button className="primary" autoFocus onClick={onAgain}>Nouveau championnat</button>
          <button onClick={onQuit}>Menu</button>
        </div>
      </div>
    </section>
  );
}
