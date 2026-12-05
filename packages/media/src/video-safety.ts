export type VideoFormat = "mp4" | "webm";

export interface VideoSafetyResult {
  readonly format: VideoFormat;
  readonly mimeType: "video/mp4" | "video/webm";
  readonly byteSize: number;
}

export interface VideoSafetyOptions {
  readonly maxBytes?: number;
}

const DEFAULT_MAX_VIDEO_BYTES = 50 * 1024 * 1024;

// Allowed ISO BMFF video major/compatible brands; excludes still-image brands like heic/avif/mif1.
const allowedMp4Brands = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "avc1",
  "mp41",
  "mp42",
  "M4V ",
  "M4VH",
  "M4VP",
  "dash",
  "msdh",
  "msix",
  "qt  ",
  "av01",
  "hev1",
  "hvc1",
]);

const forbiddenImageBrands = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "avif",
  "avis",
  "mif1",
  "msf1",
]);

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += String.fromCharCode(bytes[start + index] ?? 0);
  }
  return out;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function isValidMp4(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  if (readAscii(bytes, 4, 4) !== "ftyp") return false;
  const rawBoxSize = readUint32BE(bytes, 0);
  const boxSize = rawBoxSize === 0 ? bytes.byteLength : rawBoxSize;
  if (boxSize < 16 || boxSize > bytes.byteLength) return false;

  const majorBrand = readAscii(bytes, 8, 4);
  if (forbiddenImageBrands.has(majorBrand)) return false;

  let matchedAllowed = allowedMp4Brands.has(majorBrand);
  const scanEnd = Math.min(boxSize, 128);
  for (let offset = 16; offset + 4 <= scanEnd; offset += 4) {
    const brand = readAscii(bytes, offset, 4);
    if (forbiddenImageBrands.has(brand)) return false;
    if (allowedMp4Brands.has(brand)) matchedAllowed = true;
  }
  return matchedAllowed;
}

function isValidWebm(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  // EBML header magic: 0x1A 0x45 0xDF 0xA3
  if (bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) {
    return false;
  }
  // Verify "webm" DocType (0x42 0x82 <len> "webm") inside the EBML header window.
  const limit = Math.min(bytes.byteLength - 6, 96);
  for (let offset = 4; offset <= limit; offset += 1) {
    if (bytes[offset] === 0x42 && bytes[offset + 1] === 0x82) {
      const sizeByte = bytes[offset + 2] ?? 0;
      // EBML VINT length 4 is encoded as 0x84 (1000_0100).
      if (sizeByte === 0x84 && readAscii(bytes, offset + 3, 4) === "webm") {
        return true;
      }
    }
  }
  return false;
}

export function inspectVideoMagic(
  input: Uint8Array,
  options: VideoSafetyOptions = {},
): VideoSafetyResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_VIDEO_BYTES;
  if (!(input instanceof Uint8Array) || input.byteLength === 0) {
    throw new Error("Video payload must not be empty.");
  }
  if (input.byteLength > maxBytes) {
    throw new Error(`Video exceeds maximum allowed size of ${maxBytes} bytes.`);
  }
  if (isValidMp4(input)) {
    return { format: "mp4", mimeType: "video/mp4", byteSize: input.byteLength };
  }
  if (isValidWebm(input)) {
    return { format: "webm", mimeType: "video/webm", byteSize: input.byteLength };
  }
  throw new Error("Unsupported or invalid video format. Only MP4 and WebM are allowed.");
}
