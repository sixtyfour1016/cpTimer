/**
 * Your profile and insights for one event: overview, progress, when you
 * solve best, where the time goes in a solve, and strengths and weaknesses
 * written out in plain words.
 * All numbers come from @cube/insights; this file only lays them out.
 */
import { useMemo, useRef, useState } from 'react';
import { formatMs, type EventId } from '@cube/timer';
import {
  MIN,
  WEEKDAYS,
  bandLabel,
  buildProfile,
  percent,
  percentFine,
  type Profile,
  type WrittenInsight,
} from '@cube/insights';
import { eventDef } from '../events.js';
import { Icon, type IconName } from '../components/Modal.js';
import { CasesCard } from './CasesCard.js';
import { PhaseCard } from './PhaseCard.js';
import { ProgressChart } from './ProgressChart.js';
import { SliceChart } from './SliceChart.js';
import { ago, dateOf, duration, initials } from './format.js';
import { useInsightsData } from './useInsightsData.js';
import { useEventSummaries } from './useEventSummaries.js';
import type { EventSummary } from './eventSummaries.js';
import { avatarFromFile } from './avatar.js';
import { ContextMenu } from '../components/ContextMenu.js';
import './insights.css';

interface Props {
  /** The event shown first (the app's current one); the events panel switches it, like chess.com's game types. */
  event: EventId;
  profileName: string;
  onProfileName: (name: string) => void;
  avatar?: string;
  onAvatar: (dataUrl: string | undefined) => void;
  onOpenTrainer: () => void;
  onOpenTimer: () => void;
}

/** Solves needed before the page shows more than the tiles. */
const MIN_FOR_CHARTS = 10;

export function InsightsView({ event: initialEvent, profileName, onProfileName, avatar, onAvatar, onOpenTrainer, onOpenTimer }: Props) {
  const [event, setEvent] = useState<EventId>(initialEvent);
  const events = useEventSummaries();
  const { loaded, solves, analysing } = useInsightsData(event);
  const now = useMemo(() => Date.now(), [solves]);
  const profile = useMemo(() => buildProfile(solves, event, { now }), [solves, event, now]);
  const o = profile.overview;

  const empty = loaded && o.count === 0;

  return (
    <div className={`insights${empty ? ' is-empty' : ''}`} aria-busy={!loaded || analysing > 0}>
      <div className={`ins-inner${empty ? " is-empty" : ""}`}>
        <header className="ins-header">
          <Avatar name={profileName} src={avatar} onChange={onAvatar} />
          <div className="ins-who">
            <NameField value={profileName} onCommit={onProfileName} />
            <ProfileLine events={events} now={now} />
          </div>
        </header>

        <div className="ins-layout">
        <aside className="ins-aside">
          <EventsPanel events={events} current={event} onPick={setEvent} />
        </aside>
        <div className="ins-main">
        <h2 className="ins-event-title">
          {eventDef(event).name}
          {loaded && o.count > 0 && (
            <span className="muted">
              {' '}
              · {o.count.toLocaleString()} {o.count === 1 ? 'solve' : 'solves'} since {dateOf(o.firstAt!)} · last {ago(o.lastAt!, now)}
            </span>
          )}
        </h2>

        {!loaded ? (
          <p className="ins-banner muted" role="status">
            Loading your solves…
          </p>
        ) : o.count === 0 ? (
          <section className="card ins-card ins-welcome">
            <h3>Nothing to show for {eventDef(event).name} yet</h3>
            <p className="muted">
              Time a few solves and your profile builds itself: personal bests, progress, the times of day you are sharpest,
              and where your solves spend their time. Your other events are listed beside this.
            </p>
            <button type="button" className="primary ins-cta" onClick={onOpenTimer}>
              Start timing
            </button>
          </section>
        ) : (
          <>
            <Tiles profile={profile} />
            {o.count < MIN_FOR_CHARTS && (
              <p className="ins-banner muted">
                {MIN_FOR_CHARTS - o.count} more solves unlock the progress chart and the written insights.
              </p>
            )}
            {o.count >= MIN_FOR_CHARTS && (
              <>
                <ProgressChart profile={profile} />
                <div className="ins-two">
                  <TimeCard profile={profile} />
                  <PhaseCard profile={profile} event={event} />
                </div>
                <Written insights={profile.insights} analysing={analysing} />
                {event === '333' && <CasesCard onOpenTrainer={onOpenTrainer} />}
              </>
            )}
          </>
        )}
        {analysing > 0 && <p className="ins-banner muted">Reading the moves of {analysing} more solves…</p>}
        </div>
        </div>
      </div>
    </div>
  );
}

