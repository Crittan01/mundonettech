"use client";

import { isValidImei, normalizeSerial } from "@mundonettech/core";
import { RefreshCw } from "lucide-react";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import type { DeliveryZoneView } from "./logistics-delivery-zone-form";

import { FormMessage } from "@/components/auth/form-message";
import {
  ColombianPhoneInput,
  DaneCombobox,
  StrictIntegerInput,
  TitleCaseInput,
  type DaneOption,
} from "@/components/forms";
import { parseStrictInteger } from "@/components/forms/numeric-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  archiveDeliveryZoneAction,
  assignShipmentSerialsAction,
  deliverShipmentAction,
  dispatchShipmentAction,
  packShipmentAction,
  processLabelAction,
  reconcileLabelAction,
  startPickingAction,
  syncOriginFromAveonlineAction,
  updateOriginLocationAction,
} from "@/lib/actions/admin-logistics";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { useHydrated } from "@/lib/use-hydrated";

const MAX_PACKAGE_WEIGHT_GRAMS = 10_000_000;
const MAX_PACKAGE_DIMENSION_MM = 100_000;

function driverNameValidationError(value: string): string | undefined {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return "El nombre no puede contener caracteres de control.";
  }
  const trimmed = value.trim();
  if (!trimmed) return "Ingresa el nombre verificado del conductor.";
  if (trimmed.length < 2 || trimmed.length > 200) {
    return "El nombre del conductor debe tener entre 2 y 200 caracteres.";
  }
  return undefined;
}

function serialUnitValidationError(serial: string, imei: string | null): string | undefined {
  try {
    if (normalizeSerial(serial) !== serial) throw new TypeError("Serial must be trimmed.");
  } catch {
    return "El serial debe tener entre 1 y 120 caracteres imprimibles, sin espacios sobrantes ni caracteres de control.";
  }
  if (imei !== null && !isValidImei(imei)) {
    return "El IMEI debe tener 15 dígitos y un dígito de verificación Luhn válido.";
  }
  return undefined;
}

function parsePackageInteger(value: string, min: number, max: number): number | null {
  const parsed = parseStrictInteger(value, { min, max });
  return parsed.ok && parsed.integer !== null ? parsed.integer : null;
}

