import './styles.css';
import { Capacitor } from '@capacitor/core';
import { CoachController } from './app/coachController';
import { bindAppShortcuts } from './app/shortcuts';
import {
  type AppMode,
  BASICS_STORAGE_KEY,
  GENRE_STORAGE_KEY,
  LESSON_STORAGE_KEY,
  type ProgressStore,
  downloadMidi,
  downloadTextFile,
  downloadWav,
  loadInitialChordView,
  loadInitialLibrary,
  loadInitialMode,
  loadProgress,
  loadTrackVolumes,
  saveChordView,
  saveLibrary,
  saveMode,
  saveProgress,
  saveTrackVolumes,
} from './app/storage';
import { MotifAudioEngine, type SampleLoadStatus } from './audio/instruments';
import { renderSongToWav } from './audio/offlineRender';
import { MotifTransport, type TrackMuteState } from './audio/transport';
import { analyzeSong } from './core/analyzer';
import {
  BASIC_LESSONS,
  type CompareDemo,
  type EarCheckView,
  compileCompareDemo,
  applyEarCheck,
  buildReviewLesson,
  createBasicLessonProject,
  evaluateBasicLesson,
  getBasicLessonById,
  melodySignature,
  pickReviewKeyRoot,
  usesEarCheck,
} from './core/basics';
import {
  type CompiledSong,
  bakeProjectMelody,
  compileSong,
  previewModifierDiff,
  resizeProjectBars,
  unpackBlocksToChain,
} from './core/compiler';
import { ProjectHistory } from './core/history';
import {
  GENRE_COURSES,
  LESSONS,
  type LessonDefinition,
  createLessonProject,
  evaluateLesson,
  getLessonById,
  pickEarQuizTrack,
} from './core/lesson';
import {
  type BarCount,
  type ChordInstrument,
  type MelodyInstrument,
  type ModifierId,
  PRESETS,
  type SongProject,
  type TrackKey,
  type TrackVolumes,
  cloneProject,
} from './core/model';
import {
  buildBackupFilename,
  createSongSlot,
  deleteSongSlot,
  duplicateSongSlot,
  getActiveSlot,
  importBackupIntoLibrary,
  renameSongSlot,
  selectSongSlot,
  serializeLibraryBackup,
  serializeSongBackup,
  updateActiveSlotProject,
} from './core/projectLibrary';
import {
  type LoopBarRange,
  type MetronomeState,
  applyDrumMuteToMetronome,
  buildSoloTrackMutes,
  clampLoopRangeOnBarResize,
  clampTrackVolume,
  createDefaultMetronomeState,
  createDefaultTrackMutes,
  createDefaultTrackVolumes,
  normalizeLoopRange,
  toggleMetronomeManual,
} from './core/playbackControl';
import { type SongVisualDiff, computeSongDiff } from './core/songDiff';
import { keyName, koreanKeyName, type ScaleMode } from './core/theory';
import { renderBasicsCourseMap, renderBasicsView, updateBasicsPlayButton } from './ui/basicsView';
import { renderCoachPanel } from './ui/coachPanel';
import { renderGuitarStrip, updateGuitarStripActiveBar } from './ui/guitarStrip';
import { type ProjectChangeOptions, renderLayerEditor, updatePianoRollPlayhead } from './ui/layers';
import {
  type EarQuizViewState,
  type LessonTrackView,
  MISSION_TRACK_VIEW,
  buildGenreTrackView,
  renderLessonBanner,
  renderLessonCourseMap,
} from './ui/lessonPanel';
import { updateMiniPianoRollInPlace } from './ui/miniPianoRoll';
import { type SongLibraryUiState, renderSongLibraryBar } from './ui/songLibraryBar';

type MissionMode = 'lesson' | 'genre';

interface MissionTrackState {
  lessons: LessonDefinition[];
  storageKey: string;
  view: LessonTrackView;
  progress: ProgressStore;
  screen: 'map' | 'lesson';
}

interface EarQuizSession {
  correct: number;
  questionTrack: TrackKey | null;
  soloTrack: TrackKey | null;
  lastTrack: TrackKey | null;
  feedback: EarQuizViewState['feedback'];
}

function isMissionMode(mode: AppMode): mode is MissionMode {
  return mode === 'lesson' || mode === 'genre';
}

function createEarQuizSession(): EarQuizSession {
  return { correct: 0, questionTrack: null, soloTrack: null, lastTrack: null, feedback: null };
}

