import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  effectiveMs,
  importCsTimer,
  possibleAverages,
  rollingAverages,
  summarize,
  timeToBeat,
  trimFor,
  type EventId,
  type FinishedSolve,
  type Penalty,

} from '@cube/timer';
import { analyse, stepAverages, toSolveRecord } from '@cube/coach';
import type { TimedMove } from '@cube/contracts';
import {
  allCubes,
  allLubes,
  allSessions,
  createSession,
  db,
  ensureSession,
  loadSettings,
  newId,
  renameSession,
  deleteSession,
  pruneVideos,
  pruneWallpapers,
  saveCubes,
  saveLubes,
  saveSessions,
  saveSettings,
  sessionForEvent,
  solvesOf,
  type SessionRow,
  type SolveRow,
} from './data/db.js';
import { download, parseBackup, pickFile, sessionToCsv, toBackup } from './data/backup.js';
import { timerConfigOf, withDefaults, type Settings } from './data/settings.js';
import { eventDef, isLongScramble } from './events.js';
import { EVENT_SHORTCUTS, INPUT_KEYS, matchesShortcut, type Command } from './commands.js';

import { resolveScrambleType, scrambleTypesFor } from './scramble/index.js';
import { applyAppearance, themeById, withTheme } from './theme/themes.js';
import { normaliseCube } from './cube/appearance.js';
import { normaliseSounds, playSound, type SoundEvent } from './sound/sounds.js';

import { useScrambleQueue } from './hooks/useScrambleQueue.js';
import { useTimer } from './hooks/useTimer.js';

import { TopBar, type ScrambleTypePicker } from './components/TopBar.js';
import { pathFor, useViewRoute } from './hooks/useViewRoute.js';


import { CameraPanel } from './camera/CameraPanel.js';
import { usePhoneCamera } from './camera/usePhoneCamera.js';
import { PhonePairingQr } from './camera/PhonePairingQr.js';
import { recordingAction } from './camera/recording.js';
import { useCamera, useSolveRecorder } from './camera/useCamera.js';
import { useScrambleCheck } from './camera/useScrambleCheck.js';
import { reconstructNote, reconstructProgress, useVideoReconstruct } from './camera/useVideoReconstruct.js';
import { ScrambleBar } from './components/ScrambleBar.js';

import { TimerDisplay } from './components/TimerDisplay.js';
import { TypedEntry } from './components/TypedEntry.js';
import { StatsPanel } from './components/StatsPanel.js';
import { TimesList } from './components/TimesList.js';

import { SolveDialog } from './components/SolveDialog.js';
import { useSolveRoute } from './hooks/useSolveRoute.js';
import { SettingsDialog, type SettingsTab } from './components/MvpSettingsDialog.js';
import { PovCalibration } from './components/PovCalibration.js';
import { Modal } from './components/Modal.js';
import { CommandPalette } from './components/CommandPalette.js';
import { Wallpaper } from './components/Wallpaper.js';
import { normaliseWallpaper } from './wallpaper/model.js';
import { Toasts, useToasts } from './components/Toasts.js';
import { AskProvider, defaultSessionName, useAskDialog } from './components/AskDialog.js';
import { TimerScreen } from './layout/TimerScreen.js';
import { PanelOptionsDialog } from './components/PanelOptionsDialog.js';
import { PANEL_NAMES } from './layout/model.js';
import { isConfigurable, optionsFor, resetOptions, withOptions, withLegacyFallbacks, type ConfigurablePanel, type ListColumn, type PanelOptionsMap } from './layout/panel-options.js';
import { statsSpecs } from './layout/stats-specs.js';
import { useStacked } from './layout/useStacked.js';
import { activeCubeFor, cubeFieldsOf, useCubes } from './gear/store.js';
import type { CubeRow } from './gear/types.js';
import { CARD_FEATURE, panelName, type LayoutTree, type PanelId } from './layout/model.js';

export function App() {
  const store = useSettingsStore();
  return store ? <TimerApp {...store} /> : null;
}

type UpdateSettings = (patch: Partial<Settings>) => void;

/** Settings loaded from IndexedDB, saved on every change. */
function useSettingsStore(): { settings: Settings; update: UpdateSettings } | null {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => void loadSettings().then(setSettings), []);
  const update = useCallback<UpdateSettings>((patch) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      void saveSettings(next);
      return next;
    });
  }, []);
  return settings && { settings, update };
}

function TimerApp({ settings, update }: { settings: Settings; update: UpdateSettings }) {
  const sessions = useLiveQuery(() => db.sessions.orderBy('createdAt').toArray(), []);
  const session = sessions?.find((s) => s.id === settings.currentSessionId) ?? sessions?.[0];

  useEffect(() => {
    if (sessions?.length === 0) void ensureSession();
  }, [sessions]);

  useEffect(() => applyAppearance(settings.appearance), [settings.appearance]);
  // The cube's colours as --cube-U… for pictures drawn outside the 3D view (scramble check).
  useEffect(() => {
    const palette = normaliseCube(settings.cube).palette;
    for (const [face, colour] of Object.entries(palette)) document.documentElement.style.setProperty(`--cube-${face}`, colour);
  }, [settings.cube]);
  // Videos of solves deleted in an earlier visit.
  useEffect(() => void pruneVideos(), []);
  // Wallpaper pictures removed in an earlier visit (kept then, so the removal could be undone).
  useEffect(() => void pruneWallpapers(settings.wallpaper?.image?.id), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sessions || !session) return null;
  return <Workspace settings={settings} update={update} sessions={sessions} session={session} />;
}

