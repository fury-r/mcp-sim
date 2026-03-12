export type Scalar = string | number | boolean | null;
export type JsonValue = Scalar | JsonValue[] | { [key: string]: JsonValue };

export interface RedactRegexRule {
  pattern: string;
  replace: string;
}

export interface RedactConfig {
  regexes: RedactRegexRule[];
  json_pointers: string[];
}

export interface RetryConfig {
  max: number;
  backoff_ms: number;
}

export interface ExpectOptions {
  unordered_arrays?: boolean;
}

export interface ApproxMatcher {
  value: number;
  tolerance: number;
}

export interface ExpectSpec {
  exact?: JsonValue;
  partial?: JsonValue;
  regex?: Record<string, string>;
  contains?: Record<string, JsonValue>;
  approx?: Record<string, ApproxMatcher>;
  options?: ExpectOptions;
}

export interface ScenarioStep {
  name: string;
  tool: string;
  input: JsonValue;
  expect?: ExpectSpec;
  save_as?: Record<string, string>;
  retries?: RetryConfig;
  timeout_ms?: number;
}

export interface ScenarioDefaults {
  timeout_ms?: number;
  retries?: RetryConfig;
}

export interface ScenarioDocument {
  version: number;
  name: string;
  description?: string;
  vars?: Record<string, Scalar>;
  redact?: RedactConfig;
  defaults?: ScenarioDefaults;
  steps: ScenarioStep[];
}

export function validateScenarioDocument(value: unknown): ScenarioDocument {
  if (!isRecord(value)) {
    throw new Error("Scenario must be an object");
  }

  const { version, name, steps } = value;
  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new Error("Scenario version must be an integer");
  }
  if (typeof name !== "string" || !name.trim()) {
    throw new Error("Scenario name must be a non-empty string");
  }
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("Scenario steps must be a non-empty array");
  }

  for (const step of steps) {
    if (!isRecord(step) || typeof step.name !== "string" || typeof step.tool !== "string") {
      throw new Error("Each step requires string fields: name and tool");
    }
    if (!("input" in step)) {
      throw new Error(`Step "${step.name}" is missing required field: input`);
    }
  }

  return value as ScenarioDocument;
}

export function interpolateString(
  raw: string,
  vars: Record<string, string | number>,
  env: NodeJS.ProcessEnv,
): string {
  return raw.replace(/\$\{(vars|env)\.([A-Za-z_][A-Za-z0-9_-]*)\}/g, (_match, source, key) => {
    if (source === "vars") {
      const value = vars[key];
      if (value === undefined) {
        throw new Error(`Missing variable: vars.${key}`);
      }
      return String(value);
    }
    const value = env[key];
    if (value === undefined) {
      throw new Error(`Missing environment variable: env.${key}`);
    }
    return value;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
