/**
 * mock-agent – public API barrel export.
 *
 * Import everything you need from a single entry point:
 *
 * ```ts
 * import {
 *   MockAgent,
 *   AgentTransport,
 *   assertAgentPassed,
 *   assertToolCalled,
 *   assertCallSequence,
 * } from './src/mock-agent';
 * ```
 */

// Core agent
export { MockAgent } from './mockAgent';

// Transport decorator
export { AgentTransport } from './agentTransport';
export type { AgentTransportOptions } from './agentTransport';

// Assertion helpers
export {
  assertAgentPassed,
  assertAgentFailed,
  assertToolCalled,
  assertToolNotCalled,
  assertToolCallCount,
  assertToolCalledWith,
  assertCallSequence,
  assertCallSubsequence,
  assertNthCall,
  assertContextValue,
  getCallsForTool,
} from './assertions';

// TypeScript types
export type {
  ToolCallArgs,
  AssertionOp,
  ResponseAssertion,
  ScriptedAction,
  RuleCondition,
  AgentRule,
  ScriptedBehaviorConfig,
  RuleBasedBehaviorConfig,
  BehaviorConfig,
  ErrorInjection,
  LatencyConfig,
  AssertionResult,
  AgentCallRecord,
  AgentRunResult,
} from './schema';
