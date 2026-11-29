import type { CompiledSong } from './compiler';
import type { ChordInstrument, DrumKind, MelodyInstrument, SongProject } from './model';

const MELODY_MIDI_PROGRAM: Record<MelodyInstrument, number> = {
  piano: 0,
  guitar: 24,
  epiano: 4,
  clean_guitar: 27,
  synth_lead: 81,
  pad: 89,
  strings: 48,
  chiptune_pulse50: 80,
  chiptune_pulse25: 80,
};

const PPQ = 480;
const TICKS_PER_STEP = PPQ / 4; // 16분음표 1스텝 = 120틱

const DRUM_NOTE: Record<DrumKind, number> = {
  kick: 36,
  snare: 38,
  hat: 42,
  clap: 39,
};

function writeVarLen(value: number): number[] {
  let v = value >>> 0;
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.push((v & 0x7f) | 0x80);
  }
  return bytes.reverse();
}

function uint32BE(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function uint16BE(n: number): number[] {
  return [(n >>> 8) & 0xff, n & 0xff];
}

interface RawMidiEvent {
  tick: number;
  bytes: number[];
}

function eventOrder(bytes: number[]): number {
  const status = bytes[0] ?? 0;
  if (status === 0xff) return 0; // Meta event (e.g. tempo)
  const hi = status & 0xf0;
  if (hi === 0xc0) return 1; // Program Change
  if (hi === 0x80 || (hi === 0x90 && (bytes[2] ?? 0) === 0)) return 2; // Note Off
  if (hi === 0x90) return 3; // Note On
  return 4;
}

/** 장조 으뜸음 피치 클래스별 조표(+샤프/-플랫 개수). 단조는 나란한조 장조로 찾는다. */
const MAJOR_KEY_SIGNATURE = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];

function encodeTrack(events: RawMidiEvent[], endTick = 0): number[] {
  const sorted = [...events].sort((a, b) =>
    a.tick !== b.tick ? a.tick - b.tick : eventOrder(a.bytes) - eventOrder(b.bytes)
  );
  const data: number[] = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const delta = Math.max(0, ev.tick - prevTick);
    data.push(...writeVarLen(delta), ...ev.bytes);
    prevTick = ev.tick;
  }
  // End of Track 을 곡 끝 틱에 둬 DAW 에서 루프 길이가 그대로 보이게 한다.
  data.push(...writeVarLen(Math.max(0, endTick - prevTick)), 0xff, 0x2f, 0x00);
  return [0x4d, 0x54, 0x72, 0x6b, ...uint32BE(data.length), ...data];
}

function textMeta(tick: number, type: number, text: string): RawMidiEvent {
  const bytes = Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 0x80 ? code : 0x3f;
  });
  return { tick, bytes: [0xff, type, ...writeVarLen(bytes.length), ...bytes] };
}

function trackNameMeta(name: string): RawMidiEvent {
  return textMeta(0, 0x03, name);
}

function buildNoteTrack(
  notes: Array<{ midi: number; step: number; duration: number; velocity: number }>,
  channel: number,
  extraEvents: RawMidiEvent[] = [],
  endTick = 0
): number[] {
  const events: RawMidiEvent[] = [...extraEvents];
  for (const n of notes) {
    const start = Math.round(n.step * TICKS_PER_STEP);
    const end = Math.max(start + 20, Math.round((n.step + n.duration) * TICKS_PER_STEP));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity * 127)));
    const pitch = Math.max(0, Math.min(127, Math.round(n.midi)));
    events.push({ tick: start, bytes: [0x90 | channel, pitch, vel] });
    events.push({ tick: end, bytes: [0x80 | channel, pitch, 0] });
  }
  const lastTick = events.reduce((m, e) => Math.max(m, e.tick), 0);
  return encodeTrack(events, Math.max(endTick, lastTick));
}

