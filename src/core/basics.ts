import basicsRaw from '../data/basics.json';
import { type DiagnosisReport, type IssueKind, analyzeSong } from './analyzer';
import { type CompiledSong, compileSong } from './compiler';
import {
  type ChordInstrument,
  type ChordSlot,
  type L1Blocks,
  type NoteEvent,
  type SongProject,
  buildChordsFromProgression,
  buildDefaultModifiers,
  createDefaultProject,
} from './model';
import {
  type ChordInversion,
  type DegreeSymbol,
  type ScaleMode,
  getScalePitchClasses,
  wrapPc,
} from './theory';

export type BasicLessonWorkspaceKind = 'chord_tone_pick' | 'piano_roll' | 'chord_swap' | 'classic_arrange';
export type BasicLessonKindTag = '개념' | '반복' | '클래식' | '종합';

export type BasicLessonRule =
  | { type: 'bar_downbeat_chord_tones'; bars: number[]; labelKo: string }
  | { type: 'no_issue'; issueKind: IssueKind; labelKo: string }
  | { type: 'min_non_downbeat_scale_notes'; minCount: number; labelKo: string }
  | { type: 'min_notes_in_bar'; barIndex: number; minCount: number; labelKo: string }
  | { type: 'min_strong_beat_notes'; minCount: number; labelKo: string }
  | { type: 'min_syncopated_notes'; minCount: number; labelKo: string }
  | { type: 'min_distinct_durations'; minCount: number; labelKo: string }
  | { type: 'min_rest_ratio'; minRatio: number; labelKo: string }
  | { type: 'last_note_pc'; allowedPcs: number[]; labelKo: string }
  | { type: 'bar_chord_degree'; barIndex: number; degree: DegreeSymbol; labelKo: string }
  | { type: 'bar_chord_in'; barIndex: number; allowedDegrees: DegreeSymbol[]; labelKo: string }
  | { type: 'mode_equals'; mode: ScaleMode; labelKo: string }
  | { type: 'min_note_count'; minCount: number; labelKo: string }
  | { type: 'groove_not'; disallowedId: string; labelKo: string }
  | { type: 'arrangement_changed'; labelKo: string };

/**
 * 강 데이터의 마디 화음. 도수 문자열 하나(근음 위치, 마디 전체) 또는
 * 전위·마디 후반 화음(3·4박)을 함께 적은 객체다.
 */
export type LessonChordSpec =
  | DegreeSymbol
  | { degree: DegreeSymbol; inversion?: ChordInversion; halfDegree?: DegreeSymbol; halfInversion?: ChordInversion };

export function chordSpecToSlot(spec: LessonChordSpec, bar: number): ChordSlot {
  if (typeof spec === 'string') return { bar, degree: spec };
  const slot: ChordSlot = { bar, degree: spec.degree };
  if (spec.inversion) slot.inversion = spec.inversion;
  if (spec.halfDegree) slot.halfDegree = spec.halfDegree;
  if (spec.halfInversion) slot.halfInversion = spec.halfInversion;
  return slot;
}

export interface CompareDemo {
  id: string;
  labelKo: string;
  badgeKo: string;
  tone: 'good' | 'warn' | 'neutral';
  descKo: string;
  bpm: number;
  mode: ScaleMode;
  grooveId: string;
  chords: LessonChordSpec[];
  melody: NoteEvent[];
}

export interface TheoryPoint {
  headingKo: string;
  bodyKo: string;
  chips?: string[];
}

export interface LessonAnnotation {
  barLabelKo: string;
  textKo: string;
}

export interface BasicLessonInitialProject {
  bars?: 4 | 8;
  bpm?: number;
  mode?: ScaleMode;
  grooveId?: string;
  progressionId?: string;
  chordOverrides?: LessonChordSpec[];
  baked?: boolean;
  bakedMelody?: NoteEvent[];
}

