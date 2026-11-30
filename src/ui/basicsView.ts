import {
  type EarCheckView,
  BASIC_LESSONS,
  type BasicLessonDefinition,
  type BasicLessonEvaluation,
  type BasicLessonKindTag,
  type CompareDemo,
  getBasicUnits,
} from '../core/basics';
import type { CompiledSong } from '../core/compiler';
import { PRESETS, type ChordInstrument, type SongProject, cloneProject } from '../core/model';
import type { LoopBarRange } from '../core/playbackControl';
import {
  type DegreeSymbol,
  type ResolvedChord,
  classifyPitch,
  degreeLabel,
  keyUsesFlats,
  koreanNoteName,
  resolveChord,
  wrapPc,
} from '../core/theory';
import { buildChordVisualSvg } from './guitarStrip';
import { renderFocusedPianoRoll } from './layers';

export interface BasicsMapCallbacks {
  onStartLesson: (lessonId: string) => void;
  onResumeActive: () => void;
  onReviewRandomCompleted: () => void;
}

export interface BasicsViewState {
  completedIds: ReadonlySet<string>;
  activeStep: number;
  isPlaying: boolean;
  showHint: boolean;
  canUndo: boolean;
  selectedDuration: number;
  selectedPickBar: number;
  chordView: ChordInstrument;
  loopRange?: LoopBarRange | null;
  /** '정답 확인'으로 채점하는 귀 훈련 강의 상태. */
  earCheck?: EarCheckView;
  /** 랜덤 복습으로 연 강이면 값이 있다. keyLabel 은 다른 키로 옮겼을 때의 조 이름이다. */
  review?: { keyLabel: string | null };
}

export interface BasicsViewCallbacks {
  onBackToMap: () => void;
  onPrevLesson: () => void;
  onNextLesson: () => void;
  onPlayDemo: (demo: CompareDemo) => void;
  onTogglePlay: () => void;
  onUndo: () => void;
  onToggleHint: () => void;
  onReset: () => void;
  onSelectDuration: (steps: number) => void;
  onSelectPickBar: (barIdx: number) => void;
  onProjectChange: (next: SongProject) => void;
  onAuditionPitch: (midi: number) => void;
  onAuditionChordWithNote: (voicingMidi: number[], midi: number) => void;
  onAuditionChord: (chord: ResolvedChord) => void;
  onGoToMissions: () => void;
  onOpenInFreeSketch: () => void;
  onSeekBar?: (barIdx: number) => void;
  onLoopRangeChange?: (range: LoopBarRange | null) => void;
  onSubmitEarCheck?: () => void;
  /** 완료 배너: 강을 처음 열었을 때의 곡을 한 번 들려준다. */
  onPlayInitial?: () => void;
  /** 완료 배너: 지금 내 곡을 처음부터 들려준다. */
  onPlayMine?: () => void;
  onReviewAnother?: () => void;
}

const SOLFEGE_KEYS = [
  { midi: 60, label: '도', en: 'C4' },
  { midi: 62, label: '레', en: 'D4' },
  { midi: 64, label: '미', en: 'E4' },
  { midi: 65, label: '파', en: 'F4' },
  { midi: 67, label: '솔', en: 'G4' },
  { midi: 69, label: '라', en: 'A4' },
  { midi: 71, label: '시', en: 'B4' },
  { midi: 72, label: '높은 도', en: 'C5' },
];

/** 음 고르기 화면에서 쓰는 음 이름. 건반 목록에 있으면 그 이름(높은 도 포함)을, 없으면 옥타브 없는 계이름을 쓴다. */
function pickNoteLabel(midi: number): string {
  return SOLFEGE_KEYS.find((k) => k.midi === midi)?.label ?? koreanNoteName(midi);
}

/** 코드 교체 강에서 고를 수 있는 도수. 버튼 이름은 지금 키·조성으로 계산한다. */
const CHORD_SWAP_DEGREES: DegreeSymbol[] = ['I', 'ii', 'iii', 'IV', 'iv', 'V', 'V7', 'vi'];

function chordSwapLabel(degree: DegreeSymbol, keyRoot: number, mode: SongProject['mode']): string {
  return `${resolveChord(degree, keyRoot, mode).baseSymbol} (${degreeLabel(degree, mode)})`;
}

