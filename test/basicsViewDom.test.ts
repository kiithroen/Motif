// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeSong } from '../src/core/analyzer';
import { BASIC_LESSONS, createBasicLessonProject, evaluateBasicLesson } from '../src/core/basics';
import { compileSong } from '../src/core/compiler';
import { type BasicsViewCallbacks, type BasicsViewState, renderBasicsView } from '../src/ui/basicsView';

function makeCallbacks(): BasicsViewCallbacks {
  return {
    onBackToMap: vi.fn(),
    onPrevLesson: vi.fn(),
    onNextLesson: vi.fn(),
    onPlayDemo: vi.fn(),
    onTogglePlay: vi.fn(),
    onUndo: vi.fn(),
    onToggleHint: vi.fn(),
    onReset: vi.fn(),
    onSelectDuration: vi.fn(),
    onSelectPickBar: vi.fn(),
    onProjectChange: vi.fn(),
    onAuditionPitch: vi.fn(),
    onAuditionChordWithNote: vi.fn(),
    onAuditionChord: vi.fn(),
    onGoToMissions: vi.fn(),
    onOpenInFreeSketch: vi.fn(),
  };
}

function makeState(overrides: Partial<BasicsViewState> = {}): BasicsViewState {
  return {
    completedIds: new Set<string>(),
    activeStep: -1,
    isPlaying: false,
    showHint: false,
    canUndo: false,
    selectedDuration: 4,
    selectedPickBar: 0,
    chordView: 'piano',
    ...overrides,
  };
}

describe('basics chord tone pick view', () => {
  let container: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="basics-mount"></div>';
    container = document.getElementById('basics-mount')!;
  });

  it('keeps chord-tone and clash marks on the picker keys hidden until the hint is opened', () => {
    const lesson = BASIC_LESSONS.find((l) => l.workspaceKind === 'chord_tone_pick' && !l.hidePickLabels)!;
    const project = createBasicLessonProject(lesson.id);
    const compiled = compileSong(project);
    const evaluation = evaluateBasicLesson(lesson.id, project, compiled, analyzeSong(compiled, project));

    renderBasicsView(container, lesson, project, compiled, evaluation, makeState(), makeCallbacks());
    const keys = container.querySelectorAll('.solfege-key');
    expect(keys.length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.solfege-key.chord-tone, .solfege-key.clash').length).toBe(0);
    expect(container.querySelector('.solfege-key em')?.textContent).toBe('눌러서 듣기');

    renderBasicsView(
      container,
      lesson,
      project,
      compiled,
      evaluation,
      makeState({ showHint: true }),
      makeCallbacks()
    );
    expect(container.querySelectorAll('.solfege-key.chord-tone').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.solfege-key.clash').length).toBeGreaterThan(0);
  });

  it('names the top picker key as high do instead of an octave number', () => {
    const lesson = BASIC_LESSONS.find((l) => l.workspaceKind === 'chord_tone_pick')!;
    const project = createBasicLessonProject(lesson.id);
    const compiled = compileSong(project);
    const evaluation = evaluateBasicLesson(lesson.id, project, compiled, analyzeSong(compiled, project));

    renderBasicsView(container, lesson, project, compiled, evaluation, makeState(), makeCallbacks());
    const labels = [...container.querySelectorAll('.solfege-key strong')].map((el) => el.textContent);
    expect(labels).toContain('높은 도');
    expect(labels.some((t) => /\d/.test(t ?? ''))).toBe(false);
  });
});