export interface BasicLessonDefinition {
  id: string;
  order: number;
  unitId: string;
  unitTitleKo: string;
  unitDescKo: string;
  kindTagKo: BasicLessonKindTag;
  unlockedConceptKo: string;
  categoryKo: string;
  titleKo: string;
  subtitleKo: string;
  compareDemos: CompareDemo[];
  theoryPoints: TheoryPoint[];
  annotations?: LessonAnnotation[];
  workspaceKind: BasicLessonWorkspaceKind;
  pickBars?: number[];
  hidePickLabels?: boolean;
  /**
   * 0 보다 크면 '정답 확인'을 눌러야 채점하는 귀 훈련 강이다. 값은 구성음을 보여 주기 전까지의 확인 기회 수다.
   * 고르는 대로 정답이 표시되면 귀 대신 눈으로 풀게 되므로, 확인 전에는 맞고 틀림을 보이지 않는다.
   */
  earCheckAttempts?: number;
  showDurationPicker?: boolean;
  /** 피아노롤 편집 도구 범위. 기본은 드래그·추가·삭제만 보이는 'simple', 'full' 은 선택·배율·세기 레인까지 연다. */
  pianoRollTools?: 'simple' | 'full';
  goalSummaryKo: string;
  hintKo: string;
  initialProject: BasicLessonInitialProject;
  rules: BasicLessonRule[];
}

export interface BasicUnitGroup {
  unitId: string;
  unitTitleKo: string;
  unitDescKo: string;
  lessons: BasicLessonDefinition[];
}

export interface BasicLessonCheckResult {
  labelKo: string;
  passed: boolean;
}

export interface BasicLessonEvaluation {
  lessonId: string;
  passed: boolean;
  checks: BasicLessonCheckResult[];
  passedCount: number;
  totalCount: number;
}

export const BASIC_LESSONS = basicsRaw as BasicLessonDefinition[];

