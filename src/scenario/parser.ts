/**
 * Scenario parser: loads and validates a YAML scenario file.
 */

import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import type { Scenario } from './schema';

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

/** JSON Schema for a Scenario document (mirrors schema.ts types) */
const scenarioJsonSchema = {
  type: 'object',
  required: ['version', 'name', 'steps'],
  additionalProperties: true,
  properties: {
    version: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    vars: { type: 'object', additionalProperties: { type: 'string' } },
    redact: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          pattern: { type: 'string' },
          pointer: { type: 'string' },
          replacement: { type: 'string' },
        },
      },
    },
    steps: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['name', 'tool', 'input'],
        additionalProperties: true,
        properties: {
          name: { type: 'string' },
          tool: { type: 'string' },
          input: { type: 'object' },
          retries: { type: 'integer', minimum: 0 },
          timeout_ms: { type: 'integer', minimum: 0 },
          save_as: {
            type: 'object',
            additionalProperties: { type: 'string' },
          },
          expect: {
            type: 'array',
            items: {
              type: 'object',
              required: ['strategy', 'value'],
              additionalProperties: true,
              properties: {
                strategy: {
                  type: 'string',
                  enum: ['exact', 'partial', 'regex', 'contains'],
                },
                value: {},
                tolerance: { type: 'number' },
                unordered: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  },
};

const validateScenario = ajv.compile(scenarioJsonSchema);

/**
 * Parse and validate a scenario YAML file.
 * Throws on invalid YAML or schema violations.
 */
export function parseScenario(filePath: string): Scenario {
  const abs = path.resolve(filePath);
  const raw = fs.readFileSync(abs, 'utf8');
  const doc = yaml.load(raw);

  if (!validateScenario(doc)) {
    const errors = validateScenario.errors
      ?.map((e) => `  ${e.instancePath || '/'}: ${e.message}`)
      .join('\n');
    throw new Error(`Scenario validation failed for "${filePath}":\n${errors}`);
  }

  return doc as unknown as Scenario;
}
