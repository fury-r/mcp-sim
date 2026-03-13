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

function parseJsonFile(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch (err) {
    throw new Error(`Invalid JSON in fixture file: ${filePath} (${(err as Error).message})`);
  }
}

function isFixtureEntry(value: unknown): value is FixtureEntry {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.hash === 'string' &&
    typeof entry.timestamp === 'string' &&
    typeof entry.durationMs === 'number' &&
    typeof entry.serverIdentity === 'string' &&
    typeof entry.tool === 'string' &&
    'redactedInput' in entry &&
    'redactedOutput' in entry
  );
}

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

  const parsed = parseJsonFile(filePath) as FixtureManifest;
  if (
    typeof parsed.version !== 'string' ||
    !Array.isArray(parsed.entries) ||
    parsed.entries.some(
      (entry) =>
        entry === null ||
        typeof entry !== 'object' ||
        typeof (entry as ManifestEntry).hash !== 'string' ||
        typeof (entry as ManifestEntry).tool !== 'string'
    )
  ) {
    throw new Error(`Invalid fixture manifest format: ${filePath}`);
  }

  return parsed;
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

  const parsed = parseJsonFile(filePath);
  if (!isFixtureEntry(parsed)) {
    throw new Error(`Invalid fixture format: ${filePath}`);
  }

  return parsed;
}

export function lookupFixture(
  fixturesDir: string,
  tool: string,
  redactedInput: unknown
): FixtureEntry | null {
  const hash = computeHash(tool, redactedInput);
  return loadFixture(fixturesDir, hash);
}
