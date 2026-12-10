/**
 * Sound themes, after the freedesktop.org sound theme spec that KDE Plasma
 * uses: a theme is a set of named events, any of which may be missing (and
 * then falls back to the default theme), and each event can be muted on its own.
 *
 * Sounds are synthesised tones (plain data: pitch, length, wave), so a theme
 * downloads as a few hundred bytes and needs no audio files.
 */

export const SOUND_EVENTS = ['inspection-8s', 'inspection-12s', 'timer-start', 'timer-stop', 'personal-best', 'scramble-ok', 'scramble-wrong'] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];

export const SOUND_EVENT_LABELS: Record<SoundEvent, string> = {
  'inspection-8s': 'Inspection: 8 seconds',
  'inspection-12s': 'Inspection: 12 seconds',
  'timer-start': 'Timer starts',
  'timer-stop': 'Timer stops',
  'personal-best': 'New personal best',
  'scramble-ok': 'Scramble check: right',
  'scramble-wrong': 'Scramble check: wrong',
};

/** A spoken phrase (the browser's speech synthesis), for the Voice theme. */
export interface Speech {
  say: string;
}

export interface Tone {
  /** Hz. */
  freq: number;
  /** Length in ms. */
  ms: number;
  wave?: OscillatorType;
  /** 0 to 1, before the master volume. */
  gain?: number;
  /** Silence before this tone, ms. */
  delay?: number;
}

export interface SoundTheme {
  id: string;
  name: string;
  description: string;
  /** Missing events fall back to the default theme. */
  sounds: Partial<Record<SoundEvent, Array<Tone | Speech>>>;
}

const beep = (freq: number, ms = 120, wave: OscillatorType = 'square', gain = 0.35): Tone => ({ freq, ms, wave, gain });

export const DEFAULT_SOUND_THEME = 'beeps';

export const SOUND_THEMES: readonly SoundTheme[] = [
  {
    id: 'beeps',
    name: 'Beeps',
    description: 'Short square-wave beeps, like a competition display.',
    sounds: {
      'inspection-8s': [beep(880)],
      'inspection-12s': [beep(880), { ...beep(880), delay: 90 }],
      'timer-start': [beep(1320, 60)],
      'timer-stop': [beep(990, 90)],
      'personal-best': [beep(784, 110), { ...beep(988, 110), delay: 20 }, { ...beep(1319, 220), delay: 20 }],
      'scramble-ok': [beep(1175, 80), { ...beep(1568, 120), delay: 10 }],
      'scramble-wrong': [beep(220, 260, 'sawtooth', 0.3)],
    },
  },
  {
    id: 'soft',
    name: 'Soft',
    description: 'Gentle sine chimes.',
    sounds: {
      'inspection-8s': [beep(660, 220, 'sine', 0.5)],
      'inspection-12s': [beep(660, 160, 'sine', 0.5), { ...beep(880, 220, 'sine', 0.5), delay: 40 }],
      'timer-start': [beep(523, 120, 'sine', 0.45)],
      'timer-stop': [beep(784, 180, 'sine', 0.45)],
      'personal-best': [beep(523, 160, 'sine', 0.5), { ...beep(659, 160, 'sine', 0.5), delay: 30 }, { ...beep(784, 320, 'sine', 0.5), delay: 30 }],
    },
  },
  {
    id: 'arcade',
    name: 'Arcade',
    description: 'Chiptune blips.',
    sounds: {
      'inspection-8s': [beep(1047, 70, 'square', 0.3), { ...beep(1319, 70, 'square', 0.3), delay: 10 }],
      'inspection-12s': [beep(1319, 70, 'square', 0.3), { ...beep(1047, 70, 'square', 0.3), delay: 10 }, { ...beep(1319, 70, 'square', 0.3), delay: 10 }],
      'timer-start': [beep(523, 50, 'triangle', 0.5), { ...beep(1047, 60, 'triangle', 0.5), delay: 5 }],
      'timer-stop': [beep(1047, 50, 'triangle', 0.5), { ...beep(523, 80, 'triangle', 0.5), delay: 5 }],
      'personal-best': [523, 659, 784, 1047, 1319].map((f, i) => ({ ...beep(f, 80, 'square', 0.3), delay: i ? 10 : 0 })),
    },
  },
  {
    id: 'voice',
    name: 'Voice',
    description: 'Spoken, like a WCA judge: "8 seconds", "12 seconds", and the scramble check result.',
    sounds: {
      'inspection-8s': [{ say: '8 seconds' }],
      'inspection-12s': [{ say: '12 seconds' }],
      'timer-start': [],
      'timer-stop': [],
      'personal-best': [{ say: 'New personal best' }],
      'scramble-ok': [{ say: 'Scramble correct' }],
      'scramble-wrong': [{ say: 'Scramble wrong' }],
    },
  },
  {
    id: 'inspection-only',
    name: 'Inspection only',
    description: 'Beeps at 8 and 12 seconds of inspection and nothing else.',
    sounds: { 'inspection-8s': [beep(880)], 'inspection-12s': [beep(880), { ...beep(880), delay: 90 }], 'timer-start': [], 'timer-stop': [], 'personal-best': [] },
  },
];

