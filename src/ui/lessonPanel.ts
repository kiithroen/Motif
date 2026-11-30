import {
  type EarQuizChannel,
  type GenreCourseDefinition,
  LESSONS,
  type LessonDefinition,
  type LessonEvaluation,
  type LessonKindTag,
  getLessonUnits,
} from '../core/lesson';
import type { TrackKey } from '../core/model';

/** 미션형 코스(실전 미션·장르 실습) 목차와 배너가 공유하는 표시 설정. */
export interface LessonTrackView {
  lessons: LessonDefinition[];
  nounKo: string;
  heroBadgeKo: string;
  heroTitleKo: string;
  heroSubtitleKo: string;
}

export const MISSION_TRACK_VIEW: LessonTrackView = {
  lessons: LESSONS,
  nounKo: '미션',
  heroBadgeKo: `실전 미션 커리큘럼 · 4유닛 ${LESSONS.length}강`,
  heroTitleKo: 'L1 블록 → L2 변형 체인 → L3 피아노롤 & 이론 코치 실전',
  heroSubtitleKo: `기초 원리를 실제 작곡 샌드박스에 적용해 본다. 블록 조합부터 8마디 조바꿈까지 ${LESSONS.length}개 미션으로 손에 익혀 보자.`,
};

export function buildGenreTrackView(course: GenreCourseDefinition): LessonTrackView {
  const unitCount = getLessonUnits(course.lessons).length;
  return {
    lessons: course.lessons,
    nounKo: '실습',
    heroBadgeKo: `${course.badgeKo} · ${unitCount}유닛 ${course.lessons.length}강`,
    heroTitleKo: course.heroTitleKo,
    heroSubtitleKo: course.heroSubtitleKo,
  };
}

export interface LessonMapCallbacks {
  onStartLesson: (lessonId: string) => void;
  onResumeActive: () => void;
  onReviewRandomCompleted: () => void;
}

export interface LessonPanelCallbacks {
  onBackToMap: () => void;
  onPrevLesson: () => void;
  onNextLesson: () => void;
  onToggleHint: () => void;
  onResetLesson: () => void;
  onExitToFree: () => void;
  onSendToFree?: () => void;
  /** 완료 배너: 강을 처음 열었을 때의 곡을 한 번 들려준다. */
  onPlayInitial?: () => void;
  /** 완료 배너: 지금 내 곡을 처음부터 들려준다. */
  onPlayMine?: () => void;
  onEarQuizSolo?: (track: TrackKey | null) => void;
  onEarQuizAsk?: () => void;
  onEarQuizAnswer?: (track: TrackKey) => void;
}

export interface EarQuizViewState {
  channels: EarQuizChannel[];
  correct: number;
  required: number;
  questionTrack: TrackKey | null;
  soloTrack: TrackKey | null;
  feedback: { kind: 'correct' | 'wrong'; answerLabelKo: string } | null;
}

export interface LessonBannerOptions {
  track?: LessonTrackView;
  earQuiz?: EarQuizViewState;
}

function kindBadgeClass(tag: LessonKindTag): string {
  if (tag === '개념') return 'concept';
  if (tag === '반복') return 'drill';
  if (tag === '클래식') return 'classic';
  return 'review';
}

export function renderLessonCourseMap(
  container: HTMLElement,
  completedIds: ReadonlySet<string>,
  activeLessonId: string,
  callbacks: LessonMapCallbacks,
  track: LessonTrackView = MISSION_TRACK_VIEW
): void {
  const lessons = track.lessons;
  const units = getLessonUnits(lessons);
  const totalCount = lessons.length;
  const doneCount = lessons.filter((l) => completedIds.has(l.id)).length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const activeLesson =
    (completedIds.has(activeLessonId)
      ? lessons.find((l) => !completedIds.has(l.id))
      : undefined) ??
    lessons.find((l) => l.id === activeLessonId) ??
    lessons[0];

  const unitsHtml = units
    .map((unit) => {
      const unitDone = unit.lessons.filter((l) => completedIds.has(l.id)).length;
      const unitPct = Math.round((unitDone / unit.lessons.length) * 100);
      const rowsHtml = unit.lessons
        .map((lesson) => {
          const isDone = completedIds.has(lesson.id);
          const isCurrent = lesson.id === activeLesson.id;
          return `
            <button class="unit-lesson-row${isDone ? ' done' : ''}${isCurrent ? ' current' : ''}" data-start-mission="${lesson.id}" type="button">
              <span class="unit-lesson-num">${isDone ? '✓' : lesson.order}</span>
              <span class="unit-lesson-main">
                <strong>${lesson.order}강. ${lesson.titleKo}</strong>
                <span>${lesson.unlockedConceptKo}</span>
              </span>
              <span class="kind-badge ${kindBadgeClass(lesson.kindTagKo)}">${lesson.kindTagKo}</span>
            </button>
          `;
        })
        .join('');

      return `
        <section class="unit-card">
          <div class="unit-card-head">
            <div>
              <h3>${unit.unitTitleKo}</h3>
              <p>${unit.unitDescKo}</p>
            </div>
            <span class="unit-count-badge">${unitDone} / ${unit.lessons.length}</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${unitPct}%"></div></div>
          <div class="unit-lesson-list">${rowsHtml}</div>
        </section>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="learn-shell">
      <section class="course-map-hero">
        <div class="course-hero-info">
          <div class="lesson-stage-badge">${track.heroBadgeKo}</div>
          <h1 class="learn-title" style="margin-top:6px;">${track.heroTitleKo}</h1>
          <p class="learn-subtitle">${track.heroSubtitleKo}</p>
          <div class="course-hero-progress">
            <div class="progress-track" style="flex:1;"><div class="progress-fill" style="width:${pct}%"></div></div>
            <strong>${doneCount} / ${totalCount}강 완료 (${pct}%)</strong>
          </div>
        </div>
        <div class="course-hero-actions">
          <button class="btn btn-primary" id="btn-mission-resume" type="button">이어서 도전하기 (${activeLesson.order}강)</button>
          <button class="btn" id="btn-mission-review" type="button"${doneCount === 0 ? ' disabled' : ''}>완료한 ${track.nounKo} 랜덤 복습</button>
        </div>
      </section>

      <div class="unit-grid">${unitsHtml}</div>
    </div>
  `;

  container.querySelector('#btn-mission-resume')?.addEventListener('click', () => {
    callbacks.onStartLesson(activeLesson.id);
  });
  container.querySelector('#btn-mission-review')?.addEventListener('click', callbacks.onReviewRandomCompleted);
  container.querySelectorAll<HTMLButtonElement>('[data-start-mission]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.startMission;
      if (id) callbacks.onStartLesson(id);
    });
  });
}

