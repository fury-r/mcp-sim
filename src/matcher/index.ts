/**
 * Matcher: expectation engine for MCP tool responses.
 *
 * Supports:
 *  - exact    – deep-strict equality
 *  - partial  – actual must contain all keys/values in expected
 *  - regex    – actual (stringified) must match the regex
 *  - contains – actual string/array/object must contain expected
 *  - numeric tolerance and unordered array comparison
 */

import type { Expectation } from '../scenario/schema';

export interface MatchResult {
  pass: boolean;
  message: string;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function deepEqual(
  a: unknown,
  b: unknown,
  tolerance?: number
): boolean {
  if (typeof a === 'number' && typeof b === 'number' && tolerance !== undefined) {
    return Math.abs(a - b) <= tolerance;
  }
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i], tolerance));
  }

  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    if (ka.length !== kb.length) return false;
    return ka.every((k) =>
      deepEqual(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
        tolerance
      )
    );
  }
  return false;
}

function partialMatch(
  actual: unknown,
  expected: unknown,
  tolerance?: number
): boolean {
  if (deepEqual(actual, expected, tolerance)) return true;
  if (
    typeof expected !== 'object' ||
    expected === null ||
    typeof actual !== 'object' ||
    actual === null
  ) {
    return false;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return false;
    return expected.every((item) =>
      (actual as unknown[]).some((a) => partialMatch(a, item, tolerance))
    );
  }
  return Object.entries(expected as Record<string, unknown>).every(([k, v]) =>
    partialMatch((actual as Record<string, unknown>)[k], v, tolerance)
  );
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return [...value.map(sortDeep)].sort((a, b) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b))
    );
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as object).sort()) {
      out[k] = sortDeep((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

function containsMatch(actual: unknown, expected: unknown): boolean {
  if (typeof actual === 'string' && typeof expected === 'string') {
    return actual.includes(expected);
  }
  if (Array.isArray(actual)) {
    return (expected as unknown[]).every !== undefined
      ? (expected as unknown[]).every((item) =>
          actual.some((a) => deepEqual(a, item))
        )
      : actual.some((a) => deepEqual(a, expected));
  }
  if (typeof actual === 'object' && actual !== null) {
    return partialMatch(actual, expected);
  }
  return false;
}

// ── public API ────────────────────────────────────────────────────────────────

/**
 * Test a single expectation against the actual tool response.
 */
export function matchExpectation(
  actual: unknown,
  expectation: Expectation
): MatchResult {
  const { strategy, value, tolerance, unordered } = expectation;

  try {
    switch (strategy) {
      case 'exact': {
        const a = unordered ? sortDeep(actual) : actual;
        const e = unordered ? sortDeep(value) : value;
        const pass = deepEqual(a, e, tolerance);
        return {
          pass,
          message: pass
            ? 'Exact match passed'
            : `Exact match failed.\n  Expected: ${JSON.stringify(e)}\n  Actual:   ${JSON.stringify(a)}`,
        };
      }

      case 'partial': {
        const pass = partialMatch(actual, value, tolerance);
        return {
          pass,
          message: pass
            ? 'Partial match passed'
            : `Partial match failed.\n  Expected to contain: ${JSON.stringify(value)}\n  Actual: ${JSON.stringify(actual)}`,
        };
      }

      case 'regex': {
        if (typeof value !== 'string') {
          return { pass: false, message: 'Regex strategy requires a string value' };
        }
        const regex = new RegExp(value);
        const subject =
          typeof actual === 'string' ? actual : JSON.stringify(actual);
        const pass = regex.test(subject);
        return {
          pass,
          message: pass
            ? 'Regex match passed'
            : `Regex match failed.\n  Pattern: ${value}\n  Subject: ${subject}`,
        };
      }

      case 'contains': {
        const pass = containsMatch(actual, value);
        return {
          pass,
          message: pass
            ? 'Contains match passed'
            : `Contains match failed.\n  Expected to contain: ${JSON.stringify(value)}\n  Actual: ${JSON.stringify(actual)}`,
        };
      }

      default:
        return { pass: false, message: `Unknown strategy: ${strategy}` };
    }
  } catch (err) {
    return {
      pass: false,
      message: `Matcher threw an error: ${(err as Error).message}`,
    };
  }
}

/**
 * Run all expectations for a step; returns aggregated results.
 */
export function matchAllExpectations(
  actual: unknown,
  expectations: Expectation[]
): { pass: boolean; results: MatchResult[] } {
  const results = expectations.map((e) => matchExpectation(actual, e));
  return { pass: results.every((r) => r.pass), results };
}
