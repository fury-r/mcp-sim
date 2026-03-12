import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ToolCallResult } from "../runner/runScenario";

export interface FixtureRecord {
  metadata: {
    timestamp: string;
    duration_ms: number;
    server: string;
    tool: string;
    request_hash: string;
  };
  request: unknown;
  response: unknown;
  error: ToolCallResult["error"] | null;
}

export interface FixtureManifest {
  version: 1;
  created_at: string;
  entries: Record<string, string>;
}

export interface RecordSessionOptions {
  outDir: string;
  serverIdentity: string;
}

export class RecordSession {
  private readonly outDir: string;
  private readonly serverIdentity: string;
  private manifest: FixtureManifest = {
    version: 1,
    created_at: new Date().toISOString(),
    entries: {},
  };

  constructor(options: RecordSessionOptions) {
    this.outDir = options.outDir;
    this.serverIdentity = options.serverIdentity;
  }

  async writeToolCall(params: {
    tool: string;
    input: unknown;
    result: ToolCallResult;
    durationMs: number;
  }): Promise<void> {
    const requestHash = hashRequest(params.tool, params.input);
    const relativePath = join(params.tool, `${requestHash}.json`);
    const absolutePath = join(this.outDir, relativePath);
    const record: FixtureRecord = {
      metadata: {
        timestamp: new Date().toISOString(),
        duration_ms: params.durationMs,
        server: this.serverIdentity,
        tool: params.tool,
        request_hash: requestHash,
      },
      request: params.input,
      response: params.result.output ?? null,
      error: params.result.error ?? null,
    };

    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    // Hash-identical requests are intentionally deduplicated into one fixture path.
    this.manifest.entries[`${params.tool}:${requestHash}`] = relativePath;
  }

  async flushManifest(): Promise<void> {
    const manifestPath = join(this.outDir, "manifest.json");
    await mkdir(this.outDir, { recursive: true });
    await writeFile(manifestPath, `${JSON.stringify(this.manifest, null, 2)}\n`, "utf8");
  }
}

function hashRequest(tool: string, input: unknown): string {
  const payload = JSON.stringify({ tool, input });
  return createHash("sha256").update(payload).digest("hex");
}
