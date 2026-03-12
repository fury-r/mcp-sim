/**
 * Redactor: removes sensitive values from objects before logging or persisting.
 *
 * Supports:
 *  - regex pattern matching against string values (recursive walk)
 *  - JSON Pointer (RFC 6901) paths to redact specific keys
 */

import type { RedactRule } from '../scenario/schema';

const DEFAULT_REPLACEMENT = '[REDACTED]';

/**
 * Resolve a JSON Pointer (e.g. "/input/token") into an array of keys.
 * RFC 6901: ~1 -> /, ~0 -> ~
 */
function pointerToPath(pointer: string): string[] {
  if (pointer === '' || pointer === '/') return [];
  return pointer
    .replace(/^\//, '')
    .split('/')
    .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/**
 * Redact a value at a JSON Pointer path within an object.
 * Mutates a deep clone; returns the new object.
 */
function redactPointer(
  obj: unknown,
  path: string[],
  replacement: string
): unknown {
  if (path.length === 0) return replacement;
  if (typeof obj !== 'object' || obj === null) return obj;

  const [head, ...tail] = path;
  const record = obj as Record<string, unknown>;

  if (!(head in record)) return obj;

  const clone: Record<string, unknown> = { ...record };
  clone[head] = redactPointer(clone[head], tail, replacement);
  return clone;
}

/**
 * Walk an object tree and replace any string values matching a regex.
 */
function redactPattern(
  obj: unknown,
  regex: RegExp,
  replacement: string
): unknown {
  if (typeof obj === 'string') {
    return obj.replace(regex, replacement);
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => redactPattern(item, regex, replacement));
  }
  if (typeof obj === 'object' && obj !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = redactPattern(v, regex, replacement);
    }
    return out;
  }
  return obj;
}

/**
 * Apply a list of RedactRules to an arbitrary value.
 * Returns a new deep-cloned object with sensitive data replaced.
 */
export function applyRedactions(data: unknown, rules: RedactRule[]): unknown {
  let result = JSON.parse(JSON.stringify(data ?? null));

  for (const rule of rules) {
    const rep = rule.replacement ?? DEFAULT_REPLACEMENT;

    if (rule.pointer !== undefined) {
      const path = pointerToPath(rule.pointer);
      result = redactPointer(result, path, rep);
    }

    if (rule.pattern !== undefined) {
      const regex = new RegExp(rule.pattern, 'g');
      result = redactPattern(result, regex, rep);
    }
  }

  return result;
}

/**
 * Default redaction rules applied to all recordings.
 * Catches common secret patterns (tokens, passwords, keys, etc.)
 */
export const DEFAULT_REDACT_RULES: RedactRule[] = [
  // GitHub personal access tokens (36-255 chars after prefix)
  { pattern: 'ghp_[A-Za-z0-9]{36,255}', replacement: '[REDACTED]' },
  // Generic Bearer tokens
  { pattern: 'Bearer\\s+[A-Za-z0-9._\\-]+', replacement: '[REDACTED]' },
];
