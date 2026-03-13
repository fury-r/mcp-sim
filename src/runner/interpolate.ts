/**
 * Variable interpolation utilities.
 *
 * Supports:
 *   ${vars.name}        – value from the scenario vars / saved variables map
 *   ${env.NAME}         – value from process.env (never persisted)
 */

/**
 * Interpolate all ${vars.*} and ${env.*} placeholders in a string.
 */
export function interpolateString(
  template: string,
  vars: Record<string, string>
): string {
  return template.replace(/\$\{(vars|env)\.([^}]+)\}/g, (_match, kind, key) => {
    if (kind === 'env') {
      const val = process.env[key];
      if (val === undefined) {
        throw new Error(
          `Environment variable "${key}" is not set. ` +
            'Env vars must be present at runtime and are never stored to disk.'
        );
      }
      return val;
    }
    // kind === 'vars'
    if (!(key in vars)) {
      throw new Error(
        `Variable "${key}" is not defined. ` +
          'Make sure it is declared in the scenario vars or saved by a previous step.'
      );
    }
    return vars[key];
  });
}

/**
 * Recursively interpolate all string values in an object.
 */
export function interpolateObject(
  obj: unknown,
  vars: Record<string, string>
): unknown {
  if (typeof obj === 'string') {
    return interpolateString(obj, vars);
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => interpolateObject(item, vars));
  }
  if (typeof obj === 'object' && obj !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = interpolateObject(v, vars);
    }
    return out;
  }
  return obj;
}

/**
 * Extract a value from an object using a JSON Pointer (RFC 6901).
 * E.g. "/id" on { id: 42 } => "42"
 */
export function extractByPointer(obj: unknown, pointer: string): string {
  if (!pointer.startsWith('/') && pointer !== '') {
    throw new Error(`Invalid JSON Pointer: "${pointer}" (must start with /)`);
  }
  const keys = pointer === '' ? [] : pointer.replace(/^\//, '').split('/');
  let current: unknown = obj;
  for (const key of keys) {
    const k = key.replace(/~1/g, '/').replace(/~0/g, '~');
    if (typeof current !== 'object' || current === null) {
      throw new Error(`Cannot traverse path "${pointer}": hit a non-object`);
    }
    current = (current as Record<string, unknown>)[k];
  }
  return String(current);
}
