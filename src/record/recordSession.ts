/**
 * Record session: intercepts MCP tool calls and saves them to fixture files.
 */

import type { McpTransport, McpToolCallResult } from '../transport/index';
import { applyRedactions } from '../redactor/index';
import { DEFAULT_REDACT_RULES } from '../redactor/index';
import { saveFixture, computeHash } from '../fixtures/index';
import type { RedactRule } from '../scenario/schema';

export interface RecordOptions {
  /** Directory to write fixture files into */
  fixturesDir: string;
  /** Redaction rules (merged with defaults) */
  redactRules?: RedactRule[];
  /** Server identity string for metadata */
  serverIdentity: string;
}

/**
 * A recording transport wraps a real transport and saves every
 * tool call (redacted) to the fixtures directory.
 */
export class RecordingTransport implements McpTransport {
  private readonly rules: RedactRule[];

  constructor(
    private readonly inner: McpTransport,
    private readonly opts: RecordOptions
  ) {
    this.rules = [...DEFAULT_REDACT_RULES, ...(opts.redactRules ?? [])];
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<McpToolCallResult> {
    const start = Date.now();
    let result: McpToolCallResult | null = null;
    let errorMsg: string | undefined;

    try {
      result = await this.inner.callTool(name, args, timeoutMs);
    } catch (err) {
      errorMsg = (err as Error).message;
    }

    const durationMs = Date.now() - start;

    const redactedInput = applyRedactions(args, this.rules);
    const redactedOutput = result
      ? applyRedactions(result.content, this.rules)
      : null;

    const hash = computeHash(name, redactedInput);

    saveFixture(this.opts.fixturesDir, {
      hash,
      timestamp: new Date().toISOString(),
      durationMs,
      serverIdentity: this.opts.serverIdentity,
      tool: name,
      redactedInput,
      redactedOutput,
      error: errorMsg,
    });

    if (errorMsg) throw new Error(errorMsg);
    return result!;
  }

  async close(): Promise<void> {
    await this.inner.close();
  }
}

/**
 * Run a recording session: execute the provided tool calls one by one,
 * persisting each response as a fixture.
 *
 * `toolCalls` is an array of { tool, args } pairs to issue.
 */
export async function recordSession(
  transport: McpTransport,
  toolCalls: Array<{ tool: string; args: Record<string, unknown> }>,
  opts: RecordOptions
): Promise<void> {
  const recording = new RecordingTransport(transport, opts);

  for (const { tool, args } of toolCalls) {
    try {
      await recording.callTool(tool, args);
    } catch {
      // Errors are already saved to fixtures; continue recording remaining calls.
    }
  }

  await recording.close();
}
