import presetsRaw from '../data/presets.json';
import type { ChordExtension, ChordInversion, DegreeSymbol, ScaleMode } from './theory';

export type BarCount = 4 | 8 | 16;

export type EditorLayer = 'L1' | 'L2' | 'L3';

export type MelodyInstrument =
  | 'piano'
  | 'guitar'
  | 'epiano'
  | 'clean_guitar'
  | 'synth_lead'
  | 'pad'
  | 'strings'
  | 'chiptune_pulse50'
  | 'chiptune_pulse25';

export type ChordInstrument = 'piano' | 'guitar';

export type TrackKey = 'melody' | 'chords' | 'bass' | 'drums' | 'pad';

export type TrackVolumes = Record<TrackKey, number>;

export type ModifierId =
  | 'modal_borrow'
  | 'motif_repeat'
  | 'syncopation'
  | 'passing_tones'
  | 'octave_lift'
  | 'cadence_resolve'
  | 'dominant_pull'
  | 'sequence_step'
  | 'neighbor_tones'
  | 'breath_rests';

export interface ModifierState {
  id: ModifierId;
  enabled: boolean;
  amount: number;
}

export interface ChordSlot {
  bar: number;
  degree: DegreeSymbol;
  extension?: ChordExtension;
  inversion?: ChordInversion;
  halfDegree?: DegreeSymbol;
  halfExtension?: ChordExtension;
  halfInversion?: ChordInversion;
}

export interface L1Blocks {
  progressionId: string;
  grooveId: string;
  contourId: string;
  energy: number;
  density: number;
}

export interface L2Chain {
  chords: ChordSlot[];
  modifiers: ModifierState[];
}

export type NoteOrigin = 'base' | 'modifier' | 'user';

export interface NoteEvent {
  id: string;
  midi: number;
  step: number;
  duration: number;
  velocity: number;
  origin?: NoteOrigin;
}

export type DrumKind = 'kick' | 'snare' | 'hat' | 'clap';

export interface DrumEvent {
  kind: DrumKind;
  step: number;
  velocity: number;
}

export interface DrumFillEvent {
  kind: DrumKind;
  step: number;
}

export interface DrumStepPattern {
  kicks: number[];
  snares: number[];
  hats: number[];
  claps: number[];
  fillEnabled?: boolean;
  fillSteps?: DrumFillEvent[];
}

export interface SongProject {
  keyRoot: number;
  mode: ScaleMode;
  bars: BarCount;
  bpm: number;
  seed: number;
  melodyInstrument: MelodyInstrument;
  activeLayer: EditorLayer;
  blocks: L1Blocks;
  chain: L2Chain;
  baked: boolean;
  bakedMelody: NoteEvent[];
  bakedBass?: NoteEvent[];
  bakedChords?: NoteEvent[];
  bakedPad?: NoteEvent[];
  customDrums?: DrumStepPattern;
  swing?: number;
  reverb?: number;
  tone?: number;
  chiptuneMode?: boolean;
}

export interface ProgressionPreset {
  id: string;
  nameKo: string;
  moodKo: string;
  degrees: DegreeSymbol[];
  /** 마디별 전위(0 근음, 1 1전위, 2 2전위). 없거나 0 이면 근음 위치다. */
  inversions?: ChordInversion[];
  /** true 면 고급 템플릿 보기를 켰을 때만 목록에 보인다. */
  advanced?: boolean;
}

export interface StrumPattern {
  step: number;
  duration: number;
  direction: 'down' | 'up' | 'arp0' | 'arp1' | 'arp2';
  velocity: number;
}

export interface GroovePreset {
  id: string;
  nameKo: string;
  moodKo: string;
  defaultBpm: number;
  kicks: number[];
  snares: number[];
  hats: number[];
  bassSteps: number[];
  chordStrums: StrumPattern[];
  pianoPattern?: StrumPattern[];
  advanced?: boolean;
}

export interface ContourPreset {
  id: string;
  nameKo: string;
  descKo: string;
  points: number[];
  advanced?: boolean;
}

export interface ModifierMeta {
  id: ModifierId;
  nameKo: string;
  descKo: string;
  defaultEnabled: boolean;
  defaultAmount: number;
  advanced?: boolean;
}

export interface NoteDurationOption {
  steps: number;
  labelKo: string;
}

export interface PlaybackPresets {
  mixer: {
    min: number;
    max: number;
    step: number;
    defaults: TrackVolumes;
  };
  metronome: {
    defaultEnabled: boolean;
    autoWhenDrumsMuted: boolean;
    accentFreqHz: number;
    beatFreqHz: number;
    durationSec: number;
    accentVelocity: number;
    beatVelocity: number;
  };
  effects: {
    defaultSwing: number;
    maxSwing: number;
    defaultReverb: number;
    defaultTone: number;
  };
  render: {
    sampleRate: number;
    tailSec: number;
    peakCeiling: number;
    silenceThreshold: number;
    sampleWaitTimeoutMs: number;
  };
}

export interface LibraryPresets {
  schemaVersion: number;
  maxSlots: number;
  maxNameLength: number;
  defaultSlotName: string;
  untitledPrefix: string;
  duplicateSuffix: string;
  importedDefaultName: string;
  bpmMin: number;
  bpmMax: number;
  midiMin: number;
  midiMax: number;
}

