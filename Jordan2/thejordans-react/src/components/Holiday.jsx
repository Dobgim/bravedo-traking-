import { useEffect, useRef } from 'react';
import './holiday.css';

/*
 * Christmas decorations (hand-written): a string of twinkling lights with a
 * Season's Greetings ribbon above the header, Santa hats on the logo, and
 * gentle snowfall. They switch themselves on from 1 December to 6 January,
 * so nothing has to be removed after the holidays. Snow never blocks clicks,
 * uses fewer flakes on phones, and is skipped for visitors who prefer
 * reduced motion.
 */
export function isHolidaySeason(d = new Date()) {
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}

const BULBS = ['#ff3b3b', '#ffd23f', '#3ddc84', '#3fa9ff', '#ff7ad9'];

function Lights() {
  const count = 40;
  return (
    <div className="xmas-lights" role="note" aria-label="Season's Greetings from WorldBridgeXpress">
      <svg className="xmas-lights__wire" viewBox="0 0 1000 24" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 4 Q 12.5 18 25 4 T 50 4 T 75 4 T 100 4 T 125 4 T 150 4 T 175 4 T 200 4 T 225 4 T 250 4 T 275 4 T 300 4 T 325 4 T 350 4 T 375 4 T 400 4 T 425 4 T 450 4 T 475 4 T 500 4 T 525 4 T 550 4 T 575 4 T 600 4 T 625 4 T 650 4 T 675 4 T 700 4 T 725 4 T 750 4 T 775 4 T 800 4 T 825 4 T 850 4 T 875 4 T 900 4 T 925 4 T 950 4 T 975 4 T 1000 4" />
      </svg>
      <ul className="xmas-lights__bulbs" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} style={{ '--bulb': BULBS[i % BULBS.length], '--delay': `${(i % 7) * 0.35}s` }} />
        ))}
      </ul>
      <p className="xmas-lights__text">
        <span aria-hidden="true">🎄</span> Season&apos;s Greetings from WorldBridgeXpress
        <span className="xmas-lights__more"> — book early for on-time holiday delivery</span> <span aria-hidden="true">🎁</span>
      </p>
    </div>
  );
}

function Snow() {
  const canvas = useRef(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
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
      const target = Math.round(Math.min(90, w / 16));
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

/** Lights + greeting; renders nothing outside the holiday season. */
export function HolidayBanner() {
  return isHolidaySeason() ? <Lights /> : null;
}

/** Snow + Santa hats on the logos; renders nothing outside the holiday season. */
export function HolidayEffects() {
  const on = isHolidaySeason();
  useEffect(() => {
    if (!on) return undefined;
    document.documentElement.classList.add('xmas');
    return () => document.documentElement.classList.remove('xmas');
  }, [on]);
  return on ? <Snow /> : null;
}