function renderEarQuiz(state: EarQuizViewState): string {
  const soloChips = state.channels
    .map(
      (ch) =>
        `<button class="btn btn-chip${state.soloTrack === ch.track ? ' active' : ''}" data-ear-solo="${ch.track}" type="button" title="${ch.descKo}">${ch.labelKo}</button>`
    )
    .join('');
  const answerButtons = state.channels
    .map(
      (ch) =>
        `<button class="btn ear-quiz-answer" data-ear-answer="${ch.track}" type="button"${state.questionTrack ? '' : ' disabled'}>${ch.labelKo}</button>`
    )
    .join('');
  const descList = state.channels
    .map((ch) => `<li><strong>${ch.labelKo}</strong> ${ch.descKo}</li>`)
    .join('');

  let statusHtml: string;
  if (state.feedback?.kind === 'correct') {
    statusHtml = `<span class="ear-quiz-status good">정답! ${state.feedback.answerLabelKo} 소리였다.</span>`;
  } else if (state.feedback?.kind === 'wrong') {
    statusHtml = `<span class="ear-quiz-status warn">아쉽다. 방금 소리는 ${state.feedback.answerLabelKo}였다.</span>`;
  } else if (state.questionTrack) {
    statusHtml = `<span class="ear-quiz-status">어떤 채널 소리일까? 아래에서 골라 보자.</span>`;
  } else {
    statusHtml = `<span class="ear-quiz-status">'문제 듣기'를 누르면 채널 하나만 골라 들려준다.</span>`;
  }

  return `
    <div class="ear-quiz">
      <div class="ear-quiz-head">
        <strong>채널 귀 훈련</strong>
        <span class="ear-quiz-score">${Math.min(state.correct, state.required)} / ${state.required} 정답</span>
      </div>
      <ul class="ear-quiz-desc">${descList}</ul>
      <div class="controls-row ear-quiz-row">
        <span class="ear-quiz-label">솔로 듣기</span>
        ${soloChips}
        <button class="btn btn-chip${state.soloTrack === null && !state.questionTrack ? ' active' : ''}" data-ear-solo="all" type="button">전체 듣기</button>
      </div>
      <div class="controls-row ear-quiz-row">
        <button class="btn btn-primary" id="btn-ear-ask" type="button">${state.questionTrack ? '다시 듣기' : '문제 듣기'}</button>
        ${statusHtml}
      </div>
      <div class="ear-quiz-answers">${answerButtons}</div>
    </div>
  `;
}

