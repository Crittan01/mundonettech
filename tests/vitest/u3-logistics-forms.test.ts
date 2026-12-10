import { randomUUID } from "node:crypto";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { DaneOption } from "../../apps/web/components/forms/index";

vi.mock("@/components/auth/form-message", () => ({ FormMessage: () => null }));
vi.mock("@/components/forms", async () => import("../../apps/web/components/forms/index"));
vi.mock(
  "@/components/forms/field-shell",
  async () => import("../../apps/web/components/forms/field-shell"),
);
vi.mock(
  "@/components/forms/input-guards",
  async () => import("../../apps/web/components/forms/input-guards"),
);
vi.mock(
  "@/components/forms/numeric-utils",
  async () => import("../../apps/web/components/forms/numeric-utils"),
);
vi.mock(
  "@/components/forms/use-native-validity",
  async () => import("../../apps/web/components/forms/use-native-validity"),
);
vi.mock("@/lib/action-state", async () => import("../../apps/web/lib/action-state"));
vi.mock("@/lib/admin-mfa-reauth-event", () => ({ requestAdminMfaReauth: vi.fn() }));
vi.mock("@/lib/use-hydrated", () => ({ useHydrated: () => true }));
vi.mock("@/lib/actions/admin-logistics", () => ({
  archiveDeliveryZoneAction: vi.fn(),
  assignShipmentSerialsAction: vi.fn(),
  deliverShipmentAction: vi.fn(),
  dispatchShipmentAction: vi.fn(),
  packShipmentAction: vi.fn(),
  processLabelAction: vi.fn(),
  reconcileLabelAction: vi.fn(),
  saveDeliveryZoneAction: vi.fn(),
  startPickingAction: vi.fn(),
  syncOriginFromAveonlineAction: vi.fn(),
  updateOriginLocationAction: vi.fn(),
}));

import {
  DeliveryZoneForm,
  deliveryZoneCodeError,
  deliveryZoneNameError,
  deliveryZonePolygonError,
  formatDeliveryCoordinate,
  type DeliveryZoneView,
} from "../../apps/web/components/admin/logistics-delivery-zone-form";
import {
  DispatchShipmentForm,
  PackShipmentForm,
  SyncOriginFromAveonlineForm,
} from "../../apps/web/components/admin/logistics-operations-forms";

const daneOptions: readonly DaneOption[] = [
  { code: "11001", name: "Bogotá, D.C.", departmentCode: "11", departmentName: "Bogotá, D.C." },
  { code: "25754", name: "Soacha", departmentCode: "25", departmentName: "Cundinamarca" },
  { code: "63001", name: "Armenia", departmentCode: "63", departmentName: "Quindío" },
];

const validPolygon =
  "4.600000,-74.200000;4.600000,-74.000000;4.800000,-74.000000;4.800000,-74.200000";

