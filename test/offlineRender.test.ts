import { describe, expect, it, vi } from 'vitest';
import type { SamplerBundle, SamplerVoice } from '../src/audio/instruments';
import { renderSongToWav, renderStepDurationSec } from '../src/audio/offlineRender';
import { compileSong } from '../src/core/compiler';
import { PRESETS, createDefaultProject } from '../src/core/model';
import { createDefaultTrackMutes, createDefaultTrackVolumes } from '../src/core/playbackControl';
import { secondsToSamples } from '../src/core/wav';

function param(initial = 0) {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function node(extra: Record<string, unknown> = {}) {
  return { connect: vi.fn(), ...extra };
}

/** startRendering 이 정해진 PCM 을 돌려주는 가짜 OfflineAudioContext. */
function createFakeOfflineContext(length: number, sampleRate: number, fill: (i: number) => number) {
  const resume = vi.fn();
  const ctx = {
    currentTime: 0,
    sampleRate,
    state: 'suspended',
    destination: {},
    resume,
    createDynamicsCompressor: () =>
      node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createGain: () => node({ gain: param(1) }),
    createBiquadFilter: () => node({ type: 'lowpass', frequency: param(), Q: param(), gain: param() }),
    createOscillator: () =>
      node({ type: 'sine', frequency: param(), detune: param(), start: vi.fn(), stop: vi.fn(), onended: null }),
    createBuffer: (_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => node({ buffer: null, playbackRate: param(1), start: vi.fn(), stop: vi.fn(), onended: null }),
    startRendering: vi.fn(async () => {
      const data = [new Float32Array(length), new Float32Array(length)];
      for (const ch of data) for (let i = 0; i < length; i++) ch[i] = fill(i);
      return { numberOfChannels: 2, length, sampleRate, getChannelData: (i: number) => data[i] };
    }),
  };
  return { ctx: ctx as unknown as OfflineAudioContext, resume };
}

function readyVoice(): SamplerVoice & { start: ReturnType<typeof vi.fn> } {
  return { load: Promise.resolve(), start: vi.fn(), stop: vi.fn() };
}

function makeBundle() {
  const voices = { piano: readyVoice(), guitar: readyVoice(), bass: readyVoice(), drums: readyVoice() };
  const bundle: SamplerBundle = {
    ...voices,
    drumMap: { kick: 'kick', snare: 'snare-m', hat: 'hhclosed-short', clap: 'clap' },
  };
  return { bundle, voices };
}

function wavFrames(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer);
  return view.getUint32(40, true) / (view.getUint16(22, true) * 2);
}

function baseRequest() {
  const project = createDefaultProject();
  const song = compileSong(project, 'piano');
  return {
    project,
    request: {
      song,
      bpm: project.bpm,
      melodyInstrument: project.melodyInstrument,
      chordInstrument: 'piano' as const,
      mutes: createDefaultTrackMutes(),
      volumes: createDefaultTrackVolumes(),
      swing: 0,
      reverb: PRESETS.playback.effects.defaultReverb,
      tone: 0,
      chiptuneMode: false,
      seamlessLoop: false,
    },
  };
}

describe('오프라인 WAV 렌더링', () => {
  it('곡 길이 + 잔향 꼬리 길이의 컨텍스트를 만들고 모든 음을 곡 구간 안에 예약한다', async () => {
    const { request } = baseRequest();
    const cfg = PRESETS.playback.render;
    const songSec = request.song.totalSteps * renderStepDurationSec(request.bpm);
    const { bundle, voices } = makeBundle();
    let created: { length: number; resume: ReturnType<typeof vi.fn> } | null = null;

    const { bytes } = await renderSongToWav(request, {
      samplerFactory: () => bundle,
      createContext: (_ch, length, sr) => {
        const fake = createFakeOfflineContext(length, sr, (i) => (i === 0 ? 0.3 : 0));
        created = { length, resume: fake.resume };
        return fake.ctx;
      },
    });

    expect(created!.length).toBe(secondsToSamples(songSec + cfg.tailSec, cfg.sampleRate));
    expect(created!.resume).not.toHaveBeenCalled();

    const melodyHits = voices.piano.start.mock.calls.length;
    expect(melodyHits).toBeGreaterThanOrEqual(request.song.melody.length);
    expect(voices.drums.start.mock.calls.length).toBe(request.song.drums.length);
    expect(voices.bass.start.mock.calls.length).toBe(request.song.bass.length);
    for (const call of [...voices.piano.start.mock.calls, ...voices.drums.start.mock.calls]) {
      expect(call[0].time).toBeGreaterThanOrEqual(0);
      expect(call[0].time).toBeLessThan(songSec);
    }

    // 꼬리가 무음이므로 곡 길이까지만 남는다.
    expect(wavFrames(bytes)).toBe(secondsToSamples(songSec, cfg.sampleRate));
  });

  it('음소거한 트랙은 렌더링하지 않는다', async () => {
    const { request } = baseRequest();
    const { bundle, voices } = makeBundle();
    await renderSongToWav(
      { ...request, mutes: { ...request.mutes, drums: true } },
      {
        samplerFactory: () => bundle,
        createContext: (_ch, length, sr) => createFakeOfflineContext(length, sr, () => 0).ctx,
      }
    );
    expect(voices.drums.start).not.toHaveBeenCalled();
    expect(voices.bass.start.mock.calls.length).toBe(request.song.bass.length);
  });

  it('심리스 루프는 꼬리를 첫머리에 겹쳐 정확히 곡 길이로 만든다', async () => {
    const { request } = baseRequest();
    const cfg = PRESETS.playback.render;
    const songSamples = secondsToSamples(
      request.song.totalSteps * renderStepDurationSec(request.bpm),
      cfg.sampleRate
    );
    const { bundle } = makeBundle();
    const tailValue = 0.25;
    const { bytes } = await renderSongToWav(
      { ...request, seamlessLoop: true },
      {
        samplerFactory: () => bundle,
        createContext: (_ch, length, sr) =>
          createFakeOfflineContext(length, sr, (i) => (i === songSamples + 5 ? tailValue : 0)).ctx,
      }
    );
    expect(wavFrames(bytes)).toBe(songSamples);
    const view = new DataView(bytes.buffer);
    // 꼬리 5번째 샘플이 루프 5번째 프레임(왼쪽 채널)으로 접혀 들어간다.
    expect(view.getInt16(44 + 5 * 4, true)).toBe(Math.round(tailValue * 0x7fff));
    expect(view.getInt16(44 + 6 * 4, true)).toBe(0);
  });

  it('기본 샘플을 불러오지 못하면 대체 신스 렌더링을 알린다', async () => {
    const { request } = baseRequest();
    const { bundle } = makeBundle();
    bundle.drums = { load: Promise.reject(new Error('offline')), start: vi.fn(), stop: vi.fn() };
    const createContext = (_ch: number, length: number, sr: number) => createFakeOfflineContext(length, sr, () => 0).ctx;

    const failed = await renderSongToWav(request, { samplerFactory: () => bundle, createContext });
    expect(failed.usedFallback).toBe(true);

    // 드럼을 음소거하면 그 샘플은 필요 없으므로 알리지 않는다(확장 음색인 패드도 함께 끈다).
    const muted = await renderSongToWav(
      { ...request, mutes: { ...request.mutes, drums: true, pad: true } },
      { samplerFactory: () => makeBundle().bundle, createContext }
    );
    expect(muted.usedFallback).toBe(false);
  });
});

