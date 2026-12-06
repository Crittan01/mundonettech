export interface GlbClientInspection {
  readonly ok: true;
  readonly byteSize: number;
  readonly gltfVersion: string;
  readonly meshCount: number;
  readonly textureCount: number;
  readonly animationCount: number;
}

export interface GlbClientInspectionError {
  readonly ok: false;
  readonly message: string;
}

export type GlbClientInspectionResult = GlbClientInspection | GlbClientInspectionError;

export interface ModelDimensionsMeters {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ModelScaleAssessment {
  readonly status: "ok" | "too_small" | "too_large" | "empty";
  readonly widthCm: number;
  readonly heightCm: number;
  readonly depthCm: number;
  readonly maxDimensionCm: number;
  readonly message: string;
}

const MAX_GLB_BYTES = 50 * 1024 * 1024;
const FORBIDDEN_GLB_EXTENSIONS = new Set(["KHR_draco_mesh_compression", "EXT_meshopt_compression"]);

function hasExternalUri(node: unknown, depth = 0): boolean {
  if (depth > 32 || node === null || typeof node !== "object") return false;
  if (Array.isArray(node)) {
    return node.some((item) => hasExternalUri(item, depth + 1));
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "uri" && value !== undefined) return true;
    if (hasExternalUri(value, depth + 1)) return true;
  }
  return false;
}

function findForbiddenExtension(node: unknown, depth = 0): string | null {
  if (depth > 32 || node === null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findForbiddenExtension(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (
      key === "extensions" &&
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      for (const ext of Object.keys(value as Record<string, unknown>)) {
        if (FORBIDDEN_GLB_EXTENSIONS.has(ext)) return ext;
      }
    }
    const found = findForbiddenExtension(value, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Fast client-side GLB 2.0 pre-flight inspection before uploading to R2.
 * Mirrors the server validator's key constraints so operators get instant
 * Spanish feedback in Admin without waiting for a 50 MiB upload to fail.
 */
export function inspectGlbClientBuffer(bytes: Uint8Array): GlbClientInspectionResult {
  if (bytes.byteLength < 20) {
    return { ok: false, message: "El archivo GLB está vacío o truncado." };
  }
  if (bytes.byteLength > MAX_GLB_BYTES) {
    return { ok: false, message: "El archivo GLB supera el límite de 50 MiB." };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // "glTF" little-endian = 0x46546C67
  if (view.getUint32(0, true) !== 0x46546c67) {
    return {
      ok: false,
      message: "El archivo no tiene una cabecera binaria GLB (glTF 2.0) válida.",
    };
  }
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  if (version !== 2 || declaredLength !== bytes.byteLength) {
    return {
      ok: false,
      message: "Se requiere un archivo GLB versión 2.0 completo y sin corrupción.",
    };
  }

  const firstChunkLen = view.getUint32(12, true);
  const firstChunkType = view.getUint32(16, true);
  if (
    firstChunkType !== 0x4e4f534a ||
    firstChunkLen === 0 ||
    firstChunkLen % 4 !== 0 ||
    20 + firstChunkLen > bytes.byteLength
  ) {
    return { ok: false, message: "El bloque JSON interno del GLB es inválido." };
  }

  let doc: Record<string, unknown>;
  try {
    const jsonBytes = bytes.subarray(20, 20 + firstChunkLen);
    const jsonText = new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes);
    const parsed: unknown = JSON.parse(jsonText);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, message: "El documento glTF del archivo es inválido." };
    }
    doc = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, message: "No pudimos leer el esquema glTF interno del archivo." };
  }

  const asset = doc.asset as { version?: unknown } | undefined;
  const gltfVersion = typeof asset?.version === "string" ? asset.version : "";
  if (!/^2\.[0-9]+$/.test(gltfVersion)) {
    return { ok: false, message: "El modelo debe ser glTF 2.x válido." };
  }

  for (const field of ["extensionsRequired", "extensionsUsed"] as const) {
    const list = doc[field];
    if (Array.isArray(list)) {
      for (const ext of list) {
        if (typeof ext === "string" && FORBIDDEN_GLB_EXTENSIONS.has(ext)) {
          return {
            ok: false,
            message: `Este GLB usa compresión "${ext}". Expórtalo sin Draco ni Meshopt (GLB estándar autocontenido) para garantizar compatibilidad directa.`,
          };
        }
      }
    }
  }

  const nestedForbidden = findForbiddenExtension(doc);
  if (nestedForbidden) {
    return {
      ok: false,
      message: `Este GLB usa "${nestedForbidden}". Expórtalo sin compresión Draco/Meshopt.`,
    };
  }

  if (hasExternalUri(doc)) {
    return {
      ok: false,
      message:
        "El GLB referencia archivos externos (URI). Exporta un GLB autocontenido con todas las texturas embebidas.",
    };
  }

  const meshCount = Array.isArray(doc.meshes) ? doc.meshes.length : 0;
  const textureCount = Array.isArray(doc.images) ? doc.images.length : 0;
  const animationCount = Array.isArray(doc.animations) ? doc.animations.length : 0;

  return {
    ok: true,
    byteSize: bytes.byteLength,
    gltfVersion,
    meshCount,
    textureCount,
    animationCount,
  };
}

/**
 * Evaluates a 3D model's physical bounding box (in meters, per glTF 2.0 spec)
 * for real-world AR placement health.
 */
export function evaluateModelScaleMeters(dims: ModelDimensionsMeters): ModelScaleAssessment {
  const x = Number.isFinite(dims.x) ? Math.max(0, dims.x) : 0;
  const y = Number.isFinite(dims.y) ? Math.max(0, dims.y) : 0;
  const z = Number.isFinite(dims.z) ? Math.max(0, dims.z) : 0;
  const widthCm = Number((x * 100).toFixed(1));
  const heightCm = Number((y * 100).toFixed(1));
  const depthCm = Number((z * 100).toFixed(1));
  const maxDimensionCm = Math.max(widthCm, heightCm, depthCm);

  if (maxDimensionCm <= 0) {
    return {
      status: "empty",
      widthCm: 0,
      heightCm: 0,
      depthCm: 0,
      maxDimensionCm: 0,
      message: "No pudimos detectar el volumen físico del modelo.",
    };
  }
  if (maxDimensionCm < 1) {
    return {
      status: "too_small",
      widthCm,
      heightCm,
      depthCm,
      maxDimensionCm,
      message:
        "Escala muy pequeña (< 1 cm): verifica que el modelo esté exportado en metros para que en AR se vea a tamaño real.",
    };
  }
  if (maxDimensionCm > 300) {
    return {
      status: "too_large",
      widthCm,
      heightCm,
      depthCm,
      maxDimensionCm,
      message:
        "Escala muy grande (> 3 m): es probable que se haya exportado en milímetros o centímetros en vez de metros (en AR se verá gigante).",
    };
  }
  return {
    status: "ok",
    widthCm,
    heightCm,
    depthCm,
    maxDimensionCm,
    message: "Escala física adecuada para colocación en realidad aumentada (AR).",
  };
}

export function formatModelDimensionsCm(assessment: ModelScaleAssessment): string {
  const fmt = (value: number) =>
    value.toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${fmt(assessment.widthCm)} × ${fmt(assessment.heightCm)} × ${fmt(assessment.depthCm)} cm`;
}

export function buildArShareUrl(currentUrl: string): string | null {
  try {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    parsed.searchParams.set("vista", "3d");
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}