/** 16마디는 A(1~8)·B(9~16), 그보다 짧으면 A 하나를 섹션 마커로 둔다. */
export function buildSectionMarkers(bars: number): Array<{ bar: number; label: string }> {
  if (bars >= 16) {
    return [
      { bar: 0, label: 'A' },
      { bar: bars / 2, label: 'B' },
    ];
  }
  return [{ bar: 0, label: 'A' }];
}

export const MIDI_TRACK_NAMES = ['Motif', 'Melody', 'Chords', 'Bass', 'Pad', 'Drums'] as const;

export function exportToMidi(
  compiled: CompiledSong,
  project: SongProject,
  chordInstrument: ChordInstrument = 'piano'
): Uint8Array {
  const usPerBeat = Math.round(60_000_000 / Math.max(40, Math.min(240, project.bpm)));
  const tempoBytes = [(usPerBeat >>> 16) & 0xff, (usPerBeat >>> 8) & 0xff, usPerBeat & 0xff];
  const endTick = compiled.totalSteps * TICKS_PER_STEP;
  const chiptune = Boolean(project.chiptuneMode);

  const majorPc = project.mode === 'minor' ? (project.keyRoot + 3) % 12 : project.keyRoot;
  const sharpsFlats = MAJOR_KEY_SIGNATURE[((majorPc % 12) + 12) % 12];
  const conductorEvents: RawMidiEvent[] = [
    trackNameMeta(MIDI_TRACK_NAMES[0]),
    { tick: 0, bytes: [0xff, 0x51, 0x03, ...tempoBytes] },
    { tick: 0, bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] },
    { tick: 0, bytes: [0xff, 0x59, 0x02, sharpsFlats & 0xff, project.mode === 'minor' ? 1 : 0] },
    ...buildSectionMarkers(compiled.bars).map((m) => textMeta(m.bar * 16 * TICKS_PER_STEP, 0x06, m.label)),
  ];
  const conductorTrack = encodeTrack(conductorEvents, endTick);

  const melodyProgram = MELODY_MIDI_PROGRAM[project.melodyInstrument] ?? 0;
  const melodyTrack = buildNoteTrack(
    compiled.melody,
    0,
    [trackNameMeta(MIDI_TRACK_NAMES[1]), { tick: 0, bytes: [0xc0, melodyProgram] }],
    endTick
  );

  // 80 Square Lead / 24 Nylon Guitar / 0 Acoustic Grand Piano
  const chordProgram = chiptune ? 80 : chordInstrument === 'guitar' ? 24 : 0;
  const chordTrack = buildNoteTrack(
    compiled.chords,
    1,
    [trackNameMeta(MIDI_TRACK_NAMES[2]), { tick: 0, bytes: [0xc1, chordProgram] }],
    endTick
  );

  // 38 Synth Bass 1 / 33 Finger Bass
  const bassTrack = buildNoteTrack(
    compiled.bass,
    2,
    [trackNameMeta(MIDI_TRACK_NAMES[3]), { tick: 0, bytes: [0xc2, chiptune ? 38 : 33] }],
    endTick
  );

  // 80 Square Lead / 89 Warm Pad
  const padTrack = buildNoteTrack(
    compiled.pad ?? [],
    3,
    [trackNameMeta(MIDI_TRACK_NAMES[4]), { tick: 0, bytes: [0xc3, chiptune ? 80 : 89] }],
    endTick
  );

  const drumTrack = buildNoteTrack(
    compiled.drums.map((d) => ({
      midi: DRUM_NOTE[d.kind],
      step: d.step,
      duration: 1,
      velocity: d.velocity,
    })),
    9,
    [trackNameMeta(MIDI_TRACK_NAMES[5])],
    endTick
  );

  const tracks = [conductorTrack, melodyTrack, chordTrack, bassTrack, padTrack, drumTrack];
  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06,
    ...uint16BE(1), // Format 1
    ...uint16BE(tracks.length),
    ...uint16BE(PPQ),
  ];

  return new Uint8Array([...header, ...tracks.flat()]);
}
