import genreCoursesRaw from '../data/genreCourses.json';
import lessonsRaw from '../data/lessons.json';
import { type DiagnosisReport, type IssueKind, analyzeSong } from './analyzer';
import { type CompiledSong, bakeProjectMelody, buildDefaultDrumPattern, compileSong } from './compiler';
import {
  type BarCount,
  type DrumKind,
  type DrumStepPattern,
  type EditorLayer,
  type L1Blocks,
  type MelodyInstrument,
  type ModifierId,
  type NoteEvent,
  type SongProject,
  type TrackKey,
  buildChordsFromProgression,
  buildDefaultModifiers,
  createDefaultProject,
} from './model';
import type { DegreeSymbol, ScaleMode } from './theory';

export type LessonKindTag = '개념' | '반복' | '클래식' | '종합';

export type BakedTrackKey = 'melody' | 'chords' | 'bass' | 'pad';

export type LessonRule =
  | { type: 'groove_in'; allowedIds: string[]; labelKo: string }
  | { type: 'groove_not'; disallowedId: string; labelKo: string }
  | { type: 'energy_min'; min: number; labelKo: string }
  | { type: 'energy_max'; max: number; labelKo: string }
  | { type: 'density_min'; min: number; labelKo: string }
  | { type: 'progression_equals'; progressionId: string; labelKo: string }
  | { type: 'contour_equals'; contourId: string; labelKo: string }
  | { type: 'mode_equals'; mode: ScaleMode; labelKo: string }
  | { type: 'key_root_in'; allowedRoots: number[]; labelKo: string }
  | { type: 'bar_chord_degree'; barIndex: number; degree: DegreeSymbol; labelKo: string }
  | { type: 'bar_chord_in'; barIndex: number; allowedDegrees: DegreeSymbol[]; labelKo: string }
  | { type: 'no_issue'; issueKind: IssueKind; labelKo: string }
  | { type: 'min_score'; minScore: number; labelKo: string }
  | { type: 'bar_downbeat_chord_tones'; bars: number[]; labelKo: string }
  | { type: 'min_note_count'; minCount: number; labelKo: string }
  | { type: 'modifier_enabled'; modifierId: ModifierId; minAmount?: number; labelKo: string }
  | { type: 'any_modifier_enabled'; modifierIds: ModifierId[]; labelKo: string }
  | { type: 'bars_equals'; bars: BarCount; labelKo: string }
  | { type: 'second_half_climax'; labelKo: string }
  | { type: 'has_user_edited_notes'; minCount: number; labelKo: string }
  | { type: 'bpm_range'; min?: number; max?: number; labelKo: string }
  | { type: 'chiptune_mode'; enabled: boolean; labelKo: string }
  | { type: 'melody_instrument_in'; allowedIds: MelodyInstrument[]; labelKo: string }
  | { type: 'section_contrast'; minDiffBars: number; labelKo: string }
  | { type: 'drum_min_hits'; kind: DrumKind; minCount: number; labelKo: string }
  | { type: 'drum_steps_include'; kind: DrumKind; steps: number[]; labelKo: string }
  | { type: 'drum_fill_enabled'; labelKo: string }
  | { type: 'track_user_notes'; track: BakedTrackKey; minCount: number; labelKo: string }
  | { type: 'velocity_span_min'; min: number; labelKo: string }
  | { type: 'distinct_velocity_min'; minCount: number; labelKo: string }
  | { type: 'ear_quiz_correct'; minCount: number; labelKo: string };

export interface LessonModifierOverride {
  id: ModifierId;
  enabled: boolean;
  amount: number;
}

export interface LessonInitialProject {
  activeLayer?: EditorLayer;
  keyRoot?: number;
  mode?: ScaleMode;
  bars?: BarCount;
  bpm?: number;
  seed?: number;
  blocks?: Partial<L1Blocks>;
  chordOverrides?: DegreeSymbol[];
  modifierOverrides?: LessonModifierOverride[];
  baked?: boolean;
  bakedMelody?: NoteEvent[];
  /** 굽기 후 멜로디 음표 세기를 모두 이 값으로 맞춘다. */
  bakedVelocity?: number;
  chiptuneMode?: boolean;
  melodyInstrument?: MelodyInstrument;
  /** 그루브 기본 드럼 패턴 위에 덮어쓸 16스텝 필드. */
  customDrums?: Partial<DrumStepPattern>;
}

