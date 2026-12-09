"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  B2bPriceListCreateForm,
  B2bPriceListEditForm,
  B2bPriceListItemForm,
  B2bPriceListStatusForms,
  B2bRemovePriceListItemForm,
} from "@/components/admin/b2b-price-list-forms";
import {
  AdminCard,
  AdminDataTable,
  AdminEmptyState,
  AdminSlideOver,
  AdminStatusBadge,
  type AdminDataTableRow,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import {
  readonlyPriceListColumns,
  type SerializedPriceListCard,
  type SerializedSelectedPriceList,
} from "./b2b-presenters";

type PriceListDrawer = "create" | "edit" | null;

export function B2bPriceListsPanel({
  lists,
  selected,
  selectedNotFound,
  canWrite,
}: {
  readonly lists: readonly SerializedPriceListCard[];
  readonly selected: SerializedSelectedPriceList | null;
  readonly selectedNotFound: boolean;
  readonly canWrite: boolean;
}) {
  const hydrated = useHydrated();
  const [drawer, setDrawer] = useState<PriceListDrawer>(null);

  const readonlyItemRows: AdminDataTableRow[] =
    selected && !(canWrite && selected.status === "DRAFT")
      ? selected.items.map((item) => ({
          id: item.id,
          mobileTitle: item.productName,
          mobileSubtitle: <span className="font-mono">{item.sku}</span>,
          cells: {
            product: item.productName,
            sku: item.sku,
            unitPrice: item.formattedUnitPrice,
          },
        }))
      : [];

  return (
    <>
      <AdminCard
        headingId="b2b-price-lists"
        title="Listas de precios"
        description="Los ítems se editan en borrador; activar una lista congela sus precios para nuevas asignaciones."
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              disabled={!hydrated}
              onClick={() => setDrawer("create")}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
              Crear lista de precios
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-5">
          {lists.length === 0 ? (
            <AdminEmptyState
              title="Sin listas B2B"
              description="Aún no hay listas B2B registradas."
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {lists.map((list) => {
                const isSelected = selected?.id === list.id;
                return (
                  <Link
                    key={list.id}
                    href={list.href}
                    className={`rounded-xl border p-4 shadow-2xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-border bg-card hover:border-primary"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">{list.code}</h3>
                      <AdminStatusBadge
                        status={list.status}
                        label={list.statusLabel}
                        dot
                        className="shrink-0 whitespace-nowrap"
                      />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{list.name}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {list.itemCount} variantes · {list.organizationCount} organizaciones · v
                      {list.version}
                    </p>
                  </Link>
                );
              })}
            </div>
          )}

          {selectedNotFound ? (
            <p role="alert" className="text-sm text-destructive">
              La lista seleccionada ya no existe.
            </p>
          ) : null}

          {selected ? (
            <article className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-xl font-semibold">
                    {selected.code} · {selected.name}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {selected.statusLabel} · control de versión {selected.version}
                  </p>
                  {selected.validityLabel ? (
                    <p className="mt-1 text-xs text-muted-foreground">{selected.validityLabel}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AdminStatusBadge
                    status={selected.status}
                    label={selected.statusLabel}
                    dot
                    className="shrink-0 whitespace-nowrap"
                  />
                  {canWrite && selected.status === "DRAFT" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!hydrated}
                      onClick={() => setDrawer("edit")}
                    >
                      <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
                      Editar metadatos
                    </Button>
                  ) : null}
                </div>
              </div>

              {canWrite ? (
                <B2bPriceListStatusForms key={selected.id} record={selected.formView} />
              ) : null}

              <div className="space-y-3">
                <h4 className="font-semibold">Variantes ({selected.items.length})</h4>
                {selected.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    La lista no tiene precios todavía.
                  </p>
                ) : canWrite && selected.status === "DRAFT" ? (
                  <div className="space-y-3">
                    {selected.items.map((item) => (
                      <div key={item.id}>
                        <p className="mb-1 text-sm">{item.productName}</p>
                        <B2bRemovePriceListItemForm
                          priceListId={selected.id}
                          itemId={item.id}
                          expectedVersion={selected.version}
                          sku={item.sku}
                          priceCents={item.unitPriceCents}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <AdminDataTable
                    caption="Variantes y precios congelados de la lista B2B"
                    ariaLabel="Tabla de variantes de lista de precios B2B"
                    columns={readonlyPriceListColumns}
                    rows={readonlyItemRows}
                    minWidthClass="min-w-[34rem]"
                  />
                )}
                {canWrite && selected.status === "DRAFT" ? (
                  <B2bPriceListItemForm
                    key={selected.id}
                    priceListId={selected.id}
                    expectedVersion={selected.version}
                  />
                ) : null}
              </div>
            </article>
          ) : null}
        </div>
      </AdminCard>

      <AdminSlideOver
        open={drawer !== null}
        onClose={() => setDrawer(null)}
        width={drawer === "create" ? "lg" : "md"}
        eyebrow="Tarifas corporativas B2B"
        title={
          drawer === "edit" && selected
            ? `Editar borrador · ${selected.code}`
            : "Crear lista de precios"
        }
        subtitle={
          drawer === "edit"
            ? "Actualiza nombre, descripción o vigencia antes de activar y congelar la lista."
            : "Crea una lista en borrador con vigencias opcionales en hora Colombia."
        }
        testId={drawer === "edit" ? "b2b-price-list-edit-drawer" : "b2b-price-list-create-drawer"}
      >
        {drawer === "create" ? (
          <B2bPriceListCreateForm />
        ) : drawer === "edit" && selected && selected.status === "DRAFT" ? (
          <B2bPriceListEditForm
            key={`${selected.id}:${selected.version}`}
            record={selected.formView}
          />
        ) : null}
      </AdminSlideOver>
    </>
  );
}
