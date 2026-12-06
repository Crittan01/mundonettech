import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

import yauzl from "yauzl";

import { inspectImageMagic } from "./image-safety.js";

interface GltfDocument {
  asset?: { version?: unknown; minVersion?: unknown };
  extensionsRequired?: unknown;
  extensionsUsed?: unknown;
  buffers?: Array<{ byteLength: number; uri?: string }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  accessors?: Array<{
    bufferView?: number;
    byteOffset?: number;
    sparse?: {
      indices?: { bufferView?: number; byteOffset?: number };
      values?: { bufferView?: number; byteOffset?: number };
    };
  }>;
  images?: Array<{ uri?: string; bufferView?: number; mimeType?: string }>;
  [key: string]: unknown;
}

export interface ModelSafetyResult {
  kind: "glb" | "usdz";
  byteSize: number;
  entryCount?: number;
  uncompressedBytes?: number;
}

const forbiddenGlbExtensions = new Set(["KHR_draco_mesh_compression", "EXT_meshopt_compression"]);

function assertSafeGltfTree(value: unknown, depth = 0): void {
  if (depth > 32) throw new Error("glTF JSON nesting depth exceeds the safe limit.");
  if (Array.isArray(value)) {
    for (const item of value) assertSafeGltfTree(item, depth + 1);
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "uri" && child !== undefined) {
        throw new Error("External glTF resources are forbidden; embed all bytes in GLB.");
      }
      if (
        key === "extensions" &&
        typeof child === "object" &&
        child !== null &&
        !Array.isArray(child)
      ) {
        for (const extName of Object.keys(child)) {
          if (forbiddenGlbExtensions.has(extName)) {
            throw new Error(
              `Unsupported glTF extension "${extName}"; self-contained GLB without external WASM decoders is required.`,
            );
          }
        }
      }
      assertSafeGltfTree(child, depth + 1);
    }
  }
}

