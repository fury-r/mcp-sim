import { matchExpectation, matchAllExpectations } from '../matcher/index';
import type { Expectation } from '../scenario/schema';

describe('matcher – exact strategy', () => {
  it('passes when values are deeply equal', () => {
    const e: Expectation = { strategy: 'exact', value: { id: 1, name: 'Alice' } };
    expect(matchExpectation({ id: 1, name: 'Alice' }, e).pass).toBe(true);
  });

  it('fails when values differ', () => {
    const e: Expectation = { strategy: 'exact', value: { id: 1 } };
    const result = matchExpectation({ id: 2 }, e);
    expect(result.pass).toBe(false);
    expect(result.message).toContain('Exact match failed');
  });

  it('supports numeric tolerance', () => {
    const e: Expectation = { strategy: 'exact', value: 10, tolerance: 0.5 };
    expect(matchExpectation(10.4, e).pass).toBe(true);
    expect(matchExpectation(10.6, e).pass).toBe(false);
  });

  it('passes with unordered arrays', () => {
    const e: Expectation = {
      strategy: 'exact',
      value: ['b', 'a'],
      unordered: true,
    };
    expect(matchExpectation(['a', 'b'], e).pass).toBe(true);
  });

  it('fails with ordered arrays that are out of order', () => {
    const e: Expectation = { strategy: 'exact', value: ['b', 'a'] };
    expect(matchExpectation(['a', 'b'], e).pass).toBe(false);
  });
});

describe('matcher – partial strategy', () => {
  it('passes when actual contains all expected keys', () => {
    const e: Expectation = { strategy: 'partial', value: { id: 1 } };
    expect(matchExpectation({ id: 1, name: 'extra' }, e).pass).toBe(true);
  });

  it('fails when a required key is missing', () => {
    const e: Expectation = { strategy: 'partial', value: { missing: true } };
    expect(matchExpectation({ id: 1 }, e).pass).toBe(false);
  });

  it('passes on nested partial match', () => {
    const e: Expectation = {
      strategy: 'partial',
      value: { meta: { status: 'open' } },
    };
    expect(
      matchExpectation({ meta: { status: 'open', priority: 'high' } }, e).pass
    ).toBe(true);
  });

  it('passes for array partial match (subset)', () => {
    const e: Expectation = {
      strategy: 'partial',
      value: [{ id: 1 }],
    };
    expect(matchExpectation([{ id: 1 }, { id: 2 }], e).pass).toBe(true);
  });
});

describe('matcher – regex strategy', () => {
  it('passes when string matches pattern', () => {
    const e: Expectation = { strategy: 'regex', value: '^hello' };
    expect(matchExpectation('hello world', e).pass).toBe(true);
  });

  it('fails when string does not match', () => {
    const e: Expectation = { strategy: 'regex', value: '^world' };
    expect(matchExpectation('hello world', e).pass).toBe(false);
  });

  it('stringifies non-string actual before matching', () => {
    const e: Expectation = { strategy: 'regex', value: '"id":42' };
    expect(matchExpectation({ id: 42 }, e).pass).toBe(true);
  });

  it('returns fail message when value is not a string', () => {
    const e: Expectation = { strategy: 'regex', value: 123 };
    expect(matchExpectation('hello', e).pass).toBe(false);
  });
});

describe('matcher – contains strategy', () => {
  it('passes for substring containment', () => {
    const e: Expectation = { strategy: 'contains', value: 'world' };
    expect(matchExpectation('hello world', e).pass).toBe(true);
  });

  it('fails when substring not present', () => {
    const e: Expectation = { strategy: 'contains', value: 'xyz' };
    expect(matchExpectation('hello world', e).pass).toBe(false);
  });

  it('passes for array containment (element present)', () => {
    const e: Expectation = { strategy: 'contains', value: 2 };
    expect(matchExpectation([1, 2, 3], e).pass).toBe(true);
  });

  it('passes for object partial containment', () => {
    const e: Expectation = {
      strategy: 'contains',
      value: { state: 'open' },
    };
    expect(
      matchExpectation({ id: 1, state: 'open', title: 'Test' }, e).pass
    ).toBe(true);
  });
});

describe('matchAllExpectations', () => {
  it('returns pass=true when all expectations pass', () => {
    const exps: Expectation[] = [
      { strategy: 'partial', value: { id: 1 } },
      { strategy: 'regex', value: '"id":1' },
    ];
    const { pass } = matchAllExpectations({ id: 1, name: 'a' }, exps);
    expect(pass).toBe(true);
  });

  it('returns pass=false if any expectation fails', () => {
    const exps: Expectation[] = [
      { strategy: 'partial', value: { id: 1 } },
      { strategy: 'exact', value: { id: 99 } },
    ];
    const { pass, results } = matchAllExpectations({ id: 1 }, exps);
    expect(pass).toBe(false);
    expect(results[0].pass).toBe(true);
    expect(results[1].pass).toBe(false);
  });
});
