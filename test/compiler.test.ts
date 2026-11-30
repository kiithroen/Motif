import { describe, expect, it } from 'vitest';
import {
  bakeProjectMelody,
  clearPreviewCache,
  compileSong,
  duplicateAToBWithVariation,
  getPreviewCacheStats,
  HARMONY_MODIFIER_IDS,
  previewModifierDiff,
  resizeProjectBars,
  resolveChordAtStep,
  unpackBlocksToChain,
} from '../src/core/compiler';
import { PRESETS, createDefaultProject } from '../src/core/model';

describe('3-tier song compiler', () => {
  it('is deterministic for the same seed and changes when seed changes', () => {
    const p1 = createDefaultProject();
    const p2 = createDefaultProject();
    const c1 = compileSong(p1);
    const c2 = compileSong(p2);
    expect(c1.melody.map((n) => [n.step, n.midi, n.duration])).toEqual(
      c2.melody.map((n) => [n.step, n.midi, n.duration])
    );

    const p3 = { ...p1, seed: p1.seed + 1 };
    const c3 = compileSong(p3);
    expect(c3.melody.map((n) => n.midi)).not.toEqual(c1.melody.map((n) => n.midi));
  });

  it('unpacks L1 progression blocks cleanly to 4 or 8 bars', () => {
    const p = createDefaultProject();
    const chain8 = unpackBlocksToChain(p.blocks, 8);
    expect(chain8.chords).toHaveLength(8);
    expect(chain8.chords.map((c) => c.degree)).toEqual(['I', 'V', 'vi', 'IV', 'I', 'V', 'vi', 'IV']);
  });

  it('applies each L2 modifier and shows audible note differences', () => {
    const p = createDefaultProject();

    const modalDiff = previewModifierDiff(p, 'modal_borrow');
    expect(modalDiff.after.resolvedChords[3].degree).toBe('iv');
    expect(modalDiff.before.resolvedChords[3].degree).toBe('IV');

    const syncDiff = previewModifierDiff(p, 'syncopation');
    expect(syncDiff.changedCount + syncDiff.addedCount + syncDiff.removedCount).toBeGreaterThan(0);

    const liftDiff = previewModifierDiff(p, 'octave_lift');
    const maxBefore = Math.max(...liftDiff.before.melody.map((n) => n.midi));
    const maxAfter = Math.max(...liftDiff.after.melody.map((n) => n.midi));
    expect(maxAfter).toBeGreaterThanOrEqual(maxBefore);
  });

  it('preserves user edits once baked into L3', () => {
    const p = bakeProjectMelody(createDefaultProject());
    expect(p.baked).toBe(true);
    p.bakedMelody[0] = { ...p.bakedMelody[0], midi: 79, origin: 'user' };
    const c = compileSong(p);
    expect(c.melody[0].midi).toBe(79);
    expect(c.melody[0].origin).toBe('user');
  });

  it('uses groove pianoPattern in piano mode and chordStrums in guitar mode', () => {
    for (const groove of PRESETS.grooves) {
      const p = createDefaultProject();
      p.bars = 4;
      p.blocks.grooveId = groove.id;

      const pianoComp = compileSong(p, 'piano');
      const guitarComp = compileSong(p, 'guitar');

      const bar0PianoSteps = [...new Set(pianoComp.chords.filter((c) => c.step < 16).map((c) => c.step))];
      const bar0GuitarSteps = [...new Set(guitarComp.chords.filter((c) => c.step < 16).map((c) => c.step))];

      const expectedPianoSteps = (groove.pianoPattern ?? groove.chordStrums).map((s) => s.step);
      const expectedGuitarSteps = groove.chordStrums.map((s) => s.step);

      expect(bar0PianoSteps).toEqual(expectedPianoSteps);
      expect(bar0GuitarSteps).toEqual(expectedGuitarSteps);
    }
  });

  it('caches modifier diffs without diverging from direct compileSong output', () => {
    clearPreviewCache();
    const base = createDefaultProject();
    base.bars = 8;
    base.chain = unpackBlocksToChain(base.blocks, 8);
    // 일부 변형을 미리 켜 둔 상태와 끈 상태 모두 검증한다.
    base.chain.modifiers = base.chain.modifiers.map((m, i) => ({
      ...m,
      enabled: i % 2 === 0,
    }));

    for (const meta of PRESETS.modifiers) {
      const diff = previewModifierDiff(base, meta.id, 'guitar');

      const offProj = {
        ...base,
        baked: false,
        chain: {
          ...base.chain,
          modifiers: base.chain.modifiers.map((m) =>
            m.id === meta.id ? { ...m, enabled: false } : { ...m }
          ),
        },
      };
      const onProj = {
        ...base,
        baked: false,
        chain: {
          ...base.chain,
          modifiers: base.chain.modifiers.map((m) =>
            m.id === meta.id ? { ...m, enabled: true } : { ...m }
          ),
        },
      };

      const directBefore = compileSong(offProj, 'guitar');
      const directAfter = compileSong(onProj, 'guitar');

      expect(diff.before.melody).toEqual(directBefore.melody);
      expect(diff.after.melody).toEqual(directAfter.melody);
      expect(diff.before.resolvedChords).toEqual(directBefore.resolvedChords);
      expect(diff.after.resolvedChords).toEqual(directAfter.resolvedChords);
    }

    const afterFirstPass = getPreviewCacheStats();
    expect(afterFirstPass.misses).toBe(PRESETS.modifiers.length);
    // 기준 1회 + 화성 변형마다 반대 상태 1회씩만 full compile 된다.
    expect(afterFirstPass.fullCompiles).toBe(1 + HARMONY_MODIFIER_IDS.size);

    // 동일 상태 및 캐시 무관 필드(bpm/activeLayer/baked)만 바꾼 반복 호출은 전부 히트한다.
    const sameWithUiOnlyChange = {
      ...base,
      bpm: base.bpm + 12,
      activeLayer: 'L3' as const,
      baked: true,
    };
    for (const meta of PRESETS.modifiers) {
      previewModifierDiff(sameWithUiOnlyChange, meta.id, 'guitar');
    }
    const afterHits = getPreviewCacheStats();
    expect(afterHits.hits).toBe(PRESETS.modifiers.length);
    expect(afterHits.misses).toBe(afterFirstPass.misses);
    expect(afterHits.fullCompiles).toBe(afterFirstPass.fullCompiles);

    // seed 변경 시 캐시 키가 달라져 미스가 발생한다.
    const nextSeed = { ...base, seed: base.seed + 1 };
    previewModifierDiff(nextSeed, PRESETS.modifiers[0].id, 'guitar');
    expect(getPreviewCacheStats().misses).toBe(afterFirstPass.misses + 1);
  });

  it('repeats baked tracks when bars grow and trims them when bars shrink', () => {
    const base = resizeProjectBars(createDefaultProject(), 8);
    const c8 = compileSong(base);
    const baked = bakeProjectMelody(base);
    baked.bakedBass = c8.bass.map((n) => ({ ...n, origin: 'user' as const }));
    baked.bakedPad = c8.pad.map((n) => ({ ...n }));

    const grown = resizeProjectBars(baked, 16);
    const barsWith = (notes: { step: number }[]) => new Set(notes.map((n) => Math.floor(n.step / 16)));
    for (let bar = 0; bar < 16; bar++) {
      expect(barsWith(grown.bakedBass!).has(bar)).toBe(true);
      expect(barsWith(grown.bakedPad!).has(bar)).toBe(true);
    }
    expect(grown.bakedMelody.filter((n) => n.step >= 128)).toHaveLength(
      baked.bakedMelody.filter((n) => n.step < 128).length
    );
    expect(new Set(grown.bakedBass!.map((n) => n.id)).size).toBe(grown.bakedBass!.length);

    const shrunk = resizeProjectBars(grown, 4);
    expect(shrunk.bakedBass!.every((n) => n.step + n.duration <= 64)).toBe(true);
  });

  it('copies baked accompaniment to section B and refills only the varied chord bars', () => {
    const base = resizeProjectBars(createDefaultProject(), 8);
    const c8 = compileSong(base);
    base.bakedBass = c8.bass.map((n) => ({ ...n, velocity: 0.31, origin: 'user' as const }));

    const varied = duplicateAToBWithVariation(base);
    const compiled = compileSong(varied);
    const variedBars = new Set(
      varied.chain.chords
        .slice(8)
        .map((slot, idx) => (JSON.stringify({ ...slot, bar: 0 }) !== JSON.stringify({ ...varied.chain.chords[idx], bar: 0 }) ? 8 + idx : -1))
        .filter((b) => b >= 0)
    );
    expect(variedBars.size).toBeGreaterThan(0);
    for (let bar = 8; bar < 16; bar++) {
      const inBar = compiled.bass.filter((n) => Math.floor(n.step / 16) === bar);
      expect(inBar.length).toBeGreaterThan(0);
      if (variedBars.has(bar)) {
        // 바뀐 코드 마디는 새 코드 근음으로 다시 채운다.
        const rc = resolveChordAtStep(compiled, bar * 16);
        expect(inBar.some((n) => n.midi % 12 === rc.pitchClasses[0] % 12 || n.midi === rc.bassMidi)).toBe(true);
      } else {
        // 그대로인 마디는 A 의 손질(세기)을 그대로 가져온다.
        expect(inBar.every((n) => n.velocity === 0.31)).toBe(true);
      }
    }
  });

  it('supports 16-bar expansion, A-to-B variation, and 2-chord split bars', () => {
    const base = createDefaultProject();
    const proj16 = resizeProjectBars(base, 16);
    expect(proj16.bars).toBe(16);
    expect(proj16.chain.chords).toHaveLength(16);

    const varied = duplicateAToBWithVariation(proj16);
    expect(varied.bars).toBe(16);
    expect(varied.chain.chords[8].degree).toBe(varied.chain.chords[0].degree);
    expect(varied.chain.chords[14].extension).toBe('sus4');

    varied.chain.chords[0] = {
      bar: 0,
      degree: 'I',
      extension: 'add9',
      halfDegree: 'V',
      halfInversion: 1,
    };
    const compiled = compileSong(varied, 'piano');
    expect(compiled.totalSteps).toBe(256);
    expect(compiled.resolvedChords[0].symbol).toBe('Cadd9');
    expect(compiled.resolvedHalfChords[0]?.symbol).toBe('G/B');
    expect(resolveChordAtStep(compiled, 0).symbol).toBe('Cadd9');
    expect(resolveChordAtStep(compiled, 8).symbol).toBe('G/B');

    const bar0BassFirst = compiled.bass.find((b) => b.step === 0);
    const bar0BassSecond = compiled.bass.find((b) => b.step === 8);
    expect(bar0BassFirst!.midi % 12).toBe(0); // C
    expect(bar0BassSecond!.midi % 12).toBe(11); // B (G/B)
  });

  it('compiles customDrums with fill-in, bakedBass, bakedChords, and polyphonic melody', () => {
    const p = createDefaultProject();
    p.bars = 4;
    p.baked = true;
    p.bakedMelody = [
      { id: 'm1', midi: 64, step: 0, duration: 4, velocity: 0.8, origin: 'user' },
      { id: 'm2', midi: 67, step: 0, duration: 4, velocity: 0.8, origin: 'user' },
    ];
    p.bakedBass = [{ id: 'b1', midi: 36, step: 0, duration: 4, velocity: 0.8, origin: 'user' }];
    p.bakedChords = [
      { id: 'c1', midi: 60, step: 0, duration: 8, velocity: 0.7, origin: 'user' },
      { id: 'c2', midi: 64, step: 0, duration: 8, velocity: 0.7, origin: 'user' },
    ];
    p.customDrums = {
      kicks: [0, 8],
      snares: [4, 12],
      hats: [0, 4, 8, 12],
      claps: [4],
      fillEnabled: true,
      fillSteps: [
        { kind: 'snare', step: 12 },
        { kind: 'clap', step: 15 },
      ],
    };

    const compiled = compileSong(p);
    // 폴리포니 멜로디 두 음이 모두 보존된다.
    expect(compiled.melody.filter((n) => n.step === 0).map((n) => n.midi)).toEqual([64, 67]);
    expect(compiled.bass).toHaveLength(1);
    expect(compiled.chords).toHaveLength(2);
    // 4마디째(bar=3, step>=48)에는 fillSteps(12+48=60 snare, 15+48=63 clap)가 적용된다.
    expect(compiled.drums.some((d) => d.kind === 'clap' && d.step === 4)).toBe(true);
    expect(compiled.drums.some((d) => d.kind === 'clap' && d.step === 63)).toBe(true);
  });
});