export function validateGlb(input: Uint8Array): ModelSafetyResult {
  const buffer = Buffer.from(input);
  if (
    buffer.length < 20 ||
    buffer.length > 50 * 1024 * 1024 ||
    buffer.toString("ascii", 0, 4) !== "glTF"
  ) {
    throw new Error("Invalid GLB header or size.");
  }
  if (buffer.readUInt32LE(4) !== 2 || buffer.readUInt32LE(8) !== buffer.length) {
    throw new Error("GLB version 2 and exact declared length are required.");
  }

  let offset = 12;
  let jsonText = "";
  let binary = Buffer.alloc(0);
  let hasBinChunk = false;
  let chunkIndex = 0;

  while (offset < buffer.length) {
    if (offset + 8 > buffer.length || chunkIndex > 1) throw new Error("Invalid GLB chunk table.");
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + length;
    if (length === 0 || length % 4 !== 0 || end > buffer.length) {
      throw new Error("Truncated or unaligned GLB chunk.");
    }
    if (chunkIndex === 0) {
      if (type !== 0x4e4f534a) throw new Error("GLB requires a JSON first chunk.");
      jsonText = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(start, end));
    } else {
      if (type !== 0x004e4942) throw new Error("GLB supports only JSON and BIN chunks.");
      binary = buffer.subarray(start, end);
      hasBinChunk = true;
    }
    offset = end;
    chunkIndex += 1;
  }

  if (!jsonText) throw new Error("GLB JSON chunk is missing.");
  const document = JSON.parse(jsonText) as GltfDocument;
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    throw new Error("Invalid glTF document.");
  }
  if (
    typeof document.asset !== "object" ||
    document.asset === null ||
    Array.isArray(document.asset) ||
    typeof document.asset.version !== "string" ||
    !/^2\.[0-9]+$/.test(document.asset.version) ||
    (document.asset.minVersion !== undefined &&
      (typeof document.asset.minVersion !== "string" || !/^2\.0$/.test(document.asset.minVersion)))
  ) {
    throw new Error("GLB requires a valid glTF 2.x asset descriptor.");
  }

  for (const [field, extensions] of [
    ["extensionsRequired", document.extensionsRequired],
    ["extensionsUsed", document.extensionsUsed],
  ] as const) {
    if (extensions !== undefined && !Array.isArray(extensions)) {
      throw new Error(`Invalid glTF ${field} field.`);
    }
    for (const ext of extensions ?? []) {
      if (typeof ext !== "string" || forbiddenGlbExtensions.has(ext)) {
        throw new Error(
          `Unsupported glTF extension "${String(ext)}"; self-contained GLB without external WASM decoders is required.`,
        );
      }
    }
  }

  assertSafeGltfTree(document);

  for (const [field, collection] of [
    ["buffers", document.buffers],
    ["bufferViews", document.bufferViews],
    ["accessors", document.accessors],
    ["images", document.images],
  ] as const) {
    if (collection !== undefined && !Array.isArray(collection)) {
      throw new Error(`Invalid glTF ${field} array.`);
    }
  }

  const buffers = document.buffers ?? [];
  if (buffers.length > 1 || (buffers.length === 1 && !hasBinChunk)) {
    throw new Error("GLB buffers must map to a single embedded BIN chunk.");
  }
  for (const bufferDefinition of buffers) {
    if (
      typeof bufferDefinition !== "object" ||
      bufferDefinition === null ||
      !Number.isSafeInteger(bufferDefinition.byteLength) ||
      bufferDefinition.byteLength < 1 ||
      bufferDefinition.byteLength > binary.length
    ) {
      throw new Error("GLB buffer exceeds the BIN chunk.");
    }
  }

  const views = document.bufferViews ?? [];
  for (const view of views) {
    if (
      typeof view !== "object" ||
      view === null ||
      !Number.isSafeInteger(view.buffer) ||
      view.buffer < 0
    ) {
      throw new Error("GLB buffer view is out of bounds.");
    }
    const target = buffers[view.buffer];
    const start = view.byteOffset ?? 0;
    if (
      !target ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(view.byteLength) ||
      start < 0 ||
      view.byteLength < 1 ||
      start + view.byteLength > target.byteLength
    ) {
      throw new Error("GLB buffer view is out of bounds.");
    }
  }

  const assertBufferViewRef = (bufferView: unknown, byteOffset: unknown, required: boolean) => {
    const offsetValue = byteOffset ?? 0;
    if (!Number.isSafeInteger(offsetValue) || (offsetValue as number) < 0) {
      throw new Error("GLB accessor references an invalid bufferView or byteOffset.");
    }
    if (bufferView === undefined) {
      if (required) {
        throw new Error("GLB accessor references an invalid bufferView or byteOffset.");
      }
      return;
    }
    if (!Number.isSafeInteger(bufferView) || (bufferView as number) < 0) {
      throw new Error("GLB accessor references an invalid bufferView or byteOffset.");
    }
    const view = views[bufferView as number];
    if (!view || (offsetValue as number) >= view.byteLength) {
      throw new Error("GLB accessor references an invalid bufferView or byteOffset.");
    }
  };

  for (const accessor of document.accessors ?? []) {
    if (typeof accessor !== "object" || accessor === null || Array.isArray(accessor)) {
      throw new Error("GLB accessor references an invalid bufferView or byteOffset.");
    }
    assertBufferViewRef(accessor.bufferView, accessor.byteOffset, false);
    if (accessor.sparse !== undefined) {
      if (
        typeof accessor.sparse !== "object" ||
        accessor.sparse === null ||
        Array.isArray(accessor.sparse)
      ) {
        throw new Error("GLB sparse accessor is invalid.");
      }
      const indices = accessor.sparse.indices;
      const values = accessor.sparse.values;
      if (
        typeof indices !== "object" ||
        indices === null ||
        typeof values !== "object" ||
        values === null
      ) {
        throw new Error("GLB sparse accessor requires valid indices and values.");
      }
      assertBufferViewRef(indices.bufferView, indices.byteOffset, true);
      assertBufferViewRef(values.bufferView, values.byteOffset, true);
    }
  }

  const expectedGlbImageFormat = new Map<string, "png" | "jpeg" | "webp">([
    ["image/png", "png"],
    ["image/jpeg", "jpeg"],
    ["image/webp", "webp"],
  ]);

  for (const image of document.images ?? []) {
    const expectedFormat =
      typeof image?.mimeType === "string" ? expectedGlbImageFormat.get(image.mimeType) : undefined;
    if (
      typeof image !== "object" ||
      image === null ||
      image.bufferView === undefined ||
      !Number.isSafeInteger(image.bufferView) ||
      !views[image.bufferView] ||
      !expectedFormat
    ) {
      throw new Error("GLB images must use an embedded PNG/JPEG/WebP buffer view.");
    }
    const view = views[image.bufferView]!;
    const start = view.byteOffset ?? 0;
    const magic = inspectImageMagic(binary.subarray(start, start + view.byteLength));
    if (magic.format !== expectedFormat) {
      throw new Error("GLB embedded image magic bytes do not match declared MIME type.");
    }
  }
  return { kind: "glb", byteSize: buffer.length };
}