export interface LessonDefinition {
  id: string;
  order: number;
  unitId: string;
  unitTitleKo: string;
  unitDescKo: string;
  kindTagKo: LessonKindTag;
  unlockedConceptKo: string;
  titleKo: string;
  stageTagKo: string;
  goalSummaryKo: string;
  whyKo: string;
  hintKo: string;
  initialProject: LessonInitialProject;
  rules: LessonRule[];
  /** 배너에 채널 귀 훈련 패널을 띄운다. */
  earQuiz?: boolean;
}

export interface EarQuizChannel {
  track: TrackKey;
  labelKo: string;
  descKo: string;
}

export interface GenreCourseDefinition {
  id: string;
  titleKo: string;
  badgeKo: string;
  heroTitleKo: string;
  heroSubtitleKo: string;
  earQuizChannels: EarQuizChannel[];
  lessons: LessonDefinition[];
}

/** 진행도 평가에 필요한, 곡 데이터 밖의 학습 상태. */
export interface LessonEvalContext {
  earQuizCorrect?: number;
}

export interface LessonUnitGroup {
  unitId: string;
  unitTitleKo: string;
  unitDescKo: string;
  lessons: LessonDefinition[];
}

export interface LessonCheckResult {
  labelKo: string;
  passed: boolean;
}

export interface LessonEvaluation {
  lessonId: string;
  passed: boolean;
  checks: LessonCheckResult[];
  passedCount: number;
  totalCount: number;
}

export const LESSONS = lessonsRaw as LessonDefinition[];

export const GENRE_COURSES = (genreCoursesRaw as { courses: GenreCourseDefinition[] }).courses;

export const GENRE_LESSONS: LessonDefinition[] = GENRE_COURSES.flatMap((c) => c.lessons);

const ALL_LESSONS: LessonDefinition[] = [...LESSONS, ...GENRE_LESSONS];

export function getLessonById(lessonId: string, fallbackList: LessonDefinition[] = LESSONS): LessonDefinition {
  return ALL_LESSONS.find((l) => l.id === lessonId) ?? fallbackList[0];
}

export function getGenreCourseOfLesson(lessonId: string): GenreCourseDefinition | undefined {
  return GENRE_COURSES.find((c) => c.lessons.some((l) => l.id === lessonId));
}

export function getLessonUnits(list: LessonDefinition[] = LESSONS): LessonUnitGroup[] {
  const map = new Map<string, LessonUnitGroup>();
  for (const lesson of list) {
    let group = map.get(lesson.unitId);
    if (!group) {
      group = {
        unitId: lesson.unitId,
        unitTitleKo: lesson.unitTitleKo,
        unitDescKo: lesson.unitDescKo,
        lessons: [],
      };
      map.set(lesson.unitId, group);
    }
    group.lessons.push(lesson);
  }
  return Array.from(map.values());
}

