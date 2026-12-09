"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";

import type {
  ChannelListingView,
  ChannelOfferView,
  ChannelVariantChoice,
} from "@mundonettech/integrations";

import { AdminConfirmDialog } from "@/components/admin/ui";
import { FormMessage } from "@/components/auth/form-message";
import { CopCurrencyInput, PercentageBpsInput } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  addChannelOfferAction,
  createChannelListingAction,
  processChannelSyncJobsAction,
  synchronizeChannelListingAction,
  updateChannelOfferAction,
} from "@/lib/actions/admin-channel-catalog";
import { initialActionState, type ActionState } from "@/lib/action-state";
import {
  calculateChannelPricingPreview,
  formatChannelCopCents,
  type ChannelPricingPreview,
} from "@/lib/channel-pricing-preview";
import { useHydrated } from "@/lib/use-hydrated";

function OfferPricingPreview({
  suffix,
  preview,
}: {
  readonly suffix: string;
  readonly preview: ChannelPricingPreview;
}) {
  const headingId = `pricing-preview-${suffix}`;
  if (preview.status !== "success") {
    return (
      <section
        aria-labelledby={headingId}
        className="space-y-2 rounded-lg border border-border bg-secondary/25 p-4"
      >
        <p id={headingId} className="text-sm font-semibold text-foreground">
          Vista previa del precio en Mercado Libre
        </p>
        <p
          role={preview.status === "error" ? "alert" : "status"}
          className={
            preview.status === "error"
              ? "text-sm text-destructive"
              : "text-sm text-muted-foreground"
          }
        >
          {preview.message}
        </p>
      </section>
    );
  }

  const { result } = preview;
  const belowThreshold = result.priceCents < result.deadZoneStartCents;
  const targetDifference =
    preview.targetNetCents === null ? null : result.netProceedsCents - preview.targetNetCents;
  return (
    <section
      aria-labelledby={headingId}
      aria-live="polite"
      className="space-y-4 rounded-lg border border-border bg-secondary/25 p-4"
    >
      <div className="space-y-1">
        <p id={headingId} className="text-sm font-semibold text-foreground">
          Vista previa del precio en Mercado Libre
        </p>
        <p className="text-xs text-muted-foreground">
          Cálculo con los valores actuales del formulario, en pesos colombianos.
        </p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Precio de venta</dt>
          <dd className="mt-1 text-lg font-semibold break-words text-foreground tabular-nums">
            {formatChannelCopCents(result.priceCents)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">
            Comisión ({preview.commissionPercentage})
          </dt>
          <dd className="mt-1 font-medium break-words text-foreground tabular-nums">
            {formatChannelCopCents(result.commissionAmountCents)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Cargo fijo / flete aplicado</dt>
          <dd className="mt-1 font-medium break-words text-foreground tabular-nums">
            {formatChannelCopCents(result.fixedFeeAppliedCents)} /{" "}
            {formatChannelCopCents(result.shippingAppliedCents)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Neto estimado</dt>
          <dd className="mt-1 text-lg font-semibold break-words text-foreground tabular-nums">
            {formatChannelCopCents(result.netProceedsCents)}
          </dd>
        </div>
      </dl>
      <p className="text-sm leading-relaxed break-words text-muted-foreground">
        <span className="font-medium text-foreground">Desglose:</span>{" "}
        {formatChannelCopCents(result.priceCents)} −{" "}
        {formatChannelCopCents(result.commissionAmountCents)} de comisión −{" "}
        {formatChannelCopCents(result.fixedFeeAppliedCents)} de cargo fijo −{" "}
        {formatChannelCopCents(result.shippingAppliedCents)} de flete ={" "}
        <strong className="text-foreground">
          {formatChannelCopCents(result.netProceedsCents)}
        </strong>
        .
      </p>
      <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
        <p>
          {belowThreshold
            ? `Como el precio es menor a ${formatChannelCopCents(result.deadZoneStartCents)}, se aplica el cargo fijo y no se descuenta el flete.`
            : `Como el precio es ${formatChannelCopCents(result.deadZoneStartCents)} o mayor, no se aplica el cargo fijo y se descuenta el flete.`}
        </p>
        {preview.targetNetCents !== null ? (
          <p>
            Neto objetivo: {formatChannelCopCents(preview.targetNetCents)}.
            {targetDifference !== null && targetDifference > 0n
              ? ` El redondeo y las reglas del canal aportan ${formatChannelCopCents(targetDifference)} adicionales.`
              : " El cálculo lo alcanza exactamente."}
          </p>
        ) : null}
        {result.deadZoneAdjustmentCents > 0n ? (
          <p>
            Se añadieron {formatChannelCopCents(result.deadZoneAdjustmentCents)} al precio para que
            el cambio de tarifa en {formatChannelCopCents(result.deadZoneStartCents)} no reduzca tu
            neto.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function OfferFields({
  suffix,
  offer,
  values,
  targetNetCents,
  fulfillment,
  disabled = false,
  onValidationChange,
}: {
  readonly suffix: string;
  readonly offer?: ChannelOfferView | undefined;
  readonly values?: Record<string, string> | undefined;
  readonly targetNetCents?: string | undefined;
  readonly fulfillment?: boolean | undefined;
  readonly disabled?: boolean;
  readonly onValidationChange: (message: string | undefined) => void;
}) {
  const [mode, setMode] = useState<"FORMULA" | "MANUAL">(
    (values?.pricingMode ?? offer?.pricingMode) === "MANUAL" ? "MANUAL" : "FORMULA",
  );
  const value = (key: string, fallback = "") => values?.[key] ?? fallback;
  const [commissionBps, setCommissionBps] = useState(
    value("commissionBps", offer ? String(offer.commissionBps) : ""),
  );
  const [fixedFeeCents, setFixedFeeCents] = useState(
    value("fixedFeeCents", offer?.fixedFeeCents ?? ""),
  );
  const [shippingCostCents, setShippingCostCents] = useState(
    value("shippingCostCents", offer?.shippingCostCents ?? ""),
  );
  const [targetNetCentsValue, setTargetNetCentsValue] = useState(
    value("targetNetCents", offer?.targetNetCents ?? targetNetCents ?? ""),
  );
  const [manualPriceCents, setManualPriceCents] = useState(
    value("manualPriceCents", offer?.manualPriceCents ?? ""),
  );
  const preview = calculateChannelPricingPreview({
    pricingMode: mode,
    commissionBps,
    fixedFeeCents,
    shippingCostCents,
    targetNetCents: targetNetCentsValue,
    manualPriceCents,
  });
  const commissionError =
    preview.status === "error" && preview.field === "commission" ? preview.message : undefined;
  const manualPriceError =
    preview.status === "error" && preview.field === "manualPrice" ? preview.message : undefined;
  const validationError = preview.status === "error" ? preview.message : undefined;
  useEffect(() => {
    onValidationChange(validationError);
  }, [onValidationChange, validationError]);

  const identityLocked = Boolean(offer?.externalItemId);
  const lockedListingTypeId = offer?.listingTypeId ?? "gold_special";
  const lockedLogisticType = offer?.logisticType ?? (fulfillment ? "FULFILLMENT" : "CROSS_DOCKING");
  const listingTypeValue = identityLocked
    ? lockedListingTypeId
    : value("listingTypeId", lockedListingTypeId);
  const logisticTypeValue = identityLocked
    ? lockedLogisticType
    : value("logisticType", lockedLogisticType);

  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor={`pricing-mode-${suffix}`}>Modo de precio</Label>
          <Select
            id={`pricing-mode-${suffix}`}
            name="pricingMode"
            compact
            className="flex py-2"
            value={mode}
            onChange={(event) => setMode(event.target.value as "FORMULA" | "MANUAL")}
            disabled={disabled}
          >
            <option value="FORMULA">Fórmula por neto objetivo</option>
            <option value="MANUAL">Manual</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`listing-type-${suffix}`}>Exposición</Label>
          <Select
            id={`listing-type-${suffix}`}
            name={identityLocked ? undefined : "listingTypeId"}
            compact
            className="flex py-2"
            defaultValue={listingTypeValue}
            disabled={disabled || identityLocked}
            aria-describedby={identityLocked ? `listing-type-lock-${suffix}` : undefined}
          >
            <option value="gold_special">Clásica</option>
            <option value="gold_pro">Premium</option>
          </Select>
          {identityLocked ? (
            <>
              <input type="hidden" name="listingTypeId" value={lockedListingTypeId} />
              <p id={`listing-type-lock-${suffix}`} className="text-xs text-muted-foreground">
                Fija tras publicar; añade otra condición de venta para cambiarla.
              </p>
            </>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor={`logistic-${suffix}`}>Logística</Label>
          <Select
            id={`logistic-${suffix}`}
            name={identityLocked ? undefined : "logisticType"}
            compact
            className="flex py-2"
            defaultValue={logisticTypeValue}
            disabled={disabled || identityLocked}
            aria-describedby={identityLocked ? `logistic-lock-${suffix}` : undefined}
          >
            <option value="CROSS_DOCKING">Bodega local / Mercado Envíos Flex</option>
            <option value="FULFILLMENT">Mercado Libre Full</option>
          </Select>
          {identityLocked ? (
            <>
              <input type="hidden" name="logisticType" value={lockedLogisticType} />
              <p id={`logistic-lock-${suffix}`} className="text-xs text-muted-foreground">
                Fija tras publicar; añade otra condición de venta para cambiarla.
              </p>
            </>
          ) : null}
        </div>
      </div>
      {mode === "FORMULA" ? (
        <CopCurrencyInput
          id={`target-net-${suffix}`}
          name="targetNetCents"
          label="Neto objetivo por unidad"
          description="Es lo que quieres recibir después de la comisión y la tarifa que aplique."
          defaultValue={targetNetCentsValue}
          onValueChange={setTargetNetCentsValue}
          disabled={disabled}
          required
        />
      ) : (
        <CopCurrencyInput
          id={`manual-price-${suffix}`}
          name="manualPriceCents"
          label="Precio de venta en Mercado Libre"
          description="Usa pesos enteros. La vista previa valida que el neto no sea negativo."
          defaultValue={manualPriceCents}
          onValueChange={setManualPriceCents}
          error={manualPriceError}
          minCents={100n}
          minCentsMessage="El precio de venta debe ser mayor que $ 0."
          disabled={disabled}
          required
        />
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <PercentageBpsInput
          id={`commission-${suffix}`}
          name="commissionBps"
          label="Comisión de Mercado Libre"
          description="Porcentaje sobre el precio de venta, hasta 50 %."
          defaultValue={commissionBps}
          onValueChange={setCommissionBps}
          error={commissionError}
          disabled={disabled}
          required
        />
        <CopCurrencyInput
          id={`fixed-fee-${suffix}`}
          name="fixedFeeCents"
          label="Cargo fijo para precios menores a $60.000"
          description="Se descuenta solo cuando el precio calculado queda por debajo del umbral."
          defaultValue={fixedFeeCents}
          onValueChange={setFixedFeeCents}
          disabled={disabled}
          required
        />
        <CopCurrencyInput
          id={`shipping-${suffix}`}
          name="shippingCostCents"
          label="Flete asumido para precios desde $60.000"
          description="Se descuenta solo cuando el precio calculado alcanza el umbral."
          defaultValue={shippingCostCents}
          onValueChange={setShippingCostCents}
          disabled={disabled}
          required
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Registra tus tarifas vigentes. Usa cero únicamente cuando el cargo realmente no aplique; el
        sistema no estima comisiones ni fletes por ti.
      </p>
      <OfferPricingPreview suffix={suffix} preview={preview} />
    </div>
  );
}

export function ChannelListingCreateForm({
  accounts,
  variants,
}: {
  readonly accounts: readonly { readonly id: string; readonly label: string }[];
  readonly variants: readonly ChannelVariantChoice[];
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(createChannelListingAction, initialActionState);
  const initialVariant = state.values?.variantId ?? variants[0]?.id ?? "";
  const [variantId, setVariantId] = useState(initialVariant);
  const [offerError, setOfferError] = useState<string>();
  const selected = variants.find((variant) => variant.id === variantId) ?? variants[0];
  if (!selected) {
    return (
      <p
        role="status"
        className="rounded-lg border border-border p-4 text-sm text-muted-foreground"
      >
        No hay variantes activas elegibles. Completa una variante con imagen lista y datos
        logísticos antes de preparar una publicación.
      </p>
    );
  }
  const variantValues = state.values?.variantId === selected.id ? state.values : undefined;
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending || offerError) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="space-y-4"
      aria-busy={pending}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="listing-account">Cuenta vendedora</Label>
          <Select
            id="listing-account"
            name="accountId"
            compact
            className="flex py-2"
            defaultValue={state.values?.accountId ?? accounts[0]?.id}
            disabled={pending}
            required
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="listing-variant">Variante del catálogo</Label>
          <Select
            id="listing-variant"
            name="variantId"
            compact
            className="flex py-2"
            value={variantId}
            onChange={(event) => setVariantId(event.target.value)}
            disabled={pending}
            required
          >
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.sku} · {variant.productName} · local {variant.localQuantity} / Full{" "}
                {variant.fullQuantity}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="listing-category">Categoría MCO de Mercado Libre</Label>
          <Input
            id="listing-category"
            name="externalCategoryId"
            placeholder="MCO12345"
            pattern="MCO[0-9]{1,27}"
            maxLength={30}
            defaultValue={state.values?.externalCategoryId}
            disabled={pending}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="listing-family">Nombre de familia</Label>
          <Input
            key={selected.id}
            id="listing-family"
            name="familyName"
            maxLength={200}
            defaultValue={variantValues?.familyName ?? selected.productName}
            disabled={pending}
            required
          />
          <p className="text-xs text-muted-foreground">
            No incluyas atributos de la variante; Mercado Libre los añade al título.
          </p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="listing-store">Store ID multi-origen (opcional)</Label>
          <Input
            id="listing-store"
            name="sellerStoreId"
            maxLength={64}
            defaultValue={state.values?.sellerStoreId}
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="listing-node">Network node ID multi-origen (opcional)</Label>
          <Input
            id="listing-node"
            name="sellerNetworkNodeId"
            maxLength={64}
            defaultValue={state.values?.sellerNetworkNodeId}
            disabled={pending}
          />
        </div>
      </div>
      <OfferFields
        key={selected.id}
        suffix={`create-${selected.id}`}
        values={variantValues}
        targetNetCents={selected.priceCents}
        fulfillment={selected.localQuantity === 0 && selected.fullQuantity > 0}
        disabled={pending}
        onValidationChange={setOfferError}
      />
      <FormMessage state={state} />
      <Button type="submit" disabled={!hydrated || pending || Boolean(offerError)}>
        {pending ? "Persistiendo publicación…" : "Preparar publicación"}
      </Button>
    </form>
  );
}

type OfferEditActionState = ActionState & { readonly confirmedVersion?: number };

export function ChannelOfferEditForm({
  offer,
  embedded = false,
}: {
  readonly offer: ChannelOfferView;
  readonly embedded?: boolean | undefined;
}) {
  const hydrated = useHydrated();
  const [initialVersion] = useState(offer.version);
  const [state, action, pending] = useActionState<OfferEditActionState, FormData>(
    async (previous, formData) => {
      const next = await updateChannelOfferAction(previous, formData);
      const nextVersion =
        next.status === "success" && next.values?.version ? Number(next.values.version) : 0;
      const confirmedVersion = Math.max(previous.confirmedVersion ?? initialVersion, nextVersion);
      return { ...next, confirmedVersion };
    },
    initialActionState,
  );
  const [offerError, setOfferError] = useState<string>();
  const returnedVersion =
    state.status === "success" && state.values?.version ? Number(state.values.version) : 0;
  const expectedVersion = Math.max(
    initialVersion,
    state.confirmedVersion ?? initialVersion,
    returnedVersion,
  );
  const formElement = (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending || offerError) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className={embedded ? "space-y-4" : "mt-4 space-y-4"}
      aria-busy={pending}
    >
      <input type="hidden" name="offerId" value={offer.id} />
      <input type="hidden" name="version" value={expectedVersion} />
      <OfferFields
        key={`${offer.id}:${offer.version}`}
        suffix={`edit-${offer.id}`}
        offer={offer}
        values={state.status === "error" ? state.values : undefined}
        disabled={pending}
        onValidationChange={setOfferError}
      />
      <FormMessage state={state} />
      <Button
        type="submit"
        variant="outline"
        disabled={!hydrated || pending || Boolean(offerError)}
      >
        {pending ? "Guardando cambios…" : "Guardar y programar precio"}
      </Button>
    </form>
  );
  if (embedded) return formElement;
  return (
    <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer text-sm font-medium">Editar precio y tarifas</summary>
      {formElement}
    </details>
  );
}

export function ChannelOfferAddForm({
  listing,
  embedded = false,
}: {
  readonly listing: ChannelListingView;
  readonly embedded?: boolean | undefined;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(addChannelOfferAction, initialActionState);
  const [offerError, setOfferError] = useState<string>();
  const reference = listing.offers[0];
  const formElement = (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending || offerError) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className={embedded ? "space-y-4" : "mt-4 space-y-4"}
      aria-busy={pending}
    >
      <input type="hidden" name="listingId" value={listing.id} />
      <OfferFields
        suffix={`add-${listing.id}`}
        values={state.values}
        targetNetCents={reference?.targetNetCents ?? reference?.priceCents ?? "0"}
        fulfillment={!listing.offers.some((offer) => offer.logisticType === "FULFILLMENT")}
        disabled={pending}
        onValidationChange={setOfferError}
      />
      <FormMessage state={state} />
      <Button
        type="submit"
        variant="outline"
        disabled={!hydrated || pending || Boolean(offerError)}
      >
        {pending ? "Añadiendo condición…" : "Añadir y programar publicación"}
      </Button>
    </form>
  );
  if (embedded) return formElement;
  return (
    <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer text-sm font-medium">Añadir condición de venta</summary>
      {formElement}
    </details>
  );
}

interface SyncConfirmDialogConfig {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly tone: "destructive" | "primary";
}

function SyncButton({
  listingId,
  offerId,
  kind,
  label,
  pendingLabel,
  ariaLabel,
  desiredStatus,
  force = false,
  confirmation = false,
  destructive = false,
  confirmDialog,
}: {
  readonly listingId: string;
  readonly offerId?: string;
  readonly kind: "SYNC_PRICE" | "SYNC_CONTENT" | "SYNC_LOCAL_STOCK" | "RECONCILE_REMOTE";
  readonly label: string;
  readonly pendingLabel: string;
  readonly ariaLabel?: string;
  readonly desiredStatus?: "ACTIVE" | "PAUSED" | "CLOSED";
  readonly force?: boolean;
  readonly confirmation?: boolean;
  readonly destructive?: boolean;
  readonly confirmDialog?: SyncConfirmDialogConfig;
}) {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(
    synchronizeChannelListingAction,
    initialActionState,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingFormDataRef = useRef<FormData | null>(null);
  return (
    <>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          if (!hydrated || pending) return;
          const formData = new FormData(event.currentTarget);
          if (confirmDialog) {
            pendingFormDataRef.current = formData;
            setConfirmOpen(true);
            return;
          }
          startTransition(() => action(formData));
        }}
        className="space-y-3"
        aria-busy={pending}
      >
        <input type="hidden" name="listingId" value={listingId} />
        <input type="hidden" name="offerId" value={offerId ?? ""} />
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="desiredStatus" value={desiredStatus ?? ""} />
        <input type="hidden" name="force" value={String(force)} />
        {confirmation ? (
          <div className="space-y-2">
            <Label htmlFor={`close-${listingId}`}>Escribe CERRAR para confirmar</Label>
            <Input
              id={`close-${listingId}`}
              name="confirmation"
              minLength={6}
              maxLength={6}
              autoComplete="off"
              disabled={pending}
              required
            />
          </div>
        ) : null}
        <Button
          type="submit"
          variant={destructive ? "destructive" : "outline"}
          disabled={!hydrated || pending}
          aria-label={ariaLabel}
        >
          {pending ? pendingLabel : label}
        </Button>
        <FormMessage state={state} />
      </form>
      {confirmDialog ? (
        <AdminConfirmDialog
          open={confirmOpen}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) pendingFormDataRef.current = null;
            setConfirmOpen(nextOpen);
          }}
          title={confirmDialog.title}
          description={confirmDialog.description}
          confirmLabel={confirmDialog.confirmLabel}
          tone={confirmDialog.tone}
          busy={pending}
          onConfirm={() => {
            const data = pendingFormDataRef.current;
            pendingFormDataRef.current = null;
            setConfirmOpen(false);
            if (data) startTransition(() => action(data));
          }}
        />
      ) : null}
    </>
  );
}

export function ChannelListingSyncActions({ listing }: { readonly listing: ChannelListingView }) {
  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      <div className="flex flex-wrap gap-2">
        {listing.offers
          .filter((offer) => offer.externalItemId)
          .map((offer) => (
            <div key={offer.id} className="flex flex-wrap gap-2">
              <SyncButton
                listingId={listing.id}
                offerId={offer.id}
                kind="SYNC_PRICE"
                label={`Sincronizar precio ${offer.externalItemId ?? "borrador"}`}
                pendingLabel="Sincronizando precio…"
              />
              <SyncButton
                listingId={listing.id}
                offerId={offer.id}
                kind="SYNC_LOCAL_STOCK"
                label={
                  offer.logisticType === "FULFILLMENT"
                    ? "Leer stock Full"
                    : "Sincronizar stock local"
                }
                ariaLabel={
                  offer.logisticType === "FULFILLMENT"
                    ? `Leer stock Full ${offer.externalItemId}`
                    : `Sincronizar stock local ${offer.externalItemId}`
                }
                pendingLabel="Conciliando stock…"
              />
            </div>
          ))}
        <SyncButton
          listingId={listing.id}
          kind="RECONCILE_REMOTE"
          label="Conciliar estado remoto"
          pendingLabel="Conciliando…"
          force={listing.lastProviderError !== null}
          confirmDialog={{
            title: "Conciliar estado remoto",
            description:
              "Se consultará el estado real en Mercado Libre para alinear el registro local de esta publicación sin crear duplicados.",
            confirmLabel: "Confirmar conciliación",
            tone: "primary",
          }}
        />
      </div>
      {listing.externalUserProductId && listing.status !== "CLOSED" ? (
        <div className="flex flex-wrap gap-3 border-t border-border pt-4">
          <SyncButton
            listingId={listing.id}
            kind="SYNC_CONTENT"
            desiredStatus={listing.status === "PAUSED" ? "ACTIVE" : "PAUSED"}
            label={listing.status === "PAUSED" ? "Reactivar publicación" : "Pausar publicación"}
            pendingLabel="Actualizando estado…"
            force
            confirmDialog={
              listing.status === "PAUSED"
                ? {
                    title: "Reactivar publicación en Mercado Libre",
                    description:
                      "La publicación volverá a quedar disponible para compras con su precio e inventario vigentes.",
                    confirmLabel: "Confirmar reactivación",
                    tone: "primary",
                  }
                : {
                    title: "Pausar publicación en Mercado Libre",
                    description:
                      "La publicación dejará de recibir compras en Mercado Libre hasta que la reactives manualmente.",
                    confirmLabel: "Confirmar pausa",
                    tone: "destructive",
                  }
            }
          />
          <details>
            <summary className="cursor-pointer text-sm font-medium text-destructive">
              Cerrar publicación definitivamente
            </summary>
            <div className="mt-3">
              <SyncButton
                listingId={listing.id}
                kind="SYNC_CONTENT"
                desiredStatus="CLOSED"
                label="Cerrar en Mercado Libre"
                pendingLabel="Cerrando…"
                confirmation
                destructive
                force
                confirmDialog={{
                  title: "Cerrar publicación definitivamente",
                  description:
                    "El cierre en Mercado Libre es irreversible y esta publicación no podrá volver a activarse.",
                  confirmLabel: "Confirmar cierre definitivo",
                  tone: "destructive",
                }}
              />
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}

export function ProcessChannelJobsButton() {
  const hydrated = useHydrated();
  const [state, action, pending] = useActionState(processChannelSyncJobsAction, initialActionState);
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        if (!hydrated || pending) return;
        startTransition(() => action());
      }}
      aria-busy={pending}
    >
      <Button type="submit" variant="outline" disabled={!hydrated || pending}>
        {pending ? "Procesando trabajos…" : "Procesar trabajos pendientes"}
      </Button>
      {pending ? null : <FormMessage state={state} />}
    </form>
  );
}
