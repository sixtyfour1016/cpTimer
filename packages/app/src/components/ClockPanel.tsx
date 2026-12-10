import { useEffect, useState, type CSSProperties } from 'react';
import type { ClockOptions } from '../layout/panel-options.js';
import { FONTS } from '../theme/themes.js';
import './ClockPanel.css';

/** The current time, updated on each second (or each minute when seconds are hidden), on the boundary. */
function useNow(stepMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const t = Date.now();
      setNow(new Date(t));
      timer = window.setTimeout(tick, stepMs - (t % stepMs) + 5);
    };
    timer = window.setTimeout(tick, stepMs - (Date.now() % stepMs) + 5);
    return () => window.clearTimeout(timer);
  }, [stepMs]);
  return now;
}

/** The digits a digital clock shows, e.g. "14:05:09" or "2:05 PM". */
export function clockText(d: Date, o: Pick<ClockOptions, 'seconds' | 'hours'>): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = d.getHours();
  const hh = o.hours === '12' ? String(h % 12 || 12) : pad(h);
  const rest = `${pad(d.getMinutes())}${o.seconds ? `:${pad(d.getSeconds())}` : ''}`;
  return o.hours === '12' ? `${hh}:${rest} ${h < 12 ? 'AM' : 'PM'}` : `${hh}:${rest}`;
}

/** The time of day, digital or analog: a panel for the timer screen. */
export function ClockPanel({ options }: { options: ClockOptions }) {
  const now = useNow(options.seconds ? 1000 : 60_000);
  const font = options.font === 'theme' ? undefined : FONTS.find((f) => f.id === options.font);
  const date = options.showDate && (
    <span className="clock-date">{now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
  );
  if (options.style === 'analog') {
    return (
      <div className="clock clock-analog" role="timer" aria-label={`Time: ${clockText(now, { seconds: false, hours: '24' })}`}>
        <AnalogFace now={now} seconds={options.seconds} />
        {date}
      </div>
    );
  }
  const style = font ? ({ fontFamily: font.stack, fontWeight: font.weight } as CSSProperties) : undefined;
  return (
    <div className="clock clock-digital" role="timer">
      <span className="clock-digits" style={style}>
        {clockText(now, options)}
      </span>
      {date}
    </div>
  );
}

function AnalogFace({ now, seconds }: { now: Date; seconds: boolean }) {
  const s = now.getSeconds();
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  const hand = (deg: number, length: number, width: number, className: string) => (
    <line className={className} x1="50" y1="50" x2="50" y2={50 - length} strokeWidth={width} transform={`rotate(${deg} 50 50)`} />
  );
  return (
    <svg className="clock-face" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="clock-rim" cx="50" cy="50" r="47" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} className="clock-tick" x1="50" y1="6" x2="50" y2={i % 3 === 0 ? 14 : 10} transform={`rotate(${i * 30} 50 50)`} />
      ))}
      {hand(h * 30, 24, 4, 'clock-hour')}
      {hand(m * 6, 36, 2.6, 'clock-minute')}
      {seconds && hand(s * 6, 40, 1.2, 'clock-second')}
      <circle className="clock-pin" cx="50" cy="50" r="2.6" />
    </svg>
  );
}
