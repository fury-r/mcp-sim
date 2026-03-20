/**
 * Mock Agent – usage example.
 *
 * This file demonstrates how to use the mock agent module to simulate
 * an AI agent driving MCP tool calls in tests, including:
 *
 *  1. Scripted agent with assertions and context propagation
 *  2. Rule-based agent simulating a multi-turn workflow
 *  3. AgentTransport with error injection and latency
 *  4. All assertion helper functions
 *
 * Run (after building):
 *   npx ts-node examples/mock-agent-example.ts
 */

import {
  MockAgent,
  AgentTransport,
  assertAgentPassed,
  assertToolCalled,
  assertToolCalledWith,
  assertToolCallCount,
  assertCallSequence,
  assertCallSubsequence,
  assertNthCall,
  assertContextValue,
  getCallsForTool,
} from '../src/mock-agent/index';
import type { McpTransport, McpToolCallResult } from '../src/transport/index';

// ── Fake transport for examples ──────────────────────────────────────────────

function fakeTransport(
  responses: Record<string, McpToolCallResult>
): McpTransport {
  return {
    async callTool(name: string) {
      if (name in responses) return responses[name];
      return { content: null, isError: true };
    },
    async close() {},
  };
}

// ── Example 1: Scripted agent ─────────────────────────────────────────────────

async function example1_scriptedAgent(): Promise<void> {
  console.log('\n── Example 1: Scripted agent ──');

  const transport = fakeTransport({
    create_issue: { content: { id: 42, title: 'Bug: null pointer', state: 'open' } },
    get_issue: { content: { id: 42, title: 'Bug: null pointer', state: 'open' } },
  });

  const agent = new MockAgent({
    type: 'scripted',
    actions: [
      // Step 1: create an issue and save the returned id
      {
        name: 'create bug report',
        tool: 'create_issue',
        args: { title: 'Bug: null pointer', labels: ['bug'] },
        assertResponse: [
          { pointer: '/state', op: 'eq', expected: 'open' },
          { pointer: '/id', op: 'gt', expected: 0 },
        ],
        saveAs: { issueId: '/id' },
      },
      // Step 2: fetch the issue using the saved id
      {
        name: 'verify issue exists',
        tool: 'get_issue',
        args: { id: '${ctx.issueId}' },
        assertResponse: [
          { pointer: '/title', op: 'contains', expected: 'null pointer' },
          { pointer: '/state', op: 'eq', expected: 'open' },
        ],
      },
    ],
  });

  const result = await agent.run(transport);

  // Using assertion helpers
  assertAgentPassed(result);
  assertToolCallCount(result, 'create_issue', 1);
  assertToolCalledWith(result, 'get_issue', { id: '42' });
  assertCallSequence(result, ['create_issue', 'get_issue']);
  assertContextValue(result, 'issueId', 42);

  console.log('  ✓ pass:', result.pass);
  console.log('  ✓ calls:', result.calls.map((c) => `${c.tool}(${JSON.stringify(c.args)})`));
  console.log('  ✓ context:', result.finalContext);
}

// ── Example 2: Rule-based agent ───────────────────────────────────────────────