export const soundThemeById = (id: string): SoundTheme => SOUND_THEMES.find((t) => t.id === id) ?? SOUND_THEMES[0]!;

/** The tones for an event: the theme's own, else the default theme's (the freedesktop fallback). */
export function tonesFor(themeId: string, event: SoundEvent): Array<Tone | Speech> {
  const own = soundThemeById(themeId).sounds[event];
  return own ?? soundThemeById(DEFAULT_SOUND_THEME).sounds[event] ?? [];
}

/** What is stored in settings.sounds. */
export interface SoundSettings {
  enabled: boolean;
  theme: string;
  /** 0 to 1. */
  volume: number;
  muted: SoundEvent[];
}

export const DEFAULT_SOUNDS: SoundSettings = { enabled: false, theme: DEFAULT_SOUND_THEME, volume: 0.6, muted: [] };

export function normaliseSounds(raw: unknown): SoundSettings {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : DEFAULT_SOUNDS.enabled,
    theme: typeof o.theme === 'string' && SOUND_THEMES.some((t) => t.id === o.theme) ? o.theme : DEFAULT_SOUNDS.theme,
    volume: typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1 ? o.volume : DEFAULT_SOUNDS.volume,
    muted: Array.isArray(o.muted) ? SOUND_EVENTS.filter((e) => (o.muted as unknown[]).includes(e)) : [],
  };
}

/** Whether this setup already speaks the inspection call-outs (so the separate voice feature stays quiet). */
export const speaksCallouts = (s: SoundSettings): boolean =>
  audible(s, 'inspection-8s') && tonesFor(s.theme, 'inspection-8s').some((p) => 'say' in p);

/** Whether an event makes a sound with these settings (`force` plays it even when sounds are off: the preview button). */
export const audible = (s: SoundSettings, event: SoundEvent, force = false): boolean =>
  (force || (s.enabled && !s.muted.includes(event))) && tonesFor(s.theme, event).length > 0;

let ctx: AudioContext | null = null;

/** Plays an event's tones through Web Audio. Silent where audio is unavailable. */
export function playSound(s: SoundSettings, event: SoundEvent, force = false): void {
  if (!audible(s, event, force)) return;
  const parts = tonesFor(s.theme, event);
  const spoken = parts.filter((p): p is Speech => 'say' in p);
  if (spoken.length && typeof speechSynthesis !== 'undefined') {
    speechSynthesis.cancel();
    for (const p of spoken) {
      const u = new SpeechSynthesisUtterance(p.say);
      u.volume = s.volume;
      speechSynthesis.speak(u);
    }
  }
  const tones = parts.filter((p): p is Tone => !('say' in p));
  if (!tones.length || typeof AudioContext === 'undefined') return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  let t = ctx.currentTime + 0.01;
  for (const tone of tones) {
    t += (tone.delay ?? 0) / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.wave ?? 'square';
    osc.frequency.value = tone.freq;
    const peak = (tone.gain ?? 0.4) * s.volume;
    const end = t + tone.ms / 1000;
    // A few ms of attack and release, so the tones do not click.
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.005);
    gain.gain.setValueAtTime(peak, Math.max(t + 0.005, end - 0.01));
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(end + 0.01);
    t = end;
  }
}