/** Across every event: when you started, how many solves, when you last solved (chess.com's joined and last online). */
function ProfileLine({ events, now }: { events: EventSummary[] | undefined; now: number }) {
  if (!events) return <p className="muted ins-skeleton-line" aria-busy="true">&nbsp;</p>;
  if (events.length === 0) return <p className="muted">No solves yet</p>;
  const total = events.reduce((n, e) => n + e.count, 0);
  const first = Math.min(...events.map((e) => e.firstAt));
  const last = Math.max(...events.map((e) => e.lastAt));
  return (
    <p className="muted">
      Started {dateOf(first)} · {total.toLocaleString()} {total === 1 ? 'solve' : 'solves'} in {events.length}{' '}
      {events.length === 1 ? 'event' : 'events'} · last solved {ago(last, now)}
    </p>
  );
}

/** The profile picture; click (or right-click) to change or remove it. */
function Avatar({ name, src, onChange }: { name: string; src?: string; onChange: (url: string | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ x: e.type === 'contextmenu' ? e.clientX : r.left, y: e.type === 'contextmenu' ? e.clientY : r.bottom + 4 });
  };
  return (
    <div className="ins-avatar-wrap">
      <button
        type="button"
        className="ins-avatar"
        aria-label="Profile picture: change or remove"
        title="Change profile picture"
        onClick={open}
        onContextMenu={open}
      >
        {src ? <img src={src} alt="" /> : initials(name)}
        <span className="ins-avatar-edit" aria-hidden="true">
          <Icon name="edit" size={14} />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            onChange(await avatarFromFile(file));
            setError(null);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      />
      {error && (
        <p className="ins-avatar-error" role="alert">
          {error}
        </p>
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={[
            { label: src ? 'Change picture…' : 'Upload a picture…', onSelect: () => input.current?.click() },
            ...(src ? [{ label: 'Remove picture', danger: true, onSelect: () => onChange(undefined) }] : []),
          ]}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** chess.com's stats panel: each event with its ao12, the change over 90 days, the best single and the count. */
function EventsPanel({ events, current, onPick }: { events: EventSummary[] | undefined; current: EventId; onPick: (e: EventId) => void }) {
  const listed = events ?? [];
  // The event being shown is listed even with no solves, so it is clear what the page is about.
  const rows = listed.some((e) => e.event === current) ? listed : [{ event: current, count: 0 } as EventSummary, ...listed];
  return (
    <section className="card ins-events" aria-label="Events">
      <h3>Events</h3>
      {!events ? (
        <ul aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="ins-event ins-skeleton" />
          ))}
        </ul>
      ) : (
        <ul>
          {rows.map((e) => (
            <li key={e.event}>
              <button type="button" className="ins-event" aria-current={e.event === current ? 'true' : undefined} onClick={() => onPick(e.event)}>
                <span className="ins-event-name">{eventDef(e.event).name}</span>
                {e.count === 0 ? (
                  <span className="muted ins-event-sub">no solves yet</span>
                ) : (
                  <>
                    <span className="ins-event-value">{Number.isFinite(e.ao12) ? formatMs(e.ao12) : formatMs(e.best)}</span>
                    {e.change !== null && Math.abs(e.change) >= 5 && (
                      <span className={`ins-event-change ${e.change < 0 ? 'faster' : 'slower'}`} title="ao12 change over the last 90 days">
                        {e.change < 0 ? '▼' : '▲'} {formatMs(Math.abs(e.change))}
                      </span>
                    )}
                    <span className="muted ins-event-sub">
                      {Number.isFinite(e.ao12) ? 'ao12' : 'best'} · best {Number.isFinite(e.best) ? formatMs(e.best) : 'DNF'} ·{' '}
                      {e.count.toLocaleString()} {e.count === 1 ? 'solve' : 'solves'}
                    </span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NameField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const name = (draft ?? value).trim();
    if (draft !== null && name && name !== value) onCommit(name);
    setDraft(null);
  };
  return (
    <label className="ins-name">
      <span className="visually-hidden">Display name</span>
      <input
        value={draft ?? value}
        style={{ width: `${Math.max(4, (draft ?? value).length + 1)}ch` }}
        maxLength={40}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
      <Icon name="edit" size={14} />
    </label>
  );
}

/** A time with its unit: "12.34 s", or m:ss.cc over a minute (already self-explanatory). */
function seconds1(ms: number): string {
  const t = formatMs(ms);
  return ms < 60_000 && !t.includes(':') && /\d$/.test(t) ? `${t} s` : t;
}

function Tiles({ profile }: { profile: Profile }) {
  const { overview: o, consistency: c } = profile;
  const tiles: Array<{ label: string; value: string; sub: string }> = [
    { label: 'Solves', value: o.count.toLocaleString(), sub: `${o.dnfCount} DNF · ${o.plus2Count} +2` },
    { label: 'Time solving', value: duration(o.totalSolvingMs), sub: `over ${o.activeDays} active ${o.activeDays === 1 ? 'day' : 'days'}` },
    { label: 'Median', value: seconds1(o.median), sub: `mean ${formatMs(o.mean)}` },
    {
      label: 'Consistency',
      value: c.n >= 10 ? percent(c.within10) : '–',
      sub: c.n >= 10 ? `last ${c.n} within 10% of median` : 'needs 10 solves',
    },
    { label: 'Streak', value: `${o.currentStreak} ${o.currentStreak === 1 ? 'day' : 'days'}`, sub: `longest ${o.longestStreak}` },
    { label: 'DNF rate', value: o.count >= 10 ? percentFine(o.dnfRate) : '–', sub: o.count >= 10 ? `${percentFine(o.plus2Rate)} are +2` : 'needs 10 solves' },
  ];
  return (
    <>
      <section className="ins-tiles" aria-label="Overview">
        {tiles.map((t) => (
          <div key={t.label} className="card ins-tile">
            <span className="ins-tile-label">{t.label}</span>
            <span className="ins-tile-value">{t.value}</span>
            <span className="ins-tile-sub muted">{t.sub}</span>
          </div>
        ))}
      </section>
      <section className="ins-pbs card" aria-label="Personal bests">
        <h3>Personal bests</h3>
        <div className="ins-pb-row">
          {o.pbs.map((pb) => (
            <div key={pb.label} className="ins-pb">
              <span className="ins-pb-label">{pb.label}</span>
              <span className="ins-pb-value">{Number.isFinite(pb.ms) ? seconds1(pb.ms) : '–'}</span>
              <span className="muted ins-tile-sub">{pb.at ? dateOf(pb.at) : 'not enough solves'}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function TimeCard({ profile }: { profile: Profile }) {
  const tod = profile.timeOfDay;
  const dow = profile.weekday;
  // Monday first.
  const week = [1, 2, 3, 4, 5, 6, 0].map((d) => dow[d]!);
  const enough = tod.filter((s) => s.count >= MIN.perBand).length >= MIN.slicesNeeded || week.filter((s) => s.count >= MIN.perWeekday).length >= MIN.slicesNeeded;
  return (
    <section className="card ins-card" aria-label="Time of day and weekday">
      <header className="ins-card-head">
        <div>
          <h3>When you solve best</h3>
          <p className="muted">
            Seconds faster or slower than the solves around it, so getting better over the months does not skew it. Up
            arrow and teal bar: faster. Down arrow and orange bar: slower.
          </p>
        </div>
      </header>
      <SliceChart title="Time of day" slices={tod} labels={tod.map((s) => bandLabel(s.key).replace(':00', '').replace(':00', ''))} minCount={MIN.perBand} />
      <SliceChart title="Weekday" slices={week} labels={week.map((s) => WEEKDAYS[s.key]!.slice(0, 3))} minCount={MIN.perWeekday} />
      {!enough && (
        <p className="muted ins-note">
          Faint bars have under {MIN.perWeekday}-{MIN.perBand} solves, too few to say anything. They fill in as you solve at
          different times.
        </p>
      )}
    </section>
  );
}

const TONE_ICON: Record<WrittenInsight['tone'], IconName> = { strength: 'check', weakness: 'warning', info: 'info' };
const GROUPS: Array<{ tone: WrittenInsight['tone']; title: string }> = [
  { tone: 'strength', title: 'Strengths' },
  { tone: 'weakness', title: 'To work on' },
  { tone: 'info', title: 'Good to know' },
];

function Written({ insights, analysing }: { insights: WrittenInsight[]; analysing: number }) {
  if (insights.length === 0)
    return (
      <section className="card ins-card" aria-label="Strengths and weaknesses">
        <h3>Strengths and weaknesses</h3>
        <p className="ins-empty muted">
          {analysing > 0
            ? 'Working it out…'
            : 'Not enough solves for a fair read yet. Insights appear as the data grows: a month of solves for progress, 30 for consistency, and 20 reconstructed solves for the phases.'}
        </p>
      </section>
    );
  return (
    <section className="ins-written" aria-label="Strengths and weaknesses">
      {GROUPS.map(({ tone, title }) => {
        const list = insights.filter((i) => i.tone === tone);
        if (list.length === 0) return null;
        return (
          <div key={tone} className="ins-group">
            <h3>{title}</h3>
            <div className="ins-cards">
              {list.map((i) => (
                <article key={i.id} className={`card ins-note-card tone-${i.tone}`}>
                  <span className="ins-note-icon" aria-hidden="true">
                    <Icon name={TONE_ICON[i.tone]} size={18} />
                  </span>
                  <div>
                    <h4>{i.title}</h4>
                    <p className="muted">{i.detail}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
