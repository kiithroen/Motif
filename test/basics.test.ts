import { describe, expect, it } from 'vitest';
import { analyzeSong } from '../src/core/analyzer';
import {
  BASIC_LESSONS,
  applyEarCheck,
  buildReviewLesson,
  compileCompareDemo,
  createBasicLessonProject,
  evaluateBasicLesson,
  getBasicLessonById,
  getBasicUnits,
  melodySignature,
  pickReviewKeyRoot,
  usesEarCheck,
} from '../src/core/basics';
import { PRESETS } from '../src/core/model';
import { compileSong } from '../src/core/compiler';
import { nearestChordTone } from '../src/core/theory';

describe('Basics 15-lesson curriculum (4 units: 4+4+3+4)', () => {
  it('organizes 15 lessons into 4 units, starts every lesson unsolved, and compiles all demos', () => {
    expect(BASIC_LESSONS).toHaveLength(15);
    const units = getBasicUnits();
    expect(units).toHaveLength(4);
    expect(units.map((u) => u.lessons.length)).toEqual([4, 4, 3, 4]);
    expect(BASIC_LESSONS.map((l) => l.order)).toEqual(BASIC_LESSONS.map((_, i) => i + 1));

    for (const lesson of BASIC_LESSONS) {
      const initial = createBasicLessonProject(lesson.id);
      expect(initial.baked).toBe(true);
      const initEval = evaluateBasicLesson(lesson.id, initial);
      expect(initEval.passed, `${lesson.id} should start unsolved`).toBe(false);

      expect(lesson.compareDemos).toHaveLength(2);
      for (const demo of lesson.compareDemos) {
        const compiled = compileCompareDemo(demo);
        expect(compiled.totalSteps).toBe(demo.chords.length * 16);
        expect(compiled.chords.length).toBeGreaterThan(0);
      }
    }
  });

  it('Unit 1 (1..4): chord tones, scale mode, blind ear drill & piano roll rescue', () => {
    // 1강: C, G
    const l1 = createBasicLessonProject('c1_chord_clash');
    l1.bakedMelody[0] = { ...l1.bakedMelody[0], midi: 64 };
    expect(evaluateBasicLesson('c1_chord_clash', l1).passed).toBe(false);
    l1.bakedMelody[1] = { ...l1.bakedMelody[1], midi: 67 };
    expect(evaluateBasicLesson('c1_chord_clash', l1).passed).toBe(true);

    // 2강: 음계 이탈음 2곳 교정
    const l2 = createBasicLessonProject('b02_scale_mode');
    l2.bakedMelody[1] = { ...l2.bakedMelody[1], midi: 67 }; // Bb4 -> G4 해결, F#4 남음
    expect(evaluateBasicLesson('b02_scale_mode', l2).passed).toBe(false);
    l2.bakedMelody[5] = { ...l2.bakedMelody[5], midi: 64 }; // F#4 -> E4 해결
    expect(evaluateBasicLesson('b02_scale_mode', l2).passed).toBe(true);

    // 3강: 라벨 숨김 귀 훈련 4마디
    const l3 = createBasicLessonProject('b03_ear_triads');
    expect(BASIC_LESSONS[2].hidePickLabels).toBe(true);
    l3.bakedMelody[0] = { ...l3.bakedMelody[0], midi: 64 };
    l3.bakedMelody[1] = { ...l3.bakedMelody[1], midi: 67 };
    expect(evaluateBasicLesson('b03_ear_triads', l3).passed).toBe(false);
    l3.bakedMelody[2] = { ...l3.bakedMelody[2], midi: 69 };
    l3.bakedMelody[3] = { ...l3.bakedMelody[3], midi: 65 };
    expect(evaluateBasicLesson('b03_ear_triads', l3).passed).toBe(true);

    // 4강: 피아노롤 첫 만남 충돌음 3곳 구출
    const l4 = createBasicLessonProject('b04_u1_review');
    l4.bakedMelody[0] = { ...l4.bakedMelody[0], midi: 64 };
    expect(evaluateBasicLesson('b04_u1_review', l4).passed).toBe(false);
    l4.bakedMelody[2] = { ...l4.bakedMelody[2], midi: 71 };
    l4.bakedMelody[6] = { ...l4.bakedMelody[6], midi: 65 };
    expect(evaluateBasicLesson('b04_u1_review', l4).passed).toBe(true);
  });

  it('teaches strong/weak beats before lessons that rely on them', () => {
    const orderOf = (id: string) => getBasicLessonById(id).order;
    // 뼈대(첫 박)·경과음(약박) 강보다 박자 강이 먼저 온다.
    expect(orderOf('b08_meter_beats')).toBeLessThan(orderOf('c2_skeleton'));
    expect(orderOf('b08_meter_beats')).toBeLessThan(orderOf('c3_passing_step'));
    expect(getBasicLessonById('b08_meter_beats').unitId).toBe(getBasicLessonById('c3_passing_step').unitId);
  });

  it('Unit 2 (5..8): meter, skeleton, passing/tension & Twinkle leap compensation', () => {
    // 5강: 뼈대 4음
    const l5 = createBasicLessonProject('c2_skeleton');
    l5.bakedMelody = [
      { id: 's1', midi: 64, step: 0, duration: 8, velocity: 0.8 },
      { id: 's2', midi: 67, step: 16, duration: 8, velocity: 0.8 },
      { id: 's3', midi: 72, step: 32, duration: 8, velocity: 0.8 },
    ];
    expect(evaluateBasicLesson('c2_skeleton', l5).passed).toBe(false);
    l5.bakedMelody.push({ id: 's4', midi: 65, step: 48, duration: 8, velocity: 0.8 });
    expect(evaluateBasicLesson('c2_skeleton', l5).passed).toBe(true);

    // 6강: 계단 연결음 + 긴장음 3개 이상
    const l6 = createBasicLessonProject('c3_passing_step');
    l6.bakedMelody.push(
      { id: 'p1', midi: 65, step: 10, duration: 2, velocity: 0.75 },
      { id: 'p2', midi: 69, step: 22, duration: 2, velocity: 0.75 }
    );
    expect(evaluateBasicLesson('c3_passing_step', l6).passed).toBe(false);
    l6.bakedMelody.push({ id: 'p3', midi: 71, step: 26, duration: 2, velocity: 0.75 });
    expect(evaluateBasicLesson('c3_passing_step', l6).passed).toBe(true);

    // 7강: 작은 별 3마디 계단 하강 채우기 (min_notes_in_bar)
    const l7 = createBasicLessonProject('b07_twinkle_leap');
    l7.bakedMelody.push({ id: 'tw_8', midi: 65, step: 32, duration: 4, velocity: 0.82 });
    expect(evaluateBasicLesson('b07_twinkle_leap', l7).passed).toBe(false);
    l7.bakedMelody.push({ id: 'tw_10', midi: 64, step: 42, duration: 4, velocity: 0.82 });
    expect(evaluateBasicLesson('b07_twinkle_leap', l7).passed).toBe(true);
  });

  it('Unit 3 (9..11) plus meter: rhythm/rest, syncopation & Ode cadence', () => {
    // 8강: 4/4 강박 6개 이상 (min_strong_beat_notes)
    const l8 = createBasicLessonProject('b08_meter_beats');
    l8.bakedMelody.push({ id: 'b3_1', midi: 67, step: 8, duration: 4, velocity: 0.82 }); // 5 strong beats
    expect(evaluateBasicLesson('b08_meter_beats', l8).passed).toBe(false);
    l8.bakedMelody.push({ id: 'b3_2', midi: 71, step: 24, duration: 4, velocity: 0.82 }); // 6 strong beats
    expect(evaluateBasicLesson('b08_meter_beats', l8).passed).toBe(true);

    // 9강: 음표 길이 2종류 이상 + 쉼표 20% 이상
    const l9 = createBasicLessonProject('c4_rhythm_rest');
    l9.bakedMelody.pop(); // 12.5% rest -> fail
    expect(evaluateBasicLesson('c4_rhythm_rest', l9).passed).toBe(false);
    l9.bakedMelody.pop(); // 25% rest
    l9.bakedMelody[0] = { ...l9.bakedMelody[0], duration: 4 };
    expect(evaluateBasicLesson('c4_rhythm_rest', l9).passed).toBe(true);

    // 10강: 당김음 2개 이상 (min_syncopated_notes)
    const l10 = createBasicLessonProject('b10_syncopation');
    l10.bakedMelody[1] = { ...l10.bakedMelody[1], step: 6 }; // 1개만 앞당김
    expect(evaluateBasicLesson('b10_syncopation', l10).passed).toBe(false);
    l10.bakedMelody[3] = { ...l10.bakedMelody[3], step: 22 }; // 2개 앞당김
    expect(evaluateBasicLesson('b10_syncopation', l10).passed).toBe(true);

    // 11강: 베토벤 환희의 송가
    const l11 = createBasicLessonProject('c5_ode_cadence');
    l11.bakedMelody[l11.bakedMelody.length - 1] = {
      ...l11.bakedMelody[l11.bakedMelody.length - 1],
      midi: 71,
    };
    expect(evaluateBasicLesson('c5_ode_cadence', l11).passed).toBe(false);
    l11.bakedMelody[l11.bakedMelody.length - 1] = {
      ...l11.bakedMelody[l11.bakedMelody.length - 1],
      midi: 60,
    };
    expect(evaluateBasicLesson('c5_ode_cadence', l11).passed).toBe(true);
  });

  it('Unit 4 (12..15): harmonic functions, chord colors, minor melody & Canon graduation', () => {
    // 12강: I - IV - V7 - I
    const l12 = createBasicLessonProject('b12_harmonic_function');
    l12.chain.chords[1].degree = 'IV';
    expect(evaluateBasicLesson('b12_harmonic_function', l12).passed).toBe(false);
    l12.chain.chords[2].degree = 'V7';
    expect(evaluateBasicLesson('b12_harmonic_function', l12).passed).toBe(true);

    // 13강: 대리화음 vi 시작 + 차용화음 iv
    const l13 = createBasicLessonProject('c6_chord_color');
    l13.chain.chords[0].degree = 'vi';
    expect(evaluateBasicLesson('c6_chord_color', l13).passed).toBe(false);
    l13.chain.chords[3].degree = 'iv';
    expect(evaluateBasicLesson('c6_chord_color', l13).passed).toBe(true);

    // 14강: 단조 i-iv-V-i 멜로디. V 의 '시'(음계 밖이지만 구성음)는 허용한다.
    const l14 = createBasicLessonProject('b14_minor_melody');
    expect(l14.mode).toBe('minor');
    const minorChords = compileSong(l14).resolvedChords;
    const third = (bar: number) => nearestChordTone(64, minorChords[bar]); // 각 화음에서 미4 근처 구성음
    l14.bakedMelody.push(
      { id: 'm2', midi: third(1), step: 16, duration: 8, velocity: 0.8 },
      { id: 'm3', midi: 71, step: 32, duration: 8, velocity: 0.8 }
    );
    expect(minorChords[2].pitchClasses).toContain(11);
    expect(evaluateBasicLesson('b14_minor_melody', l14).passed).toBe(false);
    l14.bakedMelody.push({ id: 'm4', midi: 72, step: 48, duration: 16, velocity: 0.8 });
    const res14 = evaluateBasicLesson('b14_minor_melody', l14);
    expect(res14.passed, JSON.stringify(res14.checks)).toBe(true);

    // 15강: 캐논 진행 위에 빈 멜로디부터 직접 쓰는 졸업 과제
    const l15 = createBasicLessonProject('c7_canon_graduation');
    expect(l15.bakedMelody).toHaveLength(0);
    const canonChords = compileSong(l15).resolvedChords;
    let prev = 76;
    const skeleton = canonChords.map((chord, bar) => {
      prev = nearestChordTone(prev, chord, 60, 84);
      return { id: `g${bar}`, midi: prev, step: bar * 16, duration: 8, velocity: 0.8 };
    });
    l15.bakedMelody = skeleton.map((n) => ({ ...n }));
    l15.blocks.grooveId = 'strum_8beat';
    expect(evaluateBasicLesson('c7_canon_graduation', l15).passed).toBe(false); // 연결음·길이 변화 없음
    // 뼈대 사이 약박(3박)에 같은 화음 구성음을 짧게 넣는다.
    for (let bar = 0; bar < 4; bar++) {
      l15.bakedMelody.push({ id: `p${bar}`, midi: skeleton[bar].midi, step: bar * 16 + 10, duration: 2, velocity: 0.7 });
    }
    const res15 = evaluateBasicLesson('c7_canon_graduation', l15);
    expect(res15.passed, JSON.stringify(res15.checks)).toBe(true);
  });

  it('keeps classical examples harmonically faithful (chord tones under the melody, real cadences, stepwise Canon bass)', () => {
    // 작은 별·환희의 송가 완성 예시(B)는 멜로디에 충돌음이 없고 마디 첫 박은 코드톤이다.
    // 작은 별은 화음이 2박마다 바뀌므로 3박 음도 코드톤이어야 한다.
    for (const [id, strongStep] of [
      ['b07_twinkle_leap', 8],
      ['c5_ode_cadence', 16],
    ] as const) {
      const compiled = compileCompareDemo(getBasicLessonById(id).compareDemos[1]);
      expect(compiled.melody.filter((n) => n.role === 'clash'), `${id} demo B clash`).toHaveLength(0);
      const offStrong = compiled.melody.filter((n) => n.step % strongStep === 0 && n.role !== 'chord_tone');
      expect(offStrong.map((n) => n.step), `${id} strong-beat chord tones`).toEqual([]);
    }

    // 환희의 송가: 과제 곡은 V→I 로 돌아온 4마디에서 끝음만 열려 있고, 그 밖에는 충돌이 없다.
    const ode = createBasicLessonProject('c5_ode_cadence');
    const odeCompiled = compileSong(ode);
    expect(odeCompiled.melody.filter((n) => n.role === 'clash')).toHaveLength(0);
    expect(odeCompiled.resolvedChords[3].degree).toBe('V');
    expect(odeCompiled.resolvedHalfChords[3]?.degree).toBe('I');
    expect(analyzeSong(odeCompiled, ode).issues.some((i) => i.kind === 'weak_cadence')).toBe(true);
    // 질문(A)은 V 에서 멈춘다.
    const question = getBasicLessonById('c5_ode_cadence').compareDemos[0];
    expect(compileCompareDemo(question).resolvedHalfChords[3]?.degree).toBe('V');

    // 캐논: 1~6마디 베이스가 한 계단(1~2반음)씩 내려간다.
    const canon = compileSong(createBasicLessonProject('c7_canon_graduation'));
    const bassPcs = canon.resolvedChords.map((c) => ((c.bassMidi % 12) + 12) % 12);
    for (let bar = 1; bar < 6; bar++) {
      const down = (bassPcs[bar - 1] - bassPcs[bar] + 12) % 12;
      expect(down === 1 || down === 2, `canon bass bar ${bar + 1}`).toBe(true);
    }

    // 13강: 대리화음은 같은 '집' 계열만 인정한다(Dm 은 '산책' 계열).
    const l13 = createBasicLessonProject('c6_chord_color');
    l13.chain.chords[0].degree = 'ii';
    l13.chain.chords[3].degree = 'iv';
    expect(evaluateBasicLesson('c6_chord_color', l13).passed).toBe(false);
  });

  it('grades the blind ear drill only on submit and reveals chord tones after the allowed attempts', () => {
    const lesson = getBasicLessonById('b03_ear_triads');
    expect(usesEarCheck(lesson)).toBe(true);
    const max = lesson.earCheckAttempts!;
    const run = (project: ReturnType<typeof createBasicLessonProject>, attempts: number, submitted: string | null) => {
      const compiled = compileSong(project);
      return applyEarCheck(lesson, project, compiled, evaluateBasicLesson(lesson.id, project, compiled), {
        attempts,
        submittedSignature: submitted,
      });
    };

    const solved = createBasicLessonProject(lesson.id);
    [64, 67, 69, 65].forEach((midi, i) => {
      solved.bakedMelody[i] = { ...solved.bakedMelody[i], midi };
    });
    // 정답이어도 확인 전에는 통과도, 맞은 항목도 보이지 않는다.
    const before = run(solved, 0, null);
    expect(before.evaluation.passed).toBe(false);
    expect(before.evaluation.checks.every((c) => !c.passed)).toBe(true);
    // 확인하면 통과한다.
    expect(run(solved, 1, melodySignature(solved)).evaluation.passed).toBe(true);

    // 틀린 마디만 알려 주고, 확인 뒤 멜로디를 바꾸면 다시 확인해야 한다.
    const partial = createBasicLessonProject(lesson.id);
    partial.bakedMelody[0] = { ...partial.bakedMelody[0], midi: 64 };
    const sig = melodySignature(partial);
    const checked = run(partial, 1, sig);
    expect(checked.view.wrongBars).toEqual([1, 2, 3]);
    expect(checked.view.revealed).toBe(false);
    partial.bakedMelody[1] = { ...partial.bakedMelody[1], midi: 67 };
    expect(run(partial, 1, sig).view.submitted).toBe(false);

    // 기회를 다 쓰면 구성음을 보여 준다(통과 전까지).
    expect(run(partial, max, melodySignature(partial)).view.revealed).toBe(true);
    expect(run(solved, max, melodySignature(solved)).view.revealed).toBe(false);
  });

  it('reviews completed lessons with less scaffolding: blind picking and chord swaps in another key', () => {
    const cfg = PRESETS.basicsReview;
    // 음 고르기 강은 복습에서 귀로만 풀고 '정답 확인'으로 채점한다.
    const pickReview = buildReviewLesson(getBasicLessonById('c1_chord_clash'), cfg);
    expect(pickReview.hidePickLabels).toBe(true);
    expect(usesEarCheck(pickReview)).toBe(true);
    // 음표가 있는 강은 설명이 C 장조 음 이름에 묶여 있어 옮기지 않는다.
    expect(pickReviewKeyRoot(getBasicLessonById('c2_skeleton'), cfg, () => 0.5)).toBe(0);

    // 코드 교체 강은 다른 키로 옮겨도 도수로 채점되어 그대로 풀린다.
    const swap = getBasicLessonById('b12_harmonic_function');
    const keyRoot = pickReviewKeyRoot(swap, cfg, () => 0);
    expect(cfg.keyRoots).toContain(keyRoot);
    expect(keyRoot).not.toBe(0);
    const moved = createBasicLessonProject(swap.id, keyRoot);
    expect(moved.keyRoot).toBe(keyRoot);
    expect(evaluateBasicLesson(swap.id, moved).passed).toBe(false);
    moved.chain.chords[1].degree = 'IV';
    moved.chain.chords[2].degree = 'V7';
    expect(evaluateBasicLesson(swap.id, moved).passed).toBe(true);
  });
});
