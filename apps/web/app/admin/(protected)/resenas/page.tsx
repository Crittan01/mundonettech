import { hasAdminPermission } from "@mundonettech/core";
import { PostSaleAdminService } from "@mundonettech/db";
import { CheckCircle2, Clock, Sparkles, Star } from "lucide-react";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import {
  ReviewsQueueTable,
  type SerializedReviewRow,
} from "@/components/admin/postsale/reviews-queue-table";
import {
  AdminCard,
  AdminEmptyState,
  AdminFilterBar,
  AdminKpiCard,
  AdminNoticeBanner,
  AdminPageHeader,
  AdminPagination,
  AdminStatusBadge,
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

  const db = getDatabase();
  const service = new PostSaleAdminService(db);
  const [firstResult, statusGroups, featuredCount] = await Promise.all([
    service.reviewQueuePage(session.profile.id, {
      ...(q ? { q } : {}),
      status: estado,
      featured: destacada,
      skip: (requestedPage - 1) * pageSize,
      take: pageSize,
    }),
    db.review.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    db.review.count({ where: { status: "PUBLISHED", featured: true } }),
  ]);
  const countsByStatus = new Map(statusGroups.map((entry) => [entry.status, entry._count._all]));
  const pendingTotal = countsByStatus.get("PENDING") ?? 0;
  const publishedTotal = countsByStatus.get("PUBLISHED") ?? 0;
  const rejectedTotal = countsByStatus.get("REJECTED") ?? 0;
  const grandTotal = pendingTotal + publishedTotal + rejectedTotal;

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

  const serializedReviews: SerializedReviewRow[] = reviews.map((review) => {
    const productActive = review.product.status === "ACTIVE" && review.product.deletedAt === null;
    return {
      id: review.id,
      title: review.title,
      body: review.body,
      rating: review.rating,
      status: review.status,
      statusLabel: reviewStatusLabels[review.status] ?? review.status,
      featured: review.featured,
      authorDisplayName: review.authorDisplayName,
      moderationNote: review.moderationNote,
      updatedAtIso: review.updatedAt.toISOString(),
      createdAtLabel: dateFormatter.format(review.createdAt),
      createdAtMs: review.createdAt.getTime(),
      productId: review.product.id,
      productName: review.product.name,
      productSlug: review.product.slug,
      productActive,
      visibilityState: resolveReviewVisibilityState(review.status, productActive),
      visibilityLabel: resolveReviewVisibilityLabel(review.status, productActive),
      orderId: review.orderItem.order.id,
      orderNumber: review.orderItem.order.orderNumber,
    };
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Prueba social"
        title="Reseñas verificadas"
        description="Cada reseña está vinculada a una línea de pedido entregada. Publicar o rechazar exige MFA reciente y deja auditoría."
      />

      <section
        aria-label="Resumen de reseñas verificadas"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <AdminKpiCard
          variant="hero"
          label="Total reseñas"
          value={numberFormatter.format(grandTotal)}
          hint="Todas vinculadas a compras entregadas"
          icon={<Star className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Pendientes de moderar"
          value={numberFormatter.format(pendingTotal)}
          tone={pendingTotal > 0 ? "warning" : "success"}
          hint="Esperan aprobación o rechazo con MFA"
          icon={<Clock className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Publicadas"
          value={numberFormatter.format(publishedTotal)}
          tone="success"
          hint="Visibles en ficha de producto activa"
          icon={<CheckCircle2 className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
        <AdminKpiCard
          label="Destacadas en Home"
          value={numberFormatter.format(featuredCount)}
          tone={featuredCount > 0 ? "primary" : "neutral"}
          hint="Mostradas en el bloque de prueba social"
          icon={<Sparkles className="size-4" strokeWidth={1.9} aria-hidden="true" />}
        />
      </section>

      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <AdminNoticeBanner tone="neutral">
          Vista de solo lectura para tu rol actual.
        </AdminNoticeBanner>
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
          description="Abre cualquier reseña en el panel lateral para leer el texto completo y aplicar moderación."
        >
          <ReviewsQueueTable
            reviews={serializedReviews}
            canWrite={canWrite}
            canReadCatalog={canReadCatalog}
            canReadOrders={canReadOrders}
          />
        </AdminCard>
      )}

      {result.total > 0 ? (
        <AdminPagination
          ariaLabel="Paginación de reseñas"
          page={page}
          totalPages={totalPages}
          total={result.total}
          itemLabelSingular="reseña"
          itemLabelPlural="reseñas"
          previousHref={page > 1 ? reviewsHref(q, estado, destacada, page - 1) : undefined}
          nextHref={page < totalPages ? reviewsHref(q, estado, destacada, page + 1) : undefined}
        />
      ) : null}
    </div>
  );
}