function renderReviewNotice(review: BasicsViewState['review']): string {
  if (!review) return '';
  const keyText = review.keyLabel
    ? ` 이번엔 ${review.keyLabel} 장조로 옮겼다. 코드 이름 대신 도수(I·IV·V7 같은 로마 숫자)로 생각하면 키가 바뀌어도 그대로 풀린다.`
    : '';
  return `<div class="review-notice"><strong>복습 모드</strong> 힌트 없이 다시 풀어 보자.${keyText}</div>`;
}

function renderEarCheckBox(view: EarCheckView | undefined, perBar: boolean): string {
  if (!view) return '';
  const left = Math.max(0, view.maxAttempts - view.attempts);
  let msg: string;
  let tone = '';
  if (!view.submitted) {
    msg = view.revealed
      ? '확인 기회를 다 써서 이제 카드와 건반에 구성음을 보여 준다. 소리와 비교해 고친 뒤 다시 확인해 보자.'
      : `귀로만 고른 뒤 '정답 확인'을 누르면 채점한다. 구성음을 보여 주기 전까지 ${left}번 확인할 수 있다.`;
  } else if (view.wrongBars.length === 0) {
    msg = '전부 맞았다! 귀로 구성음을 찾아냈다.';
    tone = ' good';
  } else {
    const bars = view.wrongBars.map((b) => `${b + 1}마디`).join('·');
    msg = perBar
      ? `${bars}가 아직 반주와 어긋난다. 그 마디 반주를 다시 듣고 다른 음을 골라 보자.${view.revealed ? ' 이제 구성음을 보여 준다.' : ` 남은 기회 ${left}번.`}`
      : `아직 어긋난 곳이 있다.${view.revealed ? '' : ` 남은 기회 ${left}번.`}`;
    tone = ' warn';
  }
  const disabled = view.submitted ? ' disabled' : '';
  return `
    <div class="ear-check-box${tone}">
      <p>${msg}</p>
      <button class="btn btn-primary" id="btn-ear-check" type="button"${disabled}>정답 확인</button>
    </div>
  `;
}

function kindBadgeClass(tag: BasicLessonKindTag): string {
  if (tag === '개념') return 'concept';
  if (tag === '반복') return 'drill';
  if (tag === '클래식') return 'classic';
  return 'review';
}