function openZip(buffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, autoClose: false, decodeStrings: true, validateEntrySizes: true },
      (error, zip) => {
        if (error || !zip) reject(error ?? new Error("Invalid USDZ archive."));
        else resolve(zip);
      },
    );
  });
}

function nextEntry(zip: yauzl.ZipFile): Promise<yauzl.Entry | null> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      zip.removeListener("entry", onEntry);
      zip.removeListener("error", onError);
      zip.removeListener("end", onEnd);
    };
    const onEntry = (entry: yauzl.Entry) => {
      cleanup();
      resolve(entry);
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onEnd = () => {
      cleanup();
      resolve(null);
    };
    zip.once("entry", onEntry);
    zip.once("error", onError);
    zip.once("end", onEnd);
    zip.readEntry();
  });
}

function entryStream(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) reject(error ?? new Error("Unable to read USDZ entry."));
      else resolve(stream);
    });
  });
}

function parseSafeUsdzPath(name: string): { isDirectory: boolean; extension: string | null } {
  if (
    !name ||
    name.startsWith("/") ||
    name.includes("\\") ||
    name.includes(":") ||
    /[\u0000-\u001f\u007f]/.test(name)
  ) {
    throw new Error("USDZ contains unsafe paths.");
  }
  const isDirectory = name.endsWith("/");
  const trimmed = isDirectory ? name.slice(0, -1) : name;
  const parts = trimmed.split("/");
  if (
    !trimmed ||
    parts.some((part) => !part || part === "." || part === ".." || part.startsWith("."))
  ) {
    throw new Error("USDZ contains traversal, empty, or hidden path segments.");
  }
  if (isDirectory) return { isDirectory: true, extension: null };
  const baseName = parts.at(-1)!;
  const dotIndex = baseName.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === baseName.length - 1) {
    throw new Error("USDZ payload files require an explicit extension.");
  }
  return { isDirectory: false, extension: baseName.slice(dotIndex + 1).toLowerCase() };
}

const allowedTextureExtensions = new Map<string, "png" | "jpeg" | "webp" | "avif">([
  ["png", "png"],
  ["jpg", "jpeg"],
  ["jpeg", "jpeg"],
  ["webp", "webp"],
  ["avif", "avif"],
]);
const maxUsdzTextureBytes = 20 * 1024 * 1024;

function assertUsdStageMagic(extension: "usdc" | "usda", sample: Buffer): void {
  if (extension === "usdc") {
    if (sample.length < 8 || sample.subarray(0, 8).toString("ascii") !== "PXR-USDC") {
      throw new Error("USDZ .usdc stage does not start with a valid PXR-USDC header.");
    }
    return;
  }
  const text = sample.toString("utf8").replace(/^\uFEFF/, "");
  if (!text.startsWith("#usda")) {
    throw new Error("USDZ .usda stage does not start with a valid #usda header.");
  }
}

