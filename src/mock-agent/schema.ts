/**
 * Mock Agent – TypeScript types and interfaces.
 *
 * A mock agent simulates the behavior of an LLM-based client that drives
 * MCP tool calls.  It lets you:
 *
 *   - Define deterministic tool-call sequences (scripted agents)
 *   - Define conditional, branching workflows (rule-based agents)
 *   - Inject errors or latency into specific tools (AgentTransport decorator)
 *   - Assert on the full call trace after a run
 *
 * Shortcomings of existing approaches that this module addresses:
 *
 *  1. No agent-loop simulation – the existing runner executes a linear YAML
 *     scenario; there is no iterative "observe → decide → act" cycle.
 *  2. No conditional branching – scenarios are purely sequential; real agents
 *     branch based on tool responses.
 *  3. No error/latency injection – there is no way to test how an agent (or
 *     the MCP server) behaves under adverse conditions without spinning up a
 *     real failing server.
 *  4. No call-trace assertions – there is no first-class API for asserting
 *     "tool X was called N times with these arguments in this order".
 *  5. No context propagation – the existing `save_as` mechanism only lives
 *     inside YAML scenarios; programmatic agents need the same capability.
 */

// ── Primitive types ───────────────────────────────────────────────────────────

/** Arbitrary key-value arguments passed to a tool */
export type ToolCallArgs = Record<string, unknown>;

// ── Assertion operator ────────────────────────────────────────────────────────

/**
 * How to compare an extracted value against an expected value.
 *
 *  - eq / neq         : deep equality / inequality
 *  - gt / lt          : numeric greater-than / less-than
 *  - contains         : string substring, array element, or object subset
 *  - regex            : regex test against the stringified value
 *  - exists           : value is not null/undefined
 *  - not_exists       : value is null/undefined
 */
export type AssertionOp =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'lt'
  | 'contains'
  | 'regex'
  | 'exists'
  | 'not_exists';

// ── Response assertion ────────────────────────────────────────────────────────

/**
 * Assert that a value inside a tool response meets a condition.
 * The value is extracted with a JSON Pointer (RFC 6901).
 *
 * @example
 * // assert that /status equals "ok"
 * { pointer: '/status', op: 'eq', expected: 'ok' }
 *
 * @example
 * // assert that /count is greater than 0
 * { pointer: '/count', op: 'gt', expected: 0 }
 */
export interface ResponseAssertion {
  /** JSON Pointer (RFC 6901) into the response, e.g. "/status" or "/items/0/id" */
  pointer: string;
  /** Comparison operator */
  op: AssertionOp;
  /** Expected value (not required for exists / not_exists) */
  expected?: unknown;
}

// ── Scripted action ───────────────────────────────────────────────────────────

/**
 * A single step the mock agent will execute.
 *
 * String values in `args` support `${ctx.VAR}` interpolation where VAR is a
 * key previously stored in the agent context via `saveAs`.
 *
 * @example
 * {
 *   name: 'fetch item',
 *   tool: 'get_item',
 *   args: { id: '${ctx.itemId}' },
 *   assertResponse: [{ pointer: '/status', op: 'eq', expected: 'active' }],
 *   saveAs: { itemName: '/name' }
 * }
 */
export interface ScriptedAction {
  /** Human-readable label (appears in call records and error messages) */
  name?: string;
  /** MCP tool name to call */
  tool: string;
  /** Arguments to pass to the tool */
  args: ToolCallArgs;
  /** Optional assertions on the tool response */
  assertResponse?: ResponseAssertion[];
  /**
   * Extract values from the response into the agent context map.
   * Key = context variable name; Value = JSON Pointer into the response.
   *
   * @example
   * // store the returned issue id for use in a subsequent step
   * { issueId: '/id' }
   */
  saveAs?: Record<string, string>;
}

// ── Rule condition ────────────────────────────────────────────────────────────

/**
 * Condition evaluated against the current agent context map.
 * The `variable` field names a key in the context; `op` and `value`
 * define the comparison.
 */
export interface RuleCondition {
  /** Name of the context variable to test (key in the context map) */
  variable: string;
  /** How to compare the context value */
  op: AssertionOp;
  /** Expected value (not required for exists / not_exists) */
  value?: unknown;
}

// ── Agent rule ────────────────────────────────────────────────────────────────

/**
 * A reactive rule: when ALL conditions hold, execute the action.
 *
 * Rules are evaluated after every action.  The first matching rule fires;
 * then all rules are re-evaluated from the top.  This continues until no
 * rule fires or `maxIterations` is reached.
 *
 * @example
 * {
 *   name: 'fetch each item',
 *   when: [{ variable: 'nextItemId', op: 'exists' }],
 *   then: { tool: 'get_item', args: { id: '${ctx.nextItemId}' } },
 *   maxFires: 10
 * }
 */