function zone(overrides: Partial<DeliveryZoneView> = {}): DeliveryZoneView {
  const id = randomUUID();
  return {
    id,
    code: "BOG-NORTE",
    name: "Bogotá norte",
    active: true,
    municipalityCodes: ["11001", "25754"],
    polygon: [
      { latitudeE6: 4_600_000, longitudeE6: -74_200_000 },
      { latitudeE6: 4_600_000, longitudeE6: -74_000_000 },
      { latitudeE6: 4_800_000, longitudeE6: -74_000_000 },
      { latitudeE6: 4_800_000, longitudeE6: -74_200_000 },
    ],
    baseFeeCents: "1234567",
    freeShippingThresholdCents: "20000000",
    cutoffMinutes: 875,
    deliveryPromiseMinutes: 180,
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function renderZone(value?: DeliveryZoneView): string {
  return renderToStaticMarkup(
    createElement(DeliveryZoneForm, { ...(value ? { zone: value } : {}), daneOptions }),
  );
}

describe("U3 — formulario inteligente de zonas de entrega propia", () => {
  it("renderiza valores humanos y conserva la serialización exacta de edición", () => {
    const value = zone();
    const html = renderZone(value);

    expect(html).toContain(`name="zoneId" value="${value.id}"`);
    expect(html).toContain(`name="expectedUpdatedAt" value="${value.updatedAt}"`);
    expect(html).toMatch(/id="zone-fee-[^"]+"[^>]*value="12\.345,67"/);
    expect(html).toContain('name="baseFeeCents" value="1234567"');
    expect(html).toMatch(/id="zone-free-[^"]+"[^>]*value="200\.000"/);
    expect(html).toContain('name="freeShippingThresholdCents" value="20000000"');
    expect(html).toMatch(/id="zone-cutoff-[^"]+"[^>]*value="14:35"/);
    expect(html).toContain('name="cutoffMinutes" value="875"');
    expect(html).toMatch(/id="zone-promise-[^"]+"[^>]*value="3"/);
    expect(html).toContain('name="deliveryPromiseMinutes" value="180"');
    expect(html).toContain('name="municipalityCodes" value="11001,25754"');
    expect(html).toContain("Municipios seleccionados");
    expect(html).toContain("Quitar Bogotá, D.C.");
    expect(html).toContain("Quitar Soacha, Cundinamarca");
    expect(html).toContain('name="active"');
    expect(html).toContain("Equivale a 3 horas.");
  });

  it("usa valores iniciales seguros sin errores anticipados ni unidades internas visibles", () => {
    const html = renderZone();

    expect(html).toContain('name="baseFeeCents" value="0"');
    expect(html).toContain('name="freeShippingThresholdCents" value=""');
    expect(html).toContain('name="cutoffMinutes" value="720"');
    expect(html).toContain('name="deliveryPromiseMinutes" value="120"');
    expect(html).toContain('name="municipalityCodes" value=""');
    expect(html).toContain('placeholder="HH:MM"');
    expect(html).toContain("Tarifa base (COP)");
    expect(html).toContain("Envío gratis desde (COP)");
    expect(html).toContain("Municipios con entrega propia");
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toMatch(/centavos|minutos desde medianoche|DANE separados por coma/i);
  });

  it("expone errores inline accesibles y bloquea serializaciones inválidas", () => {
    const value = zone({
      code: "-!",
      name: "A",
      municipalityCodes: ["99999"],
      polygon: [
        { latitudeE6: 0, longitudeE6: 0 },
        { latitudeE6: 1_000_000, longitudeE6: 1_000_000 },
        { latitudeE6: 2_000_000, longitudeE6: 2_000_000 },
      ],
      baseFeeCents: "-1",
      cutoffMinutes: 1500,
      deliveryPromiseMinutes: 4,
    });
    const html = renderZone(value);

    expect(html).toContain(`id="zone-code-${value.id}-error" role="alert"`);
    expect(html).toContain(
      `aria-describedby="zone-code-${value.id}-hint zone-code-${value.id}-error"`,
    );
    expect(html).toContain("Usa letras, números, guiones o guiones bajos");
    expect(html).toContain("El nombre debe tener entre 2 y 120 caracteres.");
    expect(html).toContain("No encontramos en el catálogo DANE: 99999");
    expect(html).toContain("El valor inicial no es válido");
    expect(html).toContain("La hora inicial debe estar entre 00:00 y 23:59.");
    expect(html).toContain("Ingresa una duración entre 5 minutos y 7 días.");
    expect(html).toContain("El polígono debe tener área");
    expect(html).toContain('name="baseFeeCents" value=""');
    expect(html).toContain('name="cutoffMinutes" value=""');
    expect(html).toContain('name="deliveryPromiseMinutes" value=""');
    expect(html).toContain('name="municipalityCodes" value=""');
    expect(html).toContain('aria-invalid="true"');
  });

  it("emite exclusivamente nombres de campo únicos compatibles con saveDeliveryZoneAction", () => {
    const allowedFields = new Set([
      "zoneId",
      "expectedUpdatedAt",
      "code",
      "name",
      "active",
      "municipalityCodes",
      "polygon",
      "baseFeeCents",
      "freeShippingThresholdCents",
      "cutoffMinutes",
      "deliveryPromiseMinutes",
    ]);
    const html = renderZone(zone());
    const names = Array.from(html.matchAll(/\bname="([^"]+)"/g), (match) => match[1]!);

    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(allowedFields.has(name), `Campo inesperado en DeliveryZoneForm: ${name}`).toBe(true);
    }
  });

  it("usa StrictIntegerInput en PackShipmentForm sin filtrar campos extra y muestra el cuadre", () => {
    const shipmentId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(PackShipmentForm, {
        shipmentId,
        items: [{ id: randomUUID(), title: "Audífonos Pro", quantity: 2 }],
      }),
    );
    const names = Array.from(html.matchAll(/\bname="([^"]+)"/g), (match) => match[1]!);

    expect(names).toEqual(["shipmentId", "packages"]);
    expect(html).toContain("Peso (g)");
    expect(html).toContain("Cuadre de contenido por artículo");
    expect(html).toContain("2 / 2 unidades");
    expect(html).not.toContain('type="number"');
  });

  it("usa ColombianPhoneInput y validación de duplicados en DispatchShipmentForm", () => {
    const shipmentId = randomUUID();
    const variantId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(DispatchShipmentForm, {
        shipmentId,
        flex: true,
        items: [{ variantId, title: "Router Wi-Fi", quantity: 1, trackSerial: true }],
        serialUnits: [
          { id: randomUUID(), serial: "SN-01", imei: null, variantId, shipmentId },
          { id: randomUUID(), serial: "SN-01", imei: null, variantId, shipmentId },
        ],
      }),
    );

    expect(html).toContain("Teléfono del conductor");
    expect(html).toContain("+57");
    expect(html).not.toContain("Teléfono E.164");
    expect(html).toContain("Este serial está duplicado en la selección del envío.");
    expect(html).toContain("Seleccionadas 2 de 1 unidad.");
  });
});

