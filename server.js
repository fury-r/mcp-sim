#!/usr/bin/env node
/**
 * Minimal stdio JSON-RPC server for local mcp-mock-sim demos.
 *
 * Supported tools:
 *  - github_create_issue
 *  - github_get_issue
 *  - github_list_issues
 */

const readline = require('readline');

let nextIssueId = 1;
const issues = [];

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function normalizeLabels(labels) {
  if (!Array.isArray(labels)) return [];
  return labels
    .map((label) => (typeof label === 'string' ? label : null))
    .filter((label) => label !== null)
    .map((name) => ({ name }));
}

function handleCreateIssue(args) {
  const repo = asString(args.repo);
  const title = asString(args.title);
  const body = asString(args.body);
  const issue = {
    id: nextIssueId,
    number: nextIssueId,
    repo,
    title,
    body,
    state: 'open',
    labels: normalizeLabels(args.labels),
    created_at: new Date().toISOString(),
  };
  nextIssueId += 1;
  issues.push(issue);
  return issue;
}

function handleGetIssue(args) {
  const repo = asString(args.repo);
  const issueNumber = Number(args.issue_number);
  const found = issues.find((issue) => issue.repo === repo && issue.number === issueNumber);
  if (!found) {
    throw new Error(`Issue not found: repo=${repo} number=${String(args.issue_number)}`);
  }
  return found;
}

function handleListIssues(args) {
  const repo = asString(args.repo);
  const state = asString(args.state, 'open');
  return issues.filter((issue) => issue.repo === repo && issue.state === state);
}

function callTool(name, args) {
  switch (name) {
    case 'github_create_issue':
      return handleCreateIssue(args);
    case 'github_get_issue':
      return handleGetIssue(args);
    case 'github_list_issues':
      return handleListIssues(args);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  terminal: false,
});

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    return;
  }

  const id = message && Object.prototype.hasOwnProperty.call(message, 'id') ? message.id : null;
  if (message.method !== 'tools/call') {
    write({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(message.method)}` },
    });
    return;
  }

  try {
    const params = message.params || {};
    const name = asString(params.name);
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const content = callTool(name, args);

    write({
      jsonrpc: '2.0',
      id,
      result: {
        content,
        isError: false,
      },
    });
  } catch (err) {
    write({
      jsonrpc: '2.0',
      id,
      result: {
        content: {
          error: err instanceof Error ? err.message : String(err),
        },
        isError: true,
      },
    });
  }
});