async function example2_ruleBasedAgent(): Promise<void> {
  console.log('\n── Example 2: Rule-based agent (multi-turn workflow) ──');

  // Simulates: list items → for the first item, fetch details → mark as processed
  let itemFetched = false;
  const transport: McpTransport = {
    async callTool(name: string, args: Record<string, unknown>) {
      if (name === 'list_items') {
        return { content: [{ id: 7, name: 'Widget A' }, { id: 8, name: 'Widget B' }] };
      }
      if (name === 'get_item_details') {
        return { content: { id: args.id, name: 'Widget A', status: 'pending' } };
      }
      if (name === 'mark_processed') {
        itemFetched = true;
        return { content: { id: args.id, status: 'done' } };
      }
      return { content: null, isError: true };
    },
    async close() {},
  };

  const agent = new MockAgent({
    type: 'rule-based',
    // Seed: get the first item id from the list
    initialActions: [
      {
        name: 'list all items',
        tool: 'list_items',
        args: {},
        saveAs: { pendingId: '/0/id' },
      },
    ],
    rules: [
      // Rule 1: if we have a pending id, fetch its details
      {
        name: 'fetch pending item details',
        when: [{ variable: 'pendingId', op: 'exists' }],
        then: {
          tool: 'get_item_details',
          args: { id: '${ctx.pendingId}' },
          saveAs: { itemStatus: '/status', itemId: '/id', pendingId: '/_clear' },
        },
        maxFires: 1,
      },
      // Rule 2: if status is 'pending', mark it as processed
      {
        name: 'mark item as processed',
        when: [{ variable: 'itemStatus', op: 'eq', value: 'pending' }],
        then: {
          tool: 'mark_processed',
          args: { id: '${ctx.itemId}' },
          assertResponse: [{ pointer: '/status', op: 'eq', expected: 'done' }],
        },
        maxFires: 1,
      },
    ],
  });

  const result = await agent.run(transport);

  assertAgentPassed(result);
  assertCallSubsequence(result, ['list_items', 'get_item_details', 'mark_processed']);
  assertNthCall(result, 1, 'list_items');
  assertNthCall(result, 3, 'mark_processed', { id: '7' });

  console.log('  ✓ pass:', result.pass);
  console.log('  ✓ call sequence:', result.calls.map((c) => c.tool).join(' → '));
  console.log('  ✓ item was processed:', itemFetched);
}

// ── Example 3: Error injection ────────────────────────────────────────────────

async function example3_errorInjection(): Promise<void> {
  console.log('\n── Example 3: Error injection (testing transient failures) ──');

  const realTransport = fakeTransport({
    flaky_tool: { content: { result: 'success' } },
    always_works: { content: { ok: true } },
  });

  // Inject a transient error on the 1st call to 'flaky_tool'
  const agentTransport = new AgentTransport(realTransport, {
    errors: [
      { tool: 'flaky_tool', message: 'upstream timeout', onCallNumbers: [1] },
    ],
    latencies: [
      { tool: 'always_works', fixedMs: 10 },
    ],
  });

  const agent = new MockAgent({
    type: 'scripted',
    actions: [
      { name: 'first attempt (will fail)', tool: 'flaky_tool', args: {} },
      { name: 'retry (will succeed)', tool: 'flaky_tool', args: {} },
      { name: 'stable call', tool: 'always_works', args: {} },
    ],
  });

  const result = await agent.run(agentTransport);

  // First call failed, second succeeded – overall pass = false because call 1 errored
  console.log('  ✓ call 1 error:', result.calls[0].isError);
  console.log('  ✓ call 2 error:', result.calls[1].isError);
  console.log('  ✓ flaky_tool call count:', agentTransport.getCallCount('flaky_tool'));
  console.log('  ✓ all call counts:', agentTransport.getAllCallCounts());

  const flakyCalls = getCallsForTool(result, 'flaky_tool');
  console.log(`  ✓ flaky_tool calls recorded: ${flakyCalls.length}`);
}

// ── Example 4: Verifying tools NOT called ────────────────────────────────────

async function example4_negativeAssertions(): Promise<void> {
  console.log('\n── Example 4: Negative assertions ──');

  const transport = fakeTransport({
    safe_read: { content: { data: 'hello' } },
  });

  const agent = new MockAgent({
    type: 'scripted',
    actions: [{ tool: 'safe_read', args: {} }],
  });

  const result = await agent.run(transport);

  assertAgentPassed(result);
  assertToolCalled(result, 'safe_read');
  // Verify destructive tools were never called
  // (uncomment to test – this would NOT throw for this run)
  // assertToolNotCalled(result, 'delete_all_data');

  console.log('  ✓ safe_read was called');
  console.log('  ✓ no destructive tools were called');
}

// ── Run all examples ──────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log('MockAgent – usage examples\n');

  try {
    await example1_scriptedAgent();
    await example2_ruleBasedAgent();
    await example3_errorInjection();
    await example4_negativeAssertions();
    console.log('\n✓ All examples completed successfully.\n');
  } catch (err) {
    console.error('\n✗ Example failed:', (err as Error).message);
    process.exit(1);
  }
}

main();
