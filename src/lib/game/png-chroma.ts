import { deflateSync, inflateSync } from "node:zlib";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export interface DecodedPng {
  width: number;
  height: number;
  /** Tightly packed RGBA bytes (`width * height * 4`). */
  rgba: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function readPngDimensions(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG header.");
  }
  const chunkType = buffer.subarray(12, 16).toString("ascii");
  if (chunkType !== "IHDR") {
    throw new Error("PNG is missing IHDR chunk.");
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

export function decodePng(buffer: Buffer): DecodedPng {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG file.");
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idatChunks: Buffer[] = [];

  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) break;
    const data = buffer.subarray(dataStart, dataEnd);

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") {
      palette = data;
    } else if (type === "tRNS") {
      trns = data;
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }

    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0) {
    throw new Error("PNG has invalid dimensions.");
  }
  if (interlace !== 0) {
    throw new Error("Interlaced PNGs are not supported.");
  }
  if (
    bitDepth !== 8 &&
    !(colorType === 3 && (bitDepth === 1 || bitDepth === 2 || bitDepth === 4))
  ) {
    throw new Error(`Unsupported PNG bit depth ${bitDepth} for color type ${colorType}.`);
  }

  const samplesPerPixel =
    colorType === 0
      ? 1
      : colorType === 2
        ? 3
        : colorType === 3
          ? 1
          : colorType === 4
            ? 2
            : colorType === 6
              ? 4
              : 0;
  if (samplesPerPixel === 0) {
    throw new Error(`Unsupported PNG color type ${colorType}.`);
  }

  const bytesPerPixel = Math.max(1, Math.ceil((samplesPerPixel * bitDepth) / 8));
  const rowBytes = Math.ceil((width * samplesPerPixel * bitDepth) / 8);
  const inflated = inflateSync(Buffer.concat(idatChunks));
  if (inflated.length < height * (rowBytes + 1)) {
    throw new Error("Truncated PNG image data.");
  }

  const raw = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (rowBytes + 1)];
    const srcOffset = y * (rowBytes + 1) + 1;
    const dstOffset = y * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const byte = inflated[srcOffset + x];
      const a = x >= bytesPerPixel ? raw[dstOffset + x - bytesPerPixel] : 0;
      const b = y > 0 ? raw[dstOffset - rowBytes + x] : 0;
      const c = x >= bytesPerPixel && y > 0 ? raw[dstOffset - rowBytes + x - bytesPerPixel] : 0;

      let recon: number;
      if (filter === 0) recon = byte;
      else if (filter === 1) recon = (byte + a) & 0xff;
      else if (filter === 2) recon = (byte + b) & 0xff;
      else if (filter === 3) recon = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (byte + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG filter type ${filter}.`);

      raw[dstOffset + x] = recon;
    }
  }

  const rgba = new Uint8Array(width * height * 4);

  if (colorType === 3) {
    if (!palette) throw new Error("Indexed PNG is missing PLTE palette.");
    const mask = (1 << bitDepth) - 1;
    const pixelsPerByte = 8 / bitDepth;
    for (let y = 0; y < height; y++) {
      const rOff = y * rowBytes;
      for (let x = 0; x < width; x++) {
        const byte = raw[rOff + Math.floor(x / pixelsPerByte)];
        const shift = 8 - bitDepth * ((x % pixelsPerByte) + 1);
        const index = (byte >> shift) & mask;
        const out = (y * width + x) * 4;
        rgba[out] = palette[index * 3] ?? 0;
        rgba[out + 1] = palette[index * 3 + 1] ?? 0;
        rgba[out + 2] = palette[index * 3 + 2] ?? 0;
        rgba[out + 3] = trns && index < trns.length ? trns[index] : 255;
      }
    }
  } else if (colorType === 6) {
    rgba.set(raw);
  } else if (colorType === 2) {
    const trnsR = trns && trns.length >= 6 ? trns.readUInt16BE(0) : -1;
    const trnsG = trns && trns.length >= 6 ? trns.readUInt16BE(2) : -1;
    const trnsB = trns && trns.length >= 6 ? trns.readUInt16BE(4) : -1;
    for (let i = 0, o = 0; i < raw.length; i += 3, o += 4) {
      const r = raw[i];
      const g = raw[i + 1];
      const b = raw[i + 2];
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = r === trnsR && g === trnsG && b === trnsB ? 0 : 255;
    }
  } else if (colorType === 0) {
    const trnsGray = trns && trns.length >= 2 ? trns.readUInt16BE(0) : -1;
    for (let i = 0, o = 0; i < raw.length; i++, o += 4) {
      const v = raw[i];
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = v === trnsGray ? 0 : 255;
    }
  } else if (colorType === 4) {
    for (let i = 0, o = 0; i < raw.length; i += 2, o += 4) {
      const v = raw[i];
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = raw[i + 1];
    }
  }

  return { width, height, rgba };
}

export function encodePng(image: DecodedPng): Buffer {
  const { width, height, rgba } = image;
  const rowLen = width * 4;
  const scanlines = Buffer.alloc(height * (rowLen + 1));
  for (let y = 0; y < height; y++) {
    const dst = y * (rowLen + 1);
    scanlines[dst] = 0; // filter None
    scanlines.set(rgba.subarray(y * rowLen, (y + 1) * rowLen), dst + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = deflateSync(scanlines, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color "${hex}". Expected 6-digit hex like #65ff00.`);
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Replaces exact `chromaHex` RGB pixels with transparent `(0, 0, 0, 0)` and returns
 * a freshly encoded RGBA PNG along with pixel dimensions and keyed pixel count.
 */
export function preprocessPngChromaKey(
  input: Buffer,
  chromaHex: string | null,
): { buffer: Buffer; width: number; height: number; keyedPixels: number } {
  if (!chromaHex || !chromaHex.trim()) {
    const { width, height } = readPngDimensions(input);
    return { buffer: input, width, height, keyedPixels: 0 };
  }

  const [kr, kg, kb] = parseHexRgb(chromaHex);
  const decoded = decodePng(input);
  let keyedPixels = 0;

  for (let i = 0; i < decoded.rgba.length; i += 4) {
    if (
      decoded.rgba[i] === kr &&
      decoded.rgba[i + 1] === kg &&
      decoded.rgba[i + 2] === kb &&
      decoded.rgba[i + 3] !== 0
    ) {
      decoded.rgba[i] = 0;
      decoded.rgba[i + 1] = 0;
      decoded.rgba[i + 2] = 0;
      decoded.rgba[i + 3] = 0;
      keyedPixels += 1;
    }
  }

  return {
    buffer: encodePng(decoded),
    width: decoded.width,
    height: decoded.height,
    keyedPixels,
  };
}
