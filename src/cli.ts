#!/usr/bin/env node

type Command = "run" | "record" | "replay" | "validate";

interface ParsedArgs {
  command?: Command;
  positional: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const [, , ...raw] = argv;
  const parsed: ParsedArgs = { positional: [], flags: {} };
  const maybeCommand = raw[0] as Command | undefined;
  if (maybeCommand && ["run", "record", "replay", "validate"].includes(maybeCommand)) {
    parsed.command = maybeCommand;
    raw.shift();
  }

  for (let i = 0; i < raw.length; i += 1) {
    const token = raw[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = raw[i + 1];
      if (next && !next.startsWith("--")) {
        parsed.flags[key] = next;
        i += 1;
      } else {
        parsed.flags[key] = true;
      }
    } else {
      parsed.positional.push(token);
    }
  }

  return parsed;
}

export async function main(argv = process.argv): Promise<number> {
  const { command } = parseArgs(argv);
  if (!command) {
    printHelp();
    return 2;
  }

  process.stdout.write(`mcp-mock-sim: accepted command "${command}" (stub)\n`);
  return 0;
}

function printHelp(): void {
  process.stdout.write(
    [
      "Usage:",
      "  mcp-mock-sim run <scenario.yaml> --server stdio --cmd \"node server.js\"",
      "  mcp-mock-sim record --server http --url http://localhost:PORT --out fixtures/",
      "  mcp-mock-sim replay <scenario.yaml> --fixtures fixtures/ --mode strict",
      "  mcp-mock-sim validate <scenario.yaml>",
      "",
      "Exit codes: 0 success, 1 mismatch, 2 validation, 3 transport, 4 fixtures, 5 security, 10 internal.",
      "",
    ].join("\n"),
  );
}

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  });
}
