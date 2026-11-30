"use client";

import Link from "next/link";
import { startTransition, useActionState, useId, useState } from "react";

import { AdminStatusBadge } from "@/components/admin/ui/admin-status-badge";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { adjustCatalogVariantStockAction } from "@/lib/actions/admin-catalog";
import { useHydrated } from "@/lib/use-hydrated";

export function CompactStockEditor({
  productId,
  variantId,
  sku,
  trackSerial,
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

  const validIntPattern = /^\d+$/;
  const previewAvailable =
    validIntPattern.test(draftOnHand.trim()) && validIntPattern.test(draftSafety.trim())
      ? Math.max(
          0,
          Number.parseInt(draftOnHand.trim(), 10) -
            committed -
            Number.parseInt(draftSafety.trim(), 10),
        )
      : Math.max(0, onHand - committed - safetyStock);

  if (trackSerial) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 p-3.5 text-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-semibold text-foreground">{sku}</span>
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

  if (!canWrite || !locationId) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 p-3.5 text-xs">
        <div className="space-y-1">
          <span className="font-mono font-semibold text-foreground">{sku}</span>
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
        if (!hydrated || pending) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      aria-busy={pending}
      className="space-y-3 rounded-xl border border-border bg-secondary/45 p-4"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-foreground">
            Ajuste rápido de inventario · <span className="font-mono">{sku}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {locationName} · Comprometido {committed} · Disponible proyectado:{" "}
            <strong className="font-mono text-foreground tabular-nums">{previewAvailable}</strong>
          </p>
        </div>
        <AdminStatusBadge
          label={previewAvailable > 0 ? `${previewAvailable} disp.` : "Sin disponible"}
          tone={previewAvailable > 0 ? "success" : "warning"}
          dot
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-[120px_120px_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor={onHandId}>Físico</Label>
          <Input
            id={onHandId}
            name="onHand"
            type="number"
            inputMode="numeric"
            min={committed}
            max={1_000_000}
            step={1}
            required
            disabled={pending}
            value={draftOnHand}
            onChange={(event) => setDraftOnHand(event.target.value)}
            className="font-mono tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={safetyId}>Colchón</Label>
          <Input
            id={safetyId}
            name="safetyStock"
            type="number"
            inputMode="numeric"
            min={0}
            max={1_000_000}
            step={1}
            required
            disabled={pending}
            value={draftSafety}
            onChange={(event) => setDraftSafety(event.target.value)}
            className="font-mono tabular-nums"
          />
        </div>
        <div className="space-y-1.5">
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
        <Button type="submit" size="sm" disabled={!hydrated || pending}>
          {pending ? "Guardando…" : "Guardar stock"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
