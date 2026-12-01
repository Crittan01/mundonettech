"use client";

import { assertDeliveryPolygon, parseCoordinateE6 } from "@mundonettech/core";
import { startTransition, useActionState, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import {
  CopCurrencyInput,
  DaneCombobox,
  DurationInput,
  FieldHelpHint,
  TimeOfDayMinutesInput,
  type DaneOption,
} from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveDeliveryZoneAction } from "@/lib/actions/admin-logistics";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

export interface DeliveryZoneView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly municipalityCodes: readonly string[];
  readonly polygon: readonly { latitudeE6: number; longitudeE6: number }[];
  readonly baseFeeCents: string;
  readonly freeShippingThresholdCents: string | null;
  readonly cutoffMinutes: number;
  readonly deliveryPromiseMinutes: number;
  readonly updatedAt: string;
}

export function formatDeliveryCoordinate(coordinateE6: number): string {
  if (!Number.isSafeInteger(coordinateE6)) {
    throw new RangeError("La coordenada debe ser un entero seguro.");
  }
  const negative = coordinateE6 < 0;
  const absolute = Math.abs(coordinateE6);
  const whole = Math.floor(absolute / 1_000_000);
  const fraction = String(absolute % 1_000_000)
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

export function deliveryZoneCodeError(value: string): string | undefined {
  if (!value) return "Ingresa un código para identificar la zona.";
  if (value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)) {
    return "El código no debe tener espacios al inicio o al final ni caracteres de control.";
  }
  if (value.length < 2 || value.length > 40) {
    return "El código debe tener entre 2 y 40 caracteres.";
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(value)) {
    return "Usa letras, números, guiones o guiones bajos; comienza con una letra o un número.";
  }
  return undefined;
}

export function deliveryZoneNameError(value: string): string | undefined {
  if (!value) return "Ingresa un nombre para la zona.";
  if (value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)) {
    return "El nombre no debe tener espacios al inicio o al final ni caracteres de control.";
  }
  if (value.length < 2 || value.length > 120) {
    return "El nombre debe tener entre 2 y 120 caracteres.";
  }
  return undefined;
}

export function deliveryZonePolygonError(value: string): string | undefined {
  const pairs = value
    .split(";")
    .map((pair) => pair.trim())
    .filter(Boolean);
  if (pairs.length < 3) return "Define al menos 3 vértices para delimitar la cobertura.";
  if (pairs.length > 500) return "El polígono admite máximo 500 vértices.";
  const points: { latitudeE6: number; longitudeE6: number }[] = [];
  for (const [index, pair] of pairs.entries()) {
    const coordinates = pair.split(",");
    if (coordinates.length !== 2) {
      return `El vértice ${index + 1} debe tener latitud y longitud separadas por una coma.`;
    }
    try {
      points.push({
        latitudeE6: parseCoordinateE6(coordinates[0] ?? "", "latitudeE6", -90_000_000, 90_000_000),
        longitudeE6: parseCoordinateE6(
          coordinates[1] ?? "",
          "longitudeE6",
          -180_000_000,
          180_000_000,
        ),
      });
    } catch {
      return `Revisa el vértice ${index + 1}: usa coordenadas válidas con máximo 6 decimales.`;
    }
  }
  try {
    assertDeliveryPolygon(points);
  } catch {
    return "El polígono debe tener área, vértices consecutivos distintos y bordes que no se crucen.";
  }
  return undefined;
}

function fieldDescription(id: string, error: string | undefined): string {
  return error ? `${id}-hint ${id}-error` : `${id}-hint`;
}

