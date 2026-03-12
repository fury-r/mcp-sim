import { ScenarioDocument, ScenarioStep } from "../scenario/schema";

export interface ToolCallResult {
  output?: unknown;
  error?: {
    code: string;
    message: string;
    retriable?: boolean;
  };
}

export interface StepResult {
  step: string;
  attempts: number;
  duration_ms: number;
  result: ToolCallResult;
}

export interface ScenarioRunResult {
  ok: boolean;
  steps: StepResult[];
}

export interface McpTransportClient {
  callTool(tool: string, input: unknown, timeoutMs: number): Promise<ToolCallResult>;
}

export async function runScenario(
  scenario: ScenarioDocument,
  transport: McpTransportClient,
): Promise<ScenarioRunResult> {
  const steps: StepResult[] = [];

  for (const step of scenario.steps) {
    const result = await runStep(step, scenario, transport);
    steps.push(result);
    if (result.result.error && !result.result.error.retriable) {
      return { ok: false, steps };
    }
  }

  return { ok: steps.every((step) => !step.result.error), steps };
}

async function runStep(
  step: ScenarioStep,
  scenario: ScenarioDocument,
  transport: McpTransportClient,
): Promise<StepResult> {
  const retries = step.retries ?? scenario.defaults?.retries ?? { max: 0, backoff_ms: 0 };
  const timeoutMs = step.timeout_ms ?? scenario.defaults?.timeout_ms ?? 30_000;
  const totalAttempts = retries.max + 1;

  let attempts = 0;
  let result: ToolCallResult = {};
  const startedAt = Date.now();

  while (attempts < totalAttempts) {
    attempts += 1;
    result = await transport.callTool(step.tool, step.input, timeoutMs);
    if (!result.error || !result.error.retriable || attempts >= totalAttempts) {
      break;
    }
    await sleep(retries.backoff_ms);
  }

  return {
    step: step.name,
    attempts,
    duration_ms: Date.now() - startedAt,
    result,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