interface WorkspaceProps {
  settings: Settings;
  update: UpdateSettings;
  sessions: SessionRow[];
  session: SessionRow;
}

function Workspace({ settings, update, sessions, session }: WorkspaceProps) {
  const event = session.event;
  const storedSolves = useLiveQuery(() => solvesOf(session.id), [session.id]);
  // Penalty edits show at once; the stored copy catches up when the database query re-runs.
  const [penaltyEdits, setPenaltyEdits] = useState<Readonly<Record<string, Penalty>>>({});
  // The same for a solve's cube (null = cleared).
  const [cubeEdits, setCubeEdits] = useState<Readonly<Record<string, CubeRow | null>>>({});
  const solves = useMemo(() => {
    const stored = storedSolves ?? [];
    if (Object.keys(penaltyEdits).length === 0 && Object.keys(cubeEdits).length === 0) return stored;
    return stored.map((s) => {
      let out = s;
      if (penaltyEdits[s.id] !== undefined) out = { ...out, penalty: penaltyEdits[s.id]! };
      const cube = cubeEdits[s.id];
      if (cube !== undefined) {
        const { cubeId: _a, cubeSetup: _b, ...rest } = out;
        out = { ...rest, ...cubeFieldsOf(cube ?? undefined) };
      }
      return out;
    });
  }, [storedSolves, penaltyEdits, cubeEdits]);
  useEffect(() => {
    if (!storedSolves) return;
    setCubeEdits((edits) => {
      const settled = Object.keys(edits).filter(
        (id) => storedSolves.find((s) => s.id === id)?.cubeId === (edits[id]?.id ?? undefined),
      );
      if (settled.length === 0) return edits;
      const next = { ...edits };
      for (const id of settled) delete next[id];
      return next;
    });
  }, [storedSolves]);
  useEffect(() => {
    if (!storedSolves) return;
    setPenaltyEdits((edits) => {
      const settled = Object.keys(edits).filter((id) => storedSolves.find((s) => s.id === id)?.penalty === edits[id]);
      if (settled.length === 0) return edits;
      const next = { ...edits };
      for (const id of settled) delete next[id];
      return next;
    });
  }, [storedSolves]);
  const scrambleType = resolveScrambleType(event, settings.scrambleType?.[event]);
  const queue = useScrambleQueue(event, scrambleType);
  const redoType = useRef<{ scramble: string; type: string | undefined } | null>(null);
  const setScrambleType = useCallback(
    (id: string) => update({ scrambleType: { ...settings.scrambleType, [event]: id } }),
    [update, settings.scrambleType, event],
  );
  // Only where there is a choice: a picker with one entry is noise.
  const scrambleTypePicker = useMemo((): ScrambleTypePicker | undefined => {
    const types = scrambleTypesFor(event);
    const current = types.find((t) => t.id === scrambleType) ?? types[0];
    if (!current || types.length < 2) return undefined;
    return {
      value: current.id,
      options: types.map((t) => ({ value: t.id, label: t.label, group: t.group, hint: t.description })),
      onChange: setScrambleType,
      title: `Scramble type: ${current.label}. ${current.description}`,
    };
  }, [event, scrambleType, setScrambleType]);
  const { toasts, show, dismiss, undo, undoLabel } = useToasts();
  const { ask, node: askNode } = useAskDialog();

  const pickTheme = useCallback((id: string) => {
    const theme = themeById(id);
    update({ appearance: withTheme(settings.appearance, theme) });
  }, [settings.appearance, update]);
  const sounds = useMemo(() => normaliseSounds(settings.sounds), [settings.sounds]);
  const sound = useCallback((e: SoundEvent) => playSound(sounds, e), [sounds]);

  const [openId, setOpenId] = useSolveRoute();
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [povScramble, setPovScramble] = useState<string | null>(null);
  const calibratingPov = povScramble !== null;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const cubes = useCubes();
  const eventCubes = useMemo(() => cubes.filter((c) => c.event === event && !c.archived), [cubes, event]);
  const activeCube = activeCubeFor(settings, event, cubes);

  useViewRoute();

  const stacked = useStacked();
  const [editingLayout, setEditingLayout] = useState(false);
  // The layout only applies to the timer view on a screen wide enough not to stack.
  const layoutEditing = editingLayout && !stacked;
  useEffect(() => {
    if (stacked) setEditingLayout(false);
  }, [stacked]);
  // Editing blocks the timer and the shortcuts exactly as a dialog does.
  const [configuring, setConfiguring] = useState<ConfigurablePanel | null>(null);
  const modalOpen = configuring !== null || openId !== null || settingsTab !== null || calibratingPov || paletteOpen || layoutEditing;

  const wallpaper = useMemo(() => normaliseWallpaper(settings.wallpaper), [settings.wallpaper]);
  const features = settings.features;
  const decimals = settings.decimals;
  const config = useMemo(() => timerConfigOf(settings, event), [settings, event]);


  // ---- solves ---------------------------------------------------------------

  const addSolve = useCallback(
    (row: Omit<SolveRow, 'id' | 'sessionId' | 'finishedAt'>, timed = false) => {
      const redo = redoType.current;
      const type = redo && redo.scramble === row.scramble ? redo.type : scrambleType;
      redoType.current = null;
      const solve: SolveRow = {
        ...cubeFieldsOf(activeCube),
        ...row,
        ...(type && type !== 'wca' && { scrambleType: type }),
        id: newId(),
        sessionId: session.id,
        finishedAt: Date.now(),
      };
      void db.solves.add(solve);
      if (timed) sound('timer-stop');
      queue.next();
      return solve.id;
    },
    [session.id, queue, activeCube, scrambleType, sound],
  );

  // ---- camera ---------------------------------------------------------------

  const [cameraActive, setCameraActive] = useState(true);
  const cameraBlocked = settings.inputMode !== 'timer'
    ? 'The camera films solves timed with the spacebar or touch. Switch input back to the timer to use it.'
    : null;
  const phone = usePhoneCamera(features.camera && cameraActive && cameraBlocked === null);
  const phoneState = phone.pairing.state;
  const phoneSelected = phoneState !== 'idle';
  const phonePairing = phoneState === 'starting' || phoneState === 'waiting' || phoneState === 'connecting';
  const localCamera = useCamera(features.camera && cameraActive && cameraBlocked === null && !phoneSelected, settings.cameraId);
  const camera = phoneSelected ? { ...localCamera, devices: [], stream: phone.pairing.state === 'ready' ? phone.pairing.stream : null } : localCamera;
  // Remote tracks have no stable hardware ID. Bind their calibration to this pairing only.
  const [phoneCalibration, setPhoneCalibration] = useState<Settings['povCalibration']>();
  const calibrationSource = camera.stream && (phoneSelected ? camera.stream.id : camera.stream.getVideoTracks()[0]?.getSettings().deviceId);
  const savedCalibration = phoneSelected ? phoneCalibration : settings.povCalibration;
  const povTransform = calibrationSource && savedCalibration?.deviceId === calibrationSource ? savedCalibration.transform : null;
  const recorder = useSolveRecorder(camera.stream);
  const videoRecon = useVideoReconstruct();
  const reconstructApplies = event === '333' && settings.inputMode === 'timer';
  const cameraOptions = useMemo(() => optionsFor('camera', withLegacyFallbacks(settings.panelOptions, settings)), [settings]);
  const reconstructOn = reconstructApplies && cameraOptions.reconstruct;

  const onFinish = useCallback(
    (finished: FinishedSolve) => {
      const scramble = queue.scramble ?? '';
      const id = addSolve({
        ...finished.result,
        penaltyManual: false,
        scramble,
        povTransform,
        ...(finished.inspectionMs !== null && { inspectionMs: Math.round(finished.inspectionMs) }),
      }, true);
      void recorder.finish(id, finished).then((saved) => {
        if (!reconstructOn) return;
        if (!saved) videoRecon.report(id, 'the solve was not filmed (no recording was running)');
        else if (!scramble) videoRecon.report(id, 'the solve has no scramble');
        else if (finished.result.penalty === 'DNF') videoRecon.report(id, 'DNF solves are skipped');
        else videoRecon.enqueue(id, scramble);
      });
    },
    [addSolve, queue.scramble, recorder, reconstructOn, videoRecon, povTransform],
  );

  const setPenalty = useCallback(
    (solve: SolveRow, penalty: Penalty) => {
      if (solve.penalty === penalty) return;
      const write = (p: Penalty, manual: boolean | undefined, videoPenalty: SolveRow['videoPenalty']) => {
        setPenaltyEdits((e) => ({ ...e, [solve.id]: p }));
        void db.solves.update(solve.id, { penalty: p, penaltyManual: manual, videoPenalty });
      };
      write(penalty, true, undefined);
      show({ message: `Solve marked ${penalty}`, action: { label: 'Undo', run: () => write(solve.penalty, solve.penaltyManual, solve.videoPenalty) } });
    },
    [show],
  );

  const setSolveCube = useCallback(
    (solve: SolveRow, cube: CubeRow | undefined) => {
      if (solve.cubeId === cube?.id) return;
      setCubeEdits((e) => ({ ...e, [solve.id]: cube ?? null }));
      void db.solves.update(solve.id, { cubeId: cube?.id, cubeSetup: cube && cubeFieldsOf(cube).cubeSetup });
    },
    [],
  );

  const deleteSolve = useCallback(
    (solve: SolveRow) => {
      void db.solves.delete(solve.id);
      show({ message: 'Solve deleted', action: { label: 'Undo', run: () => void db.solves.put(solve) } });
    },
    [show],
  );

  const redoSolve = useCallback(
    (solve: SolveRow) => {
      deleteSolve(solve);
      if (solve.scramble) queue.setCustom([solve.scramble]);
      // The redone solve keeps its type (switching the menu would drop the queued scramble).
      redoType.current = solve.scramble ? { scramble: solve.scramble, type: solve.scrambleType } : null;
    },
    [deleteSolve, queue],
  );

  const copyScramble = useCallback(
    (solve: SolveRow) => {
      void navigator.clipboard.writeText(solve.scramble).then(() => show({ message: 'Scramble copied' }));
    },
    [show],
  );

  const onCallout = useCallback(
    (ms: number) => {
      if (ms === 8000 || ms === 12000) sound(ms === 8000 ? 'inspection-8s' : 'inspection-12s');
    },
    [sound],
  );


  const timer = useTimer({
    config,
    onFinish,
    onCallout,
    disabled: modalOpen || phonePairing || settings.inputMode !== 'timer',
  });
  // Start filming at inspection (or the hold), throw away cancelled attempts.
  const lastPhase = useRef(timer.state.phase);
  useEffect(() => {
    const prev = lastPhase.current;
    const next = timer.state.phase;
    lastPhase.current = next;
    if (prev === next) return;
    if (next === 'running') sound('timer-start');
    const action = recordingAction(prev, next, recorder.isRecording());
    if (action === 'start') recorder.start();
    else if (action === 'discard') recorder.discard();
  }, [timer.state.phase, recorder, sound]);

  const focused = timer.state.phase !== 'idle';
  // Scramble check: 3x3 only, before the solve (idle or inspecting), with the camera on.
  const checkApplies = event === '333' && settings.inputMode === 'timer';
  const checkPhase = timer.state.phase === 'idle' || timer.state.phase === 'inspecting';
  const scrambleCheck = useScrambleCheck(camera.stream, queue.scramble ?? null, checkApplies && cameraOptions.checkScramble && checkPhase && !calibratingPov,
    cameraOptions.followCube && !calibratingPov);
  // The scramble check's verdict, once per scramble: a chime when right, a buzz when wrong.
  const checkVerdict = scrambleCheck.result?.status;
  const lastVerdict = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (checkVerdict === lastVerdict.current) return;
    lastVerdict.current = checkVerdict;
    if (checkVerdict === 'ok') sound('scramble-ok');
    else if (checkVerdict === 'wrong') sound('scramble-wrong');
  }, [checkVerdict, sound]);

  // Step averages over the session's solves that have moves, for the solve view.
  const sessionSteps = useMemo(
    () =>
      stepAverages(
        solves.flatMap((s) =>
          s.reconstruction ? [analyse(toSolveRecord({ ...s, reconstruction: s.reconstruction }))] : [],
        ),
      ),
    [solves],
  );

  // ---- stats ----------------------------------------------------------------

  const statsOptions = useMemo(() => optionsFor('stats', settings.panelOptions), [settings.panelOptions]);
  const timesOptions = useMemo(() => optionsFor('times', settings.panelOptions), [settings.panelOptions]);
  // The 3D preview tilts with the real cube while the scramble check sees it (camera to eyes from Cuber POV
  // calibration when it was made with this camera; otherwise relative to the first pose seen).
  const calibration = checkApplies && calibrationSource && timer.state.phase === 'idle' && !recorder.recording && queue.scramble ? {
    ready: povTransform !== null,
    open: () => setPovScramble(queue.scramble ?? null),
  } : undefined;

  const timerOptions = useMemo(() => optionsFor('timer', withLegacyFallbacks(settings.panelOptions, settings)), [settings]);
  const summary = useMemo(() => summarize(solves, statsSpecs(statsOptions)), [solves, statsOptions]);

  // Edits compose: each starts from the newest options, not the copy this render closed over.
  const panelOptionsRef = useRef(settings.panelOptions);
  panelOptionsRef.current = settings.panelOptions;
  const updatePanelOptions = useCallback(
    (fn: (cur: Settings['panelOptions']) => Settings['panelOptions']) => {
      const next = fn(panelOptionsRef.current);
      panelOptionsRef.current = next;
      update({ panelOptions: next });
    },
    [update],
  );
  const configure = useCallback((id: PanelId) => isConfigurable(id) && setConfiguring(id), []);
  // The times list's columns (any of mo3..ao1000), each computed once per change of the solves.
  const listRolling = useMemo(() => {
    const cache = new Map<string, number[]>();
    return (column: Exclude<ListColumn, 'none'>): number[] => {
      let values = cache.get(column);
      if (!values) {
        const n = Number(column.slice(2));
        values = rollingAverages(solves, n, column.startsWith('mo') ? 0 : trimFor(n));
        cache.set(column, values);
      }
      return values;
    };
  }, [solves]);
  const listSummary = useMemo(
    () => ({
      solved: summary.solved,
      count: summary.count,
      mean: summary.mean,
      sum: solves.reduce((t, s) => (s.penalty === 'DNF' ? t : t + effectiveMs(s)), 0),
    }),
    [summary, solves],
  );
  // csTimer's labels under the clock: the times list's two averages at the latest solve, and the change from the previous solve.
  const timerAverages = useMemo(
    () =>
      [timesOptions.column1, timesOptions.column2]
        .filter((c): c is Exclude<ListColumn, 'none'> => c !== 'none')
        .map((c) => ({ label: c, value: listRolling(c).at(-1) ?? NaN })),
    [timesOptions.column1, timesOptions.column2, listRolling],
  );
  const timerDiff = useMemo(() => {
    const [prev, cur] = solves.slice(-2);
    if (!prev || !cur || prev.penalty === 'DNF' || cur.penalty === 'DNF') return null;
    return effectiveMs(cur) - effectiveMs(prev);
  }, [solves]);

  const last = solves.at(-1) ?? null;
  const outlook = useMemo(() => {
    // One switch: the statistics panel's own option (it used to need a plugin as well).
    if (!statsOptions.showOutlook) return null;
    const possible = possibleAverages(solves, 5);
    return possible && { bpa: possible.best, wpa: possible.worst, toBeat: timeToBeat(solves, 5) };
  }, [solves, statsOptions.showOutlook]);

  // ---- sessions and events -------------------------------------------------

  const selectSession = useCallback((id: string) => update({ currentSessionId: id }), [update]);

  const switchEvent = useCallback(
    async (next: EventId) => {
      const s = await sessionForEvent(next, eventDef(next).name);
      selectSession(s.id);
      // The picker in the top bar already shows the new event.
      show({ message: `Switched to ${eventDef(next).name} · ${s.name}` });
    },
    [selectSession, show],
  );

  const newSession = useCallback(async () => {
    const names = sessions.filter((s) => s.event === event).map((s) => s.name);
    const name = await ask.text({
      title: `New ${eventDef(event).name} session`,
      label: 'Session name',
      hint: `Solves in this session are timed as ${eventDef(event).name}.`,
      initial: defaultSessionName(eventDef(event).short, names),
      confirmLabel: 'Create',
    });
    if (name) selectSession((await createSession(name, event)).id);
  }, [sessions, event, selectSession, ask]);

  const rename = useCallback(async () => {
    const name = await ask.text({ title: 'Rename session', label: 'Session name', initial: session.name, confirmLabel: 'Rename' });
    if (name) void renameSession(session.id, name);
  }, [session, ask]);

  // Deleted at once, with Undo (Plasma prefers undo to "are you sure?"): the rows are kept in memory.
  const removeSession = useCallback(async () => {
    const gone = session;
    const goneSolves = await db.solves.where('sessionId').equals(gone.id).toArray();
    const other = sessions.find((s) => s.id !== gone.id);
    await deleteSession(gone.id);
    if (other) selectSession(other.id);
    else await ensureSession();
    show({
      message: `Session "${gone.name}" deleted`,
      action: {
        label: 'Undo',
        run: () =>
          void db
            .transaction('rw', db.sessions, db.solves, async () => {
              await db.sessions.put(gone);
              await db.solves.bulkPut(goneSolves);
            })
            .then(() => selectSession(gone.id)),
      },
    });
  }, [session, sessions, selectSession, show]);

  // ---- data -----------------------------------------------------------------

  const dataActions = useMemo(
    () => ({
      exportBackup: async () => {
        const backup = toBackup(await allSessions(), settings, Date.now(), await allCubes(), await allLubes());
        download(
          `cube-timer-backup-${new Date().toISOString().slice(0, 10)}.json`,
          JSON.stringify(backup),
          'application/json',
        );
      },
      importBackup: async () => {
        const file = await pickFile('.json,application/json');
        if (!file) return;
        try {
          const backup = parseBackup(await file.text());
          const n = backup.sessions.length;
          const what = n === 1 ? `the session "${backup.sessions[0]!.name}"` : `${n} sessions`;
          const andSettings = backup.settings ? ' and your settings' : '';
          const yes = await ask.confirm({
            title: 'Restore backup',
            message: `Restore ${what}${andSettings}? Solves with the same id are overwritten.`,
            confirmLabel: 'Restore',
          });
          if (!yes) return;
          await saveSessions(backup.sessions);
          if (backup.lubes) await saveLubes(backup.lubes);
          if (backup.cubes) await saveCubes(backup.cubes);
          if (backup.settings) update(withDefaults(backup.settings));
          if (n === 1) selectSession(backup.sessions[0]!.id);
          show({ message: `Restored ${what}` });
        } catch (e) {
          show({ message: `Restore failed: ${(e as Error).message}` });
        }
      },
      importCsTimer: async () => {
        const file = await pickFile('.txt,.json,text/plain,application/json');
        if (!file) return;
        try {
          const { sessions: imported, skipped } = importCsTimer(await file.text(), newId);
          await saveSessions(imported);
          const count = imported.reduce((n, s) => n + s.solves.length, 0);
          show({ message: `Imported ${count} solves${skipped.length ? `, skipped ${skipped.length}` : ''}` });
          if (imported[0]) selectSession(imported[0].id);
        } catch (e) {
          show({ message: `Import failed: ${(e as Error).message}` });
        }
      },
      exportCsv: () => {
        const csv = sessionToCsv({ ...session, solves });
        download(`${session.name.replace(/[^\w-]+/g, '_')}.csv`, csv, 'text/csv');
      },
    }),
    [settings, session, solves, update, show, selectSession],
  );

  // ---- panels on the timer screen -------------------------------------------

  const hiddenPanels = settings.hiddenPanels ?? [];
  // The cards are the optional features; scramble, statistics and times are listed in the settings.
  const setPanelShown = useCallback(
    (id: PanelId, shown: boolean) => {
      const feature = CARD_FEATURE[id];
      if (feature) update({ features: { ...settings.features, [feature]: shown } });
      else if (id !== 'timer') {
        const rest = hiddenPanels.filter((h) => h !== id);
        update({ hiddenPanels: shown ? rest : [...rest, id] });
      }
    },
    [update, settings.features, hiddenPanels],
  );
  // Back to the default arrangement with the default panels shown. The camera is left as it is
  // (turning it on asks for permission, so only the user does that), and so is the clock, an extra.
  const layoutSnapshot = useCallback(
    () => ({ layout: settings.layout ?? null, hiddenPanels, features: settings.features }),
    [settings.layout, settings.features, hiddenPanels],
  );
  const resetLayout = useCallback(() => {
    const before = layoutSnapshot();
    const features = { ...settings.features };
    for (const [id, feature] of Object.entries(CARD_FEATURE)) if (feature && id !== 'camera' && id !== 'clock') features[feature] = true;
    update({ layout: null, hiddenPanels: [], features });
    show({ message: 'Layout back to defaults', action: { label: 'Undo', run: () => update(before) } });
  }, [update, settings.features, layoutSnapshot, show]);
  // Removing a panel (or a spacer, which only lives in the tree) can be undone, as in Plasma.
  const removePanelUndoable = useCallback(
    (id: PanelId, layout?: LayoutTree) => {
      const before = layoutSnapshot();
      if (layout) update({ layout });
      else setPanelShown(id, false);
      show({ message: `${panelName(id)} removed`, action: { label: 'Undo', run: () => update(before) } });
    },
    [layoutSnapshot, setPanelShown, update, show],
  );

  // ---- commands and shortcuts ----------------------------------------------

  const commands = useMemo<Command[]>(() => {
    const onScreen: Record<ConfigurablePanel, boolean> = {
      timer: true,
      stats: !hiddenPanels.includes('stats'),
      times: !hiddenPanels.includes('times'),
      trend: false,
      histogram: false,
      preview: false,
      clock: false,
      camera: !!features.camera,
    };
    const configureCommands: Command[] = (Object.keys(onScreen) as ConfigurablePanel[])
      .filter((id) => onScreen[id])
      .map((id) => ({ id: `configure-${id}`, section: 'View', title: `Configure ${PANEL_NAMES[id]}`, run: () => setConfiguring(id) }));
    // csTimer's Alt+Up / Alt+Down: the previous or next session of this event.
    const ownSessions = sessions.filter((s) => s.event === event);
    const at = ownSessions.findIndex((s) => s.id === session.id);
    const sessionStepCommands: Command[] = [
      { id: 'prev-session', section: 'Session', title: 'Previous session', shortcut: 'Alt+ArrowUp', enabled: at > 0, run: () => selectSession(ownSessions[at - 1]!.id) },
      { id: 'next-session', section: 'Session', title: 'Next session', shortcut: 'Alt+ArrowDown', enabled: at >= 0 && at < ownSessions.length - 1, run: () => selectSession(ownSessions[at + 1]!.id) },
    ];
    return [
      {
        id: 'ok',
        section: 'Solve',
        title: 'Last solve: no penalty',
        shortcut: 'Ctrl+1',
        enabled: !!last,
        run: () => last && setPenalty(last, 'OK'),
      },
      {
        id: 'plus2',
        section: 'Solve',
        title: 'Last solve: +2',
        shortcut: 'Ctrl+2',
        enabled: !!last,
        run: () => last && setPenalty(last, '+2'),
      },
      {
        id: 'dnf',
        section: 'Solve',
        title: 'Last solve: DNF',
        shortcut: 'Ctrl+3',
        enabled: !!last,
        run: () => last && setPenalty(last, 'DNF'),
      },
      {
        id: 'delete-last',
        section: 'Solve',
        title: 'Delete last solve',
        shortcut: 'Alt+Z',
        enabled: !!last,
        run: () => last && deleteSolve(last),
      },
      // Ctrl+Z is Undo, as in every KDE app (csTimer used it to delete the last solve; Alt+Z still does).
      { id: 'undo', section: 'View', title: undoLabel ? `Undo: ${undoLabel}` : 'Undo', shortcut: 'Ctrl+Z', enabled: !!undoLabel, run: () => void undo() },
      {
        id: 'open-last',
        section: 'Solve',
        title: 'Open last solve',
        shortcut: 'Alt+O',
        enabled: !!last,
        run: () => setOpenId(solves[solves.length - 1]?.id ?? null),
      },
      { id: 'next-scramble', section: 'Scramble', title: 'Next scramble', shortcut: 'Alt+ArrowRight', run: queue.next },
      {
        id: 'prev-scramble',
        section: 'Scramble',
        title: 'Previous scramble',
        shortcut: 'Alt+ArrowLeft',
        enabled: queue.canGoBack,
        run: queue.previous,
      },
      {
        id: 'copy-scramble',
        section: 'Scramble',
        title: 'Copy scramble',
        shortcut: 'Alt+Shift+C',
        run: () => queue.scramble && void navigator.clipboard.writeText(queue.scramble),
      },
      ...scrambleTypesFor(event).map((t): Command => ({
        id: `scramble-type-${t.id}`,
        section: 'Scramble',
        title: `Scramble type: ${t.label}`,
        enabled: t.id !== scrambleType,
        run: () => setScrambleType(t.id),
      })),
      { id: 'new-session', section: 'Session', title: 'New session', shortcut: 'Alt+N', run: () => void newSession() },
      ...sessionStepCommands,
      { id: 'rename-session', section: 'Session', title: 'Rename session', run: () => void rename() },
      { id: 'delete-session', section: 'Session', title: 'Delete session', run: () => void removeSession() },
      ...sessions
        .filter((s) => s.event === event && s.id !== session.id)
        .map((s): Command => ({
          id: `session-${s.id}`,
          section: 'Session',
          title: `Switch to ${s.name}`,
          run: () => selectSession(s.id),
        })),
      // Use a distinct event shortcut chord to avoid interfering with session actions.
      ...EVENT_SHORTCUTS.filter(([, id]) => id !== event).map(([key, id]): Command => ({
        id: `event-${id}`,
        section: 'Session',
        title: `Switch to ${eventDef(id).name}`,
        shortcut: `Alt+Shift+${key}`,
        run: () => void switchEvent(id),
      })),
      // MVP input shortcuts: timer and manual typing only.
      ...INPUT_KEYS.filter(([, mode]) => (mode === 'timer' || mode === 'typing') && mode !== settings.inputMode).map(([key, mode, name]): Command => ({
        id: `input-${mode}`,
        section: 'View',
        title: `Input: ${name}`,
        shortcut: `Ctrl+Alt+${key}`,
        run: () => update({ inputMode: mode }),
      })),
      {
        id: 'typing-cstimer',
        section: 'View',
        title: settings.inputMode === 'typing' ? 'Use the timer' : 'Type times in',
        shortcut: 'Alt+I',
        hidden: true,
        run: () => update({ inputMode: settings.inputMode === 'typing' ? 'timer' : 'typing' }),
      },
      {
        id: 'typing',
        section: 'View',
        title: settings.inputMode === 'typing' ? 'Use the timer' : 'Type times in',
        shortcut: 'Alt+T',
        run: () => update({ inputMode: settings.inputMode === 'typing' ? 'timer' : 'typing' }),
      },


      {
        id: 'inspection',
        section: 'View',
        title: settings.inspection ? 'Turn inspection off' : 'Turn inspection on',
        shortcut: 'Alt+Shift+I',
        run: () => update({ inspection: !settings.inspection }),
      },
      {
        id: 'edit-layout',
        section: 'View',
        title: layoutEditing ? 'Finish editing the layout' : 'Edit layout',
        enabled: !stacked,
        run: () => setEditingLayout(!layoutEditing),
      },

      ...configureCommands,
      { id: 'settings', section: 'View', title: 'Settings', shortcut: 'Mod+,', run: () => setSettingsTab('timer') },
      { id: 'appearance', section: 'View', title: 'Appearance', run: () => setSettingsTab('appearance') },

      { id: 'backup', section: 'Data', title: 'Export full backup', run: () => void dataActions.exportBackup() },
      { id: 'restore', section: 'Data', title: 'Restore backup', run: () => void dataActions.importBackup() },
      { id: 'csv', section: 'Data', title: 'Export session as CSV', run: dataActions.exportCsv },
      { id: 'cstimer', section: 'Data', title: 'Import from csTimer', run: () => void dataActions.importCsTimer() },
    ];
  }, [
    stacked,
    layoutEditing,
    last,
    solves.length,
    queue,
    sessions,
    session,
    event,
    settings,
    update,
    setPenalty,

    deleteSolve,
    newSession,
    rename,
    removeSession,
    selectSession,
    switchEvent,
    dataActions,
    undo,
    undoLabel,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, 'Mod+K')) {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      // A key another component handled is not a shortcut.
      if (e.defaultPrevented || modalOpen || timer.state.phase !== 'idle' || focused) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return;
      const command = commands.find((c) => c.shortcut && c.enabled !== false && matchesShortcut(e, c.shortcut));
      // Shortcuts act on the active timer session.
      if (command) {
        e.preventDefault();
        command.run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commands, modalOpen, timer.state.phase, focused]);

  // ---- render ---------------------------------------------------------------

  const openSolve = openId === null ? -1 : solves.findIndex((s) => s.id === openId);
  const opened = openSolve < 0 ? null : (solves[openSolve] ?? null);
  const setOpenSolve = (index: number) => setOpenId(solves[index]?.id ?? null);
  // The open solve was deleted (or the session changed): close the dialog.
  useEffect(() => {
    // (wait for the session's solves to load: after a reload the address names a solve before they arrive)
    if (openId !== null && openSolve < 0 && storedSolves !== undefined) setOpenId(null);
  }, [openId, openSolve, storedSolves, setOpenId]);

  return (
    <div className={focused ? 'app focused' : 'app'}>
      <Wallpaper wallpaper={wallpaper} paused={focused} reducedMotion={settings.appearance.reducedMotion} />
      <TopBar
        event={event}
        sessions={sessions}
        current={session}
        onEvent={(e) => void switchEvent(e)}
        onSession={selectSession}
        onNewSession={() => void newSession()}
        onRenameSession={() => void rename()}
        onDeleteSession={() => void removeSession()}

        scrambleType={scrambleTypePicker}
        onPalette={() => setPaletteOpen(true)}
        onSettings={() => setSettingsTab('timer')}
        onAppearance={() => setSettingsTab('appearance')}
        homeHref={pathFor('timer')}
        layoutEditing={!stacked ? layoutEditing : undefined}
        onEditLayout={() => setEditingLayout(!layoutEditing)}
      />

      <TimerScreen
          layout={settings.layout}
          onLayout={(layout) => update({ layout })}
          editing={layoutEditing}
          onDone={() => setEditingLayout(false)}
          onRemove={removePanelUndoable}
          onRestore={(id) => setPanelShown(id, true)}
          onReset={resetLayout}
          onConfigure={configure}
          onEdit={() => setEditingLayout(true)}
          panelMenus={{
            scramble: [
              {
                label: 'Copy scramble',
                disabled: !queue.scramble,
                onSelect: () =>
                  void navigator.clipboard
                    .writeText(queue.scramble ?? '')
                    .then(() => show({ message: 'Scramble copied' }), () => show({ message: 'Could not copy the scramble' })),
              },
              { label: 'Previous scramble', disabled: !queue.canGoBack, onSelect: queue.previous },
              { label: 'Next scramble', onSelect: queue.next },
            ],
          }}
          nodes={{
            scramble: !hiddenPanels.includes('scramble') && (
              <ScrambleBar
                puzzle={eventDef(event).puzzle}
                scramble={queue.scramble}
                canGoBack={queue.canGoBack}
                onPrevious={queue.previous}
                onNext={queue.next}
                onCustom={queue.setCustom}
                event={event}
                scrambleType={scrambleType}
                onScrambleType={setScrambleType}
                long={isLongScramble(event)}
              />
            ),
            timer: (
              <main className="surface" {...(settings.inputMode === 'timer' ? timer.surface : {})}>
                {settings.inputMode === 'typing' ? (
                  <TypedEntry
                    onSubmit={(timeMs, penalty) =>
                      addSolve({
                        timeMs,
                        penalty,
                        scramble: queue.scramble ?? '',
                      })
                    }
                  />
                ) : (
                  <TimerDisplay
                    state={timer.state}
                    now={timer.now}
                    config={config}
                    last={last}
                    decimals={decimals}
                    options={timerOptions}
                    averages={timerAverages}
                    diffMs={timerDiff}
                  />
                )}

              </main>
            ),
            camera: features.camera && (
              <CameraPanel
                camera={camera}
                active={cameraActive}
                phone={phone}
                canSwitchSource={timer.state.phase === 'idle' && !calibratingPov}
                recording={recorder.recording}
                deviceId={settings.cameraId}
                blockedReason={cameraBlocked}
                onActive={setCameraActive}
                onDevice={(cameraId) => update({ cameraId })}
                calibration={calibration}
                check={checkApplies && cameraOptions.checkScramble ? scrambleCheck : null}
                reconstruct={reconstructOn ? videoRecon.status : null}
                followCube={cameraOptions.followCube}
                box={scrambleCheck.status === 'running' ? scrambleCheck.box : undefined}
              />
            ),

            stats: !hiddenPanels.includes('stats') && (
              <StatsPanel
                options={statsOptions}
                summary={summary}
                latest={last ? effectiveMs(last) : NaN}
                outlook={outlook}
                decimals={decimals}
                onOpenSolve={setOpenSolve}
              />
            ),
            times: !hiddenPanels.includes('times') && (
              <TimesList
                loading={!storedSolves}
                options={timesOptions}
                event={event}
                solves={solves}
                rolling={listRolling}
                summary={listSummary}
                decimals={decimals}
                onOpen={setOpenSolve}
                onPenalty={setPenalty}
                cubes={eventCubes}
                onCube={setSolveCube}
                onCopyScramble={copyScramble}
                panelEntries={[
                  { label: 'Configure Times…', onSelect: () => configure('times') },
                  ...(stacked ? [] : [{ label: 'Edit layout', onSelect: () => setEditingLayout(true) }]),
                ]}
                onRedo={redoSolve}
                onDelete={deleteSolve}
                reconstructProgress={(id) => reconstructProgress(videoRecon, id)}
              />
            ),
          }}
      />

      <SolveDialog
        solve={opened}
        number={openSolve + 1}
        event={event}
        previewMode={settings.preview}
        wideMoves={settings.wideMoves}
        cube={settings.cube}
        decimals={decimals}
        onClose={() => setOpenId(null)}
        onPenalty={(p) => opened && setPenalty(opened, p)}
        cubes={cubes}
        onCube={(cube) => opened && setSolveCube(opened, cube)}
        onComment={(comment) => opened && void db.solves.update(opened.id, { comment: comment || undefined })}
        onDelete={() => {
          if (opened) deleteSolve(opened);
          setOpenId(null);
        }}
        onReconstruct={opened && event === '333' && opened.scramble ? () => videoRecon.enqueue(opened.id, opened.scramble) : null}
        reconstructNote={opened && videoRecon.status.stage !== 'idle' && videoRecon.status.solveId === opened.id ? reconstructNote(videoRecon.status) : null}
        reconstructBusy={videoRecon.status.stage === 'reading' || videoRecon.status.stage === 'decoding'}
        onPrevious={openSolve > 0 ? () => setOpenSolve(openSolve - 1) : null}
        onNext={openSolve >= 0 && openSolve < solves.length - 1 ? () => setOpenSolve(openSolve + 1) : null}
        stepAverages={sessionSteps}
      />
      <AskProvider value={ask}>
      <SettingsDialog
        open={settingsTab !== null}
        tab={settingsTab ?? 'timer'}
        onTab={setSettingsTab}
        onClose={() => setSettingsTab(null)}
        settings={settings}

        onChange={update}
        onPickTheme={pickTheme}
        data={dataActions}
      />
      </AskProvider>
      <Modal open={phone.pairing.state === 'waiting'} title="Pair phone camera" className="phone-pairing-dialog" onClose={() => {
        // The dialog also closes automatically when the phone joins.
        if (phone.pairing.state === 'waiting') phone.stop();
      }}>
        {phone.pairing.state === 'waiting' && <PhonePairingQr url={phone.pairing.url} />}
      </Modal>
      <Modal open={calibratingPov} title="Calibrate cube view" className="pov-calibration-dialog" onClose={() => setPovScramble(null)}>
        {povScramble !== null && <PovCalibration liveStream={camera.stream} cameraId={calibrationSource || undefined} scramble={povScramble} settings={settings} onCancel={() => setPovScramble(null)}
          onSave={(povCalibration) => {
            if (phoneSelected) setPhoneCalibration(povCalibration);
            else update({ povCalibration });
            updatePanelOptions((cur) => withOptions(cur, 'camera', { ...cameraOptions, checkScramble: true }));
            update({ preview: '3D' });
            setPovScramble(null);
          }} />}
      </Modal>
      {askNode}
      <PanelOptionsDialog
        panel={configuring}
        options={configuring ? optionsFor(configuring, withLegacyFallbacks(settings.panelOptions, settings)) : {}}
        onChange={(fn) =>
          configuring &&
          updatePanelOptions((cur) => {
            const next = withOptions(cur, configuring, fn(optionsFor(configuring, withLegacyFallbacks(cur, settings)) as unknown as Record<string, unknown>) as unknown as PanelOptionsMap[typeof configuring]);
            // Keep the older global preview setting (used by the solve dialog) in step.
            if (configuring === 'preview') update({ preview: optionsFor('preview', next).mode });
            return next;
          })
        }
        onReset={() => configuring && updatePanelOptions((cur) => configuring === 'camera'
          ? withOptions(cur, 'camera', optionsFor('camera', undefined)) : resetOptions(cur, configuring))}
        onClose={() => setConfiguring(null)}
      />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
