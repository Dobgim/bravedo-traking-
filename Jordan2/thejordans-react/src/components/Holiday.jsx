import { useEffect, useRef, useState } from 'react';
import './holiday.css';
import HolidayWelcome from './HolidayWelcome.jsx';

/*
 * Christmas decorations (hand-written): a pine garland with hanging baubles,
 * gold stars and a ribbon with the Season's Greetings, Santa's sleigh flying
 * across the page now and then, Santa hats on the logo, and gentle snowfall.
 * They switch themselves on from 1 December to 6 January, so nothing has to
 * be removed after the holidays. Nothing here blocks clicks; motion is
 * skipped for visitors who prefer reduced motion.
 */
export function isHolidaySeason(d = new Date()) {
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}

// [position %, string length px, colour, size px]
const BAUBLES = [
  [3, 10, 'red', 20],
  [9, 22, 'gold', 16],
  [15, 6, 'silver', 18],
  [21, 18, 'red', 15],
  [27, 8, 'gold', 21],
  [33, 24, 'red', 16],
  [67, 22, 'gold', 16],
  [73, 8, 'red', 21],
  [79, 18, 'silver', 15],
  [85, 6, 'gold', 18],
  [91, 22, 'red', 16],
  [97, 10, 'gold', 20],
];
const STARS = [6, 18, 30, 70, 82, 94];

function Garland() {
  return (
    <div className="xmas-garland" role="note" aria-label="Season's Greetings from WorldBridgeXpress">
      <div className="xmas-garland__pine" aria-hidden="true" />
      <ul className="xmas-garland__baubles" aria-hidden="true">
        {BAUBLES.map(([left, string, color, size], i) => (
          <li
            key={i}
            className={`xmas-bauble xmas-bauble--${color}`}
            style={{ left: `${left}%`, '--string': `${string}px`, '--size': `${size}px`, '--delay': `${(i % 5) * 0.45}s` }}
          />
        ))}
        {STARS.map((left, i) => (
          <li key={`s${i}`} className="xmas-star" style={{ left: `${left}%`, '--delay': `${i * 0.6}s` }} />
        ))}
      </ul>
      <div className="xmas-garland__ribbon">
        <span className="xmas-garland__bow" aria-hidden="true" />
        <p>
          Season&apos;s Greetings from WorldBridgeXpress
          <span className="xmas-garland__more"> · Book early for on-time holiday delivery</span>
        </p>
      </div>
    </div>
  );
}

const SLEIGH = (
  <svg viewBox="0 0 260 70" aria-hidden="true">
    <g fill="#5b3a1e">
      {/* reindeer */}
      {[0, 46, 92].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <path d="M8 40c6-6 18-7 26-4l6-8 2 2-4 8c2 2 2 6 0 8l-4 2 2 12h-3l-3-10-14 1-3 9h-3l1-11c-4-1-6-4-3-9z" />
          <path d="M40 28l-3-9 3 1 1-5 2 6 3-4-1 7-3 4z" />
        </g>
      ))}
    </g>
    <path d="M30 38 L150 40" stroke="#c9a227" strokeWidth="1.4" fill="none" />
    {/* sleigh */}
    <path d="M150 30h62c10 0 14 10 12 20l-6 6h-62c-8 0-12-6-10-12z" fill="#d6121f" />
    <path d="M146 60h82c6 0 10-4 12-8" stroke="#c9a227" strokeWidth="3" fill="none" strokeLinecap="round" />
    {/* Santa */}
    <circle cx="190" cy="22" r="8" fill="#f2c9a0" />
    <path d="M180 30c2-8 18-8 20 0z" fill="#d6121f" />
    <path d="M182 18c2-10 14-12 18-2z" fill="#d6121f" />
    <circle cx="200" cy="14" r="3" fill="#fff" />
    <path d="M183 26c3 6 11 6 14 0" fill="#fff" />
    {/* presents */}
    <rect x="206" y="18" width="12" height="12" fill="#1f8f4e" />
    <rect x="216" y="22" width="10" height="9" fill="#2f6fde" />
  </svg>
);

function Sleigh() {
  return <div className="xmas-sleigh">{SLEIGH}</div>;
}

function Snow() {
  const canvas = useRef(null);
  useEffect(() => {
    const c = canvas.current;
    const ctx = c.getContext('2d');
    let w = 0;
    let h = 0;
    let flakes = [];
    let raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const make = (y) => ({
      x: Math.random() * w,
      y: y ?? Math.random() * h,
      r: 1 + Math.random() * 2.4,
      vy: 0.35 + Math.random() * 0.75,
      drift: Math.random() * Math.PI * 2,
      o: 0.45 + Math.random() * 0.45,
    });
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(Math.min(80, w / 18));
      flakes = flakes.slice(0, target);
      while (flakes.length < target) flakes.push(make());
    };
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.drift += 0.012;
        f.y += f.vy;
        f.x += Math.sin(f.drift) * 0.45;
        if (f.y > h + 5) Object.assign(f, make(-5));
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${f.o})`;
        ctx.shadowColor = 'rgba(120,140,190,0.55)';
        ctx.shadowBlur = 3;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };
    resize();
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return <canvas ref={canvas} className="xmas-snow" aria-hidden="true" />;
}

// small baubles for the slim garland that stays on screen while scrolling
const MINI = [
  [4, 4, 'red', 12],
  [12, 10, 'gold', 10],
  [21, 3, 'silver', 11],
  [30, 8, 'red', 10],
  [39, 2, 'gold', 12],
  [48, 9, 'silver', 10],
  [57, 4, 'red', 12],
  [66, 10, 'gold', 10],
  [75, 3, 'red', 11],
  [84, 8, 'silver', 10],
  [93, 4, 'gold', 12],
];

/* A slim garland fixed to the top of the screen once the page is scrolled,
   so the decorations stay visible (over the sticky header). */
function StickyGarland() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > 90);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div className={`xmas-mini${shown ? ' is-shown' : ''}`} aria-hidden="true">
      <div className="xmas-mini__pine" />
      <ul className="xmas-garland__baubles">
        {MINI.map(([left, string, color, size], i) => (
          <li
            key={i}
            className={`xmas-bauble xmas-bauble--${color}`}
            style={{ top: '8px', left: `${left}%`, '--string': `${string}px`, '--size': `${size}px`, '--delay': `${(i % 5) * 0.45}s` }}
          />
        ))}
      </ul>
    </div>
  );
}

/** Garland + greeting; renders nothing outside the holiday season. */
export function HolidayBanner() {
  return isHolidaySeason() ? <Garland /> : null;
}

/** Snow, the sleigh and Santa hats on the logos; nothing outside the season. */
export function HolidayEffects() {
  const on = isHolidaySeason();
  const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (!on) return undefined;
    document.documentElement.classList.add('xmas');
    return () => document.documentElement.classList.remove('xmas');
  }, [on]);
  if (!on) return null;
  if (calm)
    return (
      <>
        <StickyGarland />
        <HolidayWelcome />
      </>
    );
  return (
    <>
      <StickyGarland />
      <Snow />
      <Sleigh />
      <HolidayWelcome />
    </>
  );
}