export async function validateUsdz(input: Uint8Array): Promise<ModelSafetyResult> {
  const buffer = Buffer.from(input);
  if (
    buffer.length < 22 ||
    buffer.length > 25 * 1024 * 1024 ||
    buffer.readUInt32LE(0) !== 0x04034b50
  ) {
    throw new Error("Invalid USDZ ZIP header or size.");
  }
  const zip = await openZip(buffer);
  let total = 0;
  let count = 0;
  let fileCount = 0;
  let rootModelCount = 0;
  try {
    while (true) {
      const entry = await nextEntry(zip);
      if (!entry) break;
      count += 1;
      if (count > 1000) throw new Error("USDZ contains too many entries.");

      const { isDirectory, extension } = parseSafeUsdzPath(entry.fileName);
      const unixModeType = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (unixModeType === 0o120000) {
        throw new Error("Symbolic links inside USDZ archives are forbidden.");
      }
      if (count === 1 && (isDirectory || !["usdc", "usda"].includes(extension ?? ""))) {
        throw new Error("USDZ root stage must be the first archive entry.");
      }
      if (
        (entry.generalPurposeBitFlag & 0x2041) !== 0 ||
        ![0, 8].includes(entry.compressionMethod) ||
        entry.compressedSize < 0 ||
        entry.uncompressedSize < 0 ||
        (entry.compressedSize === 0 && entry.uncompressedSize > 0) ||
        entry.uncompressedSize > 100 * 1024 * 1024
      ) {
        throw new Error("Encrypted, unsupported, or oversized USDZ entries are forbidden.");
      }
      if (entry.compressedSize > 0 && entry.uncompressedSize / entry.compressedSize > 200) {
        throw new Error("USDZ compression ratio exceeds the safe limit.");
      }

      if (!isDirectory) {
        fileCount += 1;
        const isUsdModel = extension === "usdc" || extension === "usda";
        const expectedTextureFormat = extension
          ? allowedTextureExtensions.get(extension)
          : undefined;
        if (fileCount === 1 && (!isUsdModel || entry.fileName.includes("/"))) {
          throw new Error("USDZ root entry must be a top-level .usdc or .usda stage.");
        }
        if (isUsdModel) {
          if (!entry.fileName.includes("/")) {
            rootModelCount += 1;
            if (rootModelCount > 1) {
              throw new Error("USDZ allows only one top-level root USD stage.");
            }
          }
          if (entry.uncompressedSize < 5) {
            throw new Error("USDZ model payload is empty or truncated.");
          }
        } else if (!expectedTextureFormat) {
          throw new Error("USDZ allows only USD and PNG/JPEG/WebP/AVIF payload files.");
        } else if (entry.uncompressedSize > maxUsdzTextureBytes) {
          throw new Error("USDZ embedded texture exceeds the 20 MiB limit.");
        }

        total += entry.uncompressedSize;
        if (total > 100 * 1024 * 1024) throw new Error("USDZ uncompressed byte budget exceeded.");

        const maxHeaderSampleBytes =
          expectedTextureFormat === "avif" ? maxUsdzTextureBytes : 65_536;
        let actual = 0;
        const headerSample: Buffer[] = [];
        let sampledBytes = 0;
        const stream = await entryStream(zip, entry);
        await pipeline(
          stream,
          new Writable({
            write(chunk: Buffer, _encoding, callback) {
              actual += chunk.length;
              if (sampledBytes < maxHeaderSampleBytes) {
                const slice = chunk.subarray(0, maxHeaderSampleBytes - sampledBytes);
                headerSample.push(Buffer.from(slice));
                sampledBytes += slice.length;
              }
              if (
                actual > entry.uncompressedSize ||
                (expectedTextureFormat && actual > maxUsdzTextureBytes) ||
                total - entry.uncompressedSize + actual > 100 * 1024 * 1024
              ) {
                callback(new Error("USDZ entry exceeded its declared size."));
              } else {
                callback();
              }
            },
          }),
        );
        if (actual !== entry.uncompressedSize) throw new Error("USDZ entry size mismatch.");

        const sampleBuffer = Buffer.concat(headerSample);
        if (isUsdModel) {
          assertUsdStageMagic(extension, sampleBuffer);
        } else if (expectedTextureFormat) {
          const magic = inspectImageMagic(sampleBuffer);
          if (magic.format !== expectedTextureFormat) {
            throw new Error("USDZ embedded texture magic bytes do not match file extension.");
          }
        }
      }
    }
  } finally {
    zip.close();
  }
  if (rootModelCount !== 1) throw new Error("USDZ requires exactly one root USD model payload.");
  return { kind: "usdz", byteSize: buffer.length, entryCount: count, uncompressedBytes: total };
}
