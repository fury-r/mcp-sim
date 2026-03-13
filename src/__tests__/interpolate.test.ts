import { interpolateString, interpolateObject, extractByPointer } from '../runner/interpolate';

describe('interpolateString', () => {
  it('replaces ${vars.name} from the vars map', () => {
    const result = interpolateString('Hello ${vars.name}!', { name: 'Alice' });
    expect(result).toBe('Hello Alice!');
  });

  it('replaces ${env.VAR} from process.env', () => {
    process.env.TEST_VAR = 'env-value';
    const result = interpolateString('val=${env.TEST_VAR}', {});
    expect(result).toBe('val=env-value');
    delete process.env.TEST_VAR;
  });

  it('throws when vars key is missing', () => {
    expect(() => interpolateString('${vars.missing}', {})).toThrow(/missing/);
  });

  it('throws when env var is not set', () => {
    delete process.env.NOT_SET;
    expect(() => interpolateString('${env.NOT_SET}', {})).toThrow(/NOT_SET/);
  });

  it('replaces multiple placeholders', () => {
    const result = interpolateString(
      '${vars.a}-${vars.b}',
      { a: 'foo', b: 'bar' }
    );
    expect(result).toBe('foo-bar');
  });

  it('leaves non-placeholder text unchanged', () => {
    const result = interpolateString('no placeholders here', {});
    expect(result).toBe('no placeholders here');
  });
});

describe('interpolateObject', () => {
  it('interpolates string values in an object', () => {
    const result = interpolateObject(
      { key: '${vars.val}', other: 42 },
      { val: 'hello' }
    ) as Record<string, unknown>;
    expect(result.key).toBe('hello');
    expect(result.other).toBe(42);
  });

  it('interpolates values inside arrays', () => {
    const result = interpolateObject(['${vars.x}', 'static'], { x: 'X' }) as string[];
    expect(result[0]).toBe('X');
    expect(result[1]).toBe('static');
  });

  it('returns non-string primitives as-is', () => {
    expect(interpolateObject(42, {})).toBe(42);
    expect(interpolateObject(null, {})).toBeNull();
  });
});

describe('extractByPointer', () => {
  it('extracts a top-level field', () => {
    expect(extractByPointer({ id: 42 }, '/id')).toBe('42');
  });

  it('extracts a nested field', () => {
    const obj = { meta: { status: 'open' } };
    expect(extractByPointer(obj, '/meta/status')).toBe('open');
  });

  it('handles tilde escaping in pointers', () => {
    const obj = { 'a/b': 'val' };
    expect(extractByPointer(obj, '/a~1b')).toBe('val');
  });

  it('throws on non-object traversal', () => {
    expect(() => extractByPointer({ x: 'string' }, '/x/y')).toThrow();
  });

  it('throws on invalid pointer (no leading slash)', () => {
    expect(() => extractByPointer({}, 'invalid')).toThrow(/Invalid JSON Pointer/);
  });
});
