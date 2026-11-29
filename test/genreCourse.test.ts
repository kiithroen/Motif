import { describe, expect, it } from 'vitest';
import { compileSong, duplicateAToBWithVariation, resizeProjectBars, unpackBlocksToChain } from '../src/core/compiler';
import {
  GENRE_COURSES,
  GENRE_LESSONS,
  type LessonRule,
  createLessonProject,
  evaluateLesson,
  getGenreCourseOfLesson,
  getLessonById,
  getLessonUnits,
  pickEarQuizTrack,
} from '../src/core/lesson';
import { PRESETS, type SongProject } from '../src/core/model';
import { buildSoloTrackMutes } from '../src/core/playbackControl';

type RuleOf<T extends LessonRule['type']> = Extract<LessonRule, { type: T }>;

function rulesOf<T extends LessonRule['type']>(lessonId: string, type: T): RuleOf<T>[] {
  return getLessonById(lessonId).rules.filter((r): r is RuleOf<T> => r.type === type);
}

function ruleOf<T extends LessonRule['type']>(lessonId: string, type: T): RuleOf<T> {
  const found = rulesOf(lessonId, type)[0];
  if (!found) throw new Error(`${lessonId} has no ${type} rule`);
  return found;
}

function passed(lessonId: string, project: SongProject, earQuizCorrect = 0): boolean {
  return evaluateLesson(lessonId, project, undefined, undefined, { earQuizCorrect }).passed;
}

function setGroove(project: SongProject, grooveId: string): void {
  project.blocks.grooveId = grooveId;
  const preset = PRESETS.grooves.find((g) => g.id === grooveId);
  if (preset) project.bpm = preset.defaultBpm;
}

describe('장르 실습 코스 데이터', () => {
  it('강 id 가 미션과 겹치지 않고 코스마다 순서가 1부터 이어진다', () => {
    const ids = new Set(GENRE_LESSONS.map((l) => l.id));
    expect(ids.size).toBe(GENRE_LESSONS.length);
    for (const course of GENRE_COURSES) {
      course.lessons.forEach((lesson, idx) => {
        expect(lesson.order).toBe(idx + 1);
        expect(getGenreCourseOfLesson(lesson.id)?.id).toBe(course.id);
      });
      expect(getLessonUnits(course.lessons).length).toBeGreaterThan(1);
    }
  });

  it('참조하는 그루브·진행·윤곽이 모두 프리셋에 있다', () => {
    const grooves = new Set(PRESETS.grooves.map((g) => g.id));
    const progressions = new Set(PRESETS.progressions.map((p) => p.id));
    const contours = new Set(PRESETS.contours.map((c) => c.id));
    for (const lesson of GENRE_LESSONS) {
      const b = lesson.initialProject.blocks ?? {};
      if (b.grooveId) expect(grooves.has(b.grooveId), lesson.id).toBe(true);
      if (b.progressionId) expect(progressions.has(b.progressionId), lesson.id).toBe(true);
      if (b.contourId) expect(contours.has(b.contourId), lesson.id).toBe(true);
      for (const rule of lesson.rules) {
        if (rule.type === 'groove_in') {
          for (const id of rule.allowedIds) expect(grooves.has(id), `${lesson.id}:${id}`).toBe(true);
        }
      }
    }
  });

  it('모든 강이 풀리지 않은 상태로 시작한다', () => {
    for (const lesson of GENRE_LESSONS) {
      const initial = createLessonProject(lesson.id);
      expect(passed(lesson.id, initial), `${lesson.id} should start unsolved`).toBe(false);
    }
  });
});

