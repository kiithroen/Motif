import { describe, expect, it } from 'vitest';
import {
  encodeWav16,
  finalizeRenderToWav,
  foldLoopTail,
  limitPeak,
  peakLevel,
  secondsToSamples,
  trimTrailingSilence,
} from '../src/core/wav';

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  return String.fromCharCode(...bytes.slice(start, start + len));
}

describe('WAV 인코딩', () => {
  it('RIFF/fmt/data 헤더와 16비트 스테레오 PCM 을 쓴다', () => {
    const left = new Float32Array([0, 1, -1, 0.5]);
    const right = new Float32Array([0, -1, 1, -0.5]);
    const bytes = encodeWav16([left, right], 22050);
    const view = new DataView(bytes.buffer);

    expect(readAscii(bytes, 0, 4)).toBe('RIFF');
    expect(readAscii(bytes, 8, 4)).toBe('WAVE');
    expect(readAscii(bytes, 12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(22050);
    expect(view.getUint32(28, true)).toBe(22050 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(readAscii(bytes, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(left.length * 4);
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);

    // 프레임 1: L=+1, R=-1 (인터리브)
    expect(view.getInt16(44 + 4, true)).toBe(0x7fff);
    expect(view.getInt16(44 + 6, true)).toBe(-0x8000);
  });

  it('범위를 벗어난 샘플은 잘라 쓴다', () => {
    const bytes = encodeWav16([new Float32Array([2, -3])], 8000);
    const view = new DataView(bytes.buffer);
    expect(view.getInt16(44, true)).toBe(0x7fff);
    expect(view.getInt16(46, true)).toBe(-0x8000);
  });
});

describe('루프·꼬리 가공', () => {
  it('루프 길이를 넘친 꼬리를 앞부분에 겹쳐 더한다', () => {
    const src = new Float32Array([1, 2, 3, 4, 10, 20]);
    const [out] = foldLoopTail([src], 4);
    expect(Array.from(out)).toEqual([11, 22, 3, 4]);
  });

  it('꼬리가 루프보다 길면 여러 바퀴 겹친다', () => {
    const src = new Float32Array([1, 1, 1, 1, 1, 1, 1]);
    const [out] = foldLoopTail([src], 3);
    expect(Array.from(out)).toEqual([3, 2, 2]);
  });

  it('마지막 소리 뒤 무음만 자르고 곡 길이보다 짧게 자르지 않는다', () => {
    const ch = new Float32Array([0.5, 0, 0, 0.2, 0, 0, 0]);
    expect(trimTrailingSilence([ch], 2, 0.01)[0].length).toBe(4);
    const quiet = new Float32Array([0.5, 0, 0, 0, 0]);
    expect(trimTrailingSilence([quiet], 3, 0.01)[0].length).toBe(3);
  });

  it('채널 중 가장 늦게 끝나는 소리에 맞춰 함께 자른다', () => {
    const l = new Float32Array([0.5, 0, 0, 0, 0, 0]);
    const r = new Float32Array([0, 0, 0, 0, 0.3, 0]);
    const out = trimTrailingSilence([l, r], 1, 0.01);
    expect(out.map((c) => c.length)).toEqual([5, 5]);
  });

  it('피크가 상한을 넘을 때만 같은 비율로 줄인다', () => {
    const loud = [new Float32Array([2, -1]), new Float32Array([0.5, 0])];
    const limited = limitPeak(loud, 0.9);
    expect(peakLevel(limited)).toBeCloseTo(0.9, 6);
    expect(limited[1][0]).toBeCloseTo(0.5 * (0.9 / 2), 6);

    const soft = [new Float32Array([0.3, -0.2])];
    expect(Array.from(limitPeak(soft, 0.9)[0])).toEqual(Array.from(soft[0]));
  });

  it('최종 가공은 루프 모드에서 정확히 곡 길이로 맞춘다', () => {
    const sampleRate = 1000;
    const songSamples = secondsToSamples(0.5, sampleRate);
    const ch = new Float32Array(songSamples + 300).fill(0.1);
    const opts = { sampleRate, songSamples, peakCeiling: 0.97, silenceThreshold: 0.001 };
    const loop = finalizeRenderToWav([ch, ch], { ...opts, seamlessLoop: true });
    const plain = finalizeRenderToWav([ch, ch], { ...opts, seamlessLoop: false });
    const frames = (b: Uint8Array) => new DataView(b.buffer).getUint32(40, true) / 4;
    expect(frames(loop)).toBe(songSamples);
    expect(frames(plain)).toBe(ch.length);
  });
});
