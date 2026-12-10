"use client";

import {
  formatCarrierDisplayName,
  normalizeCarrierKey,
  type ShippingCarrierRule,
} from "@mundonettech/core";
import type { AveonlineCarrierSummary } from "@mundonettech/integrations";
import { AlertCircle, ChevronDown, ChevronUp, Save, Truck } from "lucide-react";
import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { requestAdminMfaReauth } from "@/lib/admin-mfa-reauth-event";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import {
  droppedText,
  isEditingKey,
  pastedText,
  rejectInvalidKey,
  valueWithInsertedText,
} from "@/components/forms/input-guards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  saveAveonlineCarrierRuleAction,
  toggleAveonlineCarrierAction,
} from "@/lib/actions/admin-logistics";
import { initialActionState } from "@/lib/action-state";
import { useHydrated } from "@/lib/use-hydrated";

function sanitizeWeightInput(value: string): string {
  const replaced = value.replace(/[^0-9.,]/g, "").replace(/,/g, ".");
  let result = "";
  let hasDot = false;
  for (const char of replaced) {
    if (char === "." && !hasDot) {
      hasDot = true;
      result += char;
    } else if (char >= "0" && char <= "9") {
      result += char;
    }
  }
  return result.slice(0, 8);
}

function weightWithInsertedText(input: HTMLInputElement, text: string): string | null {
  const inserted = text.trim();
  if (!/^[0-9.,]+$/.test(inserted)) return null;
  const candidate = valueWithInsertedText(input, inserted).replace(/,/g, ".");
  return candidate.length <= 8 && /^\d{0,5}(?:\.\d{0,2})?$/.test(candidate) ? candidate : null;
}

function beforeInputText(event: FormEvent<HTMLInputElement>): string | null {
  const native = event.nativeEvent;
  return "data" in native && typeof native.data === "string" ? native.data : null;
}

function handleWeightKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
  rejectInvalidKey(event, /^[0-9.,]$/);
  if (event.defaultPrevented || isEditingKey(event) || event.key.length !== 1) return;
  if (weightWithInsertedText(event.currentTarget, event.key) === null) {
    event.preventDefault();
  }
}

function handleWeightBeforeInput(event: FormEvent<HTMLInputElement>): void {
  const text = beforeInputText(event);
  if (text && weightWithInsertedText(event.currentTarget, text) === null) {
    event.preventDefault();
  }
}

