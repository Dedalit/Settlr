import { utf8Decode, utf8Encode } from './utf8';

describe('utf8', () => {
  it.each(['', 'hello', 'José Müller', '€ 12,50', '日本語', '👩‍👩‍👧 family', '{"user":{"full_name":"Zoë"}}'])(
    'round-trips %p and matches TextEncoder',
    (text) => {
      const bytes = utf8Encode(text);
      expect(Array.from(bytes)).toEqual(Array.from(new TextEncoder().encode(text)));
      expect(utf8Decode(bytes)).toBe(text);
    },
  );

  it('rejects broken input', () => {
    expect(() => utf8Decode(Uint8Array.from([0xe2, 0x82]))).toThrow('Invalid UTF-8');
    expect(() => utf8Decode(Uint8Array.from([0xff]))).toThrow('Invalid UTF-8');
  });
});
