import { describe, expect, it } from 'vitest';
import { recordSetEntry, repeatPrevious, startSet } from '../../src/model/draft';
import { formatMs, setTimings } from '../../src/model/setTiming';

describe('set flow', () => {
  it('Start set creates an empty row with the start time and no end', () => {
    const set = startSet(1000);
    expect(set.startedAt).toBe(1000);
    expect(set).not.toHaveProperty('endedAt');
    expect(set.segments).toMatchObject([{ reps: '', weight: '' }]);
  });

  it('the first entry records the end; later entries do not move it', () => {
    const entered = recordSetEntry(startSet(1000), 41_000);
    expect(entered.endedAt).toBe(41_000);
    expect(recordSetEntry(entered, 99_000)).toBe(entered);
  });

  it('Repeat fills from the previous set with fresh ids and counts as the entry', () => {
    const prev = {
      ...startSet(0),
      endedAt: 30_000,
      segments: [
        { id: 'a', reps: '8', weight: '120' },
        { id: 'b', reps: '4', weight: '110' },
      ],
    };
    const next = repeatPrevious(startSet(120_000), prev, 150_000);
    expect(next.segments).toMatchObject([
      { reps: '8', weight: '120' },
      { reps: '4', weight: '110' },
    ]);
    expect(next.segments.map((s) => s.id)).not.toContain('a');
    expect(next).toMatchObject({ startedAt: 120_000, endedAt: 150_000 });
  });
});

describe('setTimings', () => {
  it('gives each set its duration and the rest since the previous set ended', () => {
    const t = setTimings([
      { startedAt: 0, endedAt: 40_000 },
      { startedAt: 145_000, endedAt: 180_000 },
      { startedAt: 270_000 }, // in progress
    ]);
    expect(t).toEqual([
      { durationMs: 40_000 },
      { durationMs: 35_000, restMs: 105_000 },
      { restMs: 90_000 },
    ]);
  });

  it('leaves out negative values', () => {
    expect(
      setTimings([
        { startedAt: 100_000, endedAt: 50_000 },
        { startedAt: 10_000, endedAt: 20_000 },
      ]),
    ).toEqual([{}, { durationMs: 10_000 }]);
  });

  it('formats milliseconds as m:ss', () => {
    expect(formatMs(105_400)).toBe('1:45');
    expect(formatMs(3_723_000)).toBe('1:02:03');
  });
});
