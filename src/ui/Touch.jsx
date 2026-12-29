// Commandes tactiles, affichées seulement sur écran tactile (voir styles.css).
export default function Touch({ game }) {
  const hold = (k) => ({
    onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); game.inputs[0][k] = true; },
    onPointerUp: () => { game.inputs[0][k] = false; },
    onPointerCancel: () => { game.inputs[0][k] = false; },
    onContextMenu: (e) => e.preventDefault(),
  });
  return (
    <div className="touch">
      <div>
        <button aria-label="Gauche" {...hold('left')}>◀</button>
        <button aria-label="Droite" {...hold('right')}>▶</button>
      </div>
      <button className="touch-pause" aria-label="Pause" onClick={() => game.setPaused(true)}>II</button>
      <div>
        <button aria-label="Frein à main" {...hold('hand')}>DRIFT</button>
        <button aria-label="NOS" {...hold('nitro')}>NOS</button>
        <button aria-label="Freiner" {...hold('down')}>▼</button>
        <button aria-label="Accélérer" {...hold('up')}>▲</button>
      </div>
    </div>
  );
}
