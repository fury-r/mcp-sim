# Mock Agent

A programmatic mock agent that simulates the behavior of an LLM-based client driving MCP tool calls.

## Why?

The existing `mcp-mock-sim` tooling focuses on **server-side** testing: you write a YAML scenario, run it against a real (or replayed) MCP server, and check the results.

What was missing is a way to test **from the agent's perspective** – simulating how an AI agent decides what to call, in what order, and how it reacts to tool responses (including failures and slow responses).  This module fills that gap.

### Shortcomings of the existing approach that this module addresses

| Gap | How this module solves it |
|---|---|
| Linear YAML scenarios only | `rule-based` agent config supports conditional branching and iterative loops |
| No agent-loop simulation | The rule evaluator repeatedly fires rules until none match (observe → decide → act) |
| No error/latency injection | `AgentTransport` decorator injects errors and artificial delays without touching the real server |
| No call-trace assertions | Assertion helpers (`assertToolCalled`, `assertCallSequence`, etc.) give first-class access to the full call history |
| Context only in YAML | `${ctx.VAR}` interpolation and `saveAs` JSON-Pointer extraction work programmatically |

---

## Quickstart

```ts
import { MockAgent, assertAgentPassed, assertCallSequence } from './src/mock-agent';
import type { McpTransport } from './src/transport';

const agent = new MockAgent({
  type: 'scripted',
  actions: [
    {
      tool: 'create_issue',
      args: { title: 'Bug: null pointer' },
      assertResponse: [{ pointer: '/state', op: 'eq', expected: 'open' }],
      saveAs: { issueId: '/id' },
    },
    {
      tool: 'get_issue',
      args: { id: '${ctx.issueId}' },
    },
  ],
});

const result = await agent.run(transport);
assertAgentPassed(result);
assertCallSequence(result, ['create_issue', 'get_issue']);
```

---

## API Reference

### `MockAgent`

```ts
new MockAgent(config: BehaviorConfig)
agent.run(transport: McpTransport): Promise<AgentRunResult>
```

#### Scripted mode

Executes a fixed, ordered list of actions.

```ts
const agent = new MockAgent({
  type: 'scripted',
  actions: [
    { tool: 'list_users', args: { limit: 10 }, saveAs: { firstId: '/0/id' } },
    { tool: 'get_user',   args: { id: '${ctx.firstId}' },
      assertResponse: [{ pointer: '/active', op: 'eq', expected: true }] },
  ],
});
```

#### Rule-based mode

Iterates rules until none fire.  Useful for simulating multi-turn agentic loops.

```ts
const agent = new MockAgent({
  type: 'rule-based',
  initialActions: [
    { tool: 'list_jobs', args: {}, saveAs: { nextJobId: '/0/id' } }
  ],
  rules: [
    {
      name: 'process each job',
      when: [{ variable: 'nextJobId', op: 'exists' }],
      then: {
        tool: 'process_job',
        args: { id: '${ctx.nextJobId}' },
        saveAs: { nextJobId: '/nextId' }, // null when no more jobs
      },
      maxFires: 100,
    },
  ],
  maxIterations: 100,
});
```

---

### `AgentTransport`

A `McpTransport` decorator that adds error injection and latency simulation.

```ts
import { AgentTransport } from './src/mock-agent';

const agentTransport = new AgentTransport(realTransport, {
  errors: [
    // Fail the 1st and 3rd call to 'fragile_api'
    { tool: 'fragile_api', message: 'upstream timeout', onCallNumbers: [1, 3] },
    // Fail all calls to any tool (wildcard)
    // { tool: '*', message: 'server down' },
  ],
  latencies: [
    // Add 200 ms ± 50 ms to 'slow_db'
    { tool: 'slow_db', fixedMs: 200, jitterMs: 50 },
    // Add 10 ms to every tool call
    { tool: '*', fixedMs: 10 },
  ],
});

// Inspect call counts after running
console.log(agentTransport.getCallCount('fragile_api'));   // number
console.log(agentTransport.getAllCallCounts());             // { fragile_api: 3, ... }
agentTransport.resetCallCounts();                          // reset for next test
```

---

### Assertion helpers

All helpers throw a descriptive `Error` on failure, making them compatible with any test framework.

```ts
import {
  assertAgentPassed,      // result.pass must be true
  assertAgentFailed,      // result.pass must be false (negative test)
  assertToolCalled,       // tool was called at least once
  assertToolNotCalled,    // tool was never called
  assertToolCallCount,    // tool was called exactly N times
  assertToolCalledWith,   // any call to tool matched the expected args (partial)
  assertCallSequence,     // full call sequence matches exactly
  assertCallSubsequence,  // subsequence appears in order somewhere
  assertNthCall,          // Nth call (1-based) was to the given tool
  assertContextValue,     // context variable equals expected value
  getCallsForTool,        // returns all AgentCallRecord[] for a tool
} from './src/mock-agent';
```

#### Examples

```ts
// Exact sequence
assertCallSequence(result, ['list_items', 'get_item', 'update_item']);

// Subsequence (non-consecutive order is fine)
assertCallSubsequence(result, ['list_items', 'update_item']);

// Nth call
assertNthCall(result, 2, 'get_item', { id: 7 });   // 2nd call, with partial arg match

// Context
assertContextValue(result, 'createdId', 42);
```

---

### Response assertion operators

| op | Description |
|---|---|
| `eq` | Deep equality |
| `neq` | Deep inequality |
| `gt` | Numeric greater-than |
| `lt` | Numeric less-than |
| `contains` | String substring / array element / object subset |
| `regex` | Regex test against the (stringified) value |
| `exists` | Value is not null/undefined |
| `not_exists` | Value is null/undefined |

---

### Context interpolation

String argument values support `${ctx.VAR}` placeholders.  The `VAR` is a key
previously written into the context by a `saveAs` field.  Values are extracted
from the tool response using a JSON Pointer (RFC 6901).

```ts
// Store the returned id in ctx.newId
saveAs: { newId: '/id' }

// Use it in a later action
args: { id: '${ctx.newId}' }
```

If a `saveAs` pointer does not resolve (the key is absent from the response),
the context variable is **deleted**.  This lets you clear a trigger variable to
stop a rule from re-firing:

```ts
saveAs: { pendingId: '/next' }  // if /next is null, pendingId is removed from context
```

---

## TypeScript types

All public interfaces are exported from `src/mock-agent/index.ts`:

```ts
BehaviorConfig        // ScriptedBehaviorConfig | RuleBasedBehaviorConfig
ScriptedAction        // { tool, args, assertResponse?, saveAs? }
AgentRule             // { name, when, then, maxFires? }
RuleCondition         // { variable, op, value? }
ResponseAssertion     // { pointer, op, expected? }
ErrorInjection        // { tool, message, onCallNumbers?, delayMs? }
LatencyConfig         // { tool, fixedMs, jitterMs? }
AgentRunResult        // { pass, durationMs, calls, failures, finalContext }
AgentCallRecord       // { callNumber, tool, args, response, isError, ... }
AssertionResult       // { pointer, op, expected, actual, pass, message }
```

---

## Running the example

```bash
npx ts-node examples/mock-agent-example.ts
```