function init(): void {
  const root = document.getElementById('app');
  if (!root) return;

  let appMode: AppMode = loadInitialMode();
  let chordView: ChordInstrument = loadInitialChordView();
  let basicsScreen: 'map' | 'lesson' = 'map';
  let songLibrary = loadInitialLibrary();
  const songLibraryUiState: SongLibraryUiState = {
    drawerOpen: false,
    confirmDeleteSlotId: null,
    notice: null,
  };
  let basicsProgress = loadProgress(BASICS_STORAGE_KEY, BASIC_LESSONS);
  const genreCourse = GENRE_COURSES[0];
  const missionTracks: Record<MissionMode, MissionTrackState> = {
    lesson: {
      lessons: LESSONS,
      storageKey: LESSON_STORAGE_KEY,
      view: MISSION_TRACK_VIEW,
      progress: loadProgress(LESSON_STORAGE_KEY, LESSONS),
      screen: 'map',
    },
    genre: {
      lessons: genreCourse.lessons,
      storageKey: GENRE_STORAGE_KEY,
      view: buildGenreTrackView(genreCourse),
      progress: loadProgress(GENRE_STORAGE_KEY, genreCourse.lessons),
      screen: 'map',
    },
  };
  let showBasicsHint = false;
  /** 기초 강의를 마지막으로 그렸을 때의 통과 여부. 이번 편집으로 막 통과했는지 가려 완료 배너를 보여 준다. */
  let basicsPassState: { lessonId: string; passed: boolean } | null = null;
  /** 랜덤 복습으로 연 강. 코드 교체 강은 keyRoot 로 옮겨 푼다. */
  let basicsReview: { lessonId: string; keyRoot: number } | null = null;
  let earCheckState: { lessonId: string; attempts: number; submittedSignature: string | null } = {
    lessonId: '',
    attempts: 0,
    submittedSignature: null,
  };
  let showLessonHint = false;
  let selectedPickBar = 0;
  let earQuiz = createEarQuizSession();
  /** 귀 훈련 솔로 듣기 중에만 쓰는 재생용 음소거. 화면의 음소거 상태(mutes)는 건드리지 않아 정답이 드러나지 않는다. */
  let soloMutes: TrackMuteState | null = null;

  function isMissionMapScreen(): boolean {
    return isMissionMode(appMode) && missionTracks[appMode].screen === 'map';
  }

  let project =
    appMode === 'basics'
      ? createBasicLessonProject(basicsProgress.activeLessonId)
      : isMissionMode(appMode)
        ? createLessonProject(missionTracks[appMode].progress.activeLessonId)
        : cloneProject(getActiveSlot(songLibrary).project);
  let compiled = compileSong(project, chordView);
  let lastVisualDiff: SongVisualDiff | null = null;
  let previewVisualDiff: { diff: SongVisualDiff; previewCompiled: CompiledSong } | null = null;
  let activeStep = -1;
  let selectedDuration = PRESETS.defaults.noteDurationSteps;
  let preserveBakedOnChordChange = true;
  const history = new ProjectHistory();
  const mutes: TrackMuteState = createDefaultTrackMutes();
  const playbackMutes = (): TrackMuteState => soloMutes ?? mutes;
  let volumes: TrackVolumes = loadTrackVolumes();
  let metronome: MetronomeState = createDefaultMetronomeState();
  let mixerOpen = false;
  let mobileToolsOpen = false;
  let wavRendering: 'plain' | 'loop' | null = null;
  let loopRange: LoopBarRange | null = null;

  const audio = new MotifAudioEngine();
  const transport = new MotifTransport(audio, compiled, {
    onStep: (step) => {
      activeStep = step;
      if (appMode === 'basics') {
        updatePianoRollPlayhead(basicsRootEl, activeStep, compiled.totalSteps);
        return;
      }
      const activeBar = activeStep >= 0 ? Math.floor(activeStep / 16) : -1;
      updateGuitarStripActiveBar(stripEl, activeBar);
      updatePianoRollPlayhead(mainEl, activeStep, compiled.totalSteps);
    },
    onStop: () => {
      coachController.handleTransportStop(coachEl);
      renderTopControls();
      if (appMode === 'basics') {
        updateBasicsPlayButton(basicsRootEl, false);
      }
      updateMobileDockPlayState();
    },
  });
  transport.setTrackVolumes(volumes);
  transport.setMetronome(metronome.enabled);
  const syncTransportEffects = () => {
    transport.setEffects({
      swing: project.swing ?? PRESETS.playback.effects.defaultSwing,
      reverb: project.reverb ?? PRESETS.playback.effects.defaultReverb,
      tone: project.tone ?? PRESETS.playback.effects.defaultTone,
      chiptuneMode: Boolean(project.chiptuneMode),
    });
  };
  syncTransportEffects();

  root.innerHTML = `
    <div class="app-shell">
      <header class="topbar" id="topbar"></header>
      <section class="basics-root" id="basics-root" hidden></section>
      <section class="basics-root" id="lesson-map-root" hidden></section>
      <div class="sandbox-root" id="sandbox-root" hidden>
        <section class="lesson-banner" id="lesson-banner" hidden></section>
        <section class="song-library-bar" id="song-library-bar" hidden></section>
        <section class="chord-strip" id="chord-strip"></section>
        <main class="workspace-grid">
          <section class="main-panel" id="main-panel"></section>
          <aside class="coach-panel" id="coach-panel"></aside>
        </main>
      </div>
      <nav class="mobile-thumb-dock" id="mobile-thumb-dock" aria-label="모바일 빠른 제어 바" hidden></nav>
    </div>
  `;

  const topbarEl = document.getElementById('topbar')!;
  const basicsRootEl = document.getElementById('basics-root')!;
  const lessonMapRootEl = document.getElementById('lesson-map-root')!;
  const sandboxRootEl = document.getElementById('sandbox-root')!;
  const lessonBannerEl = document.getElementById('lesson-banner')!;
  const songLibraryEl = document.getElementById('song-library-bar')!;
  const stripEl = document.getElementById('chord-strip')!;
  const mainEl = document.getElementById('main-panel')!;
  const coachEl = document.getElementById('coach-panel')!;
  const mobileDockEl = document.getElementById('mobile-thumb-dock')!;

  function updateAudioBadge(status: SampleLoadStatus): void {
    const badge = topbarEl.querySelector<HTMLElement>('#audio-status-badge');
    if (!badge) return;
    badge.className = `audio-status-badge ${status}`;
    // 정상 로딩이 끝나면 배지를 숨기고, 로딩 중이거나 대체 음원으로 떨어졌을 때만 보인다.
    if (status === 'idle' || status === 'ready') {
      badge.hidden = true;
      badge.textContent = '';
      return;
    }
    badge.hidden = false;
    if (status === 'loading') {
      badge.textContent = '악기 소리 불러오는 중...';
      badge.title = '처음 한 번은 악기 음원을 내려받느라 시간이 걸린다';
    } else {
      badge.textContent = '간이 소리로 재생 중';
      badge.title = '실제 악기 음원을 불러오지 못해 간단한 신스 소리로 재생한다';
    }
  }

  audio.onSampleStatusChange((status) => {
    updateAudioBadge(status);
  });

  const handleFirstGesture = (): void => {
    audio.preload();
  };
  // 드롭다운 메뉴(details.menu-dropdown)는 바깥을 누르거나 항목을 고르면 닫는다.
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    document.querySelectorAll<HTMLDetailsElement>('details.menu-dropdown[open]').forEach((menu) => {
      const pickedItem = target?.closest('.menu-dropdown-panel button') && menu.contains(target);
      if (pickedItem || !target || !menu.contains(target)) {
        menu.open = false;
      }
    });
  });
  window.addEventListener('pointerdown', handleFirstGesture, { once: true });
  window.addEventListener('keydown', handleFirstGesture, { once: true });

  function isTabOnlyChange(prev: SongProject, next: SongProject): boolean {
    if (prev.activeLayer === next.activeLayer) return false;
    const normalizedPrev = { ...prev, activeLayer: next.activeLayer };
    return JSON.stringify(normalizedPrev) === JSON.stringify(next);
  }

  const coachController = new CoachController({
    getProject: () => project,
    getCompiled: () => compiled,
    getChordView: () => chordView,
    isBasicsMode: () => appMode === 'basics',
    playOncePreview: (previewCompiled) => {
      transport.playOncePreview(
        previewCompiled,
        project.bpm,
        project.melodyInstrument,
        playbackMutes(),
        chordView
      );
    },
    onPreviewVisualDiff: (previewCompiled, label) => {
      previewVisualDiff = {
        diff: computeSongDiff(compiled, previewCompiled, { label, mode: 'preview' }),
        previewCompiled,
      };
      renderDynamicParts();
    },
    onApplyProject: (next, changeLabel) => updateState(next, { changeLabel }),
    onRenderDynamicParts: () => renderDynamicParts(),
    onRenderTopControls: () => renderTopControls(),
    onRenderCoach: (report) => renderCoachSection(report),
  });

  function loadWorkspaceProject(target: SongProject): void {
    transport.stop();
    coachController.resetForProjectLoad();
    history.clear();
    lastVisualDiff = null;
    previewVisualDiff = null;
    activeStep = -1;
    loopRange = null;
    transport.setLoopRange(null);
    project = cloneProject(target);
    compiled = compileSong(project, chordView);
    syncTransportEffects();
    transport.updateSong(compiled, project.bpm, project.melodyInstrument, playbackMutes(), chordView, volumes);
    renderAll();
  }

  function switchMode(mode: AppMode): void {
    if (mode === appMode) {
      if (mode === 'basics' && basicsScreen !== 'map') {
        basicsScreen = 'map';
        transport.stop();
        renderAll();
      } else if (isMissionMode(mode) && missionTracks[mode].screen !== 'map') {
        missionTracks[mode].screen = 'map';
        leaveEarQuiz();
        transport.stop();
        renderAll();
      }
      return;
    }
    leaveEarQuiz();
    appMode = mode;
    saveMode(mode);
    showBasicsHint = false;
    showLessonHint = false;
    selectedPickBar = 0;
    songLibraryUiState.confirmDeleteSlotId = null;
    if (mode === 'basics') {
      basicsScreen = 'map';
      basicsReview = null;
      loadWorkspaceProject(createBasicLessonProject(basicsProgress.activeLessonId));
    } else if (isMissionMode(mode)) {
      missionTracks[mode].screen = 'map';
      loadWorkspaceProject(createLessonProject(missionTracks[mode].progress.activeLessonId));
    } else {
      loadWorkspaceProject(getActiveSlot(songLibrary).project);
    }
  }

  function selectBasicLesson(lessonId: string, review = false): void {
    basicsReview = review
      ? { lessonId, keyRoot: pickReviewKeyRoot(getBasicLessonById(lessonId), PRESETS.basicsReview) }
      : null;
    basicsProgress = { ...basicsProgress, activeLessonId: lessonId };
    saveProgress(BASICS_STORAGE_KEY, basicsProgress);
    basicsScreen = 'lesson';
    showBasicsHint = false;
    earCheckState = { lessonId, attempts: 0, submittedSignature: null };
    selectedPickBar = 0;
    if (appMode !== 'basics') {
      appMode = 'basics';
      saveMode('basics');
    }
    loadWorkspaceProject(createBasicLessonProject(lessonId, basicsReview?.keyRoot ?? 0));
  }

  /** 강을 처음 열었을 때의 곡을 한 번 들려준다(완료 후 내 곡과 비교 청취). */
  function playInitialProject(initial: SongProject): void {
    const initialCompiled = compileSong(initial, chordView);
    transport.playOncePreview(initialCompiled, initial.bpm, initial.melodyInstrument, playbackMutes(), chordView);
    renderTopControls();
    if (appMode === 'basics') updateBasicsPlayButton(basicsRootEl, true);
    updateMobileDockPlayState();
  }

  /** 지금 내 곡을 처음부터 들려준다. 미리 듣기로 바뀐 템포·음색을 내 곡 설정으로 되돌린 뒤 재생한다. */
  function playCurrentProjectFromStart(): void {
    transport.updateSong(compiled, project.bpm, project.melodyInstrument, playbackMutes(), chordView, volumes);
    transport.seekToBar(0);
    transport.start(true);
    renderTopControls();
    if (appMode === 'basics') updateBasicsPlayButton(basicsRootEl, true);
    updateMobileDockPlayState();
  }

  function reviewRandomCompletedBasic(): void {
    const done = basicsProgress.completedIds;
    if (done.length === 0) return;
    const pool = done.length > 1 ? done.filter((id) => id !== basicsProgress.activeLessonId) : done;
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? done[0];
    selectBasicLesson(picked, true);
  }

  function selectMissionLesson(mode: MissionMode, lessonId: string): void {
    const track = missionTracks[mode];
    track.progress = { ...track.progress, activeLessonId: lessonId };
    saveProgress(track.storageKey, track.progress);
    track.screen = 'lesson';
    showLessonHint = false;
    leaveEarQuiz();
    if (appMode !== mode) {
      appMode = mode;
      saveMode(mode);
    }
    loadWorkspaceProject(createLessonProject(lessonId));
  }

  function reviewRandomCompletedLesson(mode: MissionMode): void {
    const lessonProgress = missionTracks[mode].progress;
    const done = lessonProgress.completedIds;
    if (done.length === 0) return;
    const pool = done.length > 1 ? done.filter((id) => id !== lessonProgress.activeLessonId) : done;
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? done[0];
    selectMissionLesson(mode, picked);
  }

  function openProjectInFreeSketch(source: SongProject, suggestedName?: string): void {
    const next = cloneProject(source);
    next.activeLayer = 'L3';
    const created = createSongSlot(songLibrary, {
      name: suggestedName,
      project: next,
    });
    if (created.ok) {
      songLibrary = created.library;
      songLibraryUiState.notice = {
        kind: 'info',
        text: `'${created.slot.name}' 슬롯을 새로 만들어 열었다.`,
      };
    } else {
      songLibrary = updateActiveSlotProject(songLibrary, next);
      songLibraryUiState.notice = {
        kind: 'info',
        text: `슬롯이 가득 차서 현재 슬롯('${getActiveSlot(songLibrary).name}')에 열어두었다.`,
      };
    }
    songLibraryUiState.confirmDeleteSlotId = null;
    saveLibrary(songLibrary);
    appMode = 'free';
    saveMode('free');
    loadWorkspaceProject(getActiveSlot(songLibrary).project);
  }

  function updateState(
    next: SongProject,
    optionsOrAudioOnly: boolean | ProjectChangeOptions = false,
    recordHistoryArg = true
  ): void {
    const opts: ProjectChangeOptions =
      typeof optionsOrAudioOnly === 'boolean'
        ? { recompileAudioOnly: optionsOrAudioOnly, recordHistory: recordHistoryArg }
        : optionsOrAudioOnly;
    const recompileAudioOnly = opts.recompileAudioOnly ?? false;
    const recordHistory = opts.recordHistory ?? true;
    const prev = project;
    const tabOnly = isTabOnlyChange(prev, next);

    // L1 블록의 progressionId 변경 시 L2 코드 슬롯도 동기화한다.
    if (
      appMode !== 'basics' &&
      (next.blocks.progressionId !== project.blocks.progressionId || next.bars !== project.bars)
    ) {
      next.chain = unpackBlocksToChain(next.blocks, next.bars, next.chain.modifiers);
    }

    let resolvedNext = next;
    // L2 -> L3 탭 전환 시 아직 구워지지 않았으면 자동으로 음표를 굽는다.
    if (appMode !== 'basics' && next.activeLayer === 'L3' && !next.baked && project.activeLayer !== 'L3') {
      resolvedNext = bakeProjectMelody(next);
    }

    if (recordHistory && !tabOnly && !recompileAudioOnly) {
      history.push(opts.historyBase ?? prev);
    }

    if (!tabOnly && !recompileAudioOnly) {
      coachController.invalidateSuggestion();
    }

    if (next.bars !== project.bars) {
      loopRange = clampLoopRangeOnBarResize(loopRange, next.bars);
      transport.setLoopRange(loopRange);
    }

    const prevCompiled = compiled;
    project = resolvedNext;
    compiled = compileSong(project, chordView);
    // 미리보기는 바뀌기 전 곡을 기준으로 만든 것이라 곡이나 탭이 바뀌면 버린다.
    previewVisualDiff = null;
    if (!tabOnly) {
      const diff = computeSongDiff(prevCompiled, compiled, {
        label: opts.changeLabel,
        mode: 'applied',
      });
      if (diff.hasAnyChange) {
        lastVisualDiff = diff;
      }
    }
    if (appMode === 'free') {
      songLibrary = updateActiveSlotProject(songLibrary, project);
      saveLibrary(songLibrary);
    }
    syncTransportEffects();
    transport.updateSong(compiled, project.bpm, project.melodyInstrument, playbackMutes(), chordView, volumes);
    if (!recompileAudioOnly) {
      renderAll();
    } else {
      if (project.activeLayer === 'L1' || project.activeLayer === 'L2') {
        updateMiniPianoRollInPlace(
          mainEl,
          project,
          compiled,
          activeStep,
          {
            loopRange,
            visualDiff: lastVisualDiff,
            coachCompare: coachController.getVisualCompare(),
            coachCompareActive: coachController.isComparePreviewActive(),
          },
          {
            onClearDiff: () => {
              previewVisualDiff = null;
              lastVisualDiff = null;
              renderDynamicParts();
            },
            onOpenL3: () => {
              const nextProj = cloneProject(project);
              nextProj.activeLayer = 'L3';
              updateState(nextProj);
            },
            onSeekBar: seekToBar,
          }
        );
      }
      if (isMissionMode(appMode)) {
        const newlyCompleted = syncLessonBanner();
        if (newlyCompleted) renderTopControls();
      }
    }
  }

  function performUndo(): void {
    const restored = history.undo(project);
    if (!restored) return;
    updateState(restored, false, false);
  }

  function performRedo(): void {
    const restored = history.redo(project);
    if (!restored) return;
    updateState(restored, false, false);
  }

  function togglePlayback(): void {
    if (transport.isPlaying()) transport.stop();
    else transport.start(true);
    renderTopControls();
    if (appMode === 'basics') {
      updateBasicsPlayButton(basicsRootEl, transport.isPlaying());
    }
  }

  function setChordView(nextView: ChordInstrument): void {
    if (nextView === chordView) return;
    chordView = nextView;
    saveChordView(chordView);
    compiled = compileSong(project, chordView);
    transport.updateSong(compiled, project.bpm, project.melodyInstrument, playbackMutes(), chordView, volumes);
    renderAll();
  }

  function toggleTrackMute(key: TrackKey): void {
    mutes[key] = !mutes[key];
    if (key === 'drums') {
      metronome = applyDrumMuteToMetronome(metronome, mutes.drums);
      transport.setMetronome(metronome.enabled);
    }
    transport.updateSong(compiled, project.bpm, project.melodyInstrument, playbackMutes(), chordView, volumes);
    renderTopControls();
  }

  function toggleMetronome(): void {
    metronome = toggleMetronomeManual(metronome);
    transport.setMetronome(metronome.enabled);
    renderTopControls();
  }

  function seekToBar(barIdx: number): void {
    transport.seekToBar(barIdx);
    renderTopControls();
    if (appMode === 'basics') {
      updateBasicsPlayButton(basicsRootEl, transport.isPlaying());
    }
  }

  function setLoopRange(nextRange: LoopBarRange | null): void {
    loopRange = normalizeLoopRange(nextRange, project.bars);
    transport.setLoopRange(loopRange);
    if (appMode === 'basics') {
      renderBasicsMode();
    } else {
      renderDynamicParts();
    }
  }

  function updateMobileDockPlayState(): void {
    const dockPlayBtn = mobileDockEl.querySelector<HTMLButtonElement>('#dock-play');
    if (!dockPlayBtn) return;
    const playing = transport.isPlaying();
    dockPlayBtn.classList.toggle('playing', playing);
    dockPlayBtn.textContent = playing ? '■ 정지' : '▶ 재생';
  }

  function renderMobileThumbDock(report = analyzeSong(compiled, project)): void {
    const isCourseMap = (appMode === 'basics' && basicsScreen === 'map') || isMissionMapScreen();
    if (isCourseMap) {
      mobileDockEl.hidden = true;
      mobileDockEl.innerHTML = '';
      return;
    }

    mobileDockEl.hidden = false;
    const playing = transport.isPlaying();
    const isBasics = appMode === 'basics';
    const rightActionHtml = isBasics
      ? `<button class="btn mobile-dock-btn" id="dock-hint" type="button">${showBasicsHint ? '힌트 닫기' : '힌트'}</button>`
      : `
          <button class="btn mobile-dock-btn" id="dock-redo" type="button"${history.canRedo() ? '' : ' disabled'}>↪ 다시</button>
          <button class="btn mobile-dock-btn mobile-dock-coach" id="dock-coach" type="button">코치 ${report.score}점</button>
        `;

    mobileDockEl.innerHTML = `
      <button class="btn btn-primary btn-play mobile-dock-btn${playing ? ' playing' : ''}" id="dock-play" type="button">
        ${playing ? '■ 정지' : '▶ 재생'}
      </button>
      <button class="btn mobile-dock-btn" id="dock-undo" type="button"${history.canUndo() ? '' : ' disabled'}>↩ 되돌리기</button>
      ${rightActionHtml}
    `;

    mobileDockEl.querySelector('#dock-play')?.addEventListener('click', () => {
      togglePlayback();
    });
    mobileDockEl.querySelector('#dock-undo')?.addEventListener('click', () => {
      performUndo();
    });
    mobileDockEl.querySelector('#dock-redo')?.addEventListener('click', () => {
      performRedo();
    });
    mobileDockEl.querySelector('#dock-hint')?.addEventListener('click', () => {
      showBasicsHint = !showBasicsHint;
      renderBasicsMode();
    });
    mobileDockEl.querySelector('#dock-coach')?.addEventListener('click', () => {
      coachEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function renderTopControls(): void {
    const chordSwitchHtml = `
      <div class="chord-view-switch" title="코드 그림 및 화음 반주 악기 전환">
        <button class="mode-pill${chordView === 'piano' ? ' active' : ''}" data-chord-view="piano" type="button">건반</button>
        <button class="mode-pill${chordView === 'guitar' ? ' active' : ''}" data-chord-view="guitar" type="button">기타</button>
      </div>
    `;

    const modeSwitchHtml = `
      <div class="mode-switch">
        <button class="mode-pill${appMode === 'basics' ? ' active' : ''}" data-app-mode="basics" type="button">기초 입문 (${basicsProgress.completedIds.length}/${BASIC_LESSONS.length})</button>
        <button class="mode-pill${appMode === 'lesson' ? ' active' : ''}" data-app-mode="lesson" type="button">실전 미션 (${missionTracks.lesson.progress.completedIds.length}/${LESSONS.length})</button>
        <button class="mode-pill${appMode === 'genre' ? ' active' : ''}" data-app-mode="genre" type="button">장르 실습 (${missionTracks.genre.progress.completedIds.length}/${missionTracks.genre.lessons.length})</button>
        <button class="mode-pill${appMode === 'free' ? ' active' : ''}" data-app-mode="free" type="button">자유 스케치</button>
      </div>
    `;

    const topbarRightHtml = `<div class="topbar-right">${chordSwitchHtml}${modeSwitchHtml}</div>`;
    const audioBadgeHtml = '<span class="audio-status-badge" id="audio-status-badge" hidden></span>';

    if (appMode === 'basics' || isMissionMapScreen()) {
      const subText =
        appMode === 'basics'
          ? '귀로 원리를 듣고 내 손으로 한 음씩 쌓는 기초 학습 코스'
          : appMode === 'genre'
            ? `${genreCourse.titleKo} 장르 실습에서 장면별 루프를 직접 완성한다`
            : `4유닛 ${LESSONS.length}강 실전 미션에서 원하는 단원을 골라 도전한다`;
      topbarEl.innerHTML = `
        <div class="topbar-main">
          <div class="brand">
            <div class="brand-mark">M</div>
            <div>
              <div class="brand-title">Motif 작곡 스케치북 ${audioBadgeHtml}</div>
              <div class="brand-sub">${subText}</div>
            </div>
          </div>
          ${topbarRightHtml}
        </div>
      `;
      updateAudioBadge(audio.getSampleStatus());
      topbarEl.querySelectorAll<HTMLButtonElement>('[data-chord-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          setChordView(btn.dataset.chordView as ChordInstrument);
        });
      });

      topbarEl.querySelectorAll<HTMLButtonElement>('[data-app-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          switchMode(btn.dataset.appMode as AppMode);
        });
      });
      renderMobileThumbDock();
      return;
    }

    const keyOpts = Array.from({ length: 12 }, (_, idx) => idx)
      .map(
        (idx) =>
          `<option value="${idx}"${idx === project.keyRoot ? ' selected' : ''}>${keyName(idx, project.mode)} (${koreanKeyName(idx, project.mode)})</option>`
      )
      .join('');

    const mixerTracks: Array<{ key: TrackKey; label: string }> = [
      { key: 'melody', label: '멜로디' },
      { key: 'chords', label: '코드' },
      { key: 'bass', label: '베이스' },
      { key: 'pad', label: '보조/패드' },
      { key: 'drums', label: '드럼' },
    ];
    const swingPct = Math.round(((project.swing ?? PRESETS.playback.effects.defaultSwing) / PRESETS.playback.effects.maxSwing) * 100);
    const reverbPct = Math.round((project.reverb ?? PRESETS.playback.effects.defaultReverb) * 100);
    const toneVal = Math.round((project.tone ?? PRESETS.playback.effects.defaultTone) * 100);
    const { min: mixMin, max: mixMax, step: mixStep } = PRESETS.playback.mixer;
    const metronomeLabel = metronome.enabled
      ? metronome.autoActivated
        ? '메트로놈 (자동)'
        : '메트로놈 켜짐'
      : '메트로놈';

    const mixerPanelHtml = mixerOpen
      ? `
        <div class="topbar-mixer" id="topbar-mixer">
          <div class="mixer-grid">
            ${mixerTracks
              .map(
                (t) => `
                  <div class="mixer-channel${mutes[t.key] ? ' muted' : ''}" data-mix-channel="${t.key}">
                    <div class="mixer-channel-head">
                      <span>${t.label}</span>
                      <div class="controls-row" style="gap:4px;">
                        <strong id="mix-val-${t.key}">${Math.round(volumes[t.key] * 100)}%</strong>
                        <button class="btn btn-chip${mutes[t.key] ? ' muted' : ''}" data-mix-mute="${t.key}" type="button">${mutes[t.key] ? '음소거됨' : '음소거'}</button>
                      </div>
                    </div>
                    <input
                      class="sl-mix"
                      data-mix-track="${t.key}"
                      type="range"
                      min="${mixMin}"
                      max="${mixMax}"
                      step="${mixStep}"
                      value="${volumes[t.key]}"
                    />
                  </div>
                `
              )
              .join('')}
          </div>
          <div class="mixer-effects-row">
            <label class="mixer-effect-item">
              <span>스윙 (Swing) <strong id="eff-val-swing">${swingPct}%</strong></span>
              <input id="sl-swing" type="range" min="0" max="${PRESETS.playback.effects.maxSwing}" step="0.05" value="${project.swing ?? PRESETS.playback.effects.defaultSwing}" />
            </label>
            <label class="mixer-effect-item">
              <span>리버브 (Reverb) <strong id="eff-val-reverb">${reverbPct}%</strong></span>
              <input id="sl-reverb" type="range" min="0" max="1" step="0.05" value="${project.reverb ?? PRESETS.playback.effects.defaultReverb}" />
            </label>
            <label class="mixer-effect-item">
              <span>톤 밝기 (Tone) <strong id="eff-val-tone">${toneVal > 0 ? `+${toneVal}` : toneVal}%</strong></span>
              <input id="sl-tone" type="range" min="-1" max="1" step="0.1" value="${project.tone ?? PRESETS.playback.effects.defaultTone}" />
            </label>
          </div>
          <div class="mixer-footer">
            <span>드럼을 음소거하면 박자 기준을 유지하도록 메트로놈이 자동으로 켜진다.</span>
            <button class="btn btn-chip" id="btn-mixer-reset" type="button">믹서 초기화</button>
          </div>
        </div>
      `
      : '';

    const mutedTrackCount = mixerTracks.filter((t) => mutes[t.key]).length;
    const mobileSummaryLabel = `${keyName(project.keyRoot, project.mode)} ${project.mode === 'major' ? '장' : '단'} · ${project.bars}마디 · ${project.bpm}BPM ${mobileToolsOpen ? '▲' : '▼'}`;

    topbarEl.innerHTML = `
      <div class="topbar-main">
        <div class="brand">
          <div class="brand-mark">M</div>
          <div>
            <div class="brand-title">Motif 작곡 스케치북 ${audioBadgeHtml}</div>
            <div class="brand-sub">재료 고르기(L1) → 다듬기(L2) → 음표 고치기(L3)로 4/8/16마디 곡 만들기</div>
          </div>
        </div>
      ${topbarRightHtml}
      </div>
      <div class="controls-row topbar-tools">
        <div class="controls-row topbar-tools-primary">
          <button class="btn btn-primary btn-play${transport.isPlaying() ? ' playing' : ''}" id="btn-play" type="button">
            ${transport.isPlaying() ? '■ 정지' : '▶ 재생'}<span class="kb-hint"> (Space)</span>
          </button>
          <button class="btn" id="btn-undo" type="button" title="되돌리기 (Ctrl+Z)"${history.canUndo() ? '' : ' disabled'}>↩ 되돌리기</button>
          <button class="btn" id="btn-redo" type="button" title="다시 실행 (Ctrl+Y)"${history.canRedo() ? '' : ' disabled'}>↪ 다시 실행</button>
          <button class="btn btn-chip${mixerOpen ? ' active' : ''}" id="btn-mixer-toggle" type="button" title="트랙별 볼륨·음소거와 효과 조절">${mutedTrackCount > 0 ? `믹서 (음소거 ${mutedTrackCount})` : '믹서'}</button>
          <button class="btn btn-chip mobile-tools-toggle${mobileToolsOpen ? ' active' : ''}" id="btn-mobile-tools-toggle" type="button" aria-expanded="${mobileToolsOpen ? 'true' : 'false'}">${mobileSummaryLabel}</button>
        </div>
        <div class="controls-row topbar-tools-extra${mobileToolsOpen ? ' open' : ''}">
          <div class="ctrl-group">
            <span>키</span>
            <select id="sel-key">${keyOpts}</select>
            <select id="sel-mode">
              <option value="major"${project.mode === 'major' ? ' selected' : ''}>장조 (밝게)</option>
              <option value="minor"${project.mode === 'minor' ? ' selected' : ''}>단조 (차분)</option>
            </select>
          </div>
          <div class="ctrl-group">
            <span>마디</span>
            <select id="sel-bars">
              <option value="4"${project.bars === 4 ? ' selected' : ''}>4마디</option>
              <option value="8"${project.bars === 8 ? ' selected' : ''}>8마디</option>
              <option value="16"${project.bars === 16 ? ' selected' : ''}>16마디 (A/B)</option>
            </select>
          </div>
          <div class="ctrl-group">
            <span>BPM</span>
            <strong id="bpm-val">${project.bpm}</strong>
            <input id="sl-bpm" type="range" min="${PRESETS.library.bpmMin}" max="${PRESETS.library.bpmMax}" step="2" value="${project.bpm}" style="width:60px;" />
          </div>
          <div class="ctrl-group">
            <span>선율 악기</span>
            <select id="sel-inst">
              <option value="piano"${project.melodyInstrument === 'piano' ? ' selected' : ''}>그랜드 피아노</option>
              <option value="epiano"${project.melodyInstrument === 'epiano' ? ' selected' : ''}>일렉트릭 피아노</option>
              <option value="guitar"${project.melodyInstrument === 'guitar' ? ' selected' : ''}>나일론 기타</option>
              <option value="clean_guitar"${project.melodyInstrument === 'clean_guitar' ? ' selected' : ''}>클린 일렉 기타</option>
              <option value="synth_lead"${project.melodyInstrument === 'synth_lead' ? ' selected' : ''}>신스 리드</option>
              <option value="pad"${project.melodyInstrument === 'pad' ? ' selected' : ''}>웜 패드</option>
              <option value="strings"${project.melodyInstrument === 'strings' ? ' selected' : ''}>스트링</option>
              <option value="chiptune_pulse50"${project.melodyInstrument === 'chiptune_pulse50' ? ' selected' : ''}>8비트 펄스 50%</option>
              <option value="chiptune_pulse25"${project.melodyInstrument === 'chiptune_pulse25' ? ' selected' : ''}>8비트 펄스 25%</option>
            </select>
            <button class="btn btn-chip${project.chiptuneMode ? ' active' : ''}" id="btn-chiptune-mode" type="button" title="반주·베이스·드럼을 8비트 칩튠 음색 세트로 전환한다">8비트 세트</button>
          </div>
          <button class="btn btn-chip${metronome.enabled ? ' active' : ''}" id="btn-metronome" type="button" title="드럼 음소거 시 자동으로 켜지며 수동으로도 전환할 수 있다">${metronomeLabel}</button>
          <button class="btn" id="btn-seed" type="button" title="랜덤 초안 다시 뽑기">랜덤 초안</button>
          <details class="menu-dropdown" id="export-menu">
            <summary class="btn"${wavRendering ? ' aria-busy="true"' : ''}>${wavRendering ? 'WAV 만드는 중...' : '내보내기 ▾'}</summary>
            <div class="menu-dropdown-panel" role="menu">
              <button class="btn btn-chip" id="btn-midi" type="button" role="menuitem" title="다른 작곡 프로그램(DAW)에서 이어서 편집할 수 있는 악보 파일">MIDI 파일 저장</button>
              <button class="btn btn-chip" id="btn-wav" type="button" role="menuitem" title="지금 곡을 한 번 재생한 오디오로 렌더링해 끝 잔향까지 담아 저장한다"${wavRendering ? ' disabled' : ''}>오디오(WAV) 저장</button>
              <button class="btn btn-chip" id="btn-wav-loop" type="button" role="menuitem" title="끝마디 잔향을 첫 마디에 겹쳐 게임 엔진에서 무한 반복해도 이음매가 없는 루프 WAV로 저장한다"${wavRendering ? ' disabled' : ''}>반복 재생용 오디오(루프 WAV) 저장</button>
            </div>
          </details>
        </div>
      </div>
      ${mixerPanelHtml}
    `;

    updateAudioBadge(audio.getSampleStatus());
    renderMobileThumbDock();

    topbarEl.querySelector('#btn-mobile-tools-toggle')?.addEventListener('click', () => {
      mobileToolsOpen = !mobileToolsOpen;
      renderTopControls();
    });

    topbarEl.querySelectorAll<HTMLButtonElement>('[data-chord-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setChordView(btn.dataset.chordView as ChordInstrument);
      });
    });

    topbarEl.querySelectorAll<HTMLButtonElement>('[data-app-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchMode(btn.dataset.appMode as AppMode);
      });
    });

    topbarEl.querySelector('#btn-play')?.addEventListener('click', () => {
      togglePlayback();
    });

    topbarEl.querySelector('#sel-key')?.addEventListener('change', (e) => {
      const next = cloneProject(project);
      next.keyRoot = Number((e.target as HTMLSelectElement).value);
      updateState(next);
    });

    topbarEl.querySelector('#sel-mode')?.addEventListener('change', (e) => {
      const next = cloneProject(project);
      next.mode = (e.target as HTMLSelectElement).value as ScaleMode;
      updateState(next);
    });

    topbarEl.querySelector('#sel-bars')?.addEventListener('change', (e) => {
      const nextBars = Number((e.target as HTMLSelectElement).value) as BarCount;
      const next = resizeProjectBars(project, nextBars);
      if (loopRange) {
        loopRange = normalizeLoopRange(loopRange, next.bars);
      }
      updateState(next);
    });

    let bpmStart: SongProject | null = null;
    const bpmSlider = topbarEl.querySelector<HTMLInputElement>('#sl-bpm');
    bpmSlider?.addEventListener('input', () => {
      if (!bpmStart) bpmStart = cloneProject(project);
      const next = cloneProject(project);
      next.bpm = Number(bpmSlider.value);
      const valEl = topbarEl.querySelector('#bpm-val');
      if (valEl) valEl.textContent = String(next.bpm);
      updateState(next, { recompileAudioOnly: true, recordHistory: false });
    });
    bpmSlider?.addEventListener('change', () => {
      if (!bpmStart) bpmStart = cloneProject(project);
      const next = cloneProject(project);
      next.bpm = Number(bpmSlider.value);
      const historyBase = bpmStart;
      bpmStart = null;
      updateState(next, { recompileAudioOnly: false, recordHistory: true, historyBase });
    });

    topbarEl.querySelector('#sel-inst')?.addEventListener('change', (e) => {
      const next = cloneProject(project);
      next.melodyInstrument = (e.target as HTMLSelectElement).value as MelodyInstrument;
      updateState(next, true);
    });

    topbarEl.querySelector('#btn-chiptune-mode')?.addEventListener('click', () => {
      const next = cloneProject(project);
      next.chiptuneMode = !next.chiptuneMode;
      if (next.chiptuneMode && next.melodyInstrument === 'piano') {
        next.melodyInstrument = 'chiptune_pulse50';
      }
      updateState(next);
    });

    topbarEl.querySelectorAll<HTMLButtonElement>('[data-mix-mute]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleTrackMute(btn.dataset.mixMute as TrackKey);
      });
    });

    topbarEl.querySelector('#btn-metronome')?.addEventListener('click', () => {
      toggleMetronome();
    });

    topbarEl.querySelector('#btn-mixer-toggle')?.addEventListener('click', () => {
      mixerOpen = !mixerOpen;
      renderTopControls();
    });

    topbarEl.querySelectorAll<HTMLInputElement>('.sl-mix').forEach((sl) => {
      const track = sl.dataset.mixTrack as TrackKey;
      sl.addEventListener('input', () => {
        volumes = {
          ...volumes,
          [track]: clampTrackVolume(Number(sl.value)),
        };
        const valEl = topbarEl.querySelector(`#mix-val-${track}`);
        if (valEl) valEl.textContent = `${Math.round(volumes[track] * 100)}%`;
        transport.setTrackVolumes(volumes);
      });
      sl.addEventListener('change', () => {
        volumes = {
          ...volumes,
          [track]: clampTrackVolume(Number(sl.value)),
        };
        transport.setTrackVolumes(volumes);
        saveTrackVolumes(volumes);
      });
    });

    const bindEffectSlider = (
      selector: string,
      valSelector: string,
      key: 'swing' | 'reverb' | 'tone',
      formatVal: (v: number) => string
    ) => {
      let startSnap: SongProject | null = null;
      const sl = topbarEl.querySelector<HTMLInputElement>(selector);
      sl?.addEventListener('input', () => {
        if (!startSnap) startSnap = cloneProject(project);
        const next = cloneProject(project);
        const val = Number(sl.value);
        next[key] = val;
        const valEl = topbarEl.querySelector(valSelector);
        if (valEl) valEl.textContent = formatVal(val);
        updateState(next, { recompileAudioOnly: true, recordHistory: false });
      });
      sl?.addEventListener('change', () => {
        if (!startSnap) startSnap = cloneProject(project);
        const next = cloneProject(project);
        next[key] = Number(sl.value);
        const historyBase = startSnap;
        startSnap = null;
        updateState(next, { recompileAudioOnly: false, recordHistory: true, historyBase });
      });
    };

    bindEffectSlider(
      '#sl-swing',
      '#eff-val-swing',
      'swing',
      (v) => `${Math.round((v / PRESETS.playback.effects.maxSwing) * 100)}%`
    );
    bindEffectSlider('#sl-reverb', '#eff-val-reverb', 'reverb', (v) => `${Math.round(v * 100)}%`);
    bindEffectSlider('#sl-tone', '#eff-val-tone', 'tone', (v) => {
      const pct = Math.round(v * 100);
      return `${pct > 0 ? `+${pct}` : pct}%`;
    });

    topbarEl.querySelector('#btn-mixer-reset')?.addEventListener('click', () => {
      volumes = createDefaultTrackVolumes();
      mutes.melody = false;
      mutes.chords = false;
      mutes.bass = false;
      mutes.pad = false;
      mutes.drums = false;
      metronome = applyDrumMuteToMetronome(metronome, false);
      transport.setMetronome(metronome.enabled);
      saveTrackVolumes(volumes);
      const next = cloneProject(project);
      next.swing = PRESETS.playback.effects.defaultSwing;
      next.reverb = PRESETS.playback.effects.defaultReverb;
      next.tone = PRESETS.playback.effects.defaultTone;
      updateState(next);
    });

    topbarEl.querySelector('#btn-undo')?.addEventListener('click', () => {
      performUndo();
    });

    topbarEl.querySelector('#btn-redo')?.addEventListener('click', () => {
      performRedo();
    });

    topbarEl.querySelector('#btn-seed')?.addEventListener('click', () => {
      const next = cloneProject(project);
      next.seed += 1;
      next.baked = false;
      updateState(next);
    });

    topbarEl.querySelector('#btn-midi')?.addEventListener('click', () => {
      void downloadMidi(compiled, project, chordView).catch(() => undefined);
    });
    topbarEl.querySelector('#btn-wav')?.addEventListener('click', () => {
      void exportWav(false);
    });
    topbarEl.querySelector('#btn-wav-loop')?.addEventListener('click', () => {
      void exportWav(true);
    });
  }

  async function exportWav(seamlessLoop: boolean): Promise<void> {
    if (wavRendering) return;
    wavRendering = seamlessLoop ? 'loop' : 'plain';
    renderTopControls();
    const source = cloneProject(project);
    try {
      const { bytes, usedFallback } = await renderSongToWav({
        song: compiled,
        bpm: source.bpm,
        melodyInstrument: source.melodyInstrument,
        chordInstrument: chordView,
        mutes: { ...mutes },
        volumes: { ...volumes },
        swing: source.swing ?? PRESETS.playback.effects.defaultSwing,
        reverb: source.reverb ?? PRESETS.playback.effects.defaultReverb,
        tone: source.tone ?? PRESETS.playback.effects.defaultTone,
        chiptuneMode: Boolean(source.chiptuneMode),
        seamlessLoop,
      });
      await downloadWav(bytes, source, seamlessLoop);
      if (usedFallback) {
        window.alert('일부 악기 샘플을 제때 불러오지 못해 그 악기는 대체 신스 음으로 저장했다. 네트워크 연결을 확인하고 다시 저장해 보자.');
      }
    } catch {
      window.alert('WAV 렌더링에 실패했다. 잠시 후 다시 시도해 보자.');
    } finally {
      wavRendering = null;
      renderTopControls();
    }
  }

  function auditionPitch(midi: number): void {
    const t0 = audio.currentTime + 0.01;
    audio.playInstrument(project.melodyInstrument, midi, t0, 0.55, 0.78);
  }

  function auditionChordWithNote(voicingMidi: number[], midi: number): void {
    audio.auditionChord(voicingMidi, chordView);
    audio.playPiano(midi, audio.currentTime + 0.04, 0.9, 0.85, 0.25);
  }

  function renderDynamicParts(): void {
    const activeBar = activeStep >= 0 ? Math.floor(activeStep / 16) : -1;
    renderGuitarStrip(
      stripEl,
      compiled.resolvedChords,
      activeBar,
      (chord) => {
        audio.auditionChord(chord.voicingMidi, chordView);
      },
      chordView
    );

    // L3 는 화면에 그린 음표를 그대로 편집해 저장하므로 미리보기 곡을 넘기지 않는다.
    const activePreview = project.activeLayer === 'L3' ? null : previewVisualDiff;
    const displayedCompiled = activePreview ? activePreview.previewCompiled : compiled;
    const displayedDiff = activePreview ? activePreview.diff : lastVisualDiff;

    renderLayerEditor(mainEl, project, displayedCompiled, activeStep, {
      selectedDuration,
      chordView,
      loopRange,
      preserveBakedOnChordChange,
      coachCompare: coachController.getVisualCompare(),
      coachCompareActive: coachController.isComparePreviewActive(),
      visualDiff: displayedDiff,
      onSelectDuration: (steps) => {
        selectedDuration = steps;
        renderDynamicParts();
      },
      onTogglePreserveBaked: (preserve) => {
        preserveBakedOnChordChange = preserve;
        renderDynamicParts();
      },
      onProjectChange: (next, options) => updateState(next, options),
      onAuditionPitch: auditionPitch,
      onAuditionDrum: (kind) => audio.playDrum(kind, audio.currentTime + 0.01, 0.85),
      onSeekBar: seekToBar,
      onLoopRangeChange: setLoopRange,
      onDismissCoachCompare: () => coachController.dismissVisualCompare(),
      onClearVisualDiff: () => {
        previewVisualDiff = null;
        lastVisualDiff = null;
        renderDynamicParts();
      },
      onPreviewModifier: (modId: ModifierId, after: boolean) => {
        const diff = previewModifierDiff(project, modId, chordView);
        if (after) {
          const modMeta = PRESETS.modifiers.find((m) => m.id === modId);
          previewVisualDiff = {
            diff: computeSongDiff(compiled, diff.after, {
              label: `변형 미리보기: ${modMeta?.nameKo ?? modId}`,
              mode: 'preview',
            }),
            previewCompiled: diff.after,
          };
        } else {
          previewVisualDiff = null;
        }
        transport.playOncePreview(
          after ? diff.after : diff.before,
          project.bpm,
          project.melodyInstrument,
          playbackMutes(),
          chordView
        );
        renderDynamicParts();
        renderTopControls();
      },
    });
  }

  function earQuizRequiredCount(lesson: LessonDefinition): number {
    const rule = lesson.rules.find((r) => r.type === 'ear_quiz_correct');
    return rule && rule.type === 'ear_quiz_correct' ? rule.minCount : 0;
  }

  function applySoloMutes(next: TrackMuteState | null): void {
    soloMutes = next;
    transport.updateSong(compiled, project.bpm, project.melodyInstrument, playbackMutes(), chordView, volumes);
  }

  function leaveEarQuiz(): void {
    if (soloMutes) applySoloMutes(null);
    earQuiz = createEarQuizSession();
  }

  function playEarQuizTrack(track: TrackKey | null): void {
    applySoloMutes(track === null ? null : buildSoloTrackMutes(track));
    transport.seekToBar(0);
    renderTopControls();
  }

  function buildEarQuizView(lesson: LessonDefinition): EarQuizViewState | undefined {
    if (!lesson.earQuiz) return undefined;
    return {
      channels: genreCourse.earQuizChannels,
      correct: earQuiz.correct,
      required: earQuizRequiredCount(lesson),
      questionTrack: earQuiz.questionTrack,
      soloTrack: earQuiz.soloTrack,
      feedback: earQuiz.feedback,
    };
  }

  function syncLessonBanner(report = analyzeSong(compiled, project)): boolean {
    if (!isMissionMode(appMode)) {
      lessonBannerEl.hidden = true;
      lessonBannerEl.innerHTML = '';
      return false;
    }
    const mode = appMode;
    const track = missionTracks[mode];
    const lessons = track.lessons;
    lessonBannerEl.hidden = false;
    const lesson = getLessonById(track.progress.activeLessonId, lessons);
    const evaluation = evaluateLesson(lesson.id, project, compiled, report, {
      earQuizCorrect: earQuiz.correct,
    });
    let newlyCompleted = false;
    if (evaluation.passed && !track.progress.completedIds.includes(lesson.id)) {
      track.progress = {
        ...track.progress,
        completedIds: [...track.progress.completedIds, lesson.id],
      };
      saveProgress(track.storageKey, track.progress);
      newlyCompleted = true;
    }

    const rerenderBanner = (): void => {
      if (syncLessonBanner()) renderTopControls();
    };

    renderLessonBanner(
      lessonBannerEl,
      lesson,
      evaluation,
      showLessonHint,
      {
        onBackToMap: () => {
          track.screen = 'map';
          leaveEarQuiz();
          transport.stop();
          renderAll();
        },
        onPrevLesson: () => {
          const idx = lessons.findIndex((l) => l.id === lesson.id);
          const prevLesson = lessons[idx - 1];
          if (prevLesson) selectMissionLesson(mode, prevLesson.id);
        },
        onToggleHint: () => {
          showLessonHint = !showLessonHint;
          syncLessonBanner();
        },
        onResetLesson: () => {
          showLessonHint = false;
          leaveEarQuiz();
          loadWorkspaceProject(createLessonProject(lesson.id));
        },
        onNextLesson: () => {
          const idx = lessons.findIndex((l) => l.id === lesson.id);
          const nextLesson = lessons[idx + 1];
          if (nextLesson) selectMissionLesson(mode, nextLesson.id);
        },
        onExitToFree: () => switchMode('free'),
        onPlayInitial: () => {
          if (soloMutes) applySoloMutes(null);
          playInitialProject(createLessonProject(lesson.id));
        },
        onPlayMine: () => {
          if (soloMutes) applySoloMutes(null);
          playCurrentProjectFromStart();
        },
        onSendToFree:
          mode === 'genre'
            ? () => {
                leaveEarQuiz();
                openProjectInFreeSketch(project, `${genreCourse.titleKo} ${lesson.order}강`);
              }
            : undefined,
        onEarQuizSolo: (soloTrack) => {
          earQuiz = { ...earQuiz, soloTrack, questionTrack: null, feedback: null };
          playEarQuizTrack(soloTrack);
          rerenderBanner();
        },
        onEarQuizAsk: () => {
          const questionTrack =
            earQuiz.questionTrack ??
            pickEarQuizTrack(genreCourse.earQuizChannels, Math.random, earQuiz.lastTrack);
          earQuiz = { ...earQuiz, questionTrack, soloTrack: null, feedback: null };
          playEarQuizTrack(questionTrack);
          rerenderBanner();
        },
        onEarQuizAnswer: (answer) => {
          const asked = earQuiz.questionTrack;
          if (!asked) return;
          const askedLabel =
            genreCourse.earQuizChannels.find((c) => c.track === asked)?.labelKo ?? asked;
          const isCorrect = answer === asked;
          earQuiz = {
            ...earQuiz,
            correct: earQuiz.correct + (isCorrect ? 1 : 0),
            questionTrack: null,
            soloTrack: asked,
            lastTrack: asked,
            feedback: { kind: isCorrect ? 'correct' : 'wrong', answerLabelKo: askedLabel },
          };
          rerenderBanner();
        },
      },
      { track: track.view, earQuiz: buildEarQuizView(lesson) }
    );
    return newlyCompleted;
  }

  function renderBasicsMode(report = analyzeSong(compiled, project)): void {
    if (basicsScreen === 'map') {
      renderBasicsCourseMap(
        basicsRootEl,
        new Set(basicsProgress.completedIds),
        basicsProgress.activeLessonId,
        {
          onStartLesson: (id) => selectBasicLesson(id),
          onResumeActive: () => selectBasicLesson(basicsProgress.activeLessonId),
          onReviewRandomCompleted: reviewRandomCompletedBasic,
        }
      );
      return;
    }

    const baseLesson = getBasicLessonById(basicsProgress.activeLessonId);
    const review = basicsReview?.lessonId === baseLesson.id ? basicsReview : null;
    const lesson = review ? buildReviewLesson(baseLesson, PRESETS.basicsReview) : baseLesson;
    const rawEvaluation = evaluateBasicLesson(lesson.id, project, compiled, report);
    let evaluation = rawEvaluation;
    let earCheckView: EarCheckView | undefined;
    if (usesEarCheck(lesson)) {
      if (earCheckState.lessonId !== lesson.id) {
        earCheckState = { lessonId: lesson.id, attempts: 0, submittedSignature: null };
      }
      const checked = applyEarCheck(lesson, project, compiled, rawEvaluation, earCheckState);
      evaluation = checked.evaluation;
      earCheckView = checked.view;
    }
    // 강을 처음 열 때 이미 통과 상태면 스크롤하지 않고, 같은 강에서 편집으로 막 통과했을 때만 배너를 보여 준다.
    const wasPassed =
      basicsPassState?.lessonId === lesson.id ? basicsPassState.passed : evaluation.passed;
    basicsPassState = { lessonId: lesson.id, passed: evaluation.passed };
    const justPassed = evaluation.passed && !wasPassed;
    if (evaluation.passed && !basicsProgress.completedIds.includes(lesson.id)) {
      basicsProgress = {
        ...basicsProgress,
        completedIds: [...basicsProgress.completedIds, lesson.id],
      };
      saveProgress(BASICS_STORAGE_KEY, basicsProgress);
    }

    renderBasicsView(
      basicsRootEl,
      lesson,
      project,
      compiled,
      evaluation,
      {
        completedIds: new Set(basicsProgress.completedIds),
        activeStep,
        isPlaying: transport.isPlaying(),
        showHint: showBasicsHint,
        canUndo: history.canUndo(),
        selectedDuration,
        selectedPickBar,
        chordView,
        loopRange,
        earCheck: earCheckView,
        review: review ? { keyLabel: review.keyRoot !== 0 ? keyName(review.keyRoot, project.mode) : null } : undefined,
      },
      {
        onBackToMap: () => {
          basicsScreen = 'map';
          transport.stop();
          renderAll();
        },
        onPrevLesson: () => {
          const idx = BASIC_LESSONS.findIndex((l) => l.id === lesson.id);
          const prevLesson = BASIC_LESSONS[idx - 1];
          if (prevLesson) selectBasicLesson(prevLesson.id);
        },
        onNextLesson: () => {
          const idx = BASIC_LESSONS.findIndex((l) => l.id === lesson.id);
          const nextLesson = BASIC_LESSONS[idx + 1];
          if (nextLesson) selectBasicLesson(nextLesson.id);
        },
        onPlayDemo: (demo: CompareDemo) => {
          const demoCompiled = compileCompareDemo(demo, project.keyRoot, chordView);
          transport.playOncePreview(
            demoCompiled,
            demo.bpm,
            'piano',
            {
              melody: false,
              chords: false,
              bass: false,
              drums: false,
            },
            chordView
          );
          updateBasicsPlayButton(basicsRootEl, true);
          updateMobileDockPlayState();
        },
        onTogglePlay: togglePlayback,
        onUndo: performUndo,
        onToggleHint: () => {
          showBasicsHint = !showBasicsHint;
          renderBasicsMode();
        },
        onSubmitEarCheck: () => {
          earCheckState = {
            lessonId: lesson.id,
            attempts: earCheckState.attempts + 1,
            submittedSignature: melodySignature(project),
          };
          renderBasicsMode();
        },
        onPlayInitial: () => playInitialProject(createBasicLessonProject(lesson.id, review?.keyRoot ?? 0)),
        onPlayMine: playCurrentProjectFromStart,
        onReviewAnother: reviewRandomCompletedBasic,
        onReset: () => {
          showBasicsHint = false;
          selectedPickBar = 0;
          loadWorkspaceProject(createBasicLessonProject(lesson.id, review?.keyRoot ?? 0));
        },
        onSelectDuration: (steps) => {
          selectedDuration = steps;
          renderBasicsMode();
        },
        onSelectPickBar: (barIdx) => {
          selectedPickBar = barIdx;
          const chord = compiled.resolvedChords[barIdx];
          if (chord) audio.auditionChord(chord.voicingMidi, chordView);
          renderBasicsMode();
        },
        onProjectChange: (next) => updateState(next),
        onAuditionPitch: auditionPitch,
        onAuditionChordWithNote: auditionChordWithNote,
        onAuditionChord: (chord) => audio.auditionChord(chord.voicingMidi, chordView),
        onGoToMissions: () => switchMode('lesson'),
        onOpenInFreeSketch: () => openProjectInFreeSketch(project, `${lesson.titleKo} 편곡`),
        onSeekBar: seekToBar,
        onLoopRangeChange: setLoopRange,
      }
    );
    renderMobileThumbDock(report);
    if (justPassed) {
      const passedBar = basicsRootEl.querySelector<HTMLElement>('.lesson-passed-bar');
      if (passedBar) {
        passedBar.classList.add('just-passed');
        passedBar.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function renderCoachSection(report = analyzeSong(compiled, project)): void {
    renderCoachPanel(
      coachEl,
      report,
      coachController.getUiState(),
      coachController.createCallbacks()
    );
    renderMobileThumbDock(report);
  }

  function renderSongLibrarySection(): void {
    if (appMode !== 'free') {
      songLibraryEl.hidden = true;
      songLibraryEl.innerHTML = '';
      return;
    }
    songLibraryEl.hidden = false;
    renderSongLibraryBar(songLibraryEl, songLibrary, songLibraryUiState, {
      onSelectSlot: (slotId) => {
        if (slotId === songLibrary.activeSlotId) return;
        songLibrary = selectSongSlot(songLibrary, slotId);
        songLibraryUiState.confirmDeleteSlotId = null;
        songLibraryUiState.notice = null;
        saveLibrary(songLibrary);
        loadWorkspaceProject(getActiveSlot(songLibrary).project);
      },
      onCreateSlot: () => {
        const res = createSongSlot(songLibrary);
        if (!res.ok) {
          songLibraryUiState.notice = { kind: 'error', text: res.error };
          renderSongLibrarySection();
          return;
        }
        songLibrary = res.library;
        songLibraryUiState.confirmDeleteSlotId = null;
        songLibraryUiState.notice = {
          kind: 'info',
          text: `'${res.slot.name}' 새 곡 슬롯을 만들었다.`,
        };
        saveLibrary(songLibrary);
        loadWorkspaceProject(getActiveSlot(songLibrary).project);
      },
      onDuplicateSlot: (slotId) => {
        const res = duplicateSongSlot(songLibrary, slotId);
        if (!res.ok) {
          songLibraryUiState.notice = { kind: 'error', text: res.error };
          renderSongLibrarySection();
          return;
        }
        songLibrary = res.library;
        songLibraryUiState.confirmDeleteSlotId = null;
        songLibraryUiState.notice = {
          kind: 'info',
          text: `'${res.slot.name}' 슬롯으로 복제했다.`,
        };
        saveLibrary(songLibrary);
        loadWorkspaceProject(getActiveSlot(songLibrary).project);
      },
      onRenameSlot: (slotId, rawName) => {
        songLibrary = renameSongSlot(songLibrary, slotId, rawName);
        saveLibrary(songLibrary);
        renderSongLibrarySection();
      },
      onRequestDeleteSlot: (slotId) => {
        songLibraryUiState.confirmDeleteSlotId = slotId;
        renderSongLibrarySection();
      },
      onConfirmDeleteSlot: (slotId) => {
        const targetName = songLibrary.slots.find((s) => s.id === slotId)?.name ?? '슬롯';
        const prevActiveId = songLibrary.activeSlotId;
        const res = deleteSongSlot(songLibrary, slotId);
        if (!res.ok) {
          songLibraryUiState.confirmDeleteSlotId = null;
          songLibraryUiState.notice = { kind: 'error', text: res.error };
          renderSongLibrarySection();
          return;
        }
        songLibrary = res.library;
        songLibraryUiState.confirmDeleteSlotId = null;
        songLibraryUiState.notice = {
          kind: 'info',
          text: `'${targetName}' 슬롯을 삭제했다.`,
        };
        saveLibrary(songLibrary);
        if (prevActiveId === slotId) {
          loadWorkspaceProject(getActiveSlot(songLibrary).project);
        } else {
          renderSongLibrarySection();
        }
      },
      onCancelDeleteSlot: () => {
        songLibraryUiState.confirmDeleteSlotId = null;
        renderSongLibrarySection();
      },
      onToggleDrawer: () => {
        songLibraryUiState.drawerOpen = !songLibraryUiState.drawerOpen;
        songLibraryUiState.confirmDeleteSlotId = null;
        renderSongLibrarySection();
      },
      onExportSong: (slotId) => {
        const slot = songLibrary.slots.find((s) => s.id === slotId) ?? getActiveSlot(songLibrary);
        const json = serializeSongBackup(slot);
        void downloadTextFile(
          buildBackupFilename(slot.name, 'song'),
          json,
          'application/json;charset=utf-8'
        ).catch(() => undefined);
        songLibraryUiState.notice = {
          kind: 'info',
          text: `'${slot.name}' 곡을 JSON 파일로 저장했다.`,
        };
        renderSongLibrarySection();
      },
      onExportLibrary: () => {
        const json = serializeLibraryBackup(songLibrary);
        void downloadTextFile(
          buildBackupFilename('motif_library_backup', 'library'),
          json,
          'application/json;charset=utf-8'
        ).catch(() => undefined);
        songLibraryUiState.notice = {
          kind: 'info',
          text: `전체 ${songLibrary.slots.length}개 곡 슬롯 백업 JSON을 저장했다.`,
        };
        renderSongLibrarySection();
      },
      onImportJsonText: (jsonText) => {
        const res = importBackupIntoLibrary(songLibrary, jsonText);
        if (!res.ok) {
          songLibraryUiState.notice = { kind: 'error', text: res.error };
          renderSongLibrarySection();
          return;
        }
        songLibrary = res.library;
        songLibraryUiState.confirmDeleteSlotId = null;
        const warningNote = res.warnings.length > 0 ? ` (${res.warnings[0]})` : '';
        songLibraryUiState.notice = {
          kind: 'info',
          text: `${res.importedCount}개 곡 슬롯을 불러왔다.${warningNote}`,
        };
        saveLibrary(songLibrary);
        loadWorkspaceProject(getActiveSlot(songLibrary).project);
      },
      onImportError: (message) => {
        songLibraryUiState.notice = { kind: 'error', text: message };
        renderSongLibrarySection();
      },
      onDismissNotice: () => {
        songLibraryUiState.notice = null;
        renderSongLibrarySection();
      },
    });
  }

  function renderAll(): void {
    const report = analyzeSong(compiled, project);

    if (appMode === 'basics') {
      basicsRootEl.hidden = false;
      lessonMapRootEl.hidden = true;
      sandboxRootEl.hidden = true;
      renderBasicsMode(report);
      renderTopControls();
      return;
    }

    if (isMissionMode(appMode) && missionTracks[appMode].screen === 'map') {
      const mode = appMode;
      const track = missionTracks[mode];
      basicsRootEl.hidden = true;
      lessonMapRootEl.hidden = false;
      sandboxRootEl.hidden = true;
      renderLessonCourseMap(
        lessonMapRootEl,
        new Set(track.progress.completedIds),
        track.progress.activeLessonId,
        {
          onStartLesson: (id) => selectMissionLesson(mode, id),
          onResumeActive: () => selectMissionLesson(mode, track.progress.activeLessonId),
          onReviewRandomCompleted: () => reviewRandomCompletedLesson(mode),
        },
        track.view
      );
      renderTopControls();
      return;
    }

    basicsRootEl.hidden = true;
    lessonMapRootEl.hidden = true;
    sandboxRootEl.hidden = false;
    syncLessonBanner(report);
    renderSongLibrarySection();
    renderTopControls();
    renderDynamicParts();
    renderCoachSection(report);
  }

  bindAppShortcuts({
    isBlocked: () => (appMode === 'basics' && basicsScreen === 'map') || isMissionMapScreen(),
    onUndo: performUndo,
    onRedo: performRedo,
    onTogglePlayback: togglePlayback,
    onAuditionPitch: auditionPitch,
  });

  renderAll();

  if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform()) {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

init();