describe('8비트 게임 BGM 코스 풀이', () => {
  it('1강: 귀 훈련 정답 수와 펄스 음색 전환이 모두 필요하다', () => {
    const id = 'g01_channels';
    const need = ruleOf(id, 'ear_quiz_correct').minCount;
    const p = createLessonProject(id);
    expect(p.chiptuneMode).toBe(true);
    p.melodyInstrument = ruleOf(id, 'melody_instrument_in').allowedIds[0];
    expect(passed(id, p, need - 1)).toBe(false);
    expect(passed(id, p, need)).toBe(true);
  });

  it('2강: 칩튠 아르페지오 그루브와 템포 하한', () => {
    const id = 'g02_arpeggio';
    const p = createLessonProject(id);
    setGroove(p, ruleOf(id, 'groove_in').allowedIds[0]);
    p.bpm = (ruleOf(id, 'bpm_range').min ?? 0) - 2;
    expect(passed(id, p)).toBe(false);
    p.bpm = ruleOf(id, 'bpm_range').min ?? p.bpm;
    expect(passed(id, p)).toBe(true);
    p.chiptuneMode = false;
    expect(passed(id, p)).toBe(false);
  });

  it('3강: 드럼 시퀀서 칸을 규칙대로 찍어야 통과한다', () => {
    const id = 'g03_drum_steps';
    const p = createLessonProject(id);
    expect(p.baked).toBe(true);
    expect(p.bakedMelody.length).toBeGreaterThan(0);
    expect(p.activeLayer).toBe('L3');
    const drums = p.customDrums!;
    drums.snares = [...ruleOf(id, 'drum_steps_include').steps];
    expect(passed(id, p)).toBe(false);
    for (const rule of rulesOf(id, 'drum_min_hits')) {
      const steps = Array.from({ length: rule.minCount }, (_, i) => (i * 2) % 16);
      if (rule.kind === 'hat') drums.hats = steps;
      if (rule.kind === 'kick') drums.kicks = steps;
    }
    expect(passed(id, p)).toBe(true);
    drums.snares = drums.snares.slice(1);
    expect(passed(id, p)).toBe(false);
  });

  it('4강: 필인과 직접 찍은 베이스 음표', () => {
    const id = 'g04_fill_bass';
    const need = ruleOf(id, 'track_user_notes').minCount;
    const p = createLessonProject(id);
    p.customDrums = {
      kicks: [0],
      snares: [4, 12],
      hats: [],
      claps: [],
      fillEnabled: true,
      fillSteps: [{ kind: 'snare', step: 14 }],
    };
    const compiled = compileSong(p);
    p.bakedBass = compiled.bass.map((n) => ({ ...n }));
    for (let i = 0; i < need - 1; i++) {
      p.bakedBass.push({ id: `u${i}`, midi: 40, step: i * 4 + 1, duration: 1, velocity: 0.8, origin: 'user' });
    }
    expect(passed(id, p)).toBe(false);
    p.bakedBass.push({ id: 'last', midi: 52, step: 33, duration: 1, velocity: 0.8, origin: 'user' });
    expect(passed(id, p)).toBe(true);
    p.customDrums.fillEnabled = false;
    expect(passed(id, p)).toBe(false);
  });

  it('5강: 장조·8마디·중간 템포 마을 테마', () => {
    const id = 'g05_town';
    const p = createLessonProject(id);
    p.mode = ruleOf(id, 'mode_equals').mode;
    const resized = resizeProjectBars(p, ruleOf(id, 'bars_equals').bars);
    setGroove(resized, ruleOf(id, 'groove_in').allowedIds[0]);
    const range = ruleOf(id, 'bpm_range');
    resized.bpm = (range.max ?? 999) + 2;
    expect(passed(id, resized)).toBe(false);
    resized.bpm = range.min ?? resized.bpm;
    expect(passed(id, resized)).toBe(true);
  });

  it('6강: 마지막 마디 V 로 루프 턴어라운드', () => {
    const id = 'g06_shop_loop';
    const p = createLessonProject(id);
    const last = p.chain.chords[p.chain.chords.length - 1];
    last.degree = ruleOf(id, 'bar_chord_in').allowedDegrees[0];
    expect(passed(id, p)).toBe(true);
    p.chain.chords[0].degree = 'IV';
    expect(passed(id, p)).toBe(false);
  });

  it('7강: 16마디 A/B 대비와 B 파트 클라이맥스', () => {
    const id = 'g07_field_ab';
    const p = createLessonProject(id);
    const sixteen = resizeProjectBars(p, ruleOf(id, 'bars_equals').bars);
    sixteen.chain = unpackBlocksToChain(sixteen.blocks, sixteen.bars, sixteen.chain.modifiers);
    expect(passed(id, sixteen)).toBe(false);

    const need = ruleOf(id, 'section_contrast').minDiffBars;
    const contrasted = resizeProjectBars(p, 16);
    contrasted.chain = unpackBlocksToChain(contrasted.blocks, 16, contrasted.chain.modifiers);
    const swaps: Array<'IV' | 'ii' | 'iii' | 'V'> = ['ii', 'iii', 'IV', 'V'];
    for (let i = 0; i < need; i++) {
      const slot = contrasted.chain.chords[8 + i];
      slot.degree = swaps.find((d) => d !== contrasted.chain.chords[i].degree) ?? 'ii';
    }
    contrasted.chain.modifiers = contrasted.chain.modifiers.map((m) =>
      m.id === 'octave_lift' ? { ...m, enabled: true, amount: 0.8 } : m
    );
    expect(passed(id, contrasted)).toBe(true);

    const oneDiff = resizeProjectBars(p, 16);
    oneDiff.chain = unpackBlocksToChain(oneDiff.blocks, 16, oneDiff.chain.modifiers);
    oneDiff.chain.chords[8].degree = 'ii';
    oneDiff.chain.modifiers = contrasted.chain.modifiers.map((m) => ({ ...m }));
    expect(passed(id, oneDiff)).toBe(need <= 1);
  });

  it('7강: A→B 복제·변주 버튼 결과도 규칙 판정에 그대로 쓰인다', () => {
    const id = 'g07_field_ab';
    const sixteen = resizeProjectBars(createLessonProject(id), 16);
    const varied = duplicateAToBWithVariation(sixteen);
    const evaluation = evaluateLesson(id, varied);
    expect(evaluation.checks[0].passed).toBe(true);
  });

  it('8강: 단조·고템포·보스 드라이브', () => {
    const id = 'g08_boss';
    const p = createLessonProject(id);
    p.mode = ruleOf(id, 'mode_equals').mode;
    setGroove(p, ruleOf(id, 'groove_in').allowedIds[0]);
    p.bpm = (ruleOf(id, 'bpm_range').min ?? 0) - 2;
    expect(passed(id, p)).toBe(false);
    p.bpm = ruleOf(id, 'bpm_range').min ?? p.bpm;
    expect(passed(id, p)).toBe(true);
  });

  it('9강: 단조 ♭VI-♭VII 와 당김음 변형', () => {
    const id = 'g09_boss_tension';
    const p = createLessonProject(id);
    for (const rule of rulesOf(id, 'bar_chord_degree')) {
      p.chain.chords[rule.barIndex].degree = rule.degree;
    }
    expect(passed(id, p)).toBe(false);
    const modRule = ruleOf(id, 'modifier_enabled');
    p.chain.modifiers = p.chain.modifiers.map((m) =>
      m.id === modRule.modifierId ? { ...m, enabled: true, amount: 0.6 } : m
    );
    expect(passed(id, p)).toBe(true);
  });

  it('10강: 8비트 세트 끄고 어쿠스틱 음색으로', () => {
    const id = 'g10_timbre';
    const p = createLessonProject(id);
    p.chiptuneMode = false;
    expect(passed(id, p)).toBe(false);
    p.melodyInstrument = ruleOf(id, 'melody_instrument_in').allowedIds[0];
    expect(passed(id, p)).toBe(true);
  });

  it('11강: 여백 있는 그루브·느린 템포·낮은 반주 세기', () => {
    const id = 'g11_density';
    const p = createLessonProject(id);
    setGroove(p, ruleOf(id, 'groove_in').allowedIds[0]);
    p.bpm = Math.min(p.bpm, ruleOf(id, 'bpm_range').max ?? p.bpm);
    expect(passed(id, p)).toBe(false);
    p.blocks.energy = ruleOf(id, 'energy_max').max;
    expect(passed(id, p)).toBe(true);
  });

  it('12강: 굳은 음표 세기를 단계·폭 모두 벌려야 통과한다', () => {
    const id = 'g12_velocity';
    const p = createLessonProject(id);
    const base = getLessonById(id).initialProject.bakedVelocity!;
    expect(new Set(p.bakedMelody.map((n) => n.velocity))).toEqual(new Set([base]));

    const span = ruleOf(id, 'velocity_span_min').min;
    const levels = ruleOf(id, 'distinct_velocity_min').minCount;
    // 단계 수만 채우고 폭은 모자라게 한다.
    const narrow = (span * 0.6) / Math.max(1, levels - 1);
    p.bakedMelody = p.bakedMelody.map((n, i) => ({
      ...n,
      velocity: base + (i % levels) * narrow,
      origin: 'user' as const,
    }));
    expect(passed(id, p)).toBe(false);

    // 폭은 충분하지만 단계 수가 하나 모자라게 한다.
    const twoSteps = levels - 1;
    p.bakedMelody = p.bakedMelody.map((n, i) => ({
      ...n,
      velocity: i % twoSteps === 0 ? 0.3 : Math.min(1, 0.3 + span + 0.05),
    }));
    expect(passed(id, p)).toBe(false);

    const wide = (span + 0.05) / Math.max(1, levels - 1);
    p.bakedMelody = p.bakedMelody.map((n, i) => ({
      ...n,
      velocity: Math.min(1, 0.3 + (i % levels) * wide),
    }));
    expect(passed(id, p)).toBe(true);
  });
});

describe('채널 귀 훈련 도우미', () => {
  it('이전 문제와 다른 채널을 고르고 범위를 벗어나지 않는다', () => {
    const channels = GENRE_COURSES[0].earQuizChannels;
    for (const r of [0, 0.25, 0.5, 0.999]) {
      const picked = pickEarQuizTrack(channels, () => r, channels[0].track);
      expect(picked).not.toBe(channels[0].track);
      expect(channels.some((c) => c.track === picked)).toBe(true);
    }
    expect(pickEarQuizTrack(channels.slice(0, 1), () => 0.9, channels[0].track)).toBe(channels[0].track);
  });

  it('솔로 음소거는 고른 트랙만 남긴다', () => {
    const mutes = buildSoloTrackMutes('bass');
    expect(mutes).toEqual({ melody: true, chords: true, bass: false, drums: true, pad: true });
  });
});
