"use client";

import Link from "next/link";
import { startTransition, useActionState, useId, useState } from "react";

import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { adjustCatalogVariantStockAction } from "@/lib/actions/admin-catalog";
import { useHydrated } from "@/lib/use-hydrated";

import { StrictIntegerInput } from "../../forms";
import { AdminStatusBadge } from "./admin-status-badge";
import { MAX_STOCK_QUANTITY, parseStockAdjustmentDraft } from "./stock-adjustment";

export function CompactStockEditor({
  productId,
  variantId,
  sku,
  trackSerial,
  archived = false,
  locationId,
  locationName,
  onHand,
  committed,
  safetyStock,
  canWrite,
}: {
  readonly productId: string;
  readonly variantId: string;
  readonly sku: string;
  readonly trackSerial: boolean;
  readonly archived?: boolean | undefined;
  readonly locationId: string | null;
  readonly locationName: string | null;
  readonly onHand: number;
  readonly committed: number;
  readonly safetyStock: number;
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const onHandId = useId();
  const safetyId = useId();
  const noteId = useId();
  const [syncedServer, setSyncedServer] = useState({ onHand, safetyStock });
  const [draftOnHand, setDraftOnHand] = useState(String(onHand));
  const [draftSafety, setDraftSafety] = useState(String(safetyStock));
  const [draftNote, setDraftNote] = useState("");
  if (syncedServer.onHand !== onHand || syncedServer.safetyStock !== safetyStock) {
    setSyncedServer({ onHand, safetyStock });
    setDraftOnHand(String(onHand));
    setDraftSafety(String(safetyStock));
  }
  const [state, action, pending] = useActionState(async (prev: ActionState, formData: FormData) => {
    const result = await adjustCatalogVariantStockAction(prev, formData);
    if (result.status === "success") {
      setDraftNote("");
    }
    return result;
  }, initialActionState);

  const draft = parseStockAdjustmentDraft(draftOnHand, draftSafety, committed);
  const previewAvailable = draft?.available ?? null;

  if (trackSerial) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 p-3.5 text-xs">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-semibold break-all text-foreground">{sku}</span>
            <AdminStatusBadge label="Control por serial/IMEI" tone="info" />
          </div>
          <p className="text-muted-foreground">
            {locationName ?? "Bodega principal"} · Físico {onHand} · Reservado {committed} · Colchón{" "}
            {safetyStock} ·{" "}
            <strong className="text-foreground">
              Disponible {Math.max(0, onHand - committed - safetyStock)}
            </strong>
          </p>
        </div>
        <Link
          href="/admin/logistica"
          prefetch={false}
          className="font-medium text-primary underline underline-offset-4"
        >
          Gestionar seriales en Logística
        </Link>
      </div>
    );
  }

  if (archived) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 p-3.5 text-xs">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-semibold break-all text-foreground">{sku}</span>
            <AdminStatusBadge label="Producto archivado" tone="neutral" />
          </div>
          <p className="text-muted-foreground">
            {locationName ?? "Bodega principal"} · Físico {onHand} · Reservado {committed} · Colchón{" "}
            {safetyStock} · Los productos archivados no admiten ajustes directos de existencias.
          </p>
        </div>
      </div>
    );
  }

  if (!canWrite || !locationId || committed > MAX_STOCK_QUANTITY) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 p-3.5 text-xs">
        <div className="min-w-0 space-y-1">
          <span className="font-mono font-semibold break-all text-foreground">{sku}</span>
          <p className="text-muted-foreground">
            {locationName ?? "Sin bodega activa"} · Físico {onHand} · Reservado {committed} ·
            Colchón {safetyStock} ·{" "}
            <strong className="text-foreground">
              Disponible {Math.max(0, onHand - committed - safetyStock)}
            </strong>
          </p>
        </div>
      </div>
    );
  }

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending || !draft) return;
        const formData = new FormData(event.currentTarget);
        formData.set("onHand", String(draft.onHand));
        formData.set("safetyStock", String(draft.safetyStock));
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="min-w-0 space-y-4 rounded-xl border border-border bg-secondary/45 p-4"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-semibold text-foreground">
            Ajuste rápido de inventario · <span className="font-mono break-all">{sku}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {locationName} · Comprometido {committed} · Disponible proyectado:{" "}
            <strong className="font-mono text-foreground tabular-nums">
              {previewAvailable ?? "—"}
            </strong>
          </p>
        </div>
        <AdminStatusBadge
          label={
            previewAvailable === null
              ? "Revisa las cantidades"
              : previewAvailable > 0
                ? `${previewAvailable} disp.`
                : "Sin disponible"
          }
          tone={previewAvailable === null || previewAvailable === 0 ? "warning" : "success"}
          dot
        />
      </div>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(150px,0.8fr)_minmax(170px,0.9fr)_minmax(220px,1.5fr)_auto] xl:items-start">
        <StrictIntegerInput
          key={`on-hand-${syncedServer.onHand}-${syncedServer.safetyStock}`}
          id={onHandId}
          name="onHand"
          label="Físico"
          defaultValue={draftOnHand}
          description={`Existencias en bodega. No puedes bajar de ${committed} unidades comprometidas.`}
          required
          disabled={pending}
          min={committed}
          max={MAX_STOCK_QUANTITY}
          suffix="unidades"
          onValueChange={setDraftOnHand}
        />
        <StrictIntegerInput
          key={`safety-${syncedServer.onHand}-${syncedServer.safetyStock}`}
          id={safetyId}
          name="safetyStock"
          label="Colchón"
          defaultValue={draftSafety}
          description="Unidades de alerta y protección que se restan del disponible para vender."
          required
          disabled={pending}
          min={0}
          max={MAX_STOCK_QUANTITY}
          suffix="unidades"
          onValueChange={setDraftSafety}
        />
        <div className="min-w-0 space-y-2 sm:col-span-2 xl:col-span-1">
          <Label htmlFor={noteId}>Motivo (opcional)</Label>
          <Input
            id={noteId}
            name="note"
            maxLength={240}
            disabled={pending}
            value={draftNote}
            onChange={(event) => setDraftNote(event.target.value)}
            placeholder="Conteo físico o reposición"
          />
        </div>
        <Button
          type="submit"
          size="sm"
          disabled={!hydrated || pending || !draft}
          className="min-h-11 w-full sm:col-span-2 xl:col-span-1 xl:mt-7 xl:w-auto"
        >
          {pending ? "Guardando…" : "Guardar stock"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
