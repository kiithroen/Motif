import { describe, expect, it } from 'vitest';
import { compileSong, resizeProjectBars } from '../src/core/compiler';
import { MIDI_TRACK_NAMES, buildSectionMarkers, exportToMidi } from '../src/core/midi';
import { createDefaultProject } from '../src/core/model';

interface ParsedEvent {
  tick: number;
  status: number;
  metaType?: number;
  data: number[];
}

function readU32(bytes: Uint8Array, off: number): number {
  return ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
}

function readVarLen(bytes: Uint8Array, off: number): { value: number; next: number } {
  let value = 0;
  let i = off;
  for (;;) {
    const b = bytes[i++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { value, next: i };
}

function splitTracks(bytes: Uint8Array): Uint8Array[] {
  const tracks: Uint8Array[] = [];
  let off = 14;
  while (off < bytes.length) {
    expect(String.fromCharCode(...bytes.slice(off, off + 4))).toBe('MTrk');
    const len = readU32(bytes, off + 4);
    tracks.push(bytes.slice(off + 8, off + 8 + len));
    off += 8 + len;
  }
  expect(off).toBe(bytes.length);
  return tracks;
}

function parseTrack(data: Uint8Array): ParsedEvent[] {
  const events: ParsedEvent[] = [];
  let off = 0;
  let tick = 0;
  while (off < data.length) {
    const delta = readVarLen(data, off);
    tick += delta.value;
    off = delta.next;
    const status = data[off++];
    if (status === 0xff) {
      const metaType = data[off++];
      const len = readVarLen(data, off);
      off = len.next;
      events.push({ tick, status, metaType, data: Array.from(data.slice(off, off + len.value)) });
      off += len.value;
    } else {
      const hi = status & 0xf0;
      const size = hi === 0xc0 || hi === 0xd0 ? 1 : 2;
      events.push({ tick, status, data: Array.from(data.slice(off, off + size)) });
      off += size;
    }
  }
  return events;
}

const text = (e: ParsedEvent) => String.fromCharCode(...e.data);
const TICKS_PER_STEP = 120;

describe('standard MIDI exporter', () => {
  it('writes MThd header with a conductor track plus one named track per part', () => {
    const p = createDefaultProject();
    const bytes = exportToMidi(compileSong(p), p);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    const trackCount = (bytes[10] << 8) | bytes[11];
    expect(trackCount).toBe(MIDI_TRACK_NAMES.length);

    const tracks = splitTracks(bytes).map(parseTrack);
    expect(tracks).toHaveLength(MIDI_TRACK_NAMES.length);
    tracks.forEach((events, idx) => {
      const nameEv = events.find((e) => e.metaType === 0x03);
      expect(nameEv && text(nameEv)).toBe(MIDI_TRACK_NAMES[idx]);
    });
  });

  it('ends every track at the song length so DAWs keep the loop length', () => {
    const p = createDefaultProject();
    const compiled = compileSong(p);
    const tracks = splitTracks(exportToMidi(compiled, p)).map(parseTrack);
    for (const events of tracks) {
      const eot = events[events.length - 1];
      expect(eot.metaType).toBe(0x2f);
      expect(eot.tick).toBe(compiled.totalSteps * TICKS_PER_STEP);
    }
  });

  it('puts tempo, 4/4 time signature, key signature and section markers on the conductor track', () => {
    const p = resizeProjectBars(createDefaultProject(), 16);
    p.keyRoot = 2; // D
    p.mode = 'major';
    const compiled = compileSong(p);
    const conductor = parseTrack(splitTracks(exportToMidi(compiled, p))[0]);

    const tempo = conductor.find((e) => e.metaType === 0x51)!;
    expect((tempo.data[0] << 16) | (tempo.data[1] << 8) | tempo.data[2]).toBe(Math.round(60_000_000 / p.bpm));
    expect(conductor.find((e) => e.metaType === 0x58)?.data.slice(0, 2)).toEqual([4, 2]);
    expect(conductor.find((e) => e.metaType === 0x59)?.data).toEqual([2, 0]);

    const markers = conductor.filter((e) => e.metaType === 0x06).map((e) => ({ tick: e.tick, label: text(e) }));
    expect(markers).toEqual(
      buildSectionMarkers(16).map((m) => ({ tick: m.bar * 16 * TICKS_PER_STEP, label: m.label }))
    );
    expect(markers.map((m) => m.label)).toEqual(['A', 'B']);
  });

  it('encodes minor keys by their relative major and flats as negative numbers', () => {
    const am = createDefaultProject();
    am.keyRoot = 9;
    am.mode = 'minor';
    const amKey = parseTrack(splitTracks(exportToMidi(compileSong(am), am))[0]).find((e) => e.metaType === 0x59);
    expect(amKey?.data).toEqual([0, 1]);

    const f = createDefaultProject();
    f.keyRoot = 5;
    const fKey = parseTrack(splitTracks(exportToMidi(compileSong(f), f))[0]).find((e) => e.metaType === 0x59);
    expect(fKey?.data).toEqual([0xff, 0]);
  });

  it('exports the pad track and switches programs for the 8-bit set', () => {
    const p = createDefaultProject();
    const compiled = compileSong(p);
    const tracks = splitTracks(exportToMidi(compiled, p)).map(parseTrack);
    const padIdx = MIDI_TRACK_NAMES.indexOf('Pad');
    const padNotes = tracks[padIdx].filter((e) => (e.status & 0xf0) === 0x90 && e.data[1] > 0);
    expect(padNotes.length).toBe(compiled.pad.length);

    const chip = { ...p, chiptuneMode: true };
    const chipTracks = splitTracks(exportToMidi(compileSong(chip), chip)).map(parseTrack);
    const program = (events: ParsedEvent[]) => events.find((e) => (e.status & 0xf0) === 0xc0)?.data[0];
    const chordsIdx = MIDI_TRACK_NAMES.indexOf('Chords');
    expect(program(chipTracks[chordsIdx])).not.toBe(program(tracks[chordsIdx]));
    expect(program(chipTracks[padIdx])).not.toBe(program(tracks[padIdx]));
  });

  it('orders Note Off before Note On on same tick and reflects chord/melody instruments', () => {
    const p = createDefaultProject();
    p.melodyInstrument = 'piano';
    p.baked = true;
    p.bakedMelody = [
      { id: 'n1', midi: 60, step: 0, duration: 4, velocity: 0.8 },
      { id: 'n2', midi: 60, step: 4, duration: 4, velocity: 0.8 },
    ];
    const compiled = compileSong(p, 'piano');
    const melodyIdx = MIDI_TRACK_NAMES.indexOf('Melody');
    const chordsIdx = MIDI_TRACK_NAMES.indexOf('Chords');
    const pianoTracks = splitTracks(exportToMidi(compiled, p, 'piano')).map(parseTrack);
    const guitarTracks = splitTracks(exportToMidi(compiled, p, 'guitar')).map(parseTrack);

    const melody = pianoTracks[melodyIdx];
    expect(melody.find((e) => e.status === 0xc0)?.data).toEqual([0]);
    const at480 = melody.filter((e) => e.tick === 480 && e.data[0] === 60);
    expect(at480.map((e) => e.status & 0xf0)).toEqual([0x80, 0x90]);

    expect(pianoTracks[chordsIdx].find((e) => e.status === 0xc1)?.data).toEqual([0]);
    expect(guitarTracks[chordsIdx].find((e) => e.status === 0xc1)?.data).toEqual([24]);
  });
});