export function getBasicUnits(): BasicUnitGroup[] {
  const map = new Map<string, BasicUnitGroup>();
  for (const lesson of BASIC_LESSONS) {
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

export function getBasicLessonById(lessonId: string): BasicLessonDefinition {
  return BASIC_LESSONS.find((l) => l.id === lessonId) ?? BASIC_LESSONS[0];
}

/**
 * 강의 시작 곡. keyRoot 를 주면 그 키로 옮긴다(복습에서 코드 교체 강을 다른 키로 풀 때).
 * 음표가 있는 강은 설명이 C 장조 음 이름에 묶여 있으므로 옮기지 않는다.
 */
export function createBasicLessonProject(lessonId: string, keyRoot = 0): SongProject {
  const lesson = getBasicLessonById(lessonId);
  const init = lesson.initialProject;
  const base = createDefaultProject();

  const bars = init.bars ?? base.bars;
  const blocks: L1Blocks = {
    ...base.blocks,
    progressionId: init.progressionId ?? base.blocks.progressionId,
    grooveId: init.grooveId ?? base.blocks.grooveId,
  };

  const chords = init.chordOverrides
    ? init.chordOverrides.slice(0, bars).map((spec, bar) => chordSpecToSlot(spec, bar))
    : buildChordsFromProgression(blocks.progressionId, bars);

  return {
    ...base,
    keyRoot,
    bars,
    bpm: init.bpm ?? base.bpm,
    mode: init.mode ?? base.mode,
    activeLayer: 'L3',
    blocks,
    chain: {
      chords,
      modifiers: buildDefaultModifiers(),
    },
    baked: init.baked ?? true,
    bakedMelody: init.bakedMelody ? init.bakedMelody.map((n) => ({ ...n })) : [],
  };
}

export function compileCompareDemo(
  demo: CompareDemo,
  keyRoot = 0,
  chordInstrument: ChordInstrument = 'piano'
): CompiledSong {
  const base = createDefaultProject();
  const fullBars: 4 | 8 = demo.chords.length > 4 ? 8 : 4;
  const paddedChords = Array.from({ length: fullBars }, (_, bar) =>
    chordSpecToSlot(demo.chords[bar % demo.chords.length] ?? 'I', bar)
  );

  const proj: SongProject = {
    ...base,
    keyRoot,
    mode: demo.mode,
    bars: fullBars,
    bpm: demo.bpm,
    blocks: {
      ...base.blocks,
      grooveId: demo.grooveId,
    },
    chain: {
      chords: paddedChords,
      modifiers: buildDefaultModifiers(),
    },
    baked: true,
    bakedMelody: demo.melody.map((n) => ({ ...n })),
  };

  const compiled = compileSong(proj, chordInstrument);
  const targetBars = demo.chords.length;
  const totalSteps = targetBars * 16;

  return {
    bars: targetBars,
    totalSteps,
    resolvedChords: compiled.resolvedChords.slice(0, targetBars),
    resolvedHalfChords: compiled.resolvedHalfChords.slice(0, targetBars),
    chords: compiled.chords.filter((c) => c.step < totalSteps),
    bass: compiled.bass.filter((b) => b.step < totalSteps),
    pad: compiled.pad.filter((p) => p.step < totalSteps),
    drums: compiled.drums.filter((d) => d.step < totalSteps),
    melody: compiled.melody.filter((m) => m.step < totalSteps),
  };
}

function evaluateRule(
  lesson: BasicLessonDefinition,
  rule: BasicLessonRule,
  project: SongProject,
  compiled: CompiledSong,
  report: DiagnosisReport
): boolean {
  switch (rule.type) {
    case 'bar_downbeat_chord_tones':
      return rule.bars.every((barIdx) =>
        compiled.melody.some((n) => n.step === barIdx * 16 && n.role === 'chord_tone')
      );

    case 'no_issue':
      return !report.issues.some((i) => i.kind === rule.issueKind);

    case 'min_non_downbeat_scale_notes': {
      const scalePcs = new Set(getScalePitchClasses(project.keyRoot, project.mode));
      return (
        compiled.melody.filter(
          (n) =>
            n.step % 16 !== 0 &&
            n.role !== 'clash' &&
            (scalePcs.has(wrapPc(n.midi)) || n.role === 'chord_tone')
        ).length >= rule.minCount
      );
    }

    case 'min_notes_in_bar': {
      const scalePcs = new Set(getScalePitchClasses(project.keyRoot, project.mode));
      const barStart = rule.barIndex * 16;
      const barEnd = barStart + 16;
      return (
        compiled.melody.filter(
          (n) =>
            n.step >= barStart &&
            n.step < barEnd &&
            n.role !== 'clash' &&
            (scalePcs.has(wrapPc(n.midi)) || n.role === 'chord_tone')
        ).length >= rule.minCount
      );
    }

    case 'min_strong_beat_notes':
      return (
        compiled.melody.filter((n) => n.step % 8 === 0 && n.role === 'chord_tone').length >=
        rule.minCount
      );

    case 'min_syncopated_notes':
      return (
        compiled.melody.filter((n) => n.step % 4 === 2 && n.role !== 'clash').length >=
        rule.minCount
      );

    case 'min_distinct_durations':
      return new Set(compiled.melody.map((n) => n.duration)).size >= rule.minCount;

    case 'min_rest_ratio': {
      const soundSteps = compiled.melody.reduce((acc, n) => acc + n.duration, 0);
      return 1 - soundSteps / compiled.totalSteps >= rule.minRatio;
    }

    case 'last_note_pc': {
      if (compiled.melody.length === 0) return false;
      const last = compiled.melody[compiled.melody.length - 1];
      return rule.allowedPcs.includes(wrapPc(last.midi));
    }

    case 'bar_chord_degree':
      return compiled.resolvedChords[rule.barIndex]?.degree === rule.degree;

    case 'bar_chord_in': {
      const deg = compiled.resolvedChords[rule.barIndex]?.degree;
      return Boolean(deg && rule.allowedDegrees.includes(deg));
    }

    case 'mode_equals':
      return project.mode === rule.mode;

    case 'min_note_count':
      return compiled.melody.length >= rule.minCount;

    case 'groove_not':
      return project.blocks.grooveId !== rule.disallowedId;

    case 'arrangement_changed': {
      const initial = createBasicLessonProject(lesson.id);
      if (project.mode !== initial.mode) return true;
      const initDegrees = initial.chain.chords.map((c) => c.degree).join(',');
      const curDegrees = project.chain.chords.map((c) => c.degree).join(',');
      if (initDegrees !== curDegrees) return true;
      const sig = (notes: NoteEvent[]) =>
        notes.map((n) => `${n.step}:${n.midi}:${n.duration}`).join('|');
      return sig(project.bakedMelody) !== sig(initial.bakedMelody);
    }
  }
}

export function evaluateBasicLesson(
  lessonId: string,
  project: SongProject,
  compiled?: CompiledSong,
  report?: DiagnosisReport
): BasicLessonEvaluation {
  const lesson = getBasicLessonById(lessonId);
  const comp = compiled ?? compileSong(project);
  const rep = report ?? analyzeSong(comp, project);

  const checks: BasicLessonCheckResult[] = lesson.rules.map((rule) => ({
    labelKo: rule.labelKo,
    passed: evaluateRule(lesson, rule, project, comp, rep),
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

/** '정답 확인'을 눌러야 채점하는 귀 훈련 강인지. */
export function usesEarCheck(lesson: BasicLessonDefinition): boolean {
  return (lesson.earCheckAttempts ?? 0) > 0;
}

/** 채점할 때와 지금의 멜로디가 같은지 비교하는 서명. */
export function melodySignature(project: SongProject): string {
  return project.bakedMelody
    .map((n) => `${n.step}:${n.midi}:${n.duration}`)
    .sort()
    .join('|');
}

/** 음 고르기 강의 마디별 채점. 마디 첫 박 음이 그 마디 화음의 구성음이면 맞은 것이다. */
export function getPickBarResults(
  lesson: BasicLessonDefinition,
  compiled: CompiledSong
): Array<{ bar: number; correct: boolean }> {
  return (lesson.pickBars ?? [0, 1]).map((bar) => ({
    bar,
    correct: compiled.melody.some((n) => n.step === bar * 16 && n.role === 'chord_tone'),
  }));
}

export interface EarCheckState {
  attempts: number;
  /** 마지막으로 '정답 확인'을 눌렀을 때의 멜로디 서명. 그 뒤 멜로디를 바꾸면 다시 확인해야 한다. */
  submittedSignature: string | null;
}

export interface EarCheckView {
  attempts: number;
  maxAttempts: number;
  /** 지금 멜로디로 확인을 마쳤는지. */
  submitted: boolean;
  /** 확인 기회를 다 써서 구성음을 보여 주는 중인지(통과 전까지). */
  revealed: boolean;
  wrongBars: number[];
}

/**
 * 귀 훈련 강의 채점 결과를 화면용으로 정리한다. 확인 전에는 체크리스트를 모두 미통과로 가리고,
 * 확인한 멜로디가 그대로일 때만 실제 결과를 보인다.
 */
export function applyEarCheck(
  lesson: BasicLessonDefinition,
  project: SongProject,
  compiled: CompiledSong,
  evaluation: BasicLessonEvaluation,
  state: EarCheckState
): { evaluation: BasicLessonEvaluation; view: EarCheckView } {
  const maxAttempts = lesson.earCheckAttempts ?? 0;
  const submitted = state.submittedSignature !== null && state.submittedSignature === melodySignature(project);
  const shown: BasicLessonEvaluation = submitted
    ? evaluation
    : {
        ...evaluation,
        passed: false,
        passedCount: 0,
        checks: evaluation.checks.map((c) => ({ ...c, passed: false })),
      };
  const wrongBars = submitted ? getPickBarResults(lesson, compiled).filter((r) => !r.correct).map((r) => r.bar) : [];
  return {
    evaluation: shown,
    view: {
      attempts: state.attempts,
      maxAttempts,
      submitted,
      revealed: state.attempts >= maxAttempts && !shown.passed,
      wrongBars,
    },
  };
}

export interface BasicsReviewConfig {
  keyRoots: number[];
  earCheckAttempts: number;
}

/** 복습에서 다른 키로 옮겨 풀 수 있는 강인지(도수로만 채점하는 코드 교체 강). */
export function canTransposeForReview(lesson: BasicLessonDefinition): boolean {
  return lesson.workspaceKind === 'chord_swap';
}

/** 복습할 키. 옮길 수 없는 강은 C(0)를 그대로 쓴다. */
export function pickReviewKeyRoot(lesson: BasicLessonDefinition, config: BasicsReviewConfig, rand = Math.random): number {
  if (!canTransposeForReview(lesson) || config.keyRoots.length === 0) return 0;
  return config.keyRoots[Math.floor(rand() * config.keyRoots.length) % config.keyRoots.length];
}

/**
 * 복습용 강 정의. 같은 문제를 다시 외워 풀지 않도록 도움을 걷어 낸다:
 * 음 고르기 강은 라벨을 숨기고 '정답 확인'으로만 채점한다.
 */
export function buildReviewLesson(lesson: BasicLessonDefinition, config: BasicsReviewConfig): BasicLessonDefinition {
  if (lesson.workspaceKind !== 'chord_tone_pick') return lesson;
  return {
    ...lesson,
    hidePickLabels: true,
    earCheckAttempts: lesson.earCheckAttempts ?? config.earCheckAttempts,
  };
}
