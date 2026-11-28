import { describe, expect, it } from 'vitest';
import { formatVersion } from '../../src/version';

describe('formatVersion', () => {
  it('combines the version with the UTC build date', () => {
    expect(formatVersion('0.1.0', new Date('2026-11-27T23:30:00Z'))).toBe('v0.1.0 · 2026-11-27');
  });
});
