/**
 * MockAgent – simulates an AI agent that drives MCP tool calls.
 *
 * Two behavioral modes
 * ─────────────────────
 *  scripted    : executes a fixed, ordered list of actions exactly once.
 *  rule-based  : repeatedly evaluates rules until none fire or maxIterations
 *                is reached (simulates an iterative observe → decide → act loop).
 *
 * Context interpolation
 * ─────────────────────
 * The agent maintains an internal key→value "context" map.  String args in
 * any action may reference context variables with `${ctx.VAR}`.  Values are
 * stored via the `saveAs` field (JSON Pointer into the response).
 *
 * Error handling
 * ─────────────
 * The agent never rejects its `run()` promise.  Tool errors (thrown or
 * `isError: true`) are captured in the call record and added to `failures`.
 */

import type { McpTransport } from '../transport/index';
import type {
  BehaviorConfig,
  ScriptedAction,
  RuleCondition,
  ResponseAssertion,
  AssertionResult,
  AgentCallRecord,
  AgentRunResult,
  ToolCallArgs,
  AssertionOp,
} from './schema';

const DEFAULT_MAX_ITERATIONS = 100;

// ── Context interpolation ─────────────────────────────────────────────────────

/**
 * Replace `${ctx.VAR}` placeholders with values from the context map.
 * Recursively traverses objects and arrays.
 */
function interpolateArgs(args: unknown, ctx: Record<string, unknown>): unknown {
  if (typeof args === 'string') {
    return args.replace(/\$\{ctx\.([^}]+)\}/g, (_match, key: string) => {
      if (!(key in ctx)) {
        throw new Error(`MockAgent: context variable "${key}" is not set`);
      }
      return String(ctx[key]);
    });
  }
  if (Array.isArray(args)) {
    return args.map((item) => interpolateArgs(item, ctx));
  }
  if (typeof args === 'object' && args !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
      out[k] = interpolateArgs(v, ctx);
    }
    return out;
  }
  return args;
}

// ── JSON Pointer extraction ───────────────────────────────────────────────────

/**
 * Extract a value from an object using a JSON Pointer (RFC 6901).
 * Returns `undefined` when the path does not exist.
 */
