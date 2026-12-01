import {
  buildCanonicalStoreTokens,
  canonicalStoreTokenNames,
} from "../../packages/cms/dist/index.js";
import { describe, expect, it } from "vitest";

import {
  cmsBlockContentError,
  cmsBlockInsertionError,
  cmsPageFieldError,
  cmsQuickBlocks,
  cmsTokenOptions,
  futureBogotaDateTimeError,
  insertTextAtSelection,
  insertTextIntoJsonString,
  mediaAltTextError,
} from "../../apps/web/components/admin/editor-insertion";

const tokens = buildCanonicalStoreTokens({
  storeName: "Tienda U4",
  domain: "tienda-u4.example",
  siteUrl: "https://tienda-u4.example",
  currency: "COP",
  locale: "es-CO",
  timeZone: "America/Bogota",
  supportEmail: "soporte@tienda-u4.example",
  privacyEmail: "privacidad@tienda-u4.example",
  businessHours: "Lunes a viernes de 8:00 a 18:00",
  warrantySummary: "Garantía legal vigente.",
  deliveryPromiseText: "Entrega en dos días.",
  deliveryPromiseDays: 2,
  daneCoverageText: "Cobertura nacional.",
  privacyPolicyVersion: "2.1.0",
});

describe("U4 — inserción en selección y cursor", () => {
  it("inserta en el cursor sin alterar el contenido anterior o posterior", () => {
    expect(insertTextAtSelection("Hola tienda.", "{{storeName}}", 5, 5)).toEqual({
      ok: true,
      value: "Hola {{storeName}}tienda.",
      cursor: 18,
    });
  });

  it("reemplaza únicamente la selección y deja el cursor al final del token", () => {
    const result = insertTextAtSelection("Hola nombre de la tienda", "{{storeName}}", 5, 24);
    expect(result).toEqual({ ok: true, value: "Hola {{storeName}}", cursor: 18 });
  });

  it.each([
    [-1, 0],
    [0, 100],
    [4, 2],
    [1.5, 2],
  ])("rechaza coordenadas inválidas sin lanzar ni recortar contenido: %j", (start, end) => {
    expect(insertTextAtSelection("contenido", "token", start, end)).toMatchObject({ ok: false });
  });

  it("inserta un token dentro de un valor JSON y conserva las demás propiedades", () => {
    const source = JSON.stringify(
      { heading: "Tecnología de ", subheading: "No se debe borrar" },
      null,
      2,
    );
    const cursor = source.indexOf("Tecnología de ") + "Tecnología de ".length;
    const result = insertTextIntoJsonString(source, "{{store.name}}", cursor, cursor);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.value)).toEqual({
      heading: "Tecnología de {{store.name}}",
      subheading: "No se debe borrar",
    });
    expect(result.cursor).toBe(cursor + "{{store.name}}".length);
  });

  it("escapa saltos de línea y comillas al insertar bloques en JSON", () => {
    const source = JSON.stringify({ body: "Antes después" });
    const cursor = source.indexOf("Antes") + 5;
    const result = insertTextIntoJsonString(source, '\n"Dato"', cursor, cursor);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.value)).toEqual({ body: 'Antes\n"Dato" después' });
  });

  it("rechaza inserciones fuera de una cadena, en claves o entre dos valores", () => {
    const source = JSON.stringify({ heading: "Hola", subheading: "Texto" }, null, 2);
    expect(insertTextIntoJsonString(source, "token", 0, 0)).toMatchObject({ ok: false });
    const keyCursor = source.indexOf('"heading"') + 2;
    expect(insertTextIntoJsonString(source, "token", keyCursor, keyCursor)).toMatchObject({
      ok: false,
      error: expect.stringContaining("nombres de campos"),
    });
    const start = source.indexOf("Hola");
    const end = source.indexOf("Texto") + 2;
    expect(insertTextIntoJsonString(source, "token", start, end)).toMatchObject({ ok: false });
  });

  it("rechaza una selección que rompe una secuencia escapada", () => {
    const source = '{"body":"antes\\n despues"}';
    const escapedSlash = source.indexOf("\\n");
    const result = insertTextIntoJsonString(source, "token", escapedSlash, escapedSlash + 1);
    expect(result).toMatchObject({ ok: false });
  });
});