export function renderLessonBanner(
  container: HTMLElement,
  lesson: LessonDefinition,
  evaluation: LessonEvaluation,
  showHint: boolean,
  callbacks: LessonPanelCallbacks,
  options: LessonBannerOptions = {}
): void {
  const track = options.track ?? MISSION_TRACK_VIEW;
  const lessons = track.lessons;
  const noun = track.nounKo;
  const isFirstLesson = lesson.order <= 1;
  const isLastLesson = lesson.order >= lessons.length;
  const canSendToFree = Boolean(callbacks.onSendToFree);

  const checklistHtml = evaluation.checks
    .map(
      (chk) => `
      <li class="lesson-check-item${chk.passed ? ' passed' : ''}">
        <span class="lesson-check-icon">${chk.passed ? '✓' : '○'}</span>
        <span>${chk.labelKo}</span>
      </li>
    `
    )
    .join('');

  let finishButtonHtml: string;
  if (!isLastLesson) {
    finishButtonHtml = `<button class="btn btn-primary" id="btn-lesson-next-pass" type="button">다음 ${noun} →</button>`;
  } else if (canSendToFree) {
    finishButtonHtml = `<button class="btn btn-primary" id="btn-lesson-send-free-pass" type="button">자유 스케치 슬롯으로 보내기 →</button>`;
  } else {
    finishButtonHtml = `<button class="btn btn-primary" id="btn-lesson-finish" type="button">자유 스케치로 이동 →</button>`;
  }

  const passedBarHtml = evaluation.passed
    ? `
      <div class="lesson-passed-bar">
        <span><strong>${noun} 완료!</strong> 처음 상태와 내 곡을 번갈아 들으며 무엇이 달라졌는지 귀로 확인해 보자.</span>
        <div class="controls-row">
          <button class="btn" id="btn-lesson-play-initial" type="button">▶ 처음 상태 듣기</button>
          <button class="btn" id="btn-lesson-play-mine" type="button">▶ 내 곡 듣기</button>
          ${finishButtonHtml}
        </div>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="lesson-nav-inline">
      <div class="controls-row">
        <button class="btn btn-chip" id="btn-lesson-map" type="button">← ${noun} 목차로</button>
        <span class="lesson-stage-badge">${lesson.unitTitleKo}</span>
        <span class="kind-badge ${kindBadgeClass(lesson.kindTagKo)}">${lesson.kindTagKo}</span>
        <span class="concept-unlock-chip">이번 ${noun} 핵심: ${lesson.unlockedConceptKo}</span>
      </div>
      <div class="controls-row">
        <span class="lesson-progress-text">${lesson.order}강 / ${lessons.length}강 · ${evaluation.passedCount}/${evaluation.totalCount} 조건</span>
        <button class="btn btn-chip" id="btn-lesson-prev" type="button"${isFirstLesson ? ' disabled' : ''}>◀ 이전</button>
        <button class="btn btn-chip" id="btn-lesson-next" type="button"${isLastLesson ? ' disabled' : ''}>다음 ▶</button>
      </div>
    </div>
    <div class="lesson-body">
      <div class="lesson-info">
        <h2 class="lesson-title">${lesson.order}. ${lesson.titleKo}</h2>
        <p class="lesson-goal">${lesson.goalSummaryKo}</p>
        <p class="lesson-why"><strong>왜 중요할까?</strong> ${lesson.whyKo}</p>
        ${showHint ? `<div class="lesson-hint"><strong>힌트:</strong> ${lesson.hintKo}</div>` : ''}
      </div>
      <div class="lesson-side">
        <ul class="lesson-checklist">${checklistHtml}</ul>
        <div class="lesson-actions">
          <button class="btn btn-chip" id="btn-lesson-hint" type="button">${showHint ? '힌트 숨기기' : '힌트 보기'}</button>
          <button class="btn btn-chip" id="btn-lesson-reset" type="button">퍼즐 초기화</button>
          ${canSendToFree ? `<button class="btn btn-chip" id="btn-lesson-send-free" type="button" title="지금 곡을 새 자유 스케치 슬롯으로 복사해 이어 다듬는다">자유 스케치 슬롯으로 보내기</button>` : ''}
        </div>
      </div>
    </div>
    ${options.earQuiz ? renderEarQuiz(options.earQuiz) : ''}
    ${passedBarHtml}
  `;

  container.querySelector('#btn-lesson-map')?.addEventListener('click', callbacks.onBackToMap);
  container.querySelector('#btn-lesson-prev')?.addEventListener('click', callbacks.onPrevLesson);
  container.querySelector('#btn-lesson-next')?.addEventListener('click', callbacks.onNextLesson);
  container.querySelector('#btn-lesson-next-pass')?.addEventListener('click', callbacks.onNextLesson);
  container.querySelector('#btn-lesson-hint')?.addEventListener('click', callbacks.onToggleHint);
  container.querySelector('#btn-lesson-reset')?.addEventListener('click', callbacks.onResetLesson);
  container.querySelector('#btn-lesson-finish')?.addEventListener('click', callbacks.onExitToFree);
  container.querySelector('#btn-lesson-play-initial')?.addEventListener('click', () => callbacks.onPlayInitial?.());
  container.querySelector('#btn-lesson-play-mine')?.addEventListener('click', () => callbacks.onPlayMine?.());
  if (callbacks.onSendToFree) {
    const send = callbacks.onSendToFree;
    container.querySelector('#btn-lesson-send-free')?.addEventListener('click', send);
    container.querySelector('#btn-lesson-send-free-pass')?.addEventListener('click', send);
  }

  container.querySelectorAll<HTMLButtonElement>('[data-ear-solo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.dataset.earSolo;
      callbacks.onEarQuizSolo?.(value === 'all' || !value ? null : (value as TrackKey));
    });
  });
  container.querySelector('#btn-ear-ask')?.addEventListener('click', () => callbacks.onEarQuizAsk?.());
  container.querySelectorAll<HTMLButtonElement>('[data-ear-answer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.dataset.earAnswer;
      if (value) callbacks.onEarQuizAnswer?.(value as TrackKey);
    });
  });
}
