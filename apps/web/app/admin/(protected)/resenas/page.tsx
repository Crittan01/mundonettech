import { hasAdminPermission } from "@mundonettech/core";
import { PostSaleAdminService } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { ReviewModerationForm } from "@/components/admin/postsale-moderation-forms";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminPageHeader,
  AdminStatusBadge,
  StorefrontVisibilityChip,
  type StorefrontVisibilityState,
} from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { reviewStatusLabels } from "@/lib/admin-presenters";
import { single } from "@/lib/admin-search-params";
import { getDatabase } from "@/lib/db";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Moderación de reseñas" };
const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");

const allowedStates = ["ALL", "PENDING", "PUBLISHED", "REJECTED"] as const;
type ReviewFilterState = (typeof allowedStates)[number];

const allowedFeatured = ["ALL", "FEATURED", "STANDARD"] as const;
type ReviewFeaturedFilter = (typeof allowedFeatured)[number];

const pageSize = 20;
const maxPage = Math.floor(100_000 / pageSize) + 1;

function parsePositivePage(value: string | undefined): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function reviewsHref(
  q: string,
  estado: ReviewFilterState,
  destacada: ReviewFeaturedFilter,
  pagina: number,
): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (estado !== "ALL") params.set("estado", estado);
  if (destacada !== "ALL") params.set("destacada", destacada);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `/admin/resenas?${qs}` : "/admin/resenas";
}

function resolveReviewVisibilityState(
  status: string,
  productActive: boolean,
): StorefrontVisibilityState {
  if (status === "PUBLISHED") return productActive ? "LIVE" : "ARCHIVED";
  if (status === "PENDING") return "SCHEDULED";
  return "ARCHIVED";
}

function resolveReviewVisibilityLabel(status: string, productActive: boolean): string {
  if (status === "PUBLISHED") {
    return productActive ? "Visible en tienda" : "Oculta (producto inactivo)";
  }
  if (status === "PENDING") return "Pendiente de publicación";
  return "Oculta en tienda";
}

