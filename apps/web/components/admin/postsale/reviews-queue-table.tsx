"use client";

import { SlidersHorizontal, Star } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ReviewModerationForm } from "@/components/admin/postsale-moderation-forms";
import {
  AdminDataTable,
  AdminSlideOver,
  AdminStatusBadge,
  StorefrontVisibilityChip,
  type AdminDataTableColumn,
  type AdminDataTableRow,
  type StorefrontVisibilityState,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

export interface SerializedReviewRow {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly rating: number;
  readonly status: "PENDING" | "PUBLISHED" | "REJECTED";
  readonly statusLabel: string;
  readonly featured: boolean;
  readonly authorDisplayName: string;
  readonly moderationNote: string | null;
  readonly updatedAtIso: string;
  readonly createdAtLabel: string;
  readonly createdAtMs: number;
  readonly productId: string;
  readonly productName: string;
  readonly productSlug: string;
  readonly productActive: boolean;
  readonly visibilityState: StorefrontVisibilityState;
  readonly visibilityLabel: string;
  readonly orderId: string;
  readonly orderNumber: string;
}

const columns: readonly AdminDataTableColumn[] = [
  { key: "review", header: "Reseña y autor", sortable: true, hideOnMobile: true },
  { key: "product", header: "Producto y pedido", sortable: true },
  { key: "rating", header: "Calificación", sortable: true },
  { key: "status", header: "Estado y visibilidad", sortable: true, hideOnMobile: true },
  { key: "createdAt", header: "Fecha", sortable: true },
  { key: "action", header: "Moderación", align: "right", hideOnMobile: true },
];

export function ReviewsQueueTable({
  reviews,
  canWrite,
  canReadCatalog,
  canReadOrders,
}: {
  readonly reviews: readonly SerializedReviewRow[];
  readonly canWrite: boolean;
  readonly canReadCatalog: boolean;
  readonly canReadOrders: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(
    () => (selectedId ? (reviews.find((entry) => entry.id === selectedId) ?? null) : null),
    [reviews, selectedId],
  );

  const rows: readonly AdminDataTableRow[] = useMemo(
    () =>
      reviews.map((review) => {
        const statusStack = (
          <div className="flex flex-wrap items-center gap-1.5">
            <AdminStatusBadge status={review.status} label={review.statusLabel} dot />
            {review.featured ? (
              <AdminStatusBadge tone="primary" label="Destacada en Home" dot />
            ) : null}
          </div>
        );
        return {
          id: review.id,
          testId: `review-row-${review.id}`,
          cells: {
            review: (
              <div className="min-w-0">
                <p className="font-semibold break-words text-foreground">{review.title}</p>
                <p className="line-clamp-1 text-xs text-muted-foreground">
                  {review.authorDisplayName} · {review.body}
                </p>
              </div>
            ),
            product: (
              <div className="min-w-0 text-xs">
                <p className="font-medium text-foreground">{review.productName}</p>
                <p className="font-mono text-muted-foreground">{review.orderNumber}</p>
              </div>
            ),
            rating: (
              <AdminStatusBadge
                label={
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Star className="size-3 fill-current" aria-hidden="true" />
                    <span>{review.rating} / 5</span>
                  </span>
                }
                tone="warning"
              />
            ),
            status: (
              <div className="space-y-1.5">
                {statusStack}
                <div>
                  <StorefrontVisibilityChip
                    state={review.visibilityState}
                    label={review.visibilityLabel}
                  />
                </div>
              </div>
            ),
            createdAt: (
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {review.createdAtLabel}
              </span>
            ),
            action: (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`review-moderate-${review.id}`}
                onClick={() => setSelectedId(review.id)}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{canWrite ? "Moderar" : "Ver detalle"}</span>
              </Button>
            ),
          },
          sortValues: {
            review: review.title,
            product: review.productName,
            rating: review.rating,
            status: review.statusLabel,
            createdAt: review.createdAtMs,
          },
          mobileTitle: review.title,
          mobileSubtitle: `${review.authorDisplayName} · ${review.productName}`,
          mobileBadge: statusStack,
          mobileFooter: (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StorefrontVisibilityChip
                state={review.visibilityState}
                label={review.visibilityLabel}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid={`review-moderate-mobile-${review.id}`}
                onClick={() => setSelectedId(review.id)}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{canWrite ? "Moderar" : "Ver detalle"}</span>
              </Button>
            </div>
          ),
        };
      }),
    [canWrite, reviews],
  );

  return (
    <>
      <AdminDataTable
        caption="Reseñas verificadas de clientes para moderación y visibilidad en tienda"
        ariaLabel="Tabla de moderación de reseñas"
        columns={columns}
        rows={rows}
        minWidthClass="min-w-[920px]"
      />

      <AdminSlideOver
        open={selected !== null}
        onClose={() => setSelectedId(null)}
        width="lg"
        eyebrow="Moderación de reseña verificada"
        title={selected ? selected.title : ""}
        subtitle={
          selected
            ? `${selected.authorDisplayName} · ${selected.createdAtLabel} · Pedido ${selected.orderNumber}`
            : undefined
        }
        badge={
          selected ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <AdminStatusBadge
                label={`${selected.rating} de 5 estrellas`}
                tone="warning"
                className="tabular-nums"
              />
              <AdminStatusBadge status={selected.status} label={selected.statusLabel} dot />
              {selected.featured ? (
                <AdminStatusBadge tone="primary" label="Destacada en Home" dot />
              ) : null}
            </div>
          ) : undefined
        }
        testId="review-moderation-drawer"
        closeLabel="Cerrar moderación de reseña"
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/35 p-4 text-xs">
              <div className="space-y-1">
                <p className="font-medium text-muted-foreground">Producto y pedido</p>
                <p className="text-sm font-semibold text-foreground">
                  {selected.productActive ? (
                    <Link
                      href={`/producto/${selected.productSlug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline-offset-4 hover-fine:underline"
                    >
                      {selected.productName}
                    </Link>
                  ) : (
                    selected.productName
                  )}
                  {canReadCatalog ? (
                    <>
                      {" "}
                      (
                      <Link
                        href={`/admin/catalogo/${selected.productId}`}
                        className="text-primary underline-offset-4 hover-fine:underline"
                      >
                        catálogo
                      </Link>
                      )
                    </>
                  ) : null}
                  {" · "}
                  {canReadOrders ? (
                    <Link
                      href={`/admin/pedidos/${selected.orderId}`}
                      className="font-mono text-primary underline-offset-4 hover-fine:underline"
                    >
                      {selected.orderNumber}
                    </Link>
                  ) : (
                    <span className="font-mono">{selected.orderNumber}</span>
                  )}
                </p>
              </div>
              <StorefrontVisibilityChip
                state={selected.visibilityState}
                label={selected.visibilityLabel}
                publicHref={
                  selected.status === "PUBLISHED" && selected.productActive
                    ? `/producto/${selected.productSlug}#resenas`
                    : undefined
                }
              />
            </div>

            <section
              aria-label="Experiencia verificada"
              className="space-y-3 rounded-xl border border-border bg-card p-4"
            >
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Experiencia verificada
              </p>
              <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                {selected.body}
              </p>
              <dl className="grid gap-1 text-xs sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-3">
                <dt className="text-muted-foreground">Nombre público</dt>
                <dd className="min-w-0 font-medium break-words text-foreground">
                  {selected.authorDisplayName}
                </dd>
              </dl>
              {selected.moderationNote ? (
                <p className="rounded-lg bg-secondary/50 p-3 text-xs break-words text-foreground">
                  <span className="font-semibold">Nota previa:</span> {selected.moderationNote}
                </p>
              ) : null}
            </section>

            {canWrite ? (
              <section
                aria-label="Moderación y visibilidad"
                className="space-y-3 border-t border-border pt-4"
              >
                <h3 className="text-sm font-semibold text-foreground">Moderación y visibilidad</h3>
                <ReviewModerationForm
                  key={`${selected.id}-${selected.updatedAtIso}`}
                  id={selected.id}
                  expectedUpdatedAt={selected.updatedAtIso}
                  currentStatus={selected.status}
                  currentFeatured={selected.featured}
                />
              </section>
            ) : null}
          </div>
        ) : null}
      </AdminSlideOver>
    </>
  );
}