function extractPointer(obj: unknown, pointer: string): unknown {
  if (pointer === '' || pointer === '/') return obj;
  const keys = pointer
    .replace(/^\//, '')
    .split('/')
    .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur: unknown = obj;
  for (const key of keys) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

// ── Assertion evaluation ──────────────────────────────────────────────────────

/**
 * Evaluate a single ResponseAssertion against an actual response value.
 */
function evalAssertion(
  actual: unknown,
  assertion: ResponseAssertion
): AssertionResult {
  const { pointer, op, expected } = assertion;
  const value = extractPointer(actual, pointer);

  let pass = false;
  let message = '';

  try {
    switch (op as AssertionOp) {
      case 'eq': {
        pass = JSON.stringify(value) === JSON.stringify(expected);
        message = pass
          ? `eq passed (${JSON.stringify(value)})`
          : `eq failed: expected ${JSON.stringify(expected)}, got ${JSON.stringify(value)}`;
        break;
      }

      case 'neq': {
        pass = JSON.stringify(value) !== JSON.stringify(expected);
        message = pass
          ? 'neq passed'
          : `neq failed: expected value to not equal ${JSON.stringify(expected)}`;
        break;
      }

      case 'exists': {
        pass = value !== undefined && value !== null;
        message = pass
          ? 'exists passed'
          : `exists failed: pointer "${pointer}" resolved to null/undefined`;
        break;
      }

      case 'not_exists': {
        pass = value === undefined || value === null;
        message = pass
          ? 'not_exists passed'
          : `not_exists failed: pointer "${pointer}" has value ${JSON.stringify(value)}`;
        break;
      }

      case 'contains': {
        if (typeof value === 'string' && typeof expected === 'string') {
          pass = value.includes(expected);
        } else if (Array.isArray(value)) {
          pass = (value as unknown[]).some(
            (v) => JSON.stringify(v) === JSON.stringify(expected)
          );
        } else if (typeof value === 'object' && value !== null) {
          // object subset: every key in expected must be in actual
          pass =
            typeof expected === 'object' &&
            expected !== null &&
            Object.entries(expected as Record<string, unknown>).every(
              ([k, v]) =>
                JSON.stringify((value as Record<string, unknown>)[k]) ===
                JSON.stringify(v)
            );
        } else {
          pass = false;
        }
        message = pass
          ? 'contains passed'
          : `contains failed: ${JSON.stringify(value)} does not contain ${JSON.stringify(expected)}`;
        break;
      }

      case 'regex': {
        const subject =
          typeof value === 'string' ? value : JSON.stringify(value ?? '');
        const re = new RegExp(String(expected));
        pass = re.test(subject);
        message = pass
          ? 'regex passed'
          : `regex failed: "${subject}" does not match /${expected}/`;
        break;
      }

      case 'gt': {
        const numVal = Number(value);
        const numExp = Number(expected);
        pass = !isNaN(numVal) && !isNaN(numExp) && numVal > numExp;
        message = pass
          ? `gt passed (${value} > ${expected})`
          : `gt failed: ${value} is not > ${expected}`;
        break;
      }

      case 'lt': {
        const numVal = Number(value);
        const numExp = Number(expected);
        pass = !isNaN(numVal) && !isNaN(numExp) && numVal < numExp;
        message = pass
          ? `lt passed (${value} < ${expected})`
          : `lt failed: ${value} is not < ${expected}`;
        break;
      }

      default:
        message = `unknown assertion op: ${op}`;
    }
  } catch (err) {
    message = `assertion threw: ${(err as Error).message}`;
  }

  return { pointer, op, expected, actual: value, pass, message };
}

// ── Rule condition evaluation ─────────────────────────────────────────────────

/**
 * Evaluate a single RuleCondition against the current context map.
 */
function evalCondition(
  ctx: Record<string, unknown>,
  cond: RuleCondition
): boolean {
  const value = ctx[cond.variable];

  switch (cond.op as AssertionOp) {
    case 'exists':
      return value !== undefined && value !== null;
    case 'not_exists':
      return value === undefined || value === null;
    case 'eq':
      return JSON.stringify(value) === JSON.stringify(cond.value);
    case 'neq':
      return JSON.stringify(value) !== JSON.stringify(cond.value);
    case 'contains':
      if (typeof value === 'string' && typeof cond.value === 'string') {
        return value.includes(cond.value);
      }
      if (Array.isArray(value)) {
        return (value as unknown[]).some(
          (v) => JSON.stringify(v) === JSON.stringify(cond.value)
        );
      }
      return false;
    case 'regex': {
      const subject =
        typeof value === 'string' ? value : JSON.stringify(value ?? '');
      return new RegExp(String(cond.value)).test(subject);
    }
    case 'gt': {
      const n = Number(value);
      const e = Number(cond.value);
      return !isNaN(n) && !isNaN(e) && n > e;
    }
    case 'lt': {
      const n = Number(value);
      const e = Number(cond.value);
      return !isNaN(n) && !isNaN(e) && n < e;
    }
    default:
      return false;
  }
}

// ── MockAgent ─────────────────────────────────────────────────────────────────

/**
 * MockAgent simulates an AI agent that drives MCP tool calls.
 *
 * @example Scripted agent
 * ```ts
 * const agent = new MockAgent({
 *   type: 'scripted',
 *   actions: [
 *     {
 *       tool: 'get_weather',
 *       args: { city: 'Paris' },
 *       assertResponse: [{ pointer: '/temp', op: 'gt', expected: -50 }],
 *       saveAs: { temp: '/temp' }
 *     },
 *     {
 *       tool: 'send_alert',
 *       args: { message: 'Temperature is ${ctx.temp}' }
 *     }
 *   ]
 * });
 * const result = await agent.run(transport);
 * expect(result.pass).toBe(true);
 * ```
 *
 * @example Rule-based agent
 * ```ts
 * const agent = new MockAgent({
 *   type: 'rule-based',
 *   initialActions: [
 *     { tool: 'list_items', args: {}, saveAs: { firstId: '/0/id' } }
 *   ],
 *   rules: [
 *     {
 *       name: 'process first item',
 *       when: [{ variable: 'firstId', op: 'exists' }],
 *       then: {
 *         tool: 'process_item',
 *         args: { id: '${ctx.firstId}' },
 *         saveAs: { firstId: '/_clear' }   // clear to stop looping
 *       },
 *       maxFires: 1
 *     }
 *   ]
 * });
 * ```
 */
export class MockAgent {
  constructor(private readonly config: BehaviorConfig) {}

  /**
   * Run the agent against the provided transport.
   *
   * Never rejects – all errors are captured in the returned result.
   * Check `result.pass` and `result.failures` for outcome.
   */
  async run(transport: McpTransport): Promise<AgentRunResult> {
    const ctx: Record<string, unknown> = {};
    const calls: AgentCallRecord[] = [];
    const failures: string[] = [];
    const runStart = Date.now();

    if (this.config.type === 'scripted') {
      for (const action of this.config.actions) {
        const record = await this._executeAction(
          action,
          transport,
          ctx,
          calls.length + 1
        );
        calls.push(record);
        this._collectFailures(record, failures);
      }
    } else {
      // ── rule-based ────────────────────────────────────────────────────────
      const ruleFires = new Map<string, number>();
      const maxIterations = this.config.maxIterations ?? DEFAULT_MAX_ITERATIONS;

      // Execute initial actions first
      for (const action of this.config.initialActions ?? []) {
        const record = await this._executeAction(
          action,
          transport,
          ctx,
          calls.length + 1
        );
        calls.push(record);
        this._collectFailures(record, failures);
      }

      // Iteratively evaluate rules until none fire
      let iterations = 0;
      let anyRuleFired = true;

      while (anyRuleFired && iterations < maxIterations) {
        anyRuleFired = false;
        iterations++;

        for (const rule of this.config.rules) {
          // Check maxFires limit
          const fires = ruleFires.get(rule.name) ?? 0;
          if (rule.maxFires !== undefined && fires >= rule.maxFires) continue;

          // Evaluate all conditions
          const allMatch = rule.when.every((cond) => evalCondition(ctx, cond));
          if (!allMatch) continue;

          // Fire the rule
          anyRuleFired = true;
          ruleFires.set(rule.name, fires + 1);

          const record = await this._executeAction(
            rule.then,
            transport,
            ctx,
            calls.length + 1
          );
          calls.push(record);
          this._collectFailures(record, failures, `Rule "${rule.name}"`);

          // Re-evaluate all rules from the top after any rule fires
          break;
        }
      }

      if (anyRuleFired && iterations >= maxIterations) {
        failures.push(
          `MockAgent: reached maxIterations (${maxIterations}) limit; ` +
            `possible infinite loop in rule definitions`
        );
      }
    }

    return {
      pass: failures.length === 0,
      durationMs: Date.now() - runStart,
      calls,
      failures,
      finalContext: { ...ctx },
    };
  }

  // ── private helpers ─────────────────────────────────────────────────────────

  private async _executeAction(
    action: ScriptedAction,
    transport: McpTransport,
    ctx: Record<string, unknown>,
    callNumber: number
  ): Promise<AgentCallRecord> {
    const start = Date.now();
    let response: unknown = null;
    let isError = false;
    let interpolatedArgs: ToolCallArgs = {};

    try {
      interpolatedArgs = interpolateArgs(action.args, ctx) as ToolCallArgs;
      const result = await transport.callTool(action.tool, interpolatedArgs);
      response = result.content;
      isError = result.isError ?? false;
    } catch (err) {
      response = { error: (err as Error).message };
      isError = true;
    }

    // Save variables from the response (even on isError, to allow error inspection)
    if (action.saveAs) {
      for (const [varName, pointer] of Object.entries(action.saveAs)) {
        const extracted = extractPointer(response, pointer);
        if (extracted !== undefined) {
          ctx[varName] = extracted;
        } else {
          // Pointer resolved to undefined – remove the variable (allows clearing)
          delete ctx[varName];
        }
      }
    }

    // Evaluate assertions
    const assertions: AssertionResult[] = (action.assertResponse ?? []).map(
      (a) => evalAssertion(response, a)
    );

    return {
      callNumber,
      name: action.name,
      tool: action.tool,
      args: interpolatedArgs,
      response,
      isError,
      durationMs: Date.now() - start,
      timestamp: new Date().toISOString(),
      assertions,
    };
  }

  private _collectFailures(
    record: AgentCallRecord,
    failures: string[],
    prefix?: string
  ): void {
    const label = prefix ? `${prefix} [${record.tool}]` : `[${record.tool}]`;
    if (record.isError) {
      failures.push(
        `${label} tool returned an error: ${JSON.stringify(record.response)}`
      );
    }
    for (const a of record.assertions) {
      if (!a.pass) {
        failures.push(`${label} assertion failed: ${a.message}`);
      }
    }
  }
}
