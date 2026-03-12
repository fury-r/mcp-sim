import { applyRedactions, DEFAULT_REDACT_RULES } from '../redactor/index';
import type { RedactRule } from '../scenario/schema';

describe('applyRedactions – pointer rules', () => {
  it('redacts a top-level field by pointer', () => {
    const rules: RedactRule[] = [{ pointer: '/token' }];
    const result = applyRedactions({ token: 'secret123', id: 1 }, rules) as Record<string, unknown>;
    expect(result.token).toBe('[REDACTED]');
    expect(result.id).toBe(1);
  });

  it('redacts a nested field by pointer', () => {
    const rules: RedactRule[] = [{ pointer: '/auth/password' }];
    const input = { auth: { password: 'hunter2', user: 'alice' }, data: 'ok' };
    const result = applyRedactions(input, rules) as {
      auth: { password: unknown; user: string };
    };
    expect(result.auth.password).toBe('[REDACTED]');
    expect(result.auth.user).toBe('alice');
  });

  it('uses custom replacement when specified', () => {
    const rules: RedactRule[] = [
      { pointer: '/key', replacement: '***' },
    ];
    const result = applyRedactions({ key: 'abc' }, rules) as Record<string, unknown>;
    expect(result.key).toBe('***');
  });

  it('leaves object unchanged when pointer does not match', () => {
    const rules: RedactRule[] = [{ pointer: '/nonexistent' }];
    const input = { id: 42 };
    const result = applyRedactions(input, rules);
    expect(result).toEqual({ id: 42 });
  });
});

describe('applyRedactions – pattern rules', () => {
  it('redacts string values matching the pattern', () => {
    const rules: RedactRule[] = [{ pattern: 'secret\\d+' }];
    const result = applyRedactions(
      { msg: 'token is secret123 and secret456' },
      rules
    ) as Record<string, unknown>;
    expect(result.msg).toBe('token is [REDACTED] and [REDACTED]');
  });

  it('redacts across nested objects', () => {
    const rules: RedactRule[] = [{ pattern: 'ghp_[A-Za-z0-9]+' }];
    const input = { nested: { token: 'ghp_abcXYZ123' } };
    const result = applyRedactions(input, rules) as {
      nested: { token: string };
    };
    expect(result.nested.token).toBe('[REDACTED]');
  });

  it('redacts inside arrays', () => {
    const rules: RedactRule[] = [{ pattern: 'REDACT_ME' }];
    const input = ['keep', 'REDACT_ME_VALUE', 'also_keep'];
    const result = applyRedactions(input, rules) as string[];
    expect(result[0]).toBe('keep');
    expect(result[1]).toContain('[REDACTED]');
    expect(result[2]).toBe('also_keep');
  });
});

describe('applyRedactions – default rules', () => {
  it('redacts GitHub tokens via default rules', () => {
    const longToken = 'ghp_' + 'A'.repeat(36);
    const input = { token: longToken };
    const result = applyRedactions(input, DEFAULT_REDACT_RULES) as Record<string, unknown>;
    expect(result.token).toBe('[REDACTED]');
  });

  it('does not mutate the original object', () => {
    const rules: RedactRule[] = [{ pointer: '/token' }];
    const input = { token: 'abc', id: 1 };
    applyRedactions(input, rules);
    expect(input.token).toBe('abc');
  });
});

describe('applyRedactions – edge cases', () => {
  it('handles null input gracefully', () => {
    const result = applyRedactions(null, [{ pointer: '/a' }]);
    expect(result).toBeNull();
  });

  it('handles undefined input gracefully', () => {
    const result = applyRedactions(undefined, []);
    expect(result).toBeNull();
  });

  it('handles primitive number input', () => {
    const result = applyRedactions(42, []);
    expect(result).toBe(42);
  });
});
