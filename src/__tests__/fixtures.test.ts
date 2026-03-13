import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  computeHash,
  saveFixture,
  loadFixture,
  lookupFixture,
  loadManifest,
} from '../fixtures/index';
import type { FixtureEntry } from '../fixtures/index';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-sim-fixtures-'));
}

const SAMPLE_ENTRY: Omit<FixtureEntry, 'hash'> = {
  timestamp: '2024-01-01T00:00:00.000Z',
  durationMs: 42,
  serverIdentity: 'http://localhost:3000',
  tool: 'my_tool',
  redactedInput: { id: 1 },
  redactedOutput: { result: 'ok' },
};

describe('computeHash', () => {
  it('returns a 16-char hex string', () => {
    const hash = computeHash('my_tool', { id: 1 });
    expect(hash).toHaveLength(16);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is deterministic', () => {
    expect(computeHash('t', { a: 1 })).toBe(computeHash('t', { a: 1 }));
  });

  it('differs for different inputs', () => {
    expect(computeHash('t', { a: 1 })).not.toBe(computeHash('t', { a: 2 }));
    expect(computeHash('t', {})).not.toBe(computeHash('u', {}));
  });
});

describe('saveFixture / loadFixture', () => {
  it('writes a fixture file and reads it back', () => {
    const dir = tmpDir();
    const hash = computeHash(SAMPLE_ENTRY.tool, SAMPLE_ENTRY.redactedInput);
    const entry: FixtureEntry = { hash, ...SAMPLE_ENTRY };

    saveFixture(dir, entry);

    const loaded = loadFixture(dir, hash);
    expect(loaded).not.toBeNull();
    expect(loaded?.tool).toBe('my_tool');
    expect(loaded?.redactedOutput).toEqual({ result: 'ok' });
  });

  it('updates manifest on save', () => {
    const dir = tmpDir();
    const hash = computeHash(SAMPLE_ENTRY.tool, SAMPLE_ENTRY.redactedInput);
    saveFixture(dir, { hash, ...SAMPLE_ENTRY });

    const manifest = loadManifest(dir);
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0].hash).toBe(hash);
    expect(manifest.entries[0].tool).toBe('my_tool');
  });

  it('returns null for missing fixture', () => {
    const dir = tmpDir();
    expect(loadFixture(dir, 'nonexistent')).toBeNull();
  });
});

describe('lookupFixture', () => {
  it('finds a fixture by tool name and input', () => {
    const dir = tmpDir();
    const hash = computeHash(SAMPLE_ENTRY.tool, SAMPLE_ENTRY.redactedInput);
    saveFixture(dir, { hash, ...SAMPLE_ENTRY });

    const found = lookupFixture(dir, SAMPLE_ENTRY.tool, SAMPLE_ENTRY.redactedInput);
    expect(found).not.toBeNull();
    expect(found?.hash).toBe(hash);
  });

  it('returns null when fixture does not exist', () => {
    const dir = tmpDir();
    expect(lookupFixture(dir, 'unknown_tool', {})).toBeNull();
  });
});

describe('loadManifest', () => {
  it('returns empty manifest when directory does not exist', () => {
    const dir = path.join(os.tmpdir(), 'mcp-no-such-dir-' + Date.now());
    const manifest = loadManifest(dir);
    expect(manifest.entries).toHaveLength(0);
    expect(manifest.version).toBe('1');
  });
});