function CarrierRow({
  carrier,
  isDisabled,
  rule,
  canManage,
  hydrated,
}: {
  readonly carrier: AveonlineCarrierSummary;
  readonly isDisabled: boolean;
  readonly rule: ShippingCarrierRule | undefined;
  readonly canManage: boolean;
  readonly hydrated: boolean;
}) {
  const carrierKey = normalizeCarrierKey(carrier.code || carrier.name);
  const displayName = formatCarrierDisplayName(carrier.name);
  const [expanded, setExpanded] = useState(false);
  const [minWeightKg, setMinWeightKg] = useState(
    rule?.minWeightKg !== null && rule?.minWeightKg !== undefined ? String(rule.minWeightKg) : "",
  );
  const [maxWeightKg, setMaxWeightKg] = useState(
    rule?.maxWeightKg !== null && rule?.maxWeightKg !== undefined ? String(rule.maxWeightKg) : "",
  );
  const [note, setNote] = useState(rule?.note ?? "");
  const [toggleState, toggleAction, togglePending] = useActionState(
    toggleAveonlineCarrierAction,
    initialActionState,
  );
  const [ruleState, ruleAction, rulePending] = useActionState(
    saveAveonlineCarrierRuleAction,
    initialActionState,
  );
  const lastToggleRef = useRef(toggleState);
  const lastRuleRef = useRef(ruleState);

  useEffect(() => {
    if (toggleState !== lastToggleRef.current) {
      lastToggleRef.current = toggleState;
      if (toggleState.mfaStale) requestAdminMfaReauth();
    }
  }, [toggleState]);

  useEffect(() => {
    if (ruleState !== lastRuleRef.current) {
      lastRuleRef.current = ruleState;
      if (ruleState.mfaStale) requestAdminMfaReauth();
    }
  }, [ruleState]);

  function handleToggle(nextEnabled: boolean) {
    const payload = new FormData();
    payload.set("carrierKey", carrierKey);
    payload.set("enabled", nextEnabled ? "true" : "false");
    startTransition(() => {
      toggleAction(payload);
    });
  }

  const ruleSummaryParts = [
    rule?.minWeightKg !== null && rule?.minWeightKg !== undefined
      ? `mín. ${rule.minWeightKg} kg`
      : null,
    rule?.maxWeightKg !== null && rule?.maxWeightKg !== undefined
      ? `máx. ${rule.maxWeightKg} kg`
      : null,
    rule?.note ? rule.note : null,
  ].filter(Boolean);

  return (
    <li
      data-testid={`carrier-row-${carrierKey}`}
      className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 shadow-2xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden="true"
            className={`mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${
              !isDisabled
                ? "border-success/35 bg-success/10 text-success"
                : "border-border bg-secondary/75 text-muted-foreground"
            }`}
          >
            <Truck className="size-4" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-foreground">{displayName}</h3>
              <span className="rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                ID {carrier.id}
              </span>
              <AdminStatusBadge
                status={isDisabled ? "ARCHIVED" : "ACTIVE"}
                label={isDisabled ? "Pausada en checkout" : "Activa"}
                tone={isDisabled ? "neutral" : "success"}
                dot
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {ruleSummaryParts.length > 0
                ? ruleSummaryParts.join(" · ")
                : "Sin restricciones de peso ni nota personalizada."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hydrated || togglePending || rulePending}
                onClick={() => setExpanded((current) => !current)}
              >
                {expanded ? (
                  <ChevronUp className="mr-1.5 size-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Reglas de peso
              </Button>
              <Button
                type="button"
                variant={isDisabled ? "default" : "outline"}
                size="sm"
                disabled={!hydrated || togglePending || rulePending}
                onClick={() => handleToggle(isDisabled)}
                data-testid={`carrier-toggle-${carrierKey}`}
              >
                {togglePending
                  ? "Actualizando…"
                  : isDisabled
                    ? "Activar en checkout"
                    : "Pausar en checkout"}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <FormMessage state={toggleState} />
      <FormMessage state={ruleState} />

      {expanded && canManage ? (
        <form
          action={ruleAction}
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || rulePending) return;
            const formData = new FormData(event.currentTarget);
            startTransition(() => {
              ruleAction(formData);
            });
          }}
          className="space-y-4 border-t border-border/70 pt-4"
        >
          <input type="hidden" name="carrierKey" value={carrierKey} />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor={`carrier-min-${carrierKey}`}>Peso mínimo (kg, opcional)</Label>
              <Input
                id={`carrier-min-${carrierKey}`}
                name="minWeightKg"
                type="text"
                inputMode="decimal"
                placeholder="Ej. 0.5"
                className="tabular-nums"
                value={minWeightKg}
                onKeyDown={handleWeightKeyDown}
                onBeforeInput={handleWeightBeforeInput}
                onPaste={(event) => {
                  event.preventDefault();
                  const next = weightWithInsertedText(event.currentTarget, pastedText(event));
                  if (next !== null) setMinWeightKg(next);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const next = weightWithInsertedText(event.currentTarget, droppedText(event));
                  if (next !== null) setMinWeightKg(next);
                }}
                onChange={(event) => setMinWeightKg(sanitizeWeightInput(event.currentTarget.value))}
                maxLength={8}
                disabled={rulePending}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`carrier-max-${carrierKey}`}>Peso máximo (kg, opcional)</Label>
              <Input
                id={`carrier-max-${carrierKey}`}
                name="maxWeightKg"
                type="text"
                inputMode="decimal"
                placeholder="Ej. 30"
                className="tabular-nums"
                value={maxWeightKg}
                onKeyDown={handleWeightKeyDown}
                onBeforeInput={handleWeightBeforeInput}
                onPaste={(event) => {
                  event.preventDefault();
                  const next = weightWithInsertedText(event.currentTarget, pastedText(event));
                  if (next !== null) setMaxWeightKg(next);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const next = weightWithInsertedText(event.currentTarget, droppedText(event));
                  if (next !== null) setMaxWeightKg(next);
                }}
                onChange={(event) => setMaxWeightKg(sanitizeWeightInput(event.currentTarget.value))}
                maxLength={8}
                disabled={rulePending}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`carrier-note-${carrierKey}`}>Nota en checkout (opcional)</Label>
              <Input
                id={`carrier-note-${carrierKey}`}
                name="note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Ej. Ideal para paquetes livianos"
                maxLength={200}
                disabled={rulePending}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!hydrated || rulePending}>
              <Save className="mr-1.5 size-3.5" aria-hidden="true" />
              {rulePending ? "Guardando…" : "Guardar regla"}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

