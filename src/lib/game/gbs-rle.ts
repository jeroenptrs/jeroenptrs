/**
 * Decodes GB Studio 4.x `collisions` hex-RLE strings (`<2-hex-byte><hex-count>+`
 * for repeated runs and `<2-hex-byte>!` for single literals).
 */
export function decodeGbsCollisionRle(encoded: string, expectedLength?: number): number[] {
  const result: number[] = [];
  let i = 0;
  const length = encoded.length;

  while (i < length) {
    if (i + 2 > length) {
      throw new Error(`GB Studio RLE: truncated byte at index ${i}.`);
    }
    const byteHex = encoded.slice(i, i + 2);
    if (!/^[0-9a-fA-F]{2}$/.test(byteHex)) {
      throw new Error(`GB Studio RLE: invalid hex byte "${byteHex}" at index ${i}.`);
    }
    const byteVal = Number.parseInt(byteHex, 16);
    i += 2;

    if (i < length && encoded[i] === "!") {
      result.push(byteVal);
      i += 1;
      continue;
    }

    let j = i;
    while (j < length && encoded[j] !== "+" && encoded[j] !== "!") {
      j += 1;
    }

    if (j < length && encoded[j] === "+") {
      const countHex = encoded.slice(i, j);
      if (!/^[0-9a-fA-F]+$/.test(countHex)) {
        throw new Error(`GB Studio RLE: invalid run count "${countHex}" at index ${i}.`);
      }
      const count = Number.parseInt(countHex, 16);
      for (let k = 0; k < count; k++) {
        result.push(byteVal);
      }
      i = j + 1;
    } else {
      result.push(byteVal);
    }
  }

  if (expectedLength !== undefined && result.length !== expectedLength) {
    throw new Error(
      `GB Studio RLE: decoded ${result.length} collision tiles, expected ${expectedLength}.`,
    );
  }

  return result;
}

/** Converts decoded GB Studio collision bytes into `0` (walkable) / `1` (solid). */
export function gbsCollisionToSolidGrid(decoded: readonly number[]): number[] {
  return decoded.map((byte) => (byte !== 0 ? 1 : 0));
}