export function createLessonProject(lessonId: string): SongProject {
  const lesson = getLessonById(lessonId);
  const init = lesson.initialProject;
  const base = createDefaultProject();

  const bars = init.bars ?? base.bars;
  const blocks: L1Blocks = {
    ...base.blocks,
    ...(init.blocks ?? {}),
  };

  const chords = init.chordOverrides
    ? init.chordOverrides.slice(0, bars).map((degree, bar) => ({ bar, degree }))
    : buildChordsFromProgression(blocks.progressionId, bars);

  const modifiers = buildDefaultModifiers().map((m) => {
    const ov = init.modifierOverrides?.find((o) => o.id === m.id);
    return ov ? { ...m, enabled: ov.enabled, amount: ov.amount } : m;
  });

  const project: SongProject = {
    ...base,
    keyRoot: init.keyRoot ?? base.keyRoot,
    mode: init.mode ?? base.mode,
    bars,
    bpm: init.bpm ?? base.bpm,
    seed: init.seed ?? base.seed,
    activeLayer: init.activeLayer ?? base.activeLayer,
    melodyInstrument: init.melodyInstrument ?? base.melodyInstrument,
    blocks,
    chain: {
      chords,
      modifiers,
    },
    baked: init.baked ?? false,
    bakedMelody: init.bakedMelody ? init.bakedMelody.map((n) => ({ ...n })) : [],
  };
  if (init.chiptuneMode !== undefined) {
    project.chiptuneMode = init.chiptuneMode;
  }
  if (init.customDrums) {
    project.customDrums = { ...buildDefaultDrumPattern(blocks.grooveId), ...init.customDrums };
  }

  // 굽기만 지정하고 음표를 주지 않았으면 현재 블록·체인으로 멜로디를 구워 둔다.
  const ready =
    project.baked && !init.bakedMelody
      ? { ...bakeProjectMelody({ ...project, baked: false }), activeLayer: project.activeLayer }
      : project;
  if (init.bakedVelocity !== undefined) {
    const vel = init.bakedVelocity;
    ready.bakedMelody = ready.bakedMelody.map((n) => ({ ...n, velocity: vel }));
  }
  return ready;
}

function drumStepsOf(project: SongProject, kind: DrumKind): number[] {
  const pattern = project.customDrums ?? buildDefaultDrumPattern(project.blocks.grooveId);
  if (kind === 'kick') return pattern.kicks;
  if (kind === 'snare') return pattern.snares;
  if (kind === 'hat') return pattern.hats;
  return pattern.claps;
}

function bakedTrackNotes(project: SongProject, track: BakedTrackKey): NoteEvent[] {
  if (track === 'melody') return project.baked ? project.bakedMelody : [];
  if (track === 'chords') return project.bakedChords ?? [];
  if (track === 'bass') return project.bakedBass ?? [];
  return project.bakedPad ?? [];
}

/** 음수 마디 번호는 끝에서부터 센다(-1 = 마지막 마디). */
function resolveBarIndex(barIndex: number, bars: number): number {
  return barIndex < 0 ? bars + barIndex : barIndex;
}

/** 이전 문제와 겹치지 않게 귀 훈련 채널 하나를 고른다. */
export function pickEarQuizTrack(
  channels: EarQuizChannel[],
  random: () => number,
  previous: TrackKey | null = null
): TrackKey {
  const pool = channels.length > 1 ? channels.filter((c) => c.track !== previous) : channels;
  const idx = Math.min(pool.length - 1, Math.floor(random() * pool.length));
  return pool[idx].track;
}