export function AveonlineCarriersPanel({
  aveonlineCredentialActive,
  carriers,
  loadError,
  disabledCarriers,
  carrierRules,
  canManage,
  canReadIntegrations,
}: {
  readonly aveonlineCredentialActive: boolean;
  readonly carriers: readonly AveonlineCarrierSummary[];
  readonly loadError: string | null;
  readonly disabledCarriers: readonly string[];
  readonly carrierRules: Readonly<Record<string, ShippingCarrierRule>>;
  readonly canManage: boolean;
  readonly canReadIntegrations: boolean;
}) {
  const hydrated = useHydrated();
  const disabledSet = new Set(disabledCarriers);
  const activeCount = carriers.filter((carrier) => {
    const keys = [
      normalizeCarrierKey(carrier.code),
      normalizeCarrierKey(carrier.name),
      normalizeCarrierKey(carrier.id),
    ];
    return !keys.some((key) => disabledSet.has(key));
  }).length;

  return (
    <AdminCard
      id="transportadoras-aveonline"
      headingId="aveonline-carriers-heading"
      title="Transportadoras nacionales (Aveonline)"
      description="Controla qué transportadoras habilitadas en tu cuenta de Aveonline aparecen en el checkout y define reglas de peso mínimo/máximo."
      badge={
        <AdminStatusBadge
          label={`${activeCount} / ${carriers.length} activas`}
          tone={activeCount > 0 ? "success" : "neutral"}
          className="tabular-nums"
        />
      }
    >
      <div className="space-y-4">
        {!aveonlineCredentialActive ? (
          <AdminEmptyState
            title="Aveonline aún no está conectado"
            description="Conecta tu cuenta de Aveonline en Integraciones para sincronizar tus transportadoras y habilitar cotización en vivo."
            action={
              canReadIntegrations ? (
                <Button asChild size="sm">
                  <Link href="/admin/integraciones">Ir a Integraciones</Link>
                </Button>
              ) : undefined
            }
          />
        ) : loadError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-warning bg-warning/10 p-4 text-sm text-foreground"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p className="font-semibold">No pudimos consultar las transportadoras en Aveonline</p>
              <p className="mt-1 text-xs text-muted-foreground">{loadError}</p>
            </div>
          </div>
        ) : carriers.length === 0 ? (
          <AdminEmptyState
            title="Sin transportadoras habilitadas"
            description="Tu cuenta de Aveonline no reportó transportadoras activas en este momento."
          />
        ) : (
          <ul className="space-y-3">
            {carriers.map((carrier) => {
              const key = normalizeCarrierKey(carrier.code || carrier.name);
              const isDisabled =
                disabledSet.has(key) ||
                disabledSet.has(normalizeCarrierKey(carrier.name)) ||
                disabledSet.has(normalizeCarrierKey(carrier.id));
              const rule =
                carrierRules[key] ??
                carrierRules[normalizeCarrierKey(carrier.name)] ??
                carrierRules[normalizeCarrierKey(carrier.id)];
              return (
                <CarrierRow
                  key={carrier.id}
                  carrier={carrier}
                  isDisabled={isDisabled}
                  rule={rule}
                  canManage={canManage}
                  hydrated={hydrated}
                />
              );
            })}
          </ul>
        )}
      </div>
    </AdminCard>
  );
}
