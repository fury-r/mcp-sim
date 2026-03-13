/**
 * Scenario runner: executes a Scenario against an MCP transport.
 *
 * Features:
 *  - Per-step retries with configurable count
 *  - Per-step timeouts
 *  - Variable interpolation and save_as extraction
 *  - Expectation matching via matcher module
 *  - Redaction for logs
 */

import type { Scenario, ScenarioStep } from '../scenario/schema';
import type { McpTransport } from '../transport/index';
import { matchAllExpectations } from '../matcher/index';
import type { MatchResult } from '../matcher/index';
import { applyRedactions } from '../redactor/index';
import { interpolateObject, extractByPointer } from './interpolate';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_RETRIES = 0;

export interface StepResult {
  name: string;
  tool: string;
  pass: boolean;
  skipped: boolean;
  durationMs: number;
  retries?: number;
  error?: string;
  matchResults?: MatchResult[];
  /** Redacted output for reporting */
  output?: unknown;
}

export interface RunResult {
  scenario: string;
  pass: boolean;
  durationMs: number;
  steps: StepResult[];
}

/**
 * Run a scenario against the provided transport.
 * Resolves to a RunResult (never rejects – errors are captured per-step).
 */
export async function runScenario(
  scenario: Scenario,
  transport: McpTransport
): Promise<RunResult> {
  const scenarioStart = Date.now();
  const vars: Record<string, string> = { ...(scenario.vars ?? {}) };
  const redactRules = scenario.redact ?? [];

  const stepResults: StepResult[] = [];
  let scenarioPass = true;

  for (const step of scenario.steps) {
    const stepResult = await runStep(step, transport, vars, redactRules);
    stepResults.push(stepResult);

    if (!stepResult.pass && !stepResult.skipped) {
      scenarioPass = false;
      // Continue running remaining steps so we collect all failures.
    }

    // Extract save_as variables from output (even on partial failures)
    if (step.save_as && stepResult.output !== undefined) {
      for (const [varName, pointer] of Object.entries(step.save_as)) {
        try {
          vars[varName] = extractByPointer(stepResult.output, pointer);
        } catch {
          // Non-fatal: just skip the save_as for this variable
        }
      }
    }
  }

  return {
    scenario: scenario.name,
    pass: scenarioPass,
    durationMs: Date.now() - scenarioStart,
    steps: stepResults,
  };
}

async function runStep(
  step: ScenarioStep,
  transport: McpTransport,
  vars: Record<string, string>,
  redactRules: Scenario['redact']
): Promise<StepResult> {
  const retries = step.retries ?? DEFAULT_RETRIES;
  const timeoutMs = step.timeout_ms ?? DEFAULT_TIMEOUT_MS;

  let lastError: string | undefined;
  let lastOutput: unknown;
  let lastMatchResults: MatchResult[] | undefined;
  let attemptsUsed = 0;

  const stepStart = Date.now();

  for (let attempt = 0; attempt <= retries; attempt++) {
    attemptsUsed = attempt;
    try {
      // Interpolate input variables
      const interpolatedInput = interpolateObject(
        step.input,
        vars
      ) as Record<string, unknown>;

      const result = await transport.callTool(
        step.tool,
        interpolatedInput,
        timeoutMs
      );

      lastOutput = result.content;

      // Apply expectations
      if (step.expect && step.expect.length > 0) {
        const { pass, results } = matchAllExpectations(
          result.content,
          step.expect
        );
        lastMatchResults = results;

        if (!pass) {
          lastError = results
            .filter((r) => !r.pass)
            .map((r) => r.message)
            .join('\n');
          // Retry on expectation failure
          continue;
        }
      }

      // Step passed on this attempt
      const redactedOutput = applyRedactions(lastOutput, redactRules ?? []);
      return {
        name: step.name,
        tool: step.tool,
        pass: true,
        skipped: false,
        durationMs: Date.now() - stepStart,
        retries: attempt,
        matchResults: lastMatchResults,
        output: redactedOutput,
      };
    } catch (err) {
      lastError = (err as Error).message;
      attemptsUsed = attempt;
      // Continue to next retry
    }
  }

  // All attempts exhausted
  const redactedOutput = applyRedactions(lastOutput, redactRules ?? []);
  return {
    name: step.name,
    tool: step.tool,
    pass: false,
    skipped: false,
    durationMs: Date.now() - stepStart,
    retries: attemptsUsed,
    error: lastError,
    matchResults: lastMatchResults,
    output: redactedOutput,
  };
}
