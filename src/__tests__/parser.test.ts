import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { parseScenario } from '../scenario/parser';

function writeTmp(name: string, content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-sim-test-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

const VALID_SCENARIO = `
version: "1"
name: "Test scenario"
steps:
  - name: "step1"
    tool: "my_tool"
    input:
      arg1: "hello"
`;

describe('parseScenario – valid scenarios', () => {
  it('parses a minimal valid scenario', () => {
    const file = writeTmp('valid.yaml', VALID_SCENARIO);
    const scenario = parseScenario(file);
    expect(scenario.name).toBe('Test scenario');
    expect(scenario.version).toBe('1');
    expect(scenario.steps).toHaveLength(1);
    expect(scenario.steps[0].tool).toBe('my_tool');
  });

  it('parses a scenario with all optional fields', () => {
    const yaml = `
version: "1"
name: "Full scenario"
description: "A complete example"
vars:
  repo: "org/repo"
redact:
  - pattern: 'secret\\d+'
    replacement: "[REDACTED]"
  - pointer: "/input/token"
steps:
  - name: "create issue"
    tool: "github_create_issue"
    input:
      repo: "\${vars.repo}"
      title: "Test"
    retries: 3
    timeout_ms: 5000
    save_as:
      issue_id: "/id"
    expect:
      - strategy: partial
        value:
          state: open
      - strategy: regex
        value: "open"
      - strategy: contains
        value: "Test"
      - strategy: exact
        value:
          state: open
`;
    const file = writeTmp('full.yaml', yaml);
    const scenario = parseScenario(file);
    expect(scenario.description).toBe('A complete example');
    expect(scenario.vars?.repo).toBe('org/repo');
    expect(scenario.redact).toHaveLength(2);
    const step = scenario.steps[0];
    expect(step.retries).toBe(3);
    expect(step.timeout_ms).toBe(5000);
    expect(step.save_as?.issue_id).toBe('/id');
    expect(step.expect).toHaveLength(4);
  });
});

describe('parseScenario – invalid scenarios', () => {
  it('throws when file does not exist', () => {
    expect(() => parseScenario('/nonexistent/file.yaml')).toThrow();
  });

  it('throws when YAML is malformed', () => {
    const file = writeTmp('bad.yaml', ': invalid: yaml: ::');
    expect(() => parseScenario(file)).toThrow();
  });

  it('throws when version is missing', () => {
    const yaml = `
name: "Missing version"
steps:
  - name: "s1"
    tool: "t"
    input: {}
`;
    const file = writeTmp('no-version.yaml', yaml);
    expect(() => parseScenario(file)).toThrow(/version/);
  });

  it('throws when steps array is empty', () => {
    const yaml = `
version: "1"
name: "Empty steps"
steps: []
`;
    const file = writeTmp('empty-steps.yaml', yaml);
    expect(() => parseScenario(file)).toThrow();
  });

  it('throws when a step is missing the tool field', () => {
    const yaml = `
version: "1"
name: "Missing tool"
steps:
  - name: "s1"
    input: {}
`;
    const file = writeTmp('missing-tool.yaml', yaml);
    expect(() => parseScenario(file)).toThrow(/tool/);
  });
});