function evaluateRule(
  rule: LessonRule,
  project: SongProject,
  compiled: CompiledSong,
  report: DiagnosisReport,
  context: LessonEvalContext
): boolean {
  switch (rule.type) {
    case 'groove_in':
      return rule.allowedIds.includes(project.blocks.grooveId);

    case 'groove_not':
      return project.blocks.grooveId !== rule.disallowedId;

    case 'energy_min':
      return project.blocks.energy >= rule.min;

    case 'energy_max':
      return project.blocks.energy <= rule.max;

    case 'density_min':
      return project.blocks.density >= rule.min;

    case 'progression_equals':
      return project.blocks.progressionId === rule.progressionId;

    case 'contour_equals':
      return project.blocks.contourId === rule.contourId;

    case 'mode_equals':
      return project.mode === rule.mode;

    case 'key_root_in':
      return rule.allowedRoots.includes(project.keyRoot);

    case 'bar_chord_degree':
      return compiled.resolvedChords[resolveBarIndex(rule.barIndex, project.bars)]?.degree === rule.degree;

    case 'bar_chord_in': {
      const degree = compiled.resolvedChords[resolveBarIndex(rule.barIndex, project.bars)]?.degree;
      return degree !== undefined && rule.allowedDegrees.includes(degree);
    }

    case 'no_issue':
      return !report.issues.some((i) => i.kind === rule.issueKind);

    case 'min_score':
      return report.score >= rule.minScore;

    case 'bar_downbeat_chord_tones':
      return rule.bars.every((barIdx) =>
        compiled.melody.some((n) => n.step === barIdx * 16 && n.role === 'chord_tone')
      );

    case 'min_note_count':
      return compiled.melody.length >= rule.minCount;

    case 'modifier_enabled': {
      if (project.baked) return false;
      const mod = project.chain.modifiers.find((m) => m.id === rule.modifierId);
      return Boolean(mod && mod.enabled && mod.amount >= (rule.minAmount ?? 0.1));
    }

    case 'any_modifier_enabled': {
      if (project.baked) return false;
      return rule.modifierIds.some((id) =>
        project.chain.modifiers.some((m) => m.id === id && m.enabled && m.amount > 0.1)
      );
    }

    case 'bars_equals':
      return project.bars === rule.bars;

    case 'second_half_climax': {
      if (project.bars < 8) return false;
      const lift = project.chain.modifiers.find((m) => m.id === 'octave_lift');
      if (!project.baked && lift?.enabled && lift.amount >= 0.5) {
        return true;
      }
      const halfStep = (project.bars * 16) / 2;
      const firstHalf = compiled.melody.filter((n) => n.step < halfStep).map((n) => n.midi);
      const secondHalf = compiled.melody.filter((n) => n.step >= halfStep).map((n) => n.midi);
      if (firstHalf.length === 0 || secondHalf.length === 0) return false;
      return Math.max(...secondHalf) > Math.max(...firstHalf);
    }

    case 'has_user_edited_notes':
      return (
        project.baked &&
        project.bakedMelody.filter((n) => n.origin === 'user').length >= rule.minCount
      );

    case 'bpm_range':
      return (
        (rule.min === undefined || project.bpm >= rule.min) &&
        (rule.max === undefined || project.bpm <= rule.max)
      );

    case 'chiptune_mode':
      return Boolean(project.chiptuneMode) === rule.enabled;

    case 'melody_instrument_in':
      return rule.allowedIds.includes(project.melodyInstrument);

    case 'section_contrast': {
      if (project.bars !== 16) return false;
      let diff = 0;
      for (let bar = 0; bar < 8; bar++) {
        const a = compiled.resolvedChords[bar];
        const b = compiled.resolvedChords[bar + 8];
        if (a && b && a.symbol !== b.symbol) diff++;
      }
      return diff >= rule.minDiffBars;
    }

    case 'drum_min_hits':
      return new Set(drumStepsOf(project, rule.kind)).size >= rule.minCount;

    case 'drum_steps_include': {
      const steps = new Set(drumStepsOf(project, rule.kind));
      return rule.steps.every((s) => steps.has(s));
    }

    case 'drum_fill_enabled': {
      const pattern = project.customDrums;
      return Boolean(pattern?.fillEnabled && (pattern.fillSteps?.length ?? 0) > 0);
    }

    case 'track_user_notes':
      return bakedTrackNotes(project, rule.track).filter((n) => n.origin === 'user').length >= rule.minCount;

    case 'velocity_span_min': {
      if (compiled.melody.length === 0) return false;
      const vels = compiled.melody.map((n) => n.velocity);
      return Math.max(...vels) - Math.min(...vels) >= rule.min - 1e-6;
    }

    case 'distinct_velocity_min': {
      // 5%p 단위로 묶어 미세한 차이는 같은 세기로 본다.
      const levels = new Set(compiled.melody.map((n) => Math.round(n.velocity * 20)));
      return levels.size >= rule.minCount;
    }

    case 'ear_quiz_correct':
      return (context.earQuizCorrect ?? 0) >= rule.minCount;
  }
}

export function evaluateLesson(
  lessonId: string,
  project: SongProject,
  compiled?: CompiledSong,
  report?: DiagnosisReport,
  context: LessonEvalContext = {}
): LessonEvaluation {
  const lesson = getLessonById(lessonId);
  const comp = compiled ?? compileSong(project);
  const rep = report ?? analyzeSong(comp, project);

  const checks: LessonCheckResult[] = lesson.rules.map((rule) => ({
    labelKo: rule.labelKo,
    passed: evaluateRule(rule, project, comp, rep, context),
  }));

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    lessonId: lesson.id,
    passed: checks.every((c) => c.passed),
    checks,
    passedCount,
    totalCount: checks.length,
  };
}