export default async function ReviewAdminPage({ searchParams }: PageProps<"/admin/resenas">) {
  const session = await requireAdminPage("reviews:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  const rawEstado = (single(raw.estado) ?? "ALL").trim().toUpperCase();
  const estado: ReviewFilterState = allowedStates.includes(rawEstado as ReviewFilterState)
    ? (rawEstado as ReviewFilterState)
    : "ALL";
  const rawDestacada = (single(raw.destacada) ?? "ALL").trim().toUpperCase();
  const destacada: ReviewFeaturedFilter = allowedFeatured.includes(
    rawDestacada as ReviewFeaturedFilter,
  )
    ? (rawDestacada as ReviewFeaturedFilter)
    : "ALL";
  const requestedPage = parsePositivePage(single(raw.pagina) ?? single(raw.page));

  const canWrite = hasAdminPermission(session.profile.role, "reviews:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canReadCatalog = hasAdminPermission(session.profile.role, "catalog:read");
  const canReadPostSale = hasAdminPermission(session.profile.role, "postsale:read");

  const service = new PostSaleAdminService(getDatabase());
  const firstResult = await service.reviewQueuePage(session.profile.id, {
    ...(q ? { q } : {}),
    status: estado,
    featured: destacada,
    skip: (requestedPage - 1) * pageSize,
    take: pageSize,
  });
  const totalPages = Math.max(1, Math.min(maxPage, Math.ceil(firstResult.total / pageSize)));
  const page = Math.min(requestedPage, totalPages);
  const result =
    page !== requestedPage
      ? await service.reviewQueuePage(session.profile.id, {
          ...(q ? { q } : {}),
          status: estado,
          featured: destacada,
          skip: (page - 1) * pageSize,
          take: pageSize,
        })
      : firstResult;
  const reviews = result.items;
  const hasFilters = Boolean(q || estado !== "ALL" || destacada !== "ALL");

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow="Prueba social"
        title="Reseñas verificadas"
        description="Cada reseña está vinculada a una línea de pedido entregada. Publicar o rechazar exige MFA reciente y deja auditoría."
        links={
          canReadPostSale ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/soporte">Soporte y PQR</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/retractos">Retractos y cambios</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/garantias">Garantías por serial</Link>
              </Button>
            </>
          ) : undefined
        }
      />

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminCard padding="compact">
          <p className="text-sm text-muted-foreground">Vista de solo lectura para tu rol actual.</p>
        </AdminCard>
      )}

      <AdminFilterBar
        action="/admin/resenas"
        formKey={`${q}|${estado}|${destacada}`}
        clearHref={hasFilters ? "/admin/resenas" : undefined}
        clearLabel="Limpiar"
        summary={
          result.total > 0
            ? `Mostrando ${numberFormatter.format(reviews.length)} de ${numberFormatter.format(result.total)} ${result.total === 1 ? "reseña" : "reseñas"}.`
            : undefined
        }
      >
        <label htmlFor="reviews-q" className="sr-only">
          Buscar reseñas
        </label>
        <Input
          id="reviews-q"
          name="q"
          defaultValue={q}
          maxLength={120}
          placeholder="Título, autor, producto o número de pedido"
          className="w-full min-w-0 basis-full sm:w-auto sm:min-w-60 sm:flex-1 sm:basis-auto"
        />
        <Select
          name="estado"
          defaultValue={estado}
          aria-label="Filtrar por estado de reseña"
          fullWidth={false}
        >
          <option value="ALL">Todas (pendientes primero)</option>
          <option value="PENDING">{reviewStatusLabels.PENDING}</option>
          <option value="PUBLISHED">{reviewStatusLabels.PUBLISHED}</option>
          <option value="REJECTED">{reviewStatusLabels.REJECTED}</option>
        </Select>
        <Select
          name="destacada"
          defaultValue={destacada}
          aria-label="Filtrar por destacada en Home"
          fullWidth={false}
        >
          <option value="ALL">Todas (destacadas y estándar)</option>
          <option value="FEATURED">Destacadas en Home</option>
          <option value="STANDARD">No destacadas</option>
        </Select>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </AdminFilterBar>

      {reviews.length === 0 ? (
        <AdminEmptyState
          title="Sin reseñas"
          description={
            hasFilters ? "No hay reseñas con estos criterios." : "No hay reseñas para moderar."
          }
        />
      ) : (
        <AdminCard
          id="cola-resenas"
          headingId="reviews-queue-heading"
          title="Cola de moderación"
          badge={
            <AdminStatusBadge
              label={numberFormatter.format(result.total)}
              tone="neutral"
              className="tabular-nums"
            />
          }
        >
          <div className="space-y-4">
            {reviews.map((review) => {
              const productActive =
                review.product.status === "ACTIVE" && review.product.deletedAt === null;
              const visibilityState = resolveReviewVisibilityState(review.status, productActive);
              const visibilityLabel = resolveReviewVisibilityLabel(review.status, productActive);
              const statusLabel = reviewStatusLabels[review.status] ?? review.status;
              return (
                <article
                  key={review.id}
                  aria-labelledby={`review-title-${review.id}`}
                  className="min-w-0 space-y-5 rounded-xl border border-border bg-secondary/20 p-4 sm:p-5"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        id={`review-title-${review.id}`}
                        className="min-w-0 text-lg font-semibold break-words text-foreground"
                      >
                        {review.title}
                      </h3>
                      <AdminStatusBadge
                        label={`${review.rating} de 5 estrellas`}
                        tone="warning"
                        className="tabular-nums"
                      />
                      <AdminStatusBadge status={review.status} label={statusLabel} dot />
                      <StorefrontVisibilityChip
                        state={visibilityState}
                        label={visibilityLabel}
                        publicHref={
                          review.status === "PUBLISHED" && productActive
                            ? `/producto/${review.product.slug}#resenas`
                            : undefined
                        }
                      />
                      {review.featured ? (
                        <AdminStatusBadge tone="primary" label="Destacada en Home" dot />
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-sm break-words text-muted-foreground">
                      {productActive ? (
                        <Link
                          href={`/producto/${review.product.slug}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {review.product.name}
                        </Link>
                      ) : (
                        <span>{review.product.name}</span>
                      )}
                      {canReadCatalog ? (
                        <>
                          {" "}
                          (
                          <Link
                            href={`/admin/catalogo/${review.product.id}`}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            catálogo
                          </Link>
                          )
                        </>
                      ) : null}{" "}
                      ·{" "}
                      {canReadOrders ? (
                        <Link
                          href={`/admin/pedidos/${review.orderItem.order.id}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {review.orderItem.order.orderNumber}
                        </Link>
                      ) : (
                        review.orderItem.order.orderNumber
                      )}{" "}
                      · {dateFormatter.format(review.createdAt)}
                    </p>
                  </div>
                  <section
                    aria-labelledby={`review-content-${review.id}`}
                    className="space-y-3 rounded-xl border border-border bg-card p-4"
                  >
                    <h4 id={`review-content-${review.id}`} className="text-sm font-semibold">
                      Experiencia verificada
                    </h4>
                    <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                      {review.body}
                    </p>
                    <dl className="grid gap-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-3">
                      <dt className="text-muted-foreground">Nombre público</dt>
                      <dd className="min-w-0 break-words text-foreground">
                        {review.authorDisplayName}
                      </dd>
                    </dl>
                    {review.moderationNote ? (
                      <p className="rounded-lg bg-secondary/50 p-3 text-sm break-words text-foreground">
                        <span className="font-medium">Nota previa:</span> {review.moderationNote}
                      </p>
                    ) : null}
                  </section>
                  {canWrite ? (
                    <section
                      aria-labelledby={`review-moderation-${review.id}`}
                      className="space-y-3 border-t border-border pt-4"
                    >
                      <h4 id={`review-moderation-${review.id}`} className="text-sm font-semibold">
                        Moderación y visibilidad
                      </h4>
                      <ReviewModerationForm
                        id={review.id}
                        expectedUpdatedAt={review.updatedAt.toISOString()}
                        currentStatus={review.status}
                        currentFeatured={review.featured}
                      />
                    </section>
                  ) : null}
                </article>
              );
            })}
          </div>
        </AdminCard>
      )}

      {result.total > 0 ? (
        <nav
          aria-label="Paginación de reseñas"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground tabular-nums">
            Página {page} de {totalPages} · {numberFormatter.format(result.total)}{" "}
            {result.total === 1 ? "reseña" : "reseñas"}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={reviewsHref(q, estado, destacada, page - 1)}>Anterior</Link>
              </Button>
            ) : null}
            {page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={reviewsHref(q, estado, destacada, page + 1)}>Siguiente</Link>
              </Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
