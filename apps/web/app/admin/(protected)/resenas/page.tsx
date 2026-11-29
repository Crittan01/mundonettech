import { hasAdminPermission } from "@mundonettech/core";
import { PostSaleAdminService } from "@mundonettech/db";
import Link from "next/link";

import { CmsStepUp } from "@/components/admin/cms-step-up";
import { EmptyState as Empty } from "@/components/admin/empty-state";
import { ReviewModerationForm } from "@/components/admin/postsale-moderation-forms";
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

export default async function ReviewAdminPage({ searchParams }: PageProps<"/admin/resenas">) {
  const session = await requireAdminPage("reviews:read");
  const raw = await searchParams;
  const q = (single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  const rawEstado = single(raw.estado) ?? "ALL";
  const estado: ReviewFilterState = allowedStates.includes(rawEstado as ReviewFilterState)
    ? (rawEstado as ReviewFilterState)
    : "ALL";
  const rawDestacada = single(raw.destacada) ?? "ALL";
  const destacada: ReviewFeaturedFilter = allowedFeatured.includes(
    rawDestacada as ReviewFeaturedFilter,
  )
    ? (rawDestacada as ReviewFeaturedFilter)
    : "ALL";
  const requestedPage = parsePositivePage(single(raw.pagina) ?? single(raw.page));

  const canWrite = hasAdminPermission(session.profile.role, "reviews:write");
  const canReadOrders = hasAdminPermission(session.profile.role, "orders:read");
  const canReadCatalog = hasAdminPermission(session.profile.role, "catalog:read");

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
      <div>
        <h1 className="text-3xl font-bold">Reseñas verificadas</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Cada reseña está vinculada a una línea de pedido entregada. Publicar o rechazar exige MFA
          reciente y deja auditoría.
        </p>
      </div>
      {canWrite ? (
        <CmsStepUp session={session} />
      ) : (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Vista de solo lectura para tu rol actual.
        </p>
      )}
      <form
        key={`${q}|${estado}|${destacada}`}
        action="/admin/resenas"
        className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4"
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
          className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-60"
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
        {hasFilters ? (
          <Link
            href="/admin/resenas"
            className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-primary underline underline-offset-4"
          >
            Limpiar
          </Link>
        ) : null}
      </form>
      {reviews.length === 0 ? (
        <Empty>
          {hasFilters ? "No hay reseñas con estos criterios." : "No hay reseñas para moderar."}
        </Empty>
      ) : (
        <section aria-label="Cola de reseñas" className="space-y-4">
          {reviews.map((review) => (
            <article
              key={review.id}
              className="space-y-4 rounded-xl border border-border bg-card p-5"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold">
                    {review.title} · {review.rating}/5 ·{" "}
                    {reviewStatusLabels[review.status] ?? review.status}
                  </h2>
                  {review.featured ? (
                    <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary">
                      Destacada en Home
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {review.product.status === "ACTIVE" ? (
                    <Link href={`/producto/${review.product.slug}`} className="underline">
                      {review.product.name}
                    </Link>
                  ) : (
                    <span>{review.product.name}</span>
                  )}
                  {canReadCatalog ? (
                    <>
                      {" "}
                      (
                      <Link href={`/admin/catalogo/${review.product.id}`} className="underline">
                        catálogo
                      </Link>
                      )
                    </>
                  ) : null}{" "}
                  ·{" "}
                  {canReadOrders ? (
                    <Link
                      href={`/admin/pedidos/${review.orderItem.order.id}`}
                      className="underline"
                    >
                      {review.orderItem.order.orderNumber}
                    </Link>
                  ) : (
                    review.orderItem.order.orderNumber
                  )}{" "}
                  · {dateFormatter.format(review.createdAt)}
                </p>
              </div>
              <p className="text-sm whitespace-pre-wrap">{review.body}</p>
              <p className="text-sm text-muted-foreground">
                Nombre público: {review.authorDisplayName}
              </p>
              {review.moderationNote ? (
                <p className="text-sm">Nota previa: {review.moderationNote}</p>
              ) : null}
              {canWrite ? (
                <ReviewModerationForm
                  id={review.id}
                  expectedUpdatedAt={review.updatedAt.toISOString()}
                  currentStatus={review.status}
                  currentFeatured={review.featured}
                />
              ) : null}
            </article>
          ))}
        </section>
      )}
      {result.total > 0 ? (
        <nav
          aria-label="Paginación de reseñas"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-muted-foreground">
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