describe('advanced modifiers', () => {
  function projectWithOnly(modifierId: string, bars: 4 | 8, progressionId?: string) {
    const p = createDefaultProject();
    p.bars = bars;
    if (progressionId) p.blocks.progressionId = progressionId;
    p.chain = unpackBlocksToChain(p.blocks, bars);
    p.chain.modifiers = p.chain.modifiers.map((m) => ({ ...m, enabled: false }));
    const on = {
      ...p,
      chain: {
        ...p.chain,
        modifiers: p.chain.modifiers.map((m) => (m.id === modifierId ? { ...m, enabled: true, amount: 1 } : m)),
      },
    };
    return { off: p, on };
  }

  it('dominant_pull turns V into V7 and inserts a V7 half chord before the closing I', () => {
    const withV = PRESETS.progressions.find((p) => p.degrees.length === 4 && p.degrees.includes('V'))!;
    const { on } = projectWithOnly('dominant_pull', 4, withV.id);
    const compiled = compileSong(on);
    withV.degrees.forEach((deg, idx) => {
      if (deg === 'V') expect(compiled.resolvedChords[idx].degree).toBe('V7');
    });

    const endsOnI = PRESETS.progressions.find(
      (p) => p.degrees.length === 4 && p.degrees[3] === 'I' && !p.degrees[2].startsWith('V')
    )!;
    const closing = compileSong(projectWithOnly('dominant_pull', 4, endsOnI.id).on);
    expect(closing.resolvedHalfChords[2]?.degree).toBe('V7');
    expect(closing.resolvedHalfChords[3]).toBeNull();

    const endsElsewhere = PRESETS.progressions.find(
      (p) => p.degrees.length === 4 && p.degrees[3] !== 'I' && !p.degrees[3].startsWith('V')
    )!;
    const looping = compileSong(projectWithOnly('dominant_pull', 4, endsElsewhere.id).on);
    expect(looping.resolvedHalfChords[3]?.degree).toBe('V7');
  });

  it('sequence_step repeats the previous bar rhythm one scale step higher', () => {
    const { off, on } = projectWithOnly('sequence_step', 8);
    const before = compileSong(off).melody;
    const after = compileSong(on).melody;
    const bar0 = before.filter((n) => n.step < 16);
    const bar1 = after.filter((n) => n.step >= 16 && n.step < 32);
    expect(bar1.map((n) => n.step - 16)).toEqual(bar0.map((n) => n.step));
    bar0.forEach((src, i) => {
      if (src.step === 0) return;
      const diff = bar1[i].midi - src.midi;
      expect(diff === 1 || diff === 2 || diff === 1 - 12 || diff === 2 - 12).toBe(true);
    });
    // 마지막 마디는 건드리지 않는다.
    const lastStart = (off.bars - 1) * 16;
    expect(after.filter((n) => n.step >= lastStart)).toEqual(before.filter((n) => n.step >= lastStart));
  });

  it('neighbor_tones splits long on-beat notes into note, upper neighbor, and return', () => {
    const { off, on } = projectWithOnly('neighbor_tones', 8);
    const before = compileSong(off).melody;
    const after = compileSong(on).melody;
    const target = before.find((n) => n.duration >= 4 && n.step % 4 === 0 && n.midi < 84)!;
    expect(target).toBeDefined();
    const atStep = (step: number) => after.find((n) => n.step === step)!;
    expect(atStep(target.step).midi).toBe(target.midi);
    expect(atStep(target.step + 2).midi).toBeGreaterThan(target.midi);
    expect(atStep(target.step + 3).midi).toBe(target.midi);
    expect(after.length).toBeGreaterThan(before.length);
  });

  it('breath_rests clears the last beat of phrase-ending bars but keeps the final bar', () => {
    const { off, on } = projectWithOnly('breath_rests', 8);
    const before = compileSong(off).melody;
    const after = compileSong(on).melody;
    let touched = 0;
    for (let bar = 1; bar < off.bars - 1; bar += 2) {
      const lastBeat = bar * 16 + 12;
      const hadEarlierNote = before.some((n) => Math.floor(n.step / 16) === bar && n.step < lastBeat - 2);
      if (!hadEarlierNote) continue;
      touched++;
      const sounding = after.filter((n) => n.step < bar * 16 + 16 && n.step + n.duration > lastBeat);
      expect(sounding).toEqual([]);
    }
    expect(touched).toBeGreaterThan(0);
    const lastStart = (off.bars - 1) * 16;
    expect(after.filter((n) => n.step >= lastStart)).toEqual(before.filter((n) => n.step >= lastStart));
  });
});
