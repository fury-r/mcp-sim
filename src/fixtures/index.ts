import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface FixtureEntry {
  hash: string;
  timestamp: string;
  durationMs: number;
  serverIdentity: string;
  tool: string;
  redactedInput: unknown;
  redactedOutput: unknown;
  error?: string;
}

interface ManifestEntry {
  hash: string;
  tool: string;
}

interface FixtureManifest {
  version: string;
  entries: ManifestEntry[];
}

const MANIFEST_NAME = 'manifest.json';

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }

  return JSON.stringify(value);
}

function fixturePath(fixturesDir: string, hash: string): string {
  return path.join(fixturesDir, `${hash}.json`);
}

function manifestPath(fixturesDir: string): string {
  return path.join(fixturesDir, MANIFEST_NAME);
}

export function computeHash(tool: string, redactedInput: unknown): string {
  const input = `${tool}:${stableStringify(redactedInput)}`;
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 16);
}

export function loadManifest(fixturesDir: string): FixtureManifest {
  const filePath = manifestPath(fixturesDir);
  if (!fs.existsSync(filePath)) {
    return { version: '1', entries: [] };
  }

  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as FixtureManifest;
  return {
    version: parsed.version ?? '1',
    entries: parsed.entries ?? [],
  };
}

export function saveFixture(fixturesDir: string, entry: FixtureEntry): void {
  fs.mkdirSync(fixturesDir, { recursive: true });
  fs.writeFileSync(fixturePath(fixturesDir, entry.hash), JSON.stringify(entry, null, 2), 'utf8');

  const manifest = loadManifest(fixturesDir);
  if (!manifest.entries.some((existing) => existing.hash === entry.hash)) {
    manifest.entries.push({ hash: entry.hash, tool: entry.tool });
    fs.writeFileSync(manifestPath(fixturesDir), JSON.stringify(manifest, null, 2), 'utf8');
  }
}

export function loadFixture(fixturesDir: string, hash: string): FixtureEntry | null {
  const filePath = fixturePath(fixturesDir, hash);
  if (!fs.existsSync(filePath)) {
    return null;
  }

  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as FixtureEntry;
}

export function lookupFixture(
  fixturesDir: string,
  tool: string,
  redactedInput: unknown
): FixtureEntry | null {
  const hash = computeHash(tool, redactedInput);
  return loadFixture(fixturesDir, hash);
}
