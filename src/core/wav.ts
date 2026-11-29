/**
 * 렌더링한 PCM 채널을 루프·정규화·WAV 바이트로 가공하는 순수 함수 모음.
 * DOM·WebAudio 에 의존하지 않는다.
 */

/** 곡 길이(초)를 샘플 수로 바꾼다. */
export function secondsToSamples(seconds: number, sampleRate: number): number {
  return Math.max(1, Math.round(seconds * sampleRate));
}

/**
 * 루프 길이 뒤로 넘친 잔향 꼬리를 루프 앞부분에 겹쳐 더한다.
 * 게임 엔진이 이 파일을 무한 반복해도 끝마디 잔향이 첫 마디로 자연스럽게 이어진다.
 */
export function foldLoopTail(channels: Float32Array[], loopLength: number): Float32Array[] {
  const len = Math.max(1, Math.floor(loopLength));
  return channels.map((src) => {
    const out = new Float32Array(len);
    for (let i = 0; i < src.length; i++) {
      out[i % len] += src[i];
    }
    return out;
  });
}

/** 마지막 소리 이후의 무음 구간을 잘라 낸다. minLength 보다 짧게 자르지 않는다. */
export function trimTrailingSilence(
  channels: Float32Array[],
  minLength: number,
  threshold: number
): Float32Array[] {
  const total = channels.reduce((m, c) => Math.max(m, c.length), 0);
  let last = Math.min(total, Math.max(0, Math.floor(minLength)));
  for (const ch of channels) {
    for (let i = ch.length - 1; i >= last; i--) {
      if (Math.abs(ch[i]) > threshold) {
        last = i + 1;
        break;
      }
    }
  }
  return channels.map((ch) => ch.slice(0, last));
}

export function peakLevel(channels: Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = Math.abs(ch[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

/** 최고 레벨이 ceiling 을 넘을 때만 전체를 같은 비율로 줄여 클리핑을 막는다. */
export function limitPeak(channels: Float32Array[], ceiling: number): Float32Array[] {
  const peak = peakLevel(channels);
  if (peak <= ceiling || peak === 0) return channels.map((c) => c.slice());
  const gain = ceiling / peak;
  return channels.map((c) => c.map((v) => v * gain));
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/** 16비트 PCM WAV(RIFF) 바이트를 만든다. 채널은 길이가 같아야 하며 짧은 채널은 무음으로 채운다. */
export function encodeWav16(channels: Float32Array[], sampleRate: number): Uint8Array {
  const channelCount = Math.max(1, channels.length);
  const frames = channels.reduce((m, c) => Math.max(m, c.length), 0);
  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const dataSize = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < channelCount; ch++) {
      const v = channels[ch]?.[i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, v));
      view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

export interface FinalizeRenderOptions {
  sampleRate: number;
  songSamples: number;
  seamlessLoop: boolean;
  peakCeiling: number;
  silenceThreshold: number;
}

/** 렌더링 결과를 루프 접기 또는 꼬리 정리, 피크 제한까지 마친 WAV 바이트로 만든다. */
export function finalizeRenderToWav(channels: Float32Array[], opts: FinalizeRenderOptions): Uint8Array {
  const shaped = opts.seamlessLoop
    ? foldLoopTail(channels, opts.songSamples)
    : trimTrailingSilence(channels, opts.songSamples, opts.silenceThreshold);
  return encodeWav16(limitPeak(shaped, opts.peakCeiling), opts.sampleRate);
}
