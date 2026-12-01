import { describe, expect, it } from "vitest";

import {
  normalizeRedirectInput,
  redirectPreviewLabel,
  validateRedirectDraft,
  type RedirectContextEdge,
} from "../../apps/web/components/admin/redirect-validation";

const chainEdges: readonly RedirectContextEdge[] = [
  { id: "middle", fromPath: "/intermedia", toPath: "/destino-final", active: true },
];

describe("U4 — validación inline de rutas de redirección", () => {
  it("acepta rutas locales seguras y calcula la cadena hasta el destino final", () => {
    const result = validateRedirectDraft(
      { fromPath: "/antigua", toPath: "/intermedia", active: true },
      chainEdges,
    );
    expect(result).toMatchObject({
      valid: true,
      normalizedFrom: "/antigua",
      normalizedTo: "/intermedia",
      chain: ["/antigua", "/intermedia", "/destino-final"],
    });
    expect(redirectPreviewLabel(result)).toBe("2 saltos hasta /destino-final");
  });

  it("normaliza una barra final sin cambiar rutas inválidas en silencio", () => {
    expect(normalizeRedirectInput(" /antigua/ ")).toBe("/antigua");
    expect(normalizeRedirectInput(" /antigua/../admin ")).toBe("/antigua/../admin");
    expect(
      validateRedirectDraft({ fromPath: "/antigua/", toPath: "/destino-final", active: true }, []),
    ).toMatchObject({ valid: true, normalizedFrom: "/antigua" });
  });

  it.each([
    "https://example.test/ruta",
    "//example.test/ruta",
    "ruta-sin-barra",
    "/ruta?origen=ads",
    "/ruta#seccion",
    "/ruta\\admin",
    "/ruta//duplicada",
    "/ruta/../admin",
    "/ruta/%2e%2e/admin",
    "/ruta/%",
    "/ruta%2fadmin",
  ])("rechaza rutas externas, ambiguas o con traversal: %s", (value) => {
    const result = validateRedirectDraft(
      { fromPath: value, toPath: "/destino-final", active: true },
      [],
    );
    expect(result.valid).toBe(false);
    expect(result.fromError).toBeTruthy();
  });

  it.each(["/", "/legal", "/LEGAL/privacidad", "/checkout", "/productos", "/admin"])(
    "rechaza orígenes reservados: %s",
    (value) => {
      const result = validateRedirectDraft(
        { fromPath: value, toPath: "/destino-final", active: true },
        [],
      );
      expect(result.fromError).toContain("reservada");
    },
  );

  it.each(["/admin", "/api/eventos", "/email/baja/token", "/referido/codigo"])(
    "rechaza destinos reservados: %s",
    (value) => {
      const result = validateRedirectDraft(
        { fromPath: "/antigua", toPath: value, active: true },
        [],
      );
      expect(result.toError).toContain("no puede apuntar");
    },
  );

  it("detecta un bucle directo incluso si el borrador está inactivo", () => {
    const result = validateRedirectDraft(
      { fromPath: "/misma", toPath: "/misma", active: false },
      [],
    );
    expect(result.valid).toBe(false);
    expect(result.toError).toContain("bucle directo");
  });

  it("detecta un ciclo de tres aristas con el contexto activo", () => {
    const edges: readonly RedirectContextEdge[] = [
      ...chainEdges,
      { id: "old", fromPath: "/antigua", toPath: "/intermedia", active: true },
    ];
    const result = validateRedirectDraft(
      { fromPath: "/destino-final", toPath: "/antigua", active: true },
      edges,
    );
    expect(result.valid).toBe(false);
    expect(result.toError).toContain("cierra un bucle");
  });

  it("omite aristas inactivas y el registro editado al construir la preview", () => {
    const edges: readonly RedirectContextEdge[] = [
      ...chainEdges,
      { id: "old", fromPath: "/antigua", toPath: "/otra", active: true },
      { id: "inactive", fromPath: "/destino-final", toPath: "/antigua", active: false },
    ];
    const result = validateRedirectDraft(
      { fromPath: "/antigua", toPath: "/intermedia", active: true, currentId: "old" },
      edges,
    );
    expect(result).toMatchObject({
      valid: true,
      chain: ["/antigua", "/intermedia", "/destino-final"],
    });
    expect(redirectPreviewLabel(result)).toBe("2 saltos hasta /destino-final");
  });

  it("muestra solo el salto editorial de una redirección inactiva válida", () => {
    const result = validateRedirectDraft(
      { fromPath: "/antigua", toPath: "/intermedia", active: false },
      chainEdges,
    );
    expect(result.valid).toBe(true);
    expect(result.chain).toEqual(["/antigua", "/intermedia"]);
    expect(redirectPreviewLabel(result)).toBe("1 salto hasta /intermedia");
  });

  it("detecta inline una redirección activa duplicada con el mismo fromPath al crear o editar otro registro", () => {
    const onCreate = validateRedirectDraft(
      { fromPath: "/intermedia/", toPath: "/otro-destino", active: true },
      chainEdges,
    );
    expect(onCreate.valid).toBe(false);
    expect(onCreate.fromError).toContain("Ya existe otra redirección activa");

    const onEditOther = validateRedirectDraft(
      { fromPath: "/intermedia", toPath: "/otro-destino", active: true, currentId: "other-id" },
      chainEdges,
    );
    expect(onEditOther.valid).toBe(false);
    expect(onEditOther.fromError).toContain("Ya existe otra redirección activa");

    const onEditSame = validateRedirectDraft(
      { fromPath: "/intermedia", toPath: "/otro-destino", active: true, currentId: "middle" },
      chainEdges,
    );
    expect(onEditSame.valid).toBe(true);
    expect(onEditSame.fromError).toBeUndefined();

    const withInactiveOnly = validateRedirectDraft(
      { fromPath: "/inactiva", toPath: "/otro-destino", active: true },
      [{ id: "inactive", fromPath: "/inactiva", toPath: "/previo", active: false }],
    );
    expect(withInactiveOnly.valid).toBe(true);
    expect(withInactiveOnly.fromError).toBeUndefined();
  });

  it("no ofrece una cadena engañosa cuando faltan rutas o existen errores", () => {
    const empty = validateRedirectDraft({ fromPath: "", toPath: "", active: true }, []);
    expect(empty.valid).toBe(false);
    expect(empty.chain).toEqual([]);
    expect(redirectPreviewLabel(empty)).toContain("Completa dos rutas válidas");
  });
});
