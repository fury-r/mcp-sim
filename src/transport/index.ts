/**
 * MCP Transport interfaces and implementations.
 *
 * Supports:
 *  - stdio  – spawns a child process and communicates over stdin/stdout (JSON-RPC)
 *  - http   – sends JSON-RPC requests to an HTTP endpoint
 */

import { spawn, ChildProcess } from 'child_process';
import axios from 'axios';

export interface McpToolCallResult {
  content: unknown;
  isError?: boolean;
  raw?: unknown;
}

export interface McpTransport {
  /** Call a named tool with the given arguments */
  callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<McpToolCallResult>;
  /** Release any resources held by the transport */
  close(): Promise<void>;
}

// ── JSON-RPC helpers ──────────────────────────────────────────────────────────

let _requestId = 1;
function nextId(): number {
  return _requestId++;
}

function buildToolCallRequest(
  name: string,
  args: Record<string, unknown>
): object {
  return {
    jsonrpc: '2.0',
    id: nextId(),
    method: 'tools/call',
    params: { name, arguments: args },
  };
}

// ── HTTP Transport ────────────────────────────────────────────────────────────

export class HttpTransport implements McpTransport {
  constructor(private readonly url: string) {}

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs = 30_000
  ): Promise<McpToolCallResult> {
    const payload = buildToolCallRequest(name, args);
    const response = await axios.post(this.url, payload, {
      timeout: timeoutMs,
      headers: { 'Content-Type': 'application/json' },
    });
    const data = response.data as {
      result?: { content?: unknown; isError?: boolean };
      error?: { message?: string };
    };
    if (data.error) {
      return { content: null, isError: true, raw: data };
    }
    return {
      content: data.result?.content ?? data.result,
      isError: data.result?.isError ?? false,
      raw: data,
    };
  }

  async close(): Promise<void> {
    // HTTP is stateless; nothing to close.
  }
}

// ── Stdio Transport ───────────────────────────────────────────────────────────

export class StdioTransport implements McpTransport {
  private process: ChildProcess | null = null;
  private buffer = '';
  private pendingRequests = new Map<
    number,
    { resolve: (v: McpToolCallResult) => void; reject: (e: Error) => void }
  >();

  /**
   * @param command Shell command to launch the MCP server process
   */
  constructor(private readonly command: string) {}

  private ensureStarted(): void {
    if (this.process) return;

    const [cmd, ...args] = this.command.split(/\s+/);
    this.process = spawn(cmd, args, {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: process.env,
    });

    this.process.stdout?.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString();
      this.processBuffer();
    });

    this.process.on('error', (err) => {
      for (const { reject } of this.pendingRequests.values()) {
        reject(err);
      }
      this.pendingRequests.clear();
    });
  }

  private processBuffer(): void {
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line) as {
          id?: number;
          result?: { content?: unknown; isError?: boolean };
          error?: { message?: string };
        };
        if (msg.id !== undefined) {
          const pending = this.pendingRequests.get(msg.id);
          if (pending) {
            this.pendingRequests.delete(msg.id);
            if (msg.error) {
              pending.resolve({ content: null, isError: true, raw: msg });
            } else {
              pending.resolve({
                content: msg.result?.content ?? msg.result,
                isError: msg.result?.isError ?? false,
                raw: msg,
              });
            }
          }
        }
      } catch {
        // Non-JSON line; ignore.
      }
    }
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs = 30_000
  ): Promise<McpToolCallResult> {
    this.ensureStarted();

    const payload = buildToolCallRequest(name, args);
    const id = (payload as { id: number }).id;

    return new Promise<McpToolCallResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Tool call "${name}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingRequests.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });

      this.process!.stdin!.write(JSON.stringify(payload) + '\n');
    });
  }

  async close(): Promise<void> {
    if (this.process) {
      this.process.kill();
      this.process = null;
    }
  }
}

// ── Factory ───────────────────────────────────────────────────────────────────

export interface TransportOptions {
  type: 'stdio' | 'http';
  /** For http: server URL */
  url?: string;
  /** For stdio: command to launch the server */
  cmd?: string;
}

export function createTransport(opts: TransportOptions): McpTransport {
  if (opts.type === 'http') {
    if (!opts.url) throw new Error('HTTP transport requires --url');
    return new HttpTransport(opts.url);
  }
  if (!opts.cmd) throw new Error('Stdio transport requires --cmd');
  return new StdioTransport(opts.cmd);
}