export interface AgentRule {
  /** Human-readable rule name (used in error messages) */
  name: string;
  /** All conditions must hold for this rule to fire */
  when: RuleCondition[];
  /** Action to execute when the rule fires */
  then: ScriptedAction;
  /**
   * Maximum number of times this rule is allowed to fire.
   * Default: unlimited.
   */
  maxFires?: number;
}

// ── Behaviour configs ─────────────────────────────────────────────────────────

/** A scripted agent runs an ordered, fixed list of actions. */
export interface ScriptedBehaviorConfig {
  type: 'scripted';
  /** Ordered list of actions the agent will execute */
  actions: ScriptedAction[];
}

/**
 * A rule-based agent iterates rules until none fire (or maxIterations is hit).
 * Useful for simulating multi-turn, conditional agent workflows.
 */
export interface RuleBasedBehaviorConfig {
  type: 'rule-based';
  /**
   * Actions always executed first (before rule evaluation begins).
   * Typically used to seed initial context, e.g. a "list_items" call that
   * stores the first item id for subsequent rule-driven fetches.
   */
  initialActions?: ScriptedAction[];
  /** Rules evaluated repeatedly until none fire */
  rules: AgentRule[];
  /**
   * Maximum number of rule-evaluation loops.
   * Guards against infinite loops in rule definitions.
   * Default: 100.
   */
  maxIterations?: number;
}

/** Union of all supported behavior configurations */
export type BehaviorConfig = ScriptedBehaviorConfig | RuleBasedBehaviorConfig;

// ── Error injection ───────────────────────────────────────────────────────────

/**
 * Force a specific tool to return an error on designated call numbers.
 *
 * @example
 * // fail the first call to 'fragile_tool'
 * { tool: 'fragile_tool', message: 'upstream timeout', onCallNumbers: [1] }
 *
 * @example
 * // fail ALL calls to any tool
 * { tool: '*', message: 'server unavailable' }
 */
export interface ErrorInjection {
  /**
   * Tool name to target, or '*' to match every tool.
   * Tool-specific injections take precedence over the wildcard.
   */
  tool: string;
  /** Error message that will be thrown */
  message: string;
  /**
   * 1-based call numbers on which to inject the error.
   * If omitted, the error is injected on every call to this tool.
   *
   * @example [1, 3]  // fail on the 1st and 3rd calls
   */
  onCallNumbers?: number[];
  /** Optional delay (ms) before throwing the error */
  delayMs?: number;
}

// ── Latency configuration ─────────────────────────────────────────────────────

/**
 * Add artificial latency to a tool to simulate slow responses.
 *
 * @example
 * // add 200 ± 50 ms to 'slow_db_query'
 * { tool: 'slow_db_query', fixedMs: 200, jitterMs: 50 }
 */
export interface LatencyConfig {
  /** Tool name, or '*' to match every tool */
  tool: string;
  /** Fixed delay in ms added before the call is forwarded */
  fixedMs: number;
  /** Additional random jitter: 0–jitterMs added on top of fixedMs */
  jitterMs?: number;
}

// ── Call record & run result ──────────────────────────────────────────────────

/** Outcome of evaluating a single ResponseAssertion */
export interface AssertionResult {
  pointer: string;
  op: string;
  expected: unknown;
  /** Actual value extracted from the response at `pointer` */
  actual: unknown;
  pass: boolean;
  message: string;
}

/** A single tool call made by the mock agent during a run */
export interface AgentCallRecord {
  /** 1-based sequential call number across the entire run */
  callNumber: number;
  /** Optional label from the action definition */
  name?: string;
  /** Tool name */
  tool: string;
  /** Interpolated arguments actually sent */
  args: ToolCallArgs;
  /** Content from the tool response (null if the call errored) */
  response: unknown;
  /** True if the tool returned `isError: true` or the call threw */
  isError: boolean;
  /** Wall-clock duration of the tool call in ms */
  durationMs: number;
  /** ISO 8601 timestamp of when the call was initiated */
  timestamp: string;
  /** Results of any configured response assertions */
  assertions: AssertionResult[];
}

/** Outcome of a complete mock agent run */
export interface AgentRunResult {
  /** True iff no assertions failed and no tool calls errored */
  pass: boolean;
  /** Total elapsed time from first action to last in ms */
  durationMs: number;
  /** Ordered list of every tool call made during the run */
  calls: AgentCallRecord[];
  /** All assertion failure messages and run-time error descriptions */
  failures: string[];
  /** Agent context variable map at the end of the run */
  finalContext: Record<string, unknown>;
}
