import { useEffect, useRef, useState } from 'react';
import { Game } from './game/Game.js';
import { MAPS, getMap } from './game/maps.js';
import * as Champ from './game/championship.js';
import Hud from './ui/Hud.jsx';
import { Finish, Loading, Menu, Pause } from './ui/Screens.jsx';
import { ChampionshipFinal, ChampionshipRace } from './ui/Championship.jsx';
import Touch from './ui/Touch.jsx';

const IDS = MAPS.map((m) => m.id);
// Lien direct vers un circuit ou une épreuve : …/#mg-baobabs
const FIRST = getMap(decodeURIComponent(window.location.hash.slice(1))).id;

export default function App() {
  const stage = useRef(null), game = useRef(null);
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [mapId, setMapId] = useState(FIRST);
  const [region, setRegion] = useState(() => getMap(FIRST).region ?? 'menabe');
  const [humans, setHumans] = useState(1);
  const [format, setFormat] = useState(getMap(FIRST).stage ? 'stage' : 'single');
  const [calendar, setCalendar] = useState(() => Champ.drawCalendar(IDS));
  const [saved, setSaved] = useState(() => Champ.load((id) => IDS.includes(id)));
  const [champ, setChamp] = useState(null);
  const [final, setFinal] = useState(false);
  const scored = useRef(null);

  useEffect(() => {
    try {
      const g = new Game(stage.current, setState, FIRST, (e) => { console.error(e); setError('Impossible de charger ce circuit. Rechargez la page.'); });
      game.current = g;
      if (import.meta.env.DEV) window.__game = g;
      return () => g.dispose();
    } catch (e) {
      console.error(e);
      setError('Impossible de démarrer la 3D. Vérifiez que WebGL est activé dans votre navigateur.');
    }
  }, []);

  // Fin d'une course de championnat : les points ne sont comptés qu'une fois par arrivée.
  const results = state?.phase === 'finished' ? state.results : null;
  useEffect(() => {
    if (!results || !champ || scored.current === results) return;
    scored.current = results;
    const next = Champ.recordRace(champ, results.map((r) => r.id));
    setChamp(next); Champ.save(next);
  }, [results, champ]);

  const g = game.current;
  const race = (ch) => g.startOn(ch.calendar[ch.history.length], ch.humans);
  const begin = (ch) => { setFinal(false); setChamp(ch); Champ.save(ch); race(ch); };
  const leave = () => {
    setSaved(Champ.load((id) => IDS.includes(id)));
    setChamp(null); setFinal(false); setMapId(state.map.id); g.enterMenu();
  };
  const counted = results && scored.current === results;
  const number = champ ? champ.history.length + (counted ? 0 : 1) : 0;
  const playing = state && !['menu', 'boot'].includes(state.phase);
  const loadingRace = champ && state?.loading;

  return (
    <main className="app">
      <div className="stage" ref={stage} />
      {error && <p className="error">{error}</p>}
      {state?.phase === 'boot' && !error && <p className="error">Chargement du circuit…</p>}
      {playing && !loadingRace && <Hud s={state} race={champ ? `Course ${number}/${Champ.RACES}` : null} />}
      {playing && state.humans === 1 && state.phase !== 'finished' && !state.paused && <Touch game={g} />}
      {state?.phase === 'menu' && !champ && (
        <Menu region={region} onRegion={setRegion} mapId={mapId} humans={humans} format={format} calendar={calendar} saved={saved} loading={state.loading} quality={state.quality} camera={state.camera} onCamera={(c) => g.setCamera(c)} garage={state.garage} level={state.level} onLevel={(l) => g.setLevel(l)} onCar={(i, id) => g.setCar(i, id)}
          onQuality={(q) => g.setQuality(q)} onHumans={setHumans} onFormat={setFormat} onCalendar={setCalendar}
          onDraw={() => setCalendar(Champ.drawCalendar(IDS))} onMap={(id) => { setMapId(id); g.selectMap(id); }}
          onStart={() => g.start(humans)} onChampionship={() => begin(Champ.createChampionship(humans, calendar))} onResume={() => begin(saved)} />
      )}
      {loadingRace && <Loading number={champ.history.length + 1} map={getMap(champ.calendar[champ.history.length])} />}
      {state?.paused && !loadingRace && <Pause s={state} onCamera={(c) => g.setCamera(c)} championship={!!champ} onQuality={(q) => g.setQuality(q)} onResume={() => g.setPaused(false)} onRestart={() => g.start()} onMute={() => g.toggleMute()} onQuit={leave} />}
      {results && !champ && <Finish s={state} onRestart={() => g.start()} onQuit={leave} />}
      {results && counted && champ && !loadingRace && (final
        ? <ChampionshipFinal ch={champ} onAgain={() => begin(Champ.createChampionship(champ.humans, Champ.drawCalendar(IDS)))} onQuit={leave} />
        : <ChampionshipRace s={state} ch={champ} onNext={() => (Champ.isOver(champ) ? setFinal(true) : race(champ))} onQuit={leave} />)}
    </main>
  );
}
