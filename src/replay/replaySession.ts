/**
 * Replay session: runs a scenario using fixture responses instead of a
 * live MCP server.  No network calls are made in this mode.
 *
 * Two replay modes:
 *  - strict  – fails if no fixture is found for a tool call
 *  - lenient – returns a placeholder on fixture miss (logs a warning)
 */

import type { McpTransport, McpToolCallResult } from '../transport/index';
import { applyRedactions, DEFAULT_REDACT_RULES } from '../redactor/index';
import { lookupFixture } from '../fixtures/index';
import type { RedactRule } from '../scenario/schema';

export type ReplayMode = 'strict' | 'lenient';

export interface ReplayOptions {
  fixturesDir: string;
  mode: ReplayMode;
  redactRules?: RedactRule[];
}

/**
 * A transport that serves responses from fixtures rather than a live server.
 * Implements McpTransport so it is a drop-in replacement for the runner.
 */
export class ReplayTransport implements McpTransport {
  private readonly rules: RedactRule[];

  constructor(private readonly opts: ReplayOptions) {
    this.rules = [...DEFAULT_REDACT_RULES, ...(opts.redactRules ?? [])];
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    _timeoutMs?: number
  ): Promise<McpToolCallResult> {
    const redactedInput = applyRedactions(args, this.rules);
    const fixture = lookupFixture(this.opts.fixturesDir, name, redactedInput);

    if (!fixture) {
      const msg = `[replay] No fixture found for tool "${name}" with input ${JSON.stringify(redactedInput)}`;
      if (this.opts.mode === 'strict') {
        throw new Error(msg);
      }
      // lenient mode: warn and return empty content
      process.stderr.write(`WARNING: ${msg}\n`);
      return { content: null, isError: false };
    }

    if (fixture.error) {
      return { content: null, isError: true, raw: fixture };
    }

    return {
      content: fixture.redactedOutput,
      isError: false,
      raw: fixture,
    };
  }

  async close(): Promise<void> {
    // Nothing to close for replay mode.
  }
}
