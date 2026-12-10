// UTF-8 encoding without relying on TextEncoder/TextDecoder being present in every runtime.

export function utf8Encode(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i]!;
    let code: number;
    let size: number;
    if (b0 < 0x80) {
      code = b0;
      size = 1;
    } else if (b0 >= 0xc0 && b0 < 0xe0) {
      code = ((b0 & 0x1f) << 6) | (continuation(bytes, i + 1));
      size = 2;
    } else if (b0 >= 0xe0 && b0 < 0xf0) {
      code = ((b0 & 0x0f) << 12) | (continuation(bytes, i + 1) << 6) | continuation(bytes, i + 2);
      size = 3;
    } else if (b0 >= 0xf0 && b0 < 0xf8) {
      code =
        ((b0 & 0x07) << 18) |
        (continuation(bytes, i + 1) << 12) |
        (continuation(bytes, i + 2) << 6) |
        continuation(bytes, i + 3);
      size = 4;
    } else {
      throw new Error('Invalid UTF-8');
    }
    out += String.fromCodePoint(code);
    i += size;
  }
  return out;
}

function continuation(bytes: Uint8Array, index: number): number {
  const byte = bytes[index];
  if (byte === undefined || (byte & 0xc0) !== 0x80) throw new Error('Invalid UTF-8');
  return byte & 0x3f;
}
