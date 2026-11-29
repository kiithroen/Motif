import type { CompiledSong } from '../core/compiler';
import { type ChordInstrument, type MelodyInstrument, PRESETS, type TrackVolumes } from '../core/model';
import type { TrackMuteState } from '../core/playbackControl';
import { finalizeRenderToWav, secondsToSamples } from '../core/wav';
import { MotifAudioEngine, type SamplerFactory } from './instruments';
import { type StepAudio, clampTransportBpm, scheduleSongStep } from './transport';

export interface WavRenderRequest {
  song: CompiledSong;
  bpm: number;
  melodyInstrument: MelodyInstrument;
  chordInstrument: ChordInstrument;
  mutes: TrackMuteState;
  volumes: TrackVolumes;
  swing: number;
  reverb: number;
  tone: number;
  chiptuneMode: boolean;
  seamlessLoop: boolean;
}

export interface WavRenderDeps {
  createContext?: (channels: number, length: number, sampleRate: number) => OfflineAudioContext;
  samplerFactory?: SamplerFactory;
}

export function renderStepDurationSec(bpm: number): number {
  return 60 / clampTransportBpm(bpm) / 4;
}

/** 오프라인 컨텍스트로 곡 한 바퀴를 렌더링해 16비트 WAV 바이트를 돌려준다. */
export async function renderSongToWav(req: WavRenderRequest, deps: WavRenderDeps = {}): Promise<Uint8Array> {
  const cfg = PRESETS.playback.render;
  const sampleRate = cfg.sampleRate;
  const stepDur = renderStepDurationSec(req.bpm);
  const songSec = req.song.totalSteps * stepDur;
  const length = secondsToSamples(songSec + cfg.tailSec, sampleRate);

  const createContext =
    deps.createContext ?? ((ch: number, len: number, sr: number) => new OfflineAudioContext(ch, len, sr));
  const ctx = createContext(2, length, sampleRate);
  const engine = new MotifAudioEngine(
    deps.samplerFactory,
    () => ctx as unknown as AudioContext,
    cfg.sampleWaitTimeoutMs
  );
  engine.ensureContext();
  engine.setMasterEffects({ reverb: req.reverb, tone: req.tone });

  const instruments: MelodyInstrument[] = [req.melodyInstrument];
  if (!req.chiptuneMode) instruments.push('pad');
  await engine.waitForSamples(instruments, cfg.sampleWaitTimeoutMs);

  const audio: StepAudio = engine;
  const settings = {
    mutes: req.mutes,
    volumes: req.volumes,
    chordInstrument: req.chordInstrument,
    melodyInstrument: req.melodyInstrument,
    swing: req.swing,
    chiptuneMode: req.chiptuneMode,
    metronome: false,
  };
  for (let step = 0; step < req.song.totalSteps; step++) {
    scheduleSongStep(audio, req.song, step, step * stepDur, stepDur, settings);
  }

  const rendered = await ctx.startRendering();
  const channels = Array.from({ length: rendered.numberOfChannels }, (_, i) => rendered.getChannelData(i));
  return finalizeRenderToWav(channels, {
    sampleRate,
    songSamples: secondsToSamples(songSec, sampleRate),
    seamlessLoop: req.seamlessLoop,
    peakCeiling: cfg.peakCeiling,
    silenceThreshold: cfg.silenceThreshold,
  });
}