export function StartPickingForm({ shipmentId }: { shipmentId: string }) {
  const [state, action, pending] = useActionState(startPickingAction, initialActionState);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Iniciando…" : "Iniciar alistamiento"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

type ShipmentItem = { id: string; title: string; quantity: number };
type PackageDraft = {
  key: number;
  weightGrams: string;
  lengthMillimeters: string;
  widthMillimeters: string;
  heightMillimeters: string;
  quantities: Record<string, string>;
};

function draft(key: number, items: readonly ShipmentItem[], complete: boolean): PackageDraft {
  return {
    key,
    weightGrams: "",
    lengthMillimeters: "",
    widthMillimeters: "",
    heightMillimeters: "",
    quantities: Object.fromEntries(
      items.map((item) => [item.id, complete ? String(item.quantity) : "0"]),
    ),
  };
}

export function PackShipmentForm({
  shipmentId,
  items,
}: {
  shipmentId: string;
  items: readonly ShipmentItem[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(packShipmentAction, initialActionState);
  const [packages, setPackages] = useState<PackageDraft[]>([draft(1, items, true)]);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  const packageSummaries = packages.map((record) => {
    const weight = parsePackageInteger(record.weightGrams, 1, MAX_PACKAGE_WEIGHT_GRAMS);
    const length = parsePackageInteger(record.lengthMillimeters, 1, MAX_PACKAGE_DIMENSION_MM);
    const width = parsePackageInteger(record.widthMillimeters, 1, MAX_PACKAGE_DIMENSION_MM);
    const height = parsePackageInteger(record.heightMillimeters, 1, MAX_PACKAGE_DIMENSION_MM);
    let totalUnits = 0;
    let quantityInvalid = false;
    const itemEntries: { shipmentItemId: string; quantity: number }[] = [];
    for (const item of items) {
      const parsed = parsePackageInteger(record.quantities[item.id] ?? "", 0, item.quantity);
      if (parsed === null) {
        quantityInvalid = true;
      } else {
        totalUnits += parsed;
        if (parsed > 0) {
          itemEntries.push({ shipmentItemId: item.id, quantity: parsed });
        }
      }
    }
    return {
      key: record.key,
      weight,
      length,
      width,
      height,
      totalUnits,
      quantityInvalid,
      itemEntries,
      dimensionsValid: weight !== null && length !== null && width !== null && height !== null,
    };
  });

  const itemTotals = items.map((item) => {
    const assigned = packages.reduce((sum, record) => {
      const parsed = parsePackageInteger(record.quantities[item.id] ?? "", 0, item.quantity);
      return sum + (parsed ?? 0);
    }, 0);
    return {
      item,
      assigned,
      balanced: assigned === item.quantity,
    };
  });

  const hasEmptyPackage = packageSummaries.some((summary) => summary.totalUnits === 0);
  const hasInvalidDimensions = packageSummaries.some((summary) => !summary.dimensionsValid);
  const hasInvalidQuantities = packageSummaries.some((summary) => summary.quantityInvalid);
  const hasUnbalancedItems = itemTotals.some((entry) => !entry.balanced);
  const formInvalid =
    hasEmptyPackage || hasInvalidDimensions || hasInvalidQuantities || hasUnbalancedItems;

  const payload = packageSummaries.map((summary) => ({
    weightGrams: summary.weight ?? 0,
    lengthMillimeters: summary.length ?? 0,
    widthMillimeters: summary.width ?? 0,
    heightMillimeters: summary.height ?? 0,
    items: summary.itemEntries,
  }));

  function update(
    key: number,
    field: "weightGrams" | "lengthMillimeters" | "widthMillimeters" | "heightMillimeters",
    value: string,
  ) {
    setPackages((current) =>
      current.map((record) => (record.key === key ? { ...record, [field]: value } : record)),
    );
  }
  function quantity(key: number, itemId: string, value: string) {
    setPackages((current) =>
      current.map((record) =>
        record.key === key
          ? { ...record, quantities: { ...record.quantities, [itemId]: value } }
          : record,
      ),
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const form = event.currentTarget;
        setAttemptedSubmit(true);
        const nativeValid = form.checkValidity();
        if (!nativeValid || formInvalid) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="mt-4 space-y-5 border-t border-border pt-4"
    >
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <input type="hidden" name="packages" value={JSON.stringify(payload)} />
      {packages.map((record, index) => {
        const summary = packageSummaries[index];
        const emptyPackageError =
          attemptedSubmit && summary && summary.totalUnits === 0
            ? "Cada bulto debe incluir al menos 1 unidad."
            : undefined;
        return (
          <fieldset
            key={record.key}
            className="min-w-0 space-y-3 rounded-lg border border-border p-4"
            aria-invalid={emptyPackageError ? true : undefined}
          >
            <legend className="px-1 font-semibold">Bulto {index + 1}</legend>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["weightGrams", "Peso (g)", MAX_PACKAGE_WEIGHT_GRAMS, "g"],
                  ["lengthMillimeters", "Largo (mm)", MAX_PACKAGE_DIMENSION_MM, "mm"],
                  ["widthMillimeters", "Ancho (mm)", MAX_PACKAGE_DIMENSION_MM, "mm"],
                  ["heightMillimeters", "Alto (mm)", MAX_PACKAGE_DIMENSION_MM, "mm"],
                ] as const
              ).map(([field, label, max, suffix]) => (
                <StrictIntegerInput
                  key={`${record.key}-${field}`}
                  id={`${shipmentId}-${field}-${record.key}`}
                  label={label}
                  defaultValue={record[field]}
                  min={1}
                  max={max}
                  suffix={suffix}
                  required
                  disabled={pending}
                  onValueChange={(value) => update(record.key, field, value)}
                />
              ))}
            </div>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              {items.map((item) => (
                <StrictIntegerInput
                  key={`${record.key}-${item.id}`}
                  id={`${shipmentId}-quantity-${record.key}-${item.id}`}
                  label={`${item.title} · máximo ${item.quantity}`}
                  defaultValue={record.quantities[item.id] ?? "0"}
                  min={0}
                  max={item.quantity}
                  required
                  disabled={pending}
                  onValueChange={(value) => quantity(record.key, item.id, value)}
                />
              ))}
            </div>
            {emptyPackageError ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {emptyPackageError}
              </p>
            ) : null}
            {packages.length > 1 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() =>
                  setPackages((current) =>
                    current.filter((candidate) => candidate.key !== record.key),
                  )
                }
              >
                Eliminar bulto
              </Button>
            ) : null}
          </fieldset>
        );
      })}
      <div className="space-y-1.5 rounded-lg border border-border bg-secondary/20 p-3 text-xs">
        <p className="font-medium text-foreground">Cuadre de contenido por artículo</p>
        <ul className="space-y-1">
          {itemTotals.map(({ item, assigned, balanced }) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 tabular-nums"
            >
              <span className="min-w-0 break-words text-muted-foreground">{item.title}</span>
              <span
                className={balanced ? "font-medium text-success" : "font-medium text-destructive"}
              >
                {assigned} / {item.quantity} {item.quantity === 1 ? "unidad" : "unidades"}
              </span>
            </li>
          ))}
        </ul>
        {hasUnbalancedItems && attemptedSubmit ? (
          <p role="alert" className="pt-1 font-medium text-destructive">
            La suma de unidades entre bultos debe coincidir exactamente con cada artículo del envío.
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={!hydrated || pending}
          onClick={() =>
            setPackages((current) => [
              ...current,
              draft(Math.max(...current.map((record) => record.key)) + 1, items, false),
            ])
          }
        >
          Añadir bulto
        </Button>
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? "Sellando…" : "Sellar bultos y cuadrar contenido"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function labelOperationButtonLabel(pending: boolean, reconcile: boolean): string {
  return pending ? "Procesando…" : reconcile ? "Conciliar con proveedor" : "Solicitar guía";
}

function publishLabelOperationMessage(
  container: ParentNode,
  packageId: string,
  state: ActionState,
  documentRef: Document = document,
): void {
  const selector = `output[data-label-operation-message="${packageId}"]`;
  const existing = container.querySelector<HTMLOutputElement>(selector);
  if (state.status === "idle" || !state.message) {
    existing?.remove();
    return;
  }
  const message = existing ?? documentRef.createElement("output");
  message.dataset.labelOperationMessage = packageId;
  message.className =
    state.status === "error" ? "text-sm text-destructive" : "text-sm text-foreground";
  message.setAttribute("role", state.status === "error" ? "alert" : "status");
  message.setAttribute("aria-live", state.status === "error" ? "assertive" : "polite");
  message.setAttribute("aria-atomic", "true");
  message.textContent = state.message;
  if (!existing) container.append(message);
}

export function LabelOperationForm({
  packageId,
  reconcile = false,
}: {
  packageId: string;
  reconcile?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const operation = reconcile ? reconcileLabelAction : processLabelAction;
  const [state, action, pending] = useActionState(
    async (previous: ActionState, formData: FormData) => {
      const container = formRef.current?.parentElement;
      if (container) publishLabelOperationMessage(container, packageId, initialActionState);
      const result = await operation(previous, formData);
      if (container) {
        publishLabelOperationMessage(
          container,
          packageId,
          result.status === "success" ? result : initialActionState,
        );
      }
      return result;
    },
    initialActionState,
  );
  useEffect(() => {
    if (state.status === "idle") return;
    const container = formRef.current?.parentElement;
    if (container) {
      publishLabelOperationMessage(
        container,
        packageId,
        state.status === "success" ? state : initialActionState,
      );
    }
  }, [packageId, state]);
  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="packageId" value={packageId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {labelOperationButtonLabel(pending, reconcile)}
      </Button>
      {state.status === "error" ? <FormMessage state={state} /> : null}
    </form>
  );
}

interface DispatchSerialUnit {
  readonly id: string;
  readonly serial: string;
  readonly imei: string | null;
  readonly variantId: string;
  readonly shipmentId: string | null;
}

interface DispatchShipmentItem {
  readonly variantId: string;
  readonly title: string;
  readonly quantity: number;
  readonly trackSerial: boolean;
}

export function DispatchShipmentForm({
  shipmentId,
  flex,
  serialUnits = [],
  items = [],
}: {
  readonly shipmentId: string;
  readonly flex: boolean;
  readonly serialUnits?: readonly DispatchSerialUnit[];
  readonly items?: readonly DispatchShipmentItem[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(dispatchShipmentAction, initialActionState);
  const [assignState, assignAction, assigning] = useActionState(
    assignShipmentSerialsAction,
    initialActionState,
  );
  const trackedItems = [
    ...items
      .filter((item) => item.trackSerial)
      .reduce((groups, item) => {
        const existing = groups.get(item.variantId);
        groups.set(item.variantId, {
          ...item,
          quantity: (existing?.quantity ?? 0) + item.quantity,
        });
        return groups;
      }, new Map<string, DispatchShipmentItem>())
      .values(),
  ];
  const availableUnits = serialUnits.filter(
    (unit) => unit.shipmentId === null || unit.shipmentId === shipmentId,
  );
  const [selected, setSelected] = useState<readonly string[]>(() =>
    availableUnits.filter((unit) => unit.shipmentId === shipmentId).map((unit) => unit.id),
  );
  const [driverName, setDriverName] = useState("");
  const [driverPhoneE164, setDriverPhoneE164] = useState("");

  const selectedUnits = selected
    .map((id) => availableUnits.find((candidate) => candidate.id === id))
    .filter((unit): unit is DispatchSerialUnit => unit !== undefined);

  const serialCounts = new Map<string, number>();
  const imeiCounts = new Map<string, number>();
  for (const unit of selectedUnits) {
    try {
      const normalized = normalizeSerial(unit.serial);
      serialCounts.set(normalized, (serialCounts.get(normalized) ?? 0) + 1);
    } catch {
      // Handled by serialUnitValidationError
    }
    if (unit.imei) {
      imeiCounts.set(unit.imei, (imeiCounts.get(unit.imei) ?? 0) + 1);
    }
  }

  function unitDuplicateError(unit: DispatchSerialUnit): string | undefined {
    if (!selected.includes(unit.id)) return undefined;
    try {
      const normalized = normalizeSerial(unit.serial);
      if ((serialCounts.get(normalized) ?? 0) > 1) {
        return "Este serial está duplicado en la selección del envío.";
      }
    } catch {
      return undefined;
    }
    if (unit.imei && (imeiCounts.get(unit.imei) ?? 0) > 1) {
      return "Este IMEI está duplicado en la selección del envío.";
    }
    return undefined;
  }

  const totalRequiredSerials = trackedItems.reduce((sum, item) => sum + item.quantity, 0);
  const invalidSelection =
    selected.length !== selectedUnits.length ||
    selectedUnits.some(
      (unit) =>
        serialUnitValidationError(unit.serial, unit.imei) !== undefined ||
        unitDuplicateError(unit) !== undefined,
    );
  const assignmentComplete =
    !invalidSelection &&
    selected.length === totalRequiredSerials &&
    trackedItems.every(
      (item) =>
        selectedUnits.filter((unit) => unit.variantId === item.variantId).length === item.quantity,
    );

  const driverNameError = flex ? driverNameValidationError(driverName) : undefined;
  const driverValid = !flex || (driverNameError === undefined && Boolean(driverPhoneE164));

  function toggle(unitId: string, checked: boolean) {
    const unit = availableUnits.find((candidate) => candidate.id === unitId);
    if (!unit || (checked && serialUnitValidationError(unit.serial, unit.imei))) return;
    setSelected((current) =>
      checked ? [...new Set([...current, unitId])] : current.filter((id) => id !== unitId),
    );
  }

  return (
    <div className="mt-3 space-y-3 border-t border-border pt-3">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || assigning) return;
          const form = event.currentTarget;
          const nativeValid = form.checkValidity();
          if (!assignmentComplete || !driverValid || !nativeValid) {
            window.requestAnimationFrame(() => {
              form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
            });
            return;
          }
          const formData = new FormData(form);
          startTransition(() => action(formData));
        }}
        aria-busy={pending}
        className="space-y-3"
      >
        <input type="hidden" name="shipmentId" value={shipmentId} />
        {trackedItems.length ? (
          <input type="hidden" name="serialUnitIds" value={JSON.stringify(selected)} />
        ) : null}
        {trackedItems.map((item) => {
          const units = availableUnits.filter((unit) => unit.variantId === item.variantId);
          const selectedCount = selectedUnits.filter(
            (unit) => unit.variantId === item.variantId,
          ).length;
          const coverageId = `logistics-serial-coverage-${shipmentId}-${item.variantId}`;
          const coverageMismatch = selectedCount !== item.quantity;
          return (
            <fieldset
              key={item.variantId}
              className="min-w-0 space-y-2 rounded-lg border border-border p-3"
              aria-invalid={coverageMismatch || units.length === 0 ? true : undefined}
              aria-describedby={coverageId}
            >
              <legend className="px-1 text-sm font-semibold">
                {item.title}: selecciona {item.quantity}{" "}
                {item.quantity === 1 ? "unidad" : "unidades"}
              </legend>
              <p
                id={coverageId}
                role={coverageMismatch || units.length === 0 ? "alert" : "status"}
                className={
                  coverageMismatch || units.length === 0
                    ? "text-xs font-medium text-destructive tabular-nums"
                    : "text-xs font-medium text-success tabular-nums"
                }
              >
                {units.length === 0
                  ? "No hay unidades vendidas disponibles para asignar a este envío."
                  : `Seleccionadas ${selectedCount} de ${item.quantity} ${item.quantity === 1 ? "unidad" : "unidades"}.`}
              </p>
              {units.length > 0 ? (
                <ul className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {units.map((unit) => {
                    const unitError =
                      serialUnitValidationError(unit.serial, unit.imei) ?? unitDuplicateError(unit);
                    const inputId = `logistics-serial-unit-${unit.id}`;
                    const errorId = `${inputId}-error`;
                    return (
                      <li key={unit.id} className="min-w-0">
                        <label
                          htmlFor={inputId}
                          className="flex items-start gap-2 rounded-md bg-secondary/40 p-2 text-sm"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            className="mt-1 size-4 shrink-0 accent-primary"
                            checked={selected.includes(unit.id)}
                            onChange={(event) => toggle(unit.id, event.target.checked)}
                            disabled={
                              pending ||
                              assigning ||
                              (serialUnitValidationError(unit.serial, unit.imei) !== undefined &&
                                !selected.includes(unit.id))
                            }
                            aria-invalid={unitError ? true : undefined}
                            aria-describedby={unitError ? errorId : undefined}
                          />
                          <span className="min-w-0">
                            <span className="block font-mono break-all">{unit.serial}</span>
                            {unit.imei ? (
                              <span className="block font-mono text-xs break-all text-muted-foreground">
                                IMEI {unit.imei}
                              </span>
                            ) : null}
                            {unitError ? (
                              <span
                                id={errorId}
                                role="alert"
                                className="mt-1 block text-xs font-medium text-destructive"
                              >
                                {unitError}
                              </span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </fieldset>
          );
        })}
        {trackedItems.length && !assignmentComplete ? (
          <p className="text-sm text-muted-foreground" role="status">
            Selecciona la cantidad exacta de unidades válidas y sin duplicados para cada variante
            serializada.
          </p>
        ) : null}
        {flex ? (
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <TitleCaseInput
              id={`driver-name-${shipmentId}`}
              name="driverName"
              label="Nombre verificado del conductor"
              maxLength={200}
              required
              disabled={pending || assigning}
              error={driverName.trim().length > 0 ? driverNameError : undefined}
              onValueChange={setDriverName}
            />
            <ColombianPhoneInput
              id={`driver-phone-${shipmentId}`}
              name="driverPhoneE164"
              label="Teléfono del conductor"
              description="Número celular o fijo colombiano de 10 dígitos del mensajero asignado."
              required
              disabled={pending || assigning}
              onValueChange={setDriverPhoneE164}
            />
          </div>
        ) : null}
        <Button
          type="submit"
          disabled={!hydrated || pending || assigning || !assignmentComplete || !driverValid}
        >
          {pending
            ? "Despachando…"
            : flex
              ? trackedItems.length
                ? "Asignar seriales y despachar entrega propia"
                : "Despachar entrega propia"
              : trackedItems.length
                ? "Asignar seriales y confirmar despacho"
                : "Confirmar despacho"}
        </Button>
        <FormMessage state={state} />
      </form>
      {trackedItems.length ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || assigning || !assignmentComplete) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => assignAction(formData));
          }}
          aria-busy={assigning}
          className="space-y-2"
        >
          <input type="hidden" name="shipmentId" value={shipmentId} />
          <input type="hidden" name="serialUnitIds" value={JSON.stringify(selected)} />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={!hydrated || pending || assigning || !assignmentComplete}
          >
            {assigning ? "Guardando seriales…" : "Guardar asignación de seriales"}
          </Button>
          <FormMessage state={assignState} />
        </form>
      ) : null}
    </div>
  );
}

export function DeliverShipmentForm({ shipmentId }: { shipmentId: string }) {
  const [state, action, pending] = useActionState(deliverShipmentAction, initialActionState);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Confirmando…" : "Confirmar entrega"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function ArchiveDeliveryZoneForm({ zone }: { zone: DeliveryZoneView }) {
  const [state, action, pending] = useActionState(archiveDeliveryZoneAction, initialActionState);
  const [confirming, setConfirming] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="zoneId" value={zone.id} />
      <input type="hidden" name="expectedUpdatedAt" value={zone.updatedAt} />
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="destructive" size="sm" disabled={pending}>
            {pending ? "Archivando…" : "Confirmar archivo de zona"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => setConfirming(false)}
          >
            Cancelar
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          Archivar zona
        </Button>
      )}
      <FormMessage state={state} />
    </form>
  );
}

export interface OriginLocationView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly departmentCode: string | null;
  readonly municipalityCode: string | null;
  readonly addressLine1: string | null;
  readonly phoneE164: string | null;
}

export function OriginLocationForm({
  location,
  daneOptions,
}: {
  readonly location: OriginLocationView;
  readonly daneOptions: readonly DaneOption[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(updateOriginLocationAction, initialActionState);
  const [municipalityCode, setMunicipalityCode] = useState(location.municipalityCode ?? "");
  const [addressLine1, setAddressLine1] = useState(location.addressLine1 ?? "");
  const [phoneE164, setPhoneE164] = useState(location.phoneE164 ?? "");
  const [addressError, setAddressError] = useState<string>();
  useEffect(() => {
    if (state.mfaStale) {
      requestAdminMfaReauth();
    }
  }, [state]);

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const form = event.currentTarget;
        const trimmedAddress = addressLine1.trim();
        if (trimmedAddress.length < 5 || trimmedAddress.length > 200) {
          setAddressError("Ingresa una dirección de despacho entre 5 y 200 caracteres.");
          form.querySelector<HTMLElement>(`#origin-address-${location.id}`)?.focus();
          return;
        }
        setAddressError(undefined);
        if (!form.checkValidity() || !municipalityCode || !phoneE164) {
          window.requestAnimationFrame(() => {
            form.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
          });
          return;
        }
        const formData = new FormData(form);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-4"
    >
      <input type="hidden" name="locationId" value={location.id} />
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <DaneCombobox
          id={`origin-dane-${location.id}`}
          name="municipalityCode"
          label="Municipio y departamento DANE de despacho"
          description="Aveonline recibe el código DANE de 8 dígitos exacto de esta ubicación."
          impact="Ciudad de origen para cotizaciones y guías de Aveonline"
          options={daneOptions}
          defaultValue={location.municipalityCode ?? ""}
          required
          disabled={pending}
          onValueChange={setMunicipalityCode}
        />
        <ColombianPhoneInput
          id={`origin-phone-${location.id}`}
          name="phoneE164"
          label="Teléfono de despacho"
          description="Número celular o fijo colombiano de 10 dígitos para coordinación de recogida."
          defaultValue={location.phoneE164 ?? ""}
          required
          disabled={pending}
          onValueChange={setPhoneE164}
        />
      </div>
      <div className="min-w-0 space-y-2">
        <Label htmlFor={`origin-address-${location.id}`}>Dirección de despacho</Label>
        <Input
          id={`origin-address-${location.id}`}
          name="addressLine1"
          value={addressLine1}
          onChange={(event) => {
            setAddressLine1(event.currentTarget.value);
            if (addressError) setAddressError(undefined);
          }}
          minLength={5}
          maxLength={200}
          required
          disabled={pending}
          aria-invalid={addressError ? true : undefined}
          aria-describedby={addressError ? `origin-address-error-${location.id}` : undefined}
          placeholder="Ej. Calle 93 # 13-24"
        />
        {addressError ? (
          <p
            id={`origin-address-error-${location.id}`}
            role="alert"
            className="text-xs font-medium text-destructive"
          >
            {addressError}
          </p>
        ) : null}
      </div>
      <Button type="submit" size="sm" disabled={!hydrated || pending}>
        {pending ? "Guardando origen…" : "Guardar dirección de origen"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function SyncOriginFromAveonlineForm({
  locationId,
  locationCode,
  ready,
}: {
  readonly locationId: string;
  readonly locationCode: string;
  readonly ready: boolean;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    syncOriginFromAveonlineAction,
    initialActionState,
  );
  useEffect(() => {
    if (state.mfaStale) {
      requestAdminMfaReauth();
    }
  }, [state]);

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-2"
    >
      <input type="hidden" name="locationId" value={locationId} />
      <Button
        type="submit"
        variant={ready ? "outline" : "default"}
        size="sm"
        disabled={!hydrated || pending}
      >
        <RefreshCw
          className={`mr-1.5 size-3.5 ${pending ? "animate-spin" : ""}`}
          aria-hidden="true"
        />
        {pending ? "Sincronizando agente…" : "Sincronizar desde Aveonline"}
        <span className="sr-only"> para {locationCode}</span>
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