export function renderBasicsCourseMap(
  container: HTMLElement,
  completedIds: ReadonlySet<string>,
  activeLessonId: string,
  callbacks: BasicsMapCallbacks
): void {
  const units = getBasicUnits();
  const totalCount = BASIC_LESSONS.length;
  const doneCount = completedIds.size;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const activeLesson =
    (completedIds.has(activeLessonId)
      ? BASIC_LESSONS.find((l) => !completedIds.has(l.id))
      : undefined) ??
    BASIC_LESSONS.find((l) => l.id === activeLessonId) ??
    BASIC_LESSONS[0];

  const unitsHtml = units
    .map((unit) => {
      const unitDone = unit.lessons.filter((l) => completedIds.has(l.id)).length;
      const unitPct = Math.round((unitDone / unit.lessons.length) * 100);
      const rowsHtml = unit.lessons
        .map((lesson) => {
          const isDone = completedIds.has(lesson.id);
          const isCurrent = lesson.id === activeLesson.id;
          return `
            <button class="unit-lesson-row${isDone ? ' done' : ''}${isCurrent ? ' current' : ''}" data-start-basic="${lesson.id}" type="button">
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
          <div class="lesson-stage-badge">기초 입문 커리큘럼 · 4유닛 ${totalCount}강</div>
          <h1 class="learn-title" style="margin-top:6px;">화음 → 뼈대 → 리듬·클래식 → 편곡 단계별 학습</h1>
          <p class="learn-subtitle">각 강의마다 귀로 먼저 비교하고 직접 한 음씩 쌓으며 감각을 익힌다. 막히지 않도록 모든 강이 열려 있어 원하는 주제를 바로 눌러 볼 수도 있다.</p>
          <div class="course-hero-progress">
            <div class="progress-track" style="flex:1;"><div class="progress-fill" style="width:${pct}%"></div></div>
            <strong>${doneCount} / ${totalCount}강 완료 (${pct}%)</strong>
          </div>
        </div>
        <div class="course-hero-actions">
          <button class="btn btn-primary" id="btn-basics-resume" type="button">이어서 학습하기 (${activeLesson.order}강)</button>
          <button class="btn" id="btn-basics-review" type="button"${doneCount === 0 ? ' disabled' : ''}>완료한 강 랜덤 복습</button>
        </div>
      </section>

      <div class="unit-grid">${unitsHtml}</div>
    </div>
  `;

  container.querySelector('#btn-basics-resume')?.addEventListener('click', () => {
    callbacks.onStartLesson(activeLesson.id);
  });
  container.querySelector('#btn-basics-review')?.addEventListener('click', callbacks.onReviewRandomCompleted);
  container.querySelectorAll<HTMLButtonElement>('[data-start-basic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.startBasic;
      if (id) callbacks.onStartLesson(id);
    });
  });
}

function renderChordTonePickBody(
  project: SongProject,
  compiled: CompiledSong,
  targetBars: number[],
  selectedPickBar: number,
  chordView: ChordInstrument,
  hidePickLabels = false,
  revealKeyRoles = false
): string {
  const safeSelectedBar = targetBars.includes(selectedPickBar) ? selectedPickBar : targetBars[0] ?? 0;

  const cardsHtml = targetBars
    .map((b) => {
      const chord = compiled.resolvedChords[b];
      const note = compiled.melody.find((n) => n.step === b * 16);
      const tones = chord.pitchClasses.map((pc) => koreanNoteName(pc, false, keyUsesFlats(project.keyRoot, project.mode))).join(' · ');
      const noteLabel = note ? pickNoteLabel(note.midi) : '없음';
      // 귀 훈련 중에는 맞고 틀림을 보이지 않는다. 채점은 '정답 확인'에서 한다.
      const statusText = !note
        ? '음을 골라 보자'
        : hidePickLabels
          ? '골랐음'
          : note.role === 'chord_tone'
          ? '어울림 (구성음)'
          : note.role === 'clash'
            ? '부딪힘 (충돌음)'
            : '긴장음';
      const statusCls =
        !note || hidePickLabels ? '' : note.role === 'chord_tone' ? 'good' : note.role === 'clash' ? 'warn' : '';
      return `
        <button class="pick-chord-card${safeSelectedBar === b ? ' selected' : ''}" data-pick-bar="${b}" type="button">
          <div class="pick-chord-info">
            <span class="chord-bar">${b + 1}마디 코드</span>
            <strong class="chord-symbol">${chord.symbol}</strong>
            <span class="pick-tones">${hidePickLabels ? '귀로 어울리는 음 찾기' : `구성음: ${tones}`}</span>
            <span class="pick-current ${statusCls}">현재 음: ${noteLabel} · ${statusText}</span>
          </div>
          ${hidePickLabels ? '' : buildChordVisualSvg(chord, chordView)}
        </button>
      `;
    })
    .join('');

  const activeChord = compiled.resolvedChords[safeSelectedBar] ?? compiled.resolvedChords[0];
  const activeNote = compiled.melody.find((n) => n.step === safeSelectedBar * 16);
  const activeTones = activeChord.pitchClasses.map((pc) => koreanNoteName(pc, false, keyUsesFlats(project.keyRoot, project.mode))).join('·');

  const keysHtml = SOLFEGE_KEYS.map((k) => {
    const isChordTone = activeChord.pitchClasses.includes(wrapPc(k.midi));
    const role = classifyPitch(k.midi, activeChord, project.keyRoot, project.mode, 0, 12);
    const isSelected = activeNote ? wrapPc(activeNote.midi) === wrapPc(k.midi) && activeNote.midi === k.midi : false;
    // 건반의 구성음·충돌 표시는 정답을 알려 주므로 힌트를 열었을 때만 보인다.
    const showRole = !hidePickLabels && revealKeyRoles;
    const cls = [
      'solfege-key',
      showRole && isChordTone ? 'chord-tone' : '',
      showRole && role === 'clash' ? 'clash' : '',
      isSelected ? 'selected' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const subLabel = !showRole
      ? '눌러서 듣기'
      : isChordTone
        ? '구성음'
        : role === 'clash'
          ? '반음 충돌'
          : '음계음';
    return `
      <button class="${cls}" data-pick-midi="${k.midi}" type="button">
        <strong>${k.label}</strong>
        <span>${k.en}</span>
        <em>${subLabel}</em>
      </button>
    `;
  }).join('');

  let feedbackMsg = `${safeSelectedBar + 1}마디 ${activeChord.symbol} 코드(${activeTones}) 위에 올릴 음을 아래 건반에서 눌러 소리를 들어 보자.`;
  if (hidePickLabels) {
    feedbackMsg = activeNote
      ? `'${koreanNoteName(activeNote.midi)}'를 골랐다. 반주와 한 몸처럼 들리는지, 탁하게 떨리는지 귀로 판단해 보자. 네 마디를 다 고르면 '정답 확인'을 누른다.`
      : `${safeSelectedBar + 1}마디 카드를 눌러 반주를 먼저 듣고, 아래 건반을 하나씩 눌러 가장 잘 녹아드는 음을 골라 보자.`;
  } else if (activeNote) {
    const nm = koreanNoteName(activeNote.midi);
    if (activeNote.role === 'chord_tone') {
      feedbackMsg = `좋아! '${nm}' 음은 ${activeChord.symbol} 코드(${activeTones}) 안에 들어 있어 부드럽게 어울린다.`;
    } else if (activeNote.role === 'clash') {
      feedbackMsg = `'${nm}' 음은 ${activeChord.symbol} 코드 구성음(${activeTones}) 바로 옆 반음(1칸)이라 첫 박자에서 날카롭게 부딪힌다.`;
    } else {
      feedbackMsg = `'${nm}' 음은 음계 안에는 있지만 ${activeChord.symbol} 코드 구성음(${activeTones})은 아니다. 구성음을 고르면 훨씬 안정된다.`;
    }
  }

  return `
    <div class="chord-pick-grid">${cardsHtml}</div>
    <div class="solfege-picker-box">
      <div class="solfege-picker-head">
        <strong>${safeSelectedBar + 1}마디 (${activeChord.symbol}) 위에 올릴 음 고르기</strong>
        <span>클릭하면 코드와 음이 함께 울린다</span>
      </div>
      <div class="solfege-keys">${keysHtml}</div>
      <div class="pick-feedback">${feedbackMsg}</div>
    </div>
  `;
}

function renderChordSwapBody(project: SongProject, compiled: CompiledSong, chordView: ChordInstrument): string {
  const cards = compiled.resolvedChords
    .map((chord, barIdx) => {
      const tones = chord.pitchClasses.map((pc) => koreanNoteName(pc, false, keyUsesFlats(project.keyRoot, project.mode))).join('·');
      const buttons = CHORD_SWAP_DEGREES.map(
        (deg) =>
          `<button class="btn btn-chip${chord.degree === deg ? ' active' : ''}" data-swap-bar="${barIdx}" data-swap-deg="${deg}" type="button">${chordSwapLabel(deg, project.keyRoot, project.mode)}</button>`
      ).join('');
      return `
        <div class="swap-bar-card">
          <div class="swap-bar-top">
            <div>
              <div class="chord-bar">${barIdx + 1}마디</div>
              <div class="chord-symbol">${chord.symbol}</div>
              <div class="pick-tones">구성음: ${tones}</div>
            </div>
            ${buildChordVisualSvg(chord, chordView)}
          </div>
          <div class="swap-btn-grid">${buttons}</div>
        </div>
      `;
    })
    .join('');

  return `<div class="chord-swap-grid">${cards}</div>`;
}

function renderArrangeControlsBody(project: SongProject): string {
  const grooveButtons = PRESETS.grooves
    .map(
      (g) => `
      <button class="choice-card${project.blocks.grooveId === g.id ? ' selected' : ''}" data-arr-groove="${g.id}" type="button">
        <div class="choice-card-title">${g.nameKo}</div>
        <div class="choice-card-desc">${g.moodKo} (${g.defaultBpm} BPM)</div>
      </button>
    `
    )
    .join('');

  return `
    <div class="arrange-controls">
      <div class="arrange-mode-row">
        <span class="section-title" style="margin:0;">1. 분위기(장조 / 단조) 고르기</span>
        <div class="controls-row">
          <button class="btn btn-chip${project.mode === 'major' ? ' active' : ''}" data-arr-mode="major" type="button">장조 (원곡 밝은 느낌)</button>
          <button class="btn btn-chip${project.mode === 'minor' ? ' active' : ''}" data-arr-mode="minor" type="button">단조 (차분·애틋한 느낌)</button>
        </div>
      </div>
      <div>
        <div class="section-title">2. 반주 리듬 그루브 바꾸기</div>
        <div class="card-grid" style="margin-bottom:0;">${grooveButtons}</div>
      </div>
    </div>
    <div id="basics-pr-mount"></div>
  `;
}

export function renderBasicsView(
  container: HTMLElement,
  lesson: BasicLessonDefinition,
  project: SongProject,
  compiled: CompiledSong,
  evaluation: BasicLessonEvaluation,
  state: BasicsViewState,
  callbacks: BasicsViewCallbacks
): void {
  const isFirstLesson = lesson.order <= 1;
  const isLastLesson = lesson.order >= BASIC_LESSONS.length;
  const isReview = Boolean(state.review);
  const showHint = state.showHint && !isReview;
  const targetPickBars = lesson.pickBars ?? [0, 1];
  const activePickBar = targetPickBars.includes(state.selectedPickBar)
    ? state.selectedPickBar
    : targetPickBars[0] ?? 0;

  const demosHtml = lesson.compareDemos
    .map(
      (demo) => `
      <div class="demo-card ${demo.tone}">
        <div class="demo-card-head">
          <strong>${demo.labelKo}</strong>
          <span class="demo-badge ${demo.tone}">${demo.badgeKo}</span>
        </div>
        <p class="demo-desc">${demo.descKo}</p>
        <button class="btn btn-chip" data-play-demo="${demo.id}" type="button">▶ 소리 비교 듣기</button>
      </div>
    `
    )
    .join('');

  const theoryHtml = lesson.theoryPoints
    .map((pt) => {
      const chips = pt.chips?.length
        ? `<div class="theory-chips">${pt.chips.map((c) => `<span class="theory-chip">${c}</span>`).join('')}</div>`
        : '';
      return `
        <div class="theory-card">
          <h4>${pt.headingKo}</h4>
          <p>${pt.bodyKo}</p>
          ${chips}
        </div>
      `;
    })
    .join('');

  const annotationsHtml = lesson.annotations?.length
    ? `
      <div class="annotation-grid">
        ${lesson.annotations
          .map(
            (a) => `
          <div class="annotation-card">
            <strong>${a.barLabelKo}</strong>
            <p>${a.textKo}</p>
          </div>
        `
          )
          .join('')}
      </div>
    `
    : '';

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

  let workspaceHtml = '';
  if (lesson.workspaceKind === 'chord_tone_pick') {
    workspaceHtml = renderChordTonePickBody(
      project,
      compiled,
      targetPickBars,
      activePickBar,
      state.chordView,
      Boolean(lesson.hidePickLabels) && !state.earCheck?.revealed,
      showHint || Boolean(state.earCheck?.revealed)
    );
  } else if (lesson.workspaceKind === 'chord_swap') {
    workspaceHtml = renderChordSwapBody(project, compiled, state.chordView);
  } else if (lesson.workspaceKind === 'classic_arrange') {
    workspaceHtml = renderArrangeControlsBody(project);
  } else {
    workspaceHtml = `<div id="basics-pr-mount"></div>`;
  }

  const passedBarHtml = evaluation.passed
    ? `
      <div class="lesson-passed-bar">
        <span><strong>${isReview ? '복습 완료!' : '완료!'}</strong> 처음 상태와 내 곡을 번갈아 들으며 무엇이 달라졌는지 귀로 확인해 보자.</span>
        <div class="controls-row">
          <button class="btn" id="btn-basics-play-initial" type="button">▶ 처음 상태 듣기</button>
          <button class="btn" id="btn-basics-play-mine" type="button">▶ 내 곡 듣기</button>
          ${
            isReview
              ? `<button class="btn btn-primary" id="btn-basics-review-another" type="button">다른 강 복습하기 →</button>`
              : isLastLesson
              ? `
                <button class="btn" id="btn-basics-open-free" type="button">이 편곡을 자유 스케치에서 다듬기 →</button>
                <button class="btn btn-primary" id="btn-basics-missions" type="button">실전 미션으로 넘어가기 →</button>
              `
              : `<button class="btn btn-primary" id="btn-basics-next-pass" type="button">다음 강으로 →</button>`
          }
        </div>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="learn-shell">
      <div class="lesson-nav-bar">
        <div class="controls-row">
          <button class="btn" id="btn-basics-map" type="button">← 코스 목차로</button>
          <span class="lesson-stage-badge">${lesson.unitTitleKo}</span>
          <span class="kind-badge ${kindBadgeClass(lesson.kindTagKo)}">${lesson.kindTagKo}</span>
          <span class="concept-unlock-chip">이번 강 핵심: ${lesson.unlockedConceptKo}</span>
        </div>
        <div class="controls-row">
          <span class="lesson-progress-text">${lesson.order}강 / ${BASIC_LESSONS.length}강</span>
          <button class="btn btn-chip" id="btn-basics-prev" type="button"${isFirstLesson ? ' disabled' : ''}>◀ 이전</button>
          <button class="btn btn-chip" id="btn-basics-next" type="button"${isLastLesson ? ' disabled' : ''}>다음 ▶</button>
        </div>
      </div>

      ${renderReviewNotice(state.review)}
      <article class="learn-card">
        <div class="learn-header">
          <h1 class="learn-title">${lesson.order}. ${lesson.titleKo}</h1>
          <p class="learn-subtitle">${lesson.subtitleKo}</p>
        </div>

        <section class="learn-section">
          <div class="learn-section-label">1단계 · 귀로 먼저 비교해 보기</div>
          <div class="demo-grid">${demosHtml}</div>
        </section>

        <section class="learn-section">
          <div class="learn-section-label">2단계 · 왜 그럴까? 핵심 원리</div>
          <div class="theory-grid">${theoryHtml}</div>
          ${annotationsHtml}
        </section>

        <section class="learn-section">
          <div class="learn-practice-head">
            <div>
              <div class="learn-section-label">3단계 · 내 손으로 직접 해보기</div>
              <p class="learn-goal">${lesson.goalSummaryKo}</p>
            </div>
            <div class="controls-row">
              <button class="btn btn-primary btn-play${state.isPlaying ? ' playing' : ''}" id="btn-basics-play" type="button">
                ${state.isPlaying ? '■ 정지' : '▶ 내 곡 들어보기'}<span class="kb-hint"> (Space)</span>
              </button>
              <button class="btn" id="btn-basics-undo" type="button"${state.canUndo ? '' : ' disabled'}>↩ 되돌리기</button>
              ${isReview ? '' : `<button class="btn" id="btn-basics-hint" type="button">${showHint ? '힌트 숨기기' : '힌트 보기'}</button>`}
              <button class="btn" id="btn-basics-reset" type="button">초기화</button>
              ${
                lesson.workspaceKind === 'classic_arrange'
                  ? `<button class="btn" id="btn-basics-to-free" type="button">자유 스케치로 가져가기</button>`
                  : ''
              }
            </div>
          </div>

          ${renderEarCheckBox(state.earCheck, Boolean(lesson.pickBars && lesson.workspaceKind === 'chord_tone_pick'))}
          <div class="learn-checklist-box">
            <ul class="lesson-checklist">${checklistHtml}</ul>
            ${showHint ? `<div class="lesson-hint"><strong>힌트:</strong> ${lesson.hintKo}</div>` : ''}
          </div>

          ${workspaceHtml}
          ${passedBarHtml}
        </section>
      </article>
    </div>
  `;

  const prMount = container.querySelector<HTMLElement>('#basics-pr-mount');
  if (prMount) {
    renderFocusedPianoRoll(prMount, project, compiled, state.activeStep, {
      showDurationPicker: Boolean(lesson.showDurationPicker),
      simple: (lesson.pianoRollTools ?? 'simple') === 'simple',
      scrollKey: lesson.id,
      selectedDuration: state.selectedDuration,
      loopRange: state.loopRange,
      onSelectDuration: callbacks.onSelectDuration,
      onProjectChange: (next) => callbacks.onProjectChange(next),
      onAuditionPitch: callbacks.onAuditionPitch,
      onSeekBar: callbacks.onSeekBar,
      onLoopRangeChange: callbacks.onLoopRangeChange,
    });
  }

  container.querySelector('#btn-basics-map')?.addEventListener('click', callbacks.onBackToMap);
  container.querySelector('#btn-basics-prev')?.addEventListener('click', callbacks.onPrevLesson);
  container.querySelector('#btn-basics-next')?.addEventListener('click', callbacks.onNextLesson);
  container.querySelector('#btn-basics-next-pass')?.addEventListener('click', callbacks.onNextLesson);

  container.querySelectorAll<HTMLButtonElement>('[data-play-demo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const demo = lesson.compareDemos.find((d) => d.id === btn.dataset.playDemo);
      if (demo) callbacks.onPlayDemo(demo);
    });
  });

  container.querySelector('#btn-basics-play')?.addEventListener('click', callbacks.onTogglePlay);
  container.querySelector('#btn-basics-undo')?.addEventListener('click', callbacks.onUndo);
  container.querySelector('#btn-basics-hint')?.addEventListener('click', callbacks.onToggleHint);
  container.querySelector('#btn-basics-reset')?.addEventListener('click', callbacks.onReset);
  container.querySelector('#btn-ear-check')?.addEventListener('click', () => callbacks.onSubmitEarCheck?.());
  container.querySelector('#btn-basics-play-initial')?.addEventListener('click', () => callbacks.onPlayInitial?.());
  container.querySelector('#btn-basics-play-mine')?.addEventListener('click', () => callbacks.onPlayMine?.());
  container.querySelector('#btn-basics-review-another')?.addEventListener('click', () => callbacks.onReviewAnother?.());
  container.querySelector('#btn-basics-missions')?.addEventListener('click', callbacks.onGoToMissions);
  container.querySelector('#btn-basics-open-free')?.addEventListener('click', callbacks.onOpenInFreeSketch);
  container.querySelector('#btn-basics-to-free')?.addEventListener('click', callbacks.onOpenInFreeSketch);

  container.querySelectorAll<HTMLButtonElement>('[data-pick-bar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onSelectPickBar(Number(btn.dataset.pickBar));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-midi]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const midi = Number(btn.dataset.pickMidi);
      const chord = compiled.resolvedChords[activePickBar] ?? compiled.resolvedChords[0];
      callbacks.onAuditionChordWithNote(chord.voicingMidi, midi);

      const step = activePickBar * 16;
      const next = cloneProject(project);
      const filtered = next.bakedMelody.filter((n) => n.step !== step);
      filtered.push({
        id: `pick_${activePickBar}_${Date.now()}`,
        midi,
        step,
        duration: 12,
        velocity: 0.84,
        origin: 'user',
      });
      next.bakedMelody = filtered.sort((a, b) => a.step - b.step);
      next.baked = true;
      callbacks.onProjectChange(next);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-swap-bar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const barIdx = Number(btn.dataset.swapBar);
      const degree = btn.dataset.swapDeg as DegreeSymbol;
      const next = cloneProject(project);
      if (next.chain.chords[barIdx]) {
        next.chain.chords[barIdx].degree = degree;
      }
      const rc = resolveChord(degree, next.keyRoot, next.mode);
      callbacks.onAuditionChord(rc);
      callbacks.onProjectChange(next);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-arr-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = cloneProject(project);
      next.mode = btn.dataset.arrMode as SongProject['mode'];
      callbacks.onProjectChange(next);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-arr-groove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gId = btn.dataset.arrGroove!;
      const preset = PRESETS.grooves.find((g) => g.id === gId);
      const next = cloneProject(project);
      next.blocks.grooveId = gId;
      if (preset) next.bpm = preset.defaultBpm;
      callbacks.onProjectChange(next);
    });
  });
}

export function updateBasicsPlayButton(container: HTMLElement, isPlaying: boolean): void {
  const btn = container.querySelector<HTMLButtonElement>('#btn-basics-play');
  if (!btn) return;
  btn.classList.toggle('playing', isPlaying);
  btn.innerHTML = `${isPlaying ? '■ 정지' : '▶ 내 곡 들어보기'}<span class="kb-hint"> (Space)</span>`;
}
