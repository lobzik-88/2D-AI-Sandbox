import { eventJson } from './events';

describe('eventJson', () => {
  it('serializes a simple object to valid JSON', () => {
    const obj = { action: 'move', dir: 'north' };
    const result = eventJson(obj);
    const parsed = JSON.parse(result);
    expect(parsed).toEqual(obj);
  });

  it('serializes a number', () => {
    expect(eventJson(42)).toBe('42');
  });

  it('serializes a string', () => {
    expect(eventJson('hello')).toBe('"hello"');
  });

  it('serializes null', () => {
    expect(eventJson(null)).toBe('null');
  });

  it('truncates a long string to max bytes', () => {
    const longStr = 'a'.repeat(100);
    const result = eventJson(longStr, 10);
    expect(result.length).toBeLessThanOrEqual(10);
    // JSON.stringify wraps in quotes; slice(0, 10) on '"aaaa..."' gives '"aaaaaaaaa'
    expect(result).toBe('"aaaaaaaaa');
  });

  it('truncates a long object JSON to max bytes', () => {
    const obj = { data: 'b'.repeat(500) };
    const result = eventJson(obj, 20);
    expect(result.length).toBeLessThanOrEqual(20);
  });

  it('handles unserializable (circular reference) gracefully', () => {
    const a: Record<string, any> = {};
    a.self = a;
    const result = eventJson(a);
    expect(result).toBe('{"_unserializable":true}');
  });

  it('handles unserializable (function) gracefully', () => {
    const result = eventJson(() => {});
    expect(result).toBe('{"_unserializable":true}');
  });

  it('applies max to unserializable result (not needed, but consistent)', () => {
    const a: Record<string, any> = {};
    a.self = a;
    const result = eventJson(a, 100);
    expect(result).toBe('{"_unserializable":true}');
  });
});
