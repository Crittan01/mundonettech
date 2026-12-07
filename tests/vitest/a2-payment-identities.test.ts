import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { normalizeEmail } from "../../packages/core/dist/index.js";
import { loadWebModule } from "./a2-action-loader";

const pepper = new Uint8Array(32).fill(9);
const { documentIdentityHash, phoneIdentityHash } = loadWebModule<{
  documentIdentityHash(document: string): Uint8Array;
  phoneIdentityHash(phone: string): Uint8Array;
}>("lib/payment-identities.ts", {
  "server-only": {},
  "@mundonettech/core": { normalizeEmail },
  "@/lib/env": { getSecurityEventPepper: () => pepper },
});

function expected(document: string): Uint8Array {
  return createHmac("sha256", pepper).update(`DOCUMENT:${document}`, "utf8").digest();
}

function expectedPhone(phone: string): Uint8Array {
  return createHmac("sha256", pepper).update(`PHONE:${phone}`, "utf8").digest();
}

describe("A2 — documento COD normalizado", () => {
  it("acepta exactamente 3 y 30 caracteres y comparte la normalización del checkout", () => {
    expect(documentIdentityHash(" abc ")).toEqual(expected("ABC"));
    expect(documentIdentityHash("a".repeat(30))).toEqual(expected("A".repeat(30)));
    expect(documentIdentityHash("ß12")).toEqual(expected("SS12"));
    expect(documentIdentityHash("1.012.345.678")).toEqual(expected("1012345678"));
    expect(documentIdentityHash("800197268-4")).toEqual(expected("8001972684"));
  });

  it("rechaza longitudes, Unicode no ASCII y separadores no admitidos", () => {
    for (const value of [
      "ab",
      "---",
      "a".repeat(31),
      "ábc",
      "ａｂｃ",
      "ABC/1",
      "ABC 1",
      "ABC_1",
      "ABC\u00001",
      "🙂ABC",
      "",
      "   ",
    ]) {
      expect(() => documentIdentityHash(value), JSON.stringify(value)).toThrow(TypeError);
    }
  });
});

describe("A5 — teléfono COD normalizado y validado", () => {
  it("canonicaliza formatos locales e internacionales antes del HMAC", () => {
    expect(phoneIdentityHash("300 123 4567")).toEqual(expectedPhone("+573001234567"));
    expect(phoneIdentityHash("+57 (300) 123-4567")).toEqual(expectedPhone("+573001234567"));
    expect(phoneIdentityHash("+1 202 555 0199")).toEqual(expectedPhone("+12025550199"));
  });

  it("rechaza valores que no son E.164 en lugar de bloquear hashes arbitrarios", () => {
    for (const value of ["", "300123", "abc", "+5730012345678901", "300-ABC-4567"]) {
      expect(() => phoneIdentityHash(value), JSON.stringify(value)).toThrow(TypeError);
    }
  });
});