describe("U4 — tokens canónicos y validación CMS", () => {
  it("ofrece el catálogo canónico completo con valores públicos reales para preview", () => {
    const options = cmsTokenOptions(tokens);
    expect(options.map((option) => option.name)).toEqual(canonicalStoreTokenNames);
    expect(options.find((option) => option.name === "store.name")).toMatchObject({
      token: "{{store.name}}",
      previewValue: "Tienda U4",
    });
    expect(cmsQuickBlocks().length).toBeGreaterThan(3);
  });

  it("acepta un bloque con token conocido y lo valida después de interpolar", () => {
    const source = JSON.stringify({ heading: "Soporte", body: "Compra en {{store.name}}." });
    expect(cmsBlockContentError("RICH_TEXT", source, tokens)).toBeUndefined();
  });

  it.each([
    ["JSON incompleto", "{"],
    ["token desconocido", JSON.stringify({ body: "{{desconocido}}" })],
    ["token mal formado", JSON.stringify({ body: "Hola {{store.name}" })],
    ["HTML arbitrario", JSON.stringify({ body: "<script>alert(1)</script>" })],
    ["esquema equivocado", JSON.stringify({ heading: "Sin cuerpo" })],
  ])("rechaza contenido inseguro o inválido: %s", (_label, source) => {
    expect(cmsBlockContentError("RICH_TEXT", source, tokens)).toBeTruthy();
  });

  it("rechaza un token cuando su valor real no es válido para ese campo", () => {
    const source = JSON.stringify({
      title: "Contacto",
      primaryCta: { label: "Escribir", href: "{{correo}}" },
    });
    expect(cmsBlockContentError("CTA", source, tokens)).toBeTruthy();
  });

  it("valida la longitud de metadatos después de resolver el token", () => {
    const longTokens = { ...tokens, "store.name": "X".repeat(200) };
    expect(cmsPageFieldError("title", "Ayuda de {{store.name}}", longTokens)).toContain(
      "valores vigentes",
    );
  });

  it("permite insertar tokens en un borrador incompleto sin bloquear por propiedades hermanas pendientes", () => {
    const incompleteImage = JSON.stringify(
      { mediaId: "", caption: "Detalle de {{store.name}}" },
      null,
      2,
    );
    expect(cmsBlockInsertionError(incompleteImage, tokens)).toBeUndefined();
    expect(cmsBlockContentError("IMAGE", incompleteImage, tokens)).toBeTruthy();

    expect(cmsBlockInsertionError("{", tokens)).toContain("JSON no es válido");
    expect(
      cmsBlockInsertionError(
        JSON.stringify({ mediaId: "", caption: "<script>alert(1)</script>" }),
        tokens,
      ),
    ).toContain("texto plano");
    expect(
      cmsBlockInsertionError(
        JSON.stringify({ mediaId: "", caption: "Dato {{desconocido}}" }),
        tokens,
      ),
    ).toContain("token desconocido");
  });

  it("muestra el nombre humano del tipo de bloque en el error de estructura sin exponer el enum crudo", () => {
    const error = cmsBlockContentError("RICH_TEXT", JSON.stringify({ heading: 123 }), tokens);
    expect(error).toContain("Texto editorial");
    expect(error).not.toContain("RICH_TEXT");
  });

  it("valida metadatos, texto alternativo y programación en hora de Colombia", () => {
    expect(cmsPageFieldError("slug", "soporte-tecnico", tokens)).toBeUndefined();
    expect(cmsPageFieldError("slug", "/Soporte Técnico", tokens)).toBeTruthy();
    expect(cmsPageFieldError("title", "Ayuda de {{store.name}}", tokens)).toBeUndefined();
    expect(cmsPageFieldError("title", "Ayuda de {{desconocido}}", tokens)).toBeTruthy();
    expect(cmsPageFieldError("title", " ", tokens)).toBeTruthy();
    expect(mediaAltTextError("Audífonos abiertos sobre una mesa")).toBeUndefined();
    expect(mediaAltTextError("<img>")).toBeTruthy();
    expect(mediaAltTextError(" ")).toBeTruthy();

    const now = new Date("2026-12-01T15:00:00.000Z");
    expect(futureBogotaDateTimeError("2026-12-01T10:01", now)).toBeUndefined();
    expect(futureBogotaDateTimeError("2026-12-01T10:00", now)).toBeTruthy();
    expect(futureBogotaDateTimeError("2026-02-30T10:00", now)).toBeTruthy();
    expect(futureBogotaDateTimeError("ayer", now)).toBeTruthy();
  });
});
