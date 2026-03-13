#!/usr/bin/env node
/**
 * mcp-mock-sim – CLI entrypoint
 *
 * Commands:
 *   run      scenario.yaml --server stdio --cmd "node server.js"
 *   record   --server http --url http://localhost:PORT --out fixtures/
 *   replay   scenario.yaml --fixtures fixtures/ --mode strict
 *   validate scenario.yaml
 */

import { Command } from 'commander';
import { parseScenario } from './scenario/parser';
import { runScenario } from './runner/runScenario';
import { recordSession } from './record/recordSession';
import { ReplayTransport } from './replay/replaySession';
import { createTransport } from './transport/index';
import { reportResult } from './reporter/index';
import type { ReportFormat } from './reporter/index';
import type { ReplayMode } from './replay/replaySession';

const program = new Command();

program
  .name('mcp-mock-sim')
  .description('Run, record, and replay MCP tool-call scenarios')
  .version('1.0.0');

// ── run ───────────────────────────────────────────────────────────────────────

program
  .command('run <scenario>')
  .description('Run a scenario file against a live MCP server')
  .option('--server <type>', 'Transport type: stdio | http', 'stdio')
  .option('--cmd <command>', 'Command to launch MCP server (stdio mode)')
  .option('--url <url>', 'MCP server URL (http mode)')
  .option(
    '--format <format>',
    'Output format: pretty | json',
    'pretty'
  )
  .action(async (scenarioPath: string, opts: { server: string; cmd?: string; url?: string; format: string }) => {
    try {
      const scenario = parseScenario(scenarioPath);
      const transport = createTransport({
        type: opts.server as 'stdio' | 'http',
        cmd: opts.cmd,
        url: opts.url,
      });

      try {
        const result = await runScenario(scenario, transport);
        reportResult(result, opts.format as ReportFormat);
        if (!result.pass) process.exit(1);
      } finally {
        await transport.close();
      }
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`);
      process.exit(1);
    }
  });

// ── record ────────────────────────────────────────────────────────────────────

program
  .command('record')
  .description('Record tool-call traffic from a live server into fixture files')
  .requiredOption('--server <type>', 'Transport type: stdio | http')
  .option('--cmd <command>', 'Command to launch MCP server (stdio mode)')
  .option('--url <url>', 'MCP server URL (http mode)')
  .requiredOption('--out <dir>', 'Output fixtures directory')
  .option(
    '--tools <tools>',
    'Comma-separated list of tool calls to record (format: tool:jsonArgs)',
    ''
  )
  .action(async (opts: { server: string; cmd?: string; url?: string; out: string; tools: string }) => {
    try {
      const transport = createTransport({
        type: opts.server as 'stdio' | 'http',
        cmd: opts.cmd,
        url: opts.url,
      });

      const toolCalls = opts.tools
        ? opts.tools.split(',').map((t) => {
            const colonIdx = t.indexOf(':');
            const tool = colonIdx >= 0 ? t.slice(0, colonIdx).trim() : t.trim();
            const argsStr = colonIdx >= 0 ? t.slice(colonIdx + 1).trim() : '{}';
            return {
              tool,
              args: JSON.parse(argsStr) as Record<string, unknown>,
            };
          })
        : [];

      await recordSession(transport, toolCalls, {
        fixturesDir: opts.out,
        serverIdentity: opts.url ?? opts.cmd ?? 'unknown',
      });

      process.stdout.write(`Recorded ${toolCalls.length} tool call(s) to ${opts.out}\n`);
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`);
      process.exit(1);
    }
  });

// ── replay ────────────────────────────────────────────────────────────────────

program
  .command('replay <scenario>')
  .description('Replay a scenario using recorded fixtures (no network calls)')
  .requiredOption('--fixtures <dir>', 'Fixtures directory')
  .option('--mode <mode>', 'strict | lenient', 'strict')
  .option('--format <format>', 'Output format: pretty | json', 'pretty')
  .action(async (scenarioPath: string, opts: { fixtures: string; mode: string; format: string }) => {
    try {
      const scenario = parseScenario(scenarioPath);
      const transport = new ReplayTransport({
        fixturesDir: opts.fixtures,
        mode: opts.mode as ReplayMode,
        redactRules: scenario.redact,
      });

      const result = await runScenario(scenario, transport);
      reportResult(result, opts.format as ReportFormat);
      if (!result.pass) process.exit(1);
    } catch (err) {
      process.stderr.write(`Error: ${(err as Error).message}\n`);
      process.exit(1);
    }
  });

// ── validate ──────────────────────────────────────────────────────────────────

program
  .command('validate <scenario>')
  .description('Validate the syntax and schema of a scenario YAML file')
  .action((scenarioPath: string) => {
    try {
      const scenario = parseScenario(scenarioPath);
      process.stdout.write(
        `✓ Scenario "${scenario.name}" is valid (${scenario.steps.length} step(s))\n`
      );
      process.exit(0);
    } catch (err) {
      process.stderr.write(`✗ ${(err as Error).message}\n`);
      process.exit(1);
    }
  });

program.parse(process.argv);
