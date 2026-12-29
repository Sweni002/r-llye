import { memo } from 'react';

// Compteur façon instrument de bord : lunette chromée, fond carbone, afficheur numérique.
const C = 100, A0 = 140, SWEEP = 260, MAX = 8;
const polar = (deg, r) => [C + r * Math.cos((deg * Math.PI) / 180), C + r * Math.sin((deg * Math.PI) / 180)];
const arc = (a, b, r) => {
  const [x1, y1] = polar(a, r), [x2, y2] = polar(b, r);
  return `M${x1} ${y1}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`;
};
const at = (v) => A0 + (SWEEP * v) / MAX;

const Face = memo(function Face() {
  return (
    <>
      <defs>
        <linearGradient id="g-bezel" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#f7f9fa" /><stop offset=".22" stopColor="#8d949a" /><stop offset=".48" stopColor="#2b2f34" />
          <stop offset=".7" stopColor="#a9afb5" /><stop offset="1" stopColor="#4a4f55" />
        </linearGradient>
        <linearGradient id="g-bezel2" x1="0.85" y1="1" x2="0.15" y2="0">
          <stop offset="0" stopColor="#dfe3e6" /><stop offset=".5" stopColor="#33373c" /><stop offset="1" stopColor="#0c0d0f" />
        </linearGradient>
        <radialGradient id="g-face" cx=".5" cy=".42" r=".62">
          <stop offset="0" stopColor="#2c3137" stopOpacity=".55" /><stop offset=".7" stopColor="#0d0f12" stopOpacity=".8" /><stop offset="1" stopColor="#000" />
        </radialGradient>
        <pattern id="g-carbon" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#15171a" /><rect width="3" height="3" fill="#24272b" /><rect x="3" y="3" width="3" height="3" fill="#24272b" />
        </pattern>
        <radialGradient id="g-cap" cx=".38" cy=".3" r=".8"><stop offset="0" stopColor="#8b9197" /><stop offset=".5" stopColor="#2a2d31" /><stop offset="1" stopColor="#08090a" /></radialGradient>
        <linearGradient id="g-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".2" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <filter id="g-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="1.5" dy="3" stdDeviation="1.6" floodOpacity=".8" /></filter>
      </defs>
      <circle cx={C} cy={C} r="98" fill="url(#g-bezel)" />
      <circle cx={C} cy={C} r="91.5" fill="url(#g-bezel2)" />
      <circle cx={C} cy={C} r="88" fill="url(#g-carbon)" />
      <circle cx={C} cy={C} r="88" fill="url(#g-face)" />
      <path d={arc(at(6.8), at(8), 82)} stroke="#e0261c" strokeWidth="6" fill="none" />
      {Array.from({ length: 41 }, (_, i) => {
        const v = i / 5, major = i % 5 === 0, a = at(v), [x1, y1] = polar(a, 85), [x2, y2] = polar(a, major ? 72 : 79);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={v >= 6.8 ? '#ffd9d4' : '#eef1f3'} strokeWidth={major ? 2.8 : 1.1} />;
      })}
      {Array.from({ length: 9 }, (_, i) => {
        const [x, y] = polar(at(i), 60);
        return <text key={i} x={x} y={y + 5.5} className="g-num" fill={i > 6 ? '#ff5a4d' : '#eef1f3'}>{i}</text>;
      })}
      <text x={C} y="66" className="g-small">x1000 tr/min</text>
      <rect x="62" y="128" width="76" height="34" rx="4" fill="#07090a" stroke="#4d5359" strokeWidth="1.2" />
      <text x={C} y="173" className="g-small">km/h</text>
    </>
  );
});

export default function Gauge({ speed, rpm, gear }) {
  const v = String(Math.round(speed)).padStart(3, '0'), dim = v.match(/^0{0,2}/)[0];
  return (
    <svg className="gauge" viewBox="0 0 200 200" role="img" aria-label={`${Math.round(speed)} km/h, rapport ${gear}`}>
      <Face />
      <text x={C} y="156" className="g-lcd"><tspan opacity=".22">{dim}</tspan>{v.slice(dim.length)}</text>
      <g filter="url(#g-shadow)">
        <g className="needle" style={{ transform: `rotate(${at(rpm * MAX)}deg)` }}>
          <path d="M80 97.2 L178 99.2 L178 100.8 L80 102.8 Z" fill="#ff3d22" />
        </g>
        <circle cx={C} cy={C} r="15" fill="url(#g-cap)" stroke="#5b6167" />
      </g>
      <text x={C} y="106.5" className="g-gear">{gear}</text>
      <path d="M22 78 A81 81 0 0 1 178 78 Q100 48 22 78Z" fill="url(#g-glass)" />
    </svg>
  );
}