describe("U3 — validadores de cobertura", () => {
  it.each(["BOG-NORTE", "bogota_01", "A1", "Z".repeat(40)])(
    "acepta códigos compatibles con el dominio: %s",
    (value) => {
      expect(deliveryZoneCodeError(value)).toBeUndefined();
    },
  );

  it.each(["", "A", "-NORTE", "BOG NORTE", " BOG", "BOG\n", "Z".repeat(41)])(
    "rechaza códigos ambiguos o incompatibles: %j",
    (value) => {
      expect(deliveryZoneCodeError(value)).toBeTruthy();
    },
  );

  it("valida nombres recortados y sus límites sin sustituir la validación del servidor", () => {
    expect(deliveryZoneNameError("Bogotá norte")).toBeUndefined();
    expect(deliveryZoneNameError("A".repeat(120))).toBeUndefined();
    expect(deliveryZoneNameError("")).toBeTruthy();
    expect(deliveryZoneNameError("A")).toBeTruthy();
    expect(deliveryZoneNameError(" Bogotá")).toBeTruthy();
    expect(deliveryZoneNameError("Bogotá\u0000")).toBeTruthy();
    expect(deliveryZoneNameError("A".repeat(121))).toBeTruthy();
  });

  it("acepta un polígono real y normaliza coordenadas E6 sin errores de punto flotante", () => {
    expect(deliveryZonePolygonError(validPolygon)).toBeUndefined();
    expect(formatDeliveryCoordinate(4_600_000)).toBe("4.6");
    expect(formatDeliveryCoordinate(-74_072_100)).toBe("-74.0721");
    expect(formatDeliveryCoordinate(-500_000)).toBe("-0.5");
    expect(formatDeliveryCoordinate(1)).toBe("0.000001");
    expect(formatDeliveryCoordinate(0)).toBe("0");
    expect(formatDeliveryCoordinate(90_000_000)).toBe("90");
    expect(formatDeliveryCoordinate(-180_000_000)).toBe("-180");
    expect(() => formatDeliveryCoordinate(1.5)).toThrow(RangeError);
  });

  it.each([
    ["menos de tres vértices", "4.6,-74.2;4.7,-74.1"],
    ["coordenada incompleta", "4.6,-74.2;4.6;4.8,-74.2"],
    ["demasiados decimales", "4.6000000,-74.2;4.6,-74.0;4.8,-74.2"],
    ["latitud fuera de rango", "91,-74.2;4.6,-74.0;4.8,-74.2"],
    ["área cero", "0,0;1,1;2,2"],
    ["vértices consecutivos repetidos", "0,0;1,0;1,0;1,1"],
    ["bordes cruzados", "0,0;2,2;0,2;2,0"],
    ["más de quinientos vértices", Array.from({ length: 501 }, () => "0,0").join(";")],
  ])("rechaza polígonos inválidos: %s", (_label, value) => {
    expect(deliveryZonePolygonError(value)).toBeTruthy();
  });

  it("renderiza SyncOriginFromAveonlineForm con método POST, campo cerrado y texto accesible", () => {
    const locationId = randomUUID();
    const html = renderToStaticMarkup(
      createElement(SyncOriginFromAveonlineForm, {
        locationId,
        locationCode: "MAIN",
        ready: false,
      }),
    );

    expect(html).toContain('method="post"');
    expect(html).toContain(`name="locationId" value="${locationId}"`);
    expect(html).toContain("Sincronizar desde Aveonline");
    expect(html).toContain("para MAIN");
    expect(html).not.toContain('type="number"');
  });
});
