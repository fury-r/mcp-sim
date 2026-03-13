/**
 * Scenario YAML schema: TypeScript types and interfaces for mcp-mock-sim scenarios.
 */

/** Supported match strategies for expectations */
export type MatchStrategy = 'exact' | 'partial' | 'regex' | 'contains';

/** A single expectation on a tool's output */
export interface Expectation {
  /** Match strategy to use */
  strategy: MatchStrategy;
  /** Expected value (object for exact/partial/contains, string for regex) */
  value: unknown;
  /**
   * Optional numeric tolerance for numeric comparisons.
   * E.g. 0.01 means values within 1% are considered equal.
   */
  tolerance?: number;
  /** When true, array comparison is order-insensitive */
  unordered?: boolean;
}

/** A redaction rule to sanitise sensitive data */
export interface RedactRule {
  /** A regex pattern string matched against string values */
  pattern?: string;
  /** JSON Pointer path (RFC 6901) to redact, e.g. "/input/token" */
  pointer?: string;
  /** Replacement string (default: "[REDACTED]") */
  replacement?: string;
}

/** A single step in a scenario */
export interface ScenarioStep {
  /** Human-readable name for this step */
  name: string;
  /** MCP tool name to call */
  tool: string;
  /** Input arguments for the tool (supports variable interpolation) */
  input: Record<string, unknown>;
  /** Expectations on the tool output */
  expect?: Expectation[];
  /**
   * Save part of the response as a named variable for use in later steps.
   * Key: variable name; Value: JSON Pointer to extract from response.
   * Example: { "issue_id": "/id" }
   */
  save_as?: Record<string, string>;
  /** Number of times to retry on failure (default: 0) */
  retries?: number;
  /** Timeout in milliseconds (default: 30000) */
  timeout_ms?: number;
}

/** Top-level scenario document */
export interface Scenario {
  /** Scenario version (for forward compatibility) */
  version: string;
  /** Human-readable scenario name */
  name: string;
  /** Optional description */
  description?: string;
  /** Steps to execute in order */
  steps: ScenarioStep[];
  /** Redaction rules applied to recordings and logs */
  redact?: RedactRule[];
  /**
   * Variables seeded at scenario start.
   * Env vars can be referenced as ${env.NAME} – they are NOT stored.
   */
  vars?: Record<string, string>;
}