function InlineFieldError({
  id,
  message,
}: {
  readonly id: string;
  readonly message?: string | undefined;
}) {
  if (!message) return null;
  return (
    <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

export function DeliveryZoneForm({
  zone,
  daneOptions,
}: {
  readonly zone?: DeliveryZoneView;
  readonly daneOptions: readonly DaneOption[];
}) {
  const hydrated = useHydrated();
  const formKey = zone?.id ?? "new";
  const [code, setCode] = useState(zone?.code ?? "");
  const [name, setName] = useState(zone?.name ?? "");
  const [polygon, setPolygon] = useState(
    zone?.polygon
      .map(
        (point) =>
          `${formatDeliveryCoordinate(point.latitudeE6)},${formatDeliveryCoordinate(point.longitudeE6)}`,
      )
      .join(";") ?? "",
  );
  const [active, setActive] = useState(zone?.active ?? true);
  const [touched, setTouched] = useState({ code: false, name: false, polygon: false });
  const [revision, setRevision] = useState(0);
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const result = await saveDeliveryZoneAction(previous, formData);
      if (result.status === "success" && !zone) {
        setCode("");
        setName("");
        setPolygon("");
        setActive(true);
        setTouched({ code: false, name: false, polygon: false });
        setRevision((current) => current + 1);
      }
      return result;
    },
    initialActionState,
  );

  const codeId = `zone-code-${formKey}`;
  const nameId = `zone-name-${formKey}`;
  const polygonId = `zone-polygon-${formKey}`;
  const codeError = deliveryZoneCodeError(code);
  const nameError = deliveryZoneNameError(name);
  const polygonError = deliveryZonePolygonError(polygon);
  const visibleCodeError = touched.code || code ? codeError : undefined;
  const visibleNameError = touched.name || name ? nameError : undefined;
  const visiblePolygonError = touched.polygon || polygon ? polygonError : undefined;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const form = event.currentTarget;
        setTouched({ code: true, name: true, polygon: true });
        const nativeValid = form.checkValidity();
        if (codeError || nameError || polygonError || !nativeValid) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-5"
    >
      <div key={revision} className="min-w-0 space-y-5">
        {zone ? <input type="hidden" name="zoneId" value={zone.id} /> : null}
        {zone ? <input type="hidden" name="expectedUpdatedAt" value={zone.updatedAt} /> : null}
        <div className="grid min-w-0 gap-5 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <Label htmlFor={codeId}>
              Código de la zona{" "}
              <span className="text-destructive" aria-hidden="true">
                *
              </span>
            </Label>
            <Input
              id={codeId}
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              onBlur={() => {
                setCode((current) => current.trim().toUpperCase());
                setTouched((current) => ({ ...current, code: true }));
              }}
              onInvalid={() => setTouched((current) => ({ ...current, code: true }))}
              pattern="[A-Za-z0-9][A-Za-z0-9_\-]{1,39}"
              minLength={2}
              maxLength={40}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              disabled={pending}
              aria-invalid={visibleCodeError ? true : undefined}
              aria-describedby={fieldDescription(codeId, visibleCodeError)}
            />
            <FieldHelpHint
              id={`${codeId}-hint`}
              description="Identificador corto para reconocer la zona en pedidos y despachos. Se normaliza a mayúsculas."
            />
            <InlineFieldError id={codeId} message={visibleCodeError} />
          </div>

          <div className="min-w-0 space-y-2">
            <Label htmlFor={nameId}>
              Nombre visible{" "}
              <span className="text-destructive" aria-hidden="true">
                *
              </span>
            </Label>
            <Input
              id={nameId}
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => {
                setName((current) => current.trim());
                setTouched((current) => ({ ...current, name: true }));
              }}
              onInvalid={() => setTouched((current) => ({ ...current, name: true }))}
              minLength={2}
              maxLength={120}
              required
              disabled={pending}
              aria-invalid={visibleNameError ? true : undefined}
              aria-describedby={fieldDescription(nameId, visibleNameError)}
            />
            <FieldHelpHint
              id={`${nameId}-hint`}
              description="Nombre claro para distinguir esta cobertura durante la operación."
            />
            <InlineFieldError id={nameId} message={visibleNameError} />
          </div>

          <DaneCombobox
            id={`zone-municipalities-${formKey}`}
            name="municipalityCodes"
            label="Municipios con entrega propia"
            options={daneOptions}
            defaultValues={zone?.municipalityCodes}
            description="Busca por municipio, departamento o código DANE. Agrega cada municipio como un chip; no necesitas escribir los códigos manualmente."
            impact="Cobertura disponible al cotizar en Checkout."
            multiple
            required
            disabled={pending}
          />

          <CopCurrencyInput
            id={`zone-fee-${formKey}`}
            name="baseFeeCents"
            label="Tarifa base (COP)"
            defaultValue={zone?.baseFeeCents ?? "0"}
            description="Valor del envío que paga el cliente cuando no alcanza el umbral de envío gratis."
            impact="Cotización y total del Checkout."
            required
            disabled={pending}
          />

          <CopCurrencyInput
            id={`zone-free-${formKey}`}
            name="freeShippingThresholdCents"
            label="Envío gratis desde (COP)"
            defaultValue={zone?.freeShippingThresholdCents}
            description="Opcional. Déjalo vacío si esta zona no ofrece envío gratis por valor de la compra."
            impact="Descuento del envío en Checkout."
            optional
            disabled={pending}
          />

          <TimeOfDayMinutesInput
            id={`zone-cutoff-${formKey}`}
            name="cutoffMinutes"
            label="Hora de corte"
            defaultValue={String(zone?.cutoffMinutes ?? 720)}
            description="Usa el formato HH:MM de 24 horas. Después del corte, la promesa comienza el siguiente día en hora de Colombia."
            impact="Fecha prometida al cotizar la entrega."
            required
            disabled={pending}
          />

          <DurationInput
            id={`zone-promise-${formKey}`}
            name="deliveryPromiseMinutes"
            label="Promesa de entrega"
            defaultValue={String(zone?.deliveryPromiseMinutes ?? 120)}
            description="Elige una cantidad y una unidad legibles. La conversión se guarda con exactitud."
            impact="Fecha prometida en Checkout, pedidos y despachos."
            minMinutes={5}
            maxMinutes={10080}
            required
            disabled={pending}
          />

          <div className="min-w-0 space-y-2 md:col-span-2">
            <Label htmlFor={polygonId}>
              Polígono de cobertura{" "}
              <span className="text-destructive" aria-hidden="true">
                *
              </span>
            </Label>
            <textarea
              id={polygonId}
              name="polygon"
              value={polygon}
              onChange={(event) => setPolygon(event.target.value)}
              onBlur={() => {
                setPolygon((current) => current.trim());
                setTouched((current) => ({ ...current, polygon: true }));
              }}
              onInvalid={() => setTouched((current) => ({ ...current, polygon: true }))}
              rows={4}
              className="flex min-h-28 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base break-all text-foreground outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
              required
              disabled={pending}
              spellCheck={false}
              aria-invalid={visiblePolygonError ? true : undefined}
              aria-describedby={fieldDescription(polygonId, visiblePolygonError)}
            />
            <FieldHelpHint
              id={`${polygonId}-hint`}
              description="Escribe cada vértice como latitud,longitud y separa los vértices con punto y coma. Usa máximo 6 decimales; el último vértice se conecta con el primero."
              impact="Direcciones elegibles para entrega propia en Checkout."
            />
            <InlineFieldError id={polygonId} message={visiblePolygonError} />
          </div>
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="active"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
            disabled={pending}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <span>Zona activa para nuevas cotizaciones</span>
        </label>
        <Button type="submit" disabled={!hydrated || pending} className="w-full sm:w-auto">
          {pending ? "Guardando…" : zone ? "Guardar zona" : "Crear zona"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