export interface PianoRollZoomOption {
  id: string;
  labelKo: string;
  scale: number;
}

export interface PitchRange {
  minMidi: number;
  maxMidi: number;
}

export interface DrumPresets {
  velocity: {
    kick: number;
    snare: number;
    hatAccent: number;
    hat: number;
    clap: number;
    fill: number;
    fillClap: number;
  };
  fill: {
    /** 이 마디 수마다 마지막 마디에 필인을 넣는다. */
    everyBars: number;
    /** 필인을 찍을 수 있는 마디 안 스텝(오름차순). 첫 스텝부터 기본 패턴을 비운다. */
    steps: number[];
    defaultSteps: DrumFillEvent[];
  };
}

export interface PianoRollPresets {
  minMidi: number;
  maxMidi: number;
  trackBounds: Record<'chords' | 'bass' | 'pad', PitchRange>;
  baseStepWidth: number;
  baseRowHeight: number;
  mouseDragThresholdPx: number;
  touchDragThresholdPx: number;
  desktopHandleMinPx: number;
  desktopHandleMaxPx: number;
  desktopHandleRatio: number;
  touchHandleMinPx: number;
  touchHandleMaxPx: number;
  touchHandleRatio: number;
  zoomLevels: PianoRollZoomOption[];
  /** 간단 모드(기초 강의) 피아노롤이 화면 폭에 맞출 때 한 스텝 폭의 하한·상한(px). */
  simpleFitStepWidth: { min: number; max: number };
  defaultDesktopZoomId: string;
  defaultTouchZoomId: string;
}

export interface PresetsData {
  defaults: {
    keyRoot: number;
    mode: ScaleMode;
    bars: BarCount;
    bpm: number;
    seed: number;
    melodyInstrument: MelodyInstrument;
    progressionId: string;
    grooveId: string;
    contourId: string;
    energy: number;
    density: number;
    noteDurationSteps: number;
  };
  progressions: ProgressionPreset[];
  grooves: GroovePreset[];
  contours: ContourPreset[];
  modifiers: ModifierMeta[];
  availableDegrees: DegreeSymbol[];
  noteDurationOptions: NoteDurationOption[];
  analyzerThresholds: {
    minRangeSemitones: number;
    largeLeapSemitones: number;
    maxLargeLeapRatio: number;
    minRestRatio: number;
    maxSameDurationRatio: number;
  };
  playback: PlaybackPresets;
  /** 기초 강의 랜덤 복습: 코드 교체 강을 옮길 키 후보와, 음 고르기 강을 귀로만 풀 때의 확인 기회 수. */
  basicsReview: { keyRoots: number[]; earCheckAttempts: number };
  library: LibraryPresets;
  pianoRoll: PianoRollPresets;
  drums: DrumPresets;
}

export const PRESETS = presetsRaw as PresetsData;

export function buildChordsFromProgression(progressionId: string, bars: BarCount): ChordSlot[] {
  const prog = PRESETS.progressions.find((p) => p.id === progressionId) ?? PRESETS.progressions[0];
  const slots: ChordSlot[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const idx = bar % prog.degrees.length;
    const inversion = prog.inversions?.[idx] ?? 0;
    slots.push(inversion > 0 ? { bar, degree: prog.degrees[idx], inversion } : { bar, degree: prog.degrees[idx] });
  }
  return slots;
}

export function buildDefaultModifiers(): ModifierState[] {
  return PRESETS.modifiers.map((m) => ({
    id: m.id,
    enabled: m.defaultEnabled,
    amount: m.defaultAmount,
  }));
}

export function createDefaultProject(): SongProject {
  const d = PRESETS.defaults;
  return {
    keyRoot: d.keyRoot,
    mode: d.mode,
    bars: d.bars,
    bpm: d.bpm,
    seed: d.seed,
    melodyInstrument: d.melodyInstrument,
    activeLayer: 'L1',
    blocks: {
      progressionId: d.progressionId,
      grooveId: d.grooveId,
      contourId: d.contourId,
      energy: d.energy,
      density: d.density,
    },
    chain: {
      chords: buildChordsFromProgression(d.progressionId, d.bars),
      modifiers: buildDefaultModifiers(),
    },
    baked: false,
    bakedMelody: [],
  };
}

export function cloneProject(project: SongProject): SongProject {
  return {
    ...project,
    blocks: { ...project.blocks },
    chain: {
      chords: project.chain.chords.map((c) => ({ ...c })),
      modifiers: project.chain.modifiers.map((m) => ({ ...m })),
    },
    bakedMelody: project.bakedMelody.map((n) => ({ ...n })),
    bakedBass: project.bakedBass ? project.bakedBass.map((n) => ({ ...n })) : undefined,
    bakedChords: project.bakedChords ? project.bakedChords.map((n) => ({ ...n })) : undefined,
    bakedPad: project.bakedPad ? project.bakedPad.map((n) => ({ ...n })) : undefined,
    customDrums: project.customDrums
      ? {
          kicks: [...project.customDrums.kicks],
          snares: [...project.customDrums.snares],
          hats: [...project.customDrums.hats],
          claps: [...project.customDrums.claps],
          fillEnabled: project.customDrums.fillEnabled,
          fillSteps: project.customDrums.fillSteps?.map((f) => ({ ...f })),
        }
      : undefined,
  };
}
