"use client";

import { formatCopCents } from "@mundonettech/core";
import type { ChannelListingView, ChannelOfferView } from "@mundonettech/integrations";
import { Pencil, Plus } from "lucide-react";
import type { ComponentProps } from "react";
import { useState } from "react";

import {
  ChannelListingCreateForm,
  ChannelListingSyncActions,
  ChannelOfferAddForm,
  ChannelOfferEditForm,
} from "@/components/admin/channel-catalog-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminSlideOver,
  AdminStatusBadge,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatChannelPercentage } from "@/lib/channel-pricing-preview";
import { useHydrated } from "@/lib/use-hydrated";

import {
  allowedListingStatuses,
  formatJobFailureCode,
  jobKindLabels,
  jobStatusLabels,
  providerErrorMessage,
  statusLabels,
  type SerializedChannelAccount,
  type SerializedChannelSyncJob,
} from "./channel-presenters";

type ListingDrawerState =
  | { readonly mode: "create-listing" }
  | {
      readonly mode: "edit-offer";
      readonly listingName: string;
      readonly offer: ChannelOfferView;
    }
  | { readonly mode: "add-offer"; readonly listing: ChannelListingView }
  | null;

export function ChannelListingsPanel({
  accounts,
  activeAccounts,
  listings,
  filteredListings,
  variants,
  jobs,
  q,
  estado,
  cuenta,
  canWrite,
}: {
  readonly accounts: readonly SerializedChannelAccount[];
  readonly activeAccounts: readonly SerializedChannelAccount[];
  readonly listings: readonly ChannelListingView[];
  readonly filteredListings: readonly ChannelListingView[];
  readonly variants: ComponentProps<typeof ChannelListingCreateForm>["variants"];
  readonly jobs: readonly SerializedChannelSyncJob[];
  readonly q: string;
  readonly estado: string;
  readonly cuenta: string;
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<ListingDrawerState>(null);
  const hasListingFilters = Boolean(q || estado || cuenta);

  return (
    <>
      <AdminCard
        headingId="catalog-listings"
        title="User Products y ofertas"
        description="El inventario local y el de Full son independientes. Los trabajos usan huella de solicitud, reclamos, x-version y conciliación; un tiempo agotado nunca autoriza una creación ciega."
        actions={
          canWrite && activeAccounts.length > 0 ? (
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer({ mode: "create-listing" })}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
              Preparar una publicación
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-5">
          <AdminFilterBar
            action="/admin/canales"
            formKey={`${q}|${estado}|${cuenta}`}
            clearHref={hasListingFilters ? "/admin/canales?tab=publicaciones" : undefined}
            clearLabel="Limpiar"
            summary={`Mostrando ${filteredListings.length} de las últimas ${listings.length} publicaciones (ventana de hasta 100 más recientes · últimos ${jobs.length} trabajos evaluados, hasta 100).`}
          >
            <input type="hidden" name="tab" value="publicaciones" />
            <div className="min-w-0 basis-full sm:min-w-56 sm:flex-1">
              <label htmlFor="channel-listings-q" className="sr-only">
                Buscar publicaciones por SKU, producto o identificador
              </label>
              <Input
                id="channel-listings-q"
                name="q"
                defaultValue={q}
                maxLength={100}
                placeholder="SKU, producto, User Product o ítem remoto"
              />
            </div>
            <Select
              name="estado"
              defaultValue={estado}
              aria-label="Filtrar publicaciones por estado"
              fullWidth={false}
            >
              <option value="">Todos los estados</option>
              {allowedListingStatuses.map((item) => (
                <option key={item} value={item}>
                  {item === "ACTIVE"
                    ? "Publicación activa"
                    : item === "PAUSED"
                      ? "Publicación pausada"
                      : item === "DRAFT"
                        ? "En borrador"
                        : (statusLabels[item] ?? item)}
                </option>
              ))}
            </Select>
            {accounts.length > 0 ? (
              <Select
                name="cuenta"
                defaultValue={cuenta}
                aria-label="Filtrar publicaciones por cuenta"
                fullWidth={false}
              >
                <option value="">Todas las cuentas</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.label}
                  </option>
                ))}
              </Select>
            ) : null}
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
          </AdminFilterBar>

          {canWrite && activeAccounts.length === 0 ? (
            <p className="rounded-xl border border-border bg-secondary/30 p-4 text-sm text-muted-foreground">
              Conecta una cuenta activa antes de preparar publicaciones.
            </p>
          ) : null}

          {filteredListings.length === 0 ? (
            <AdminEmptyState
              title={
                hasListingFilters
                  ? "No hay publicaciones que coincidan con estos filtros"
                  : "No hay publicaciones administradas"
              }
              description={
                hasListingFilters
                  ? "Ajusta la búsqueda o limpia los filtros para consultar las últimas publicaciones."
                  : "Selecciona una variante real del catálogo para persistir su primer trabajo de publicación."
              }
            />
          ) : (
            <ul className="space-y-6">
              {filteredListings.map((listing) => {
                const listingJobs = jobs.filter((job) => job.listingId === listing.id).slice(0, 6);
                const isFullOnly =
                  listing.offers.length > 0 &&
                  listing.offers.every((offer) => offer.logisticType === "FULFILLMENT");
                return (
                  <li
                    key={listing.id}
                    className="space-y-5 rounded-xl border border-border bg-secondary/25 p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h3 className="text-lg font-semibold text-foreground">
                          {listing.familyName}
                        </h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {listing.productName} · <span className="font-mono">{listing.sku}</span>
                        </p>
                      </div>
                      <AdminStatusBadge
                        tone={listing.status === "CLOSED" ? "neutral" : undefined}
                        status={listing.status === "CLOSED" ? undefined : listing.status}
                        label={statusLabels[listing.status] ?? listing.status}
                        dot
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                    <dl className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="font-medium text-foreground">User Product</dt>
                        <dd className="mt-1 font-mono">
                          {listing.externalUserProductId ?? "Aún no creado"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-foreground">Categoría MCO</dt>
                        <dd className="mt-1 font-mono">{listing.externalCategoryId}</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-foreground">
                          {isFullOnly ? "Inventario Full / remoto" : "Inventario local / remoto"}
                        </dt>
                        <dd className="mt-1 font-mono tabular-nums">
                          {listing.localQuantity} /{" "}
                          {(isFullOnly
                            ? listing.remoteFullQuantity
                            : listing.remoteLocalQuantity) ?? "Sin lectura"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-foreground">Inventario Full / x-version</dt>
                        <dd className="mt-1 font-mono tabular-nums">
                          {listing.remoteFullQuantity ?? "Sin ubicación"} /{" "}
                          {listing.remoteStockVersion ?? "Sin lectura"}
                        </dd>
                      </div>
                    </dl>
                    {listing.lastProviderError ? (
                      <p
                        role="alert"
                        className="rounded-lg border border-destructive bg-card p-3 text-sm text-destructive"
                      >
                        {providerErrorMessage(listing.lastProviderError)}
                      </p>
                    ) : null}
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-semibold text-foreground">Condiciones de venta</h4>
                        {canWrite &&
                        listing.externalUserProductId &&
                        listing.status !== "CLOSED" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!hydrated}
                            onClick={() => setDrawer({ mode: "add-offer", listing })}
                          >
                            <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                            Añadir condición de venta
                          </Button>
                        ) : null}
                      </div>
                      {listing.offers.map((offer) => (
                        <article
                          key={offer.id}
                          className="space-y-4 rounded-lg border border-border bg-card p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h5 className="font-medium text-foreground">
                                {offer.listingTypeId === "gold_pro" ? "Premium" : "Clásica"} ·{" "}
                                {offer.logisticType === "FULFILLMENT"
                                  ? "Full"
                                  : "Local / Mercado Envíos Flex"}
                              </h5>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {offer.externalItemId ?? "Sin item remoto"} ·{" "}
                                {statusLabels[offer.status] ?? offer.status}
                              </p>
                            </div>
                            <p className="font-mono text-xl font-semibold text-foreground tabular-nums">
                              {formatCopCents(offer.priceCents)}
                            </p>
                          </div>
                          <dl className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                              <dt className="font-medium text-foreground">Comisión</dt>
                              <dd className="mt-1 font-mono tabular-nums">
                                {formatChannelPercentage(offer.commissionBps)} ·{" "}
                                {formatCopCents(offer.commissionAmountCents)}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium text-foreground">Cargo fijo / flete</dt>
                              <dd className="mt-1 font-mono tabular-nums">
                                {formatCopCents(offer.fixedFeeAppliedCents)} /{" "}
                                {formatCopCents(offer.shippingAppliedCents)}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium text-foreground">Neto estimado</dt>
                              <dd className="mt-1 font-mono tabular-nums">
                                {formatCopCents(offer.netProceedsCents)}
                              </dd>
                            </div>
                            <div>
                              <dt className="font-medium text-foreground">Ajuste de zona muerta</dt>
                              <dd className="mt-1 font-mono tabular-nums">
                                {formatCopCents(offer.deadZoneAdjustmentCents)}
                              </dd>
                            </div>
                          </dl>
                          {canWrite && listing.status !== "CLOSED" ? (
                            <div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!hydrated}
                                onClick={() =>
                                  setDrawer({
                                    mode: "edit-offer",
                                    listingName: listing.familyName,
                                    offer,
                                  })
                                }
                              >
                                <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                                Editar precio y tarifas
                              </Button>
                            </div>
                          ) : null}
                        </article>
                      ))}
                    </div>
                    {canWrite &&
                    listing.status !== "CLOSED" &&
                    (Boolean(listing.externalUserProductId) ||
                      listing.status === "RECONCILE_REQUIRED" ||
                      listing.lastProviderError !== null) ? (
                      <ChannelListingSyncActions listing={listing} />
                    ) : null}
                    <details>
                      <summary className="cursor-pointer text-sm font-medium text-foreground">
                        Últimos {listingJobs.length} trabajos recientes (máx. 6)
                      </summary>
                      {listingJobs.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">
                          No hay trabajos persistidos.
                        </p>
                      ) : (
                        <ul className="mt-3 space-y-2">
                          {listingJobs.map((job) => (
                            <li
                              key={job.id}
                              className="rounded-lg border border-border bg-card p-3 text-xs"
                            >
                              <span className="font-medium text-foreground">
                                {jobKindLabels[job.kind] ?? job.kind}
                              </span>{" "}
                              · {jobStatusLabels[job.status] ?? job.status} · intento {job.attempts}
                              {job.failureCode ? (
                                <span
                                  className={`mt-1 block ${
                                    job.status === "SUPERSEDED" || job.failureCode === "SUPERSEDED"
                                      ? "text-muted-foreground"
                                      : "text-destructive"
                                  }`}
                                >
                                  {formatJobFailureCode(job.failureCode)}
                                </span>
                              ) : null}
                              <span className="mt-1 block text-muted-foreground">
                                {job.createdAtLabel}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </AdminCard>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width="lg"
        eyebrow="Publicaciones · Mercado Libre MCO"
        title={
          drawer?.mode === "create-listing"
            ? "Preparar una publicación"
            : drawer?.mode === "edit-offer"
              ? `Editar precio y tarifas · ${drawer.listingName}`
              : drawer?.mode === "add-offer"
                ? `Añadir condición de venta · ${drawer.listing.familyName}`
                : ""
        }
        subtitle={
          drawer?.mode === "create-listing"
            ? "Calcula comisión, cargo fijo, flete y neto antes de persistir el trabajo de publicación."
            : "Los cambios se validan con versión optimista y se encolan de forma segura."
        }
        testId={
          drawer?.mode === "create-listing"
            ? "channel-listing-drawer"
            : drawer
              ? "channel-offer-drawer"
              : undefined
        }
      >
        {drawer?.mode === "create-listing" ? (
          <ChannelListingCreateForm
            key="channel-listing-create"
            accounts={activeAccounts.map(({ id, label }) => ({ id, label }))}
            variants={variants}
          />
        ) : drawer?.mode === "edit-offer" ? (
          <ChannelOfferEditForm
            key={`channel-offer-edit-${drawer.offer.id}:${drawer.offer.version}`}
            offer={drawer.offer}
            embedded
          />
        ) : drawer?.mode === "add-offer" ? (
          <ChannelOfferAddForm
            key={`channel-offer-add-${drawer.listing.id}`}
            listing={drawer.listing}
            embedded
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
