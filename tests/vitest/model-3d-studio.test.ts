import { describe, expect, it } from "vitest";

import {
  buildArShareUrl,
  evaluateModelScaleMeters,
  formatModelDimensionsCm,
  inspectGlbClientBuffer,
} from "../../apps/web/lib/model-3d-studio";

function buildTestGlb(jsonObject: Record<string, unknown>, binLength = 4): Uint8Array {
  const rawJson = Buffer.from(JSON.stringify(jsonObject), "utf8");
  const jsonPad = (4 - (rawJson.length % 4)) % 4;
  const jsonChunk = Buffer.concat([rawJson, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (binLength % 4)) % 4;
  const binChunk = Buffer.alloc(binLength + binPad, 0);
  const totalLength = 12 + 8 + jsonChunk.length + (binChunk.length > 0 ? 8 + binChunk.length : 0);

  const out = Buffer.alloc(totalLength);
  out.write("glTF", 0, "ascii");
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLength, 8);
  out.writeUInt32LE(jsonChunk.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonChunk.copy(out, 20);
  if (binChunk.length > 0) {
    const binOffset = 20 + jsonChunk.length;
    out.writeUInt32LE(binChunk.length, binOffset);
    out.writeUInt32LE(0x004e4942, binOffset + 4);
    binChunk.copy(out, binOffset + 8);
  }
  return new Uint8Array(out);
}

describe("Client 3D GLB pre-flight inspector", () => {
  it("accepts a valid self-contained GLB 2.0 and reports geometry metadata", () => {
    const glb = buildTestGlb({
      asset: { version: "2.0" },
      meshes: [{ name: "Headband" }, { name: "EarCup" }],
      images: [{ bufferView: 0, mimeType: "image/png" }],
      buffers: [{ byteLength: 4 }],
      bufferViews: [{ buffer: 0, byteLength: 4 }],
    });
    const result = inspectGlbClientBuffer(glb);
    expect(result).toEqual({
      ok: true,
      byteSize: glb.byteLength,
      gltfVersion: "2.0",
      meshCount: 2,
      textureCount: 1,
      animationCount: 0,
    });
  });

  it("rejects corrupt headers, Draco/Meshopt compression, and external URIs with clear Spanish guidance", () => {
    expect(inspectGlbClientBuffer(new Uint8Array([1, 2, 3])).ok).toBe(false);
    expect(inspectGlbClientBuffer(Buffer.from("NOT-A-GLB-FILE-AT-ALL")).ok).toBe(false);

    const dracoGlb = buildTestGlb({
      asset: { version: "2.0" },
      extensionsRequired: ["KHR_draco_mesh_compression"],
    });
    const dracoResult = inspectGlbClientBuffer(dracoGlb);
    expect(dracoResult.ok).toBe(false);
    if (!dracoResult.ok) expect(dracoResult.message).toContain("KHR_draco_mesh_compression");

    const meshoptGlb = buildTestGlb({
      asset: { version: "2.0" },
      bufferViews: [{ buffer: 0, byteLength: 4, extensions: { EXT_meshopt_compression: {} } }],
    });
    const meshoptResult = inspectGlbClientBuffer(meshoptGlb);
    expect(meshoptResult.ok).toBe(false);
    if (!meshoptResult.ok) expect(meshoptResult.message).toContain("EXT_meshopt_compression");

    const externalUriGlb = buildTestGlb({
      asset: { version: "2.0" },
      images: [{ uri: "https://evil.example/tex.png" }],
    });
    const uriResult = inspectGlbClientBuffer(externalUriGlb);
    expect(uriResult.ok).toBe(false);
    if (!uriResult.ok) expect(uriResult.message).toContain("archivos externos");
  });
});

describe("Physical AR scale assessment and share URL builder", () => {
  it("classifies normal, too-small, too-large, and empty dimensions in centimeters", () => {
    const headphones = evaluateModelScaleMeters({ x: 0.185, y: 0.21, z: 0.085 });
    expect(headphones.status).toBe("ok");
    expect(headphones.widthCm).toBe(18.5);
    expect(formatModelDimensionsCm(headphones)).toContain("18,5");
    expect(formatModelDimensionsCm(headphones)).toContain("cm");

    const tiny = evaluateModelScaleMeters({ x: 0.002, y: 0.004, z: 0.002 });
    expect(tiny.status).toBe("too_small");

    const giantMillimetersExport = evaluateModelScaleMeters({ x: 18.5, y: 21.0, z: 8.5 });
    expect(giantMillimetersExport.status).toBe("too_large");

    const empty = evaluateModelScaleMeters({ x: 0, y: Number.NaN, z: -1 });
    expect(empty.status).toBe("empty");
  });

  it("builds a clean ?vista=3d AR share URL and blocks unsafe protocols", () => {
    expect(
      buildArShareUrl("https://mundonettech.co/producto/sony-wh-1000xm5?color=negro#specs"),
    ).toBe("https://mundonettech.co/producto/sony-wh-1000xm5?color=negro&vista=3d");
    expect(buildArShareUrl("javascript:alert(1)")).toBeNull();
    expect(buildArShareUrl("not-a-url")).toBeNull();
  });
});
