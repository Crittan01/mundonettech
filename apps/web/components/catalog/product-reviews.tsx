import { BadgeCheck, Star } from "lucide-react";
import Link from "next/link";

import { PdpReviewForm, type EligiblePdpReviewItem } from "@/components/catalog/pdp-review-form";
import type { getPublicReviews } from "@/lib/reviews";

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "long",
});

type PublicReviewsData = Awaited<ReturnType<typeof getPublicReviews>>;

export function ProductReviews({
  slug,
  reviews,
  variantId,
  hasActiveCursor = false,
  eligibleItems = [],
  alreadyReviewedCount = 0,
  isAuthenticated = false,
  customerDisplayName = "",
}: {
  readonly slug: string;
  readonly reviews: PublicReviewsData;
  readonly variantId: string | undefined;
  readonly hasActiveCursor?: boolean;
  readonly eligibleItems?: readonly EligiblePdpReviewItem[];
  readonly alreadyReviewedCount?: number;
  readonly isAuthenticated?: boolean;
  readonly customerDisplayName?: string;
}) {
  const nextQuery = new URLSearchParams();
  if (variantId) nextQuery.set("variant", variantId);
  if (reviews.nextCursor) nextQuery.set("reviewCursor", reviews.nextCursor);
  const returnPath = `/producto/${slug}${variantId ? `?variant=${encodeURIComponent(variantId)}` : ""}`;
  const firstPageHref = `${returnPath}#resenas`;

  if (reviews.count === 0 && eligibleItems.length === 0 && alreadyReviewedCount === 0) {
    return (
      <section
        aria-labelledby="reviews-public-title"
        id="resenas"
        data-testid="pdp-reviews-empty-row"
        className="border-t border-border pt-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 id="reviews-public-title" className="text-base font-bold text-foreground">
              Reseñas (0)
            </h2>
            <p className="text-xs text-muted-foreground">
              Aún sin reseñas · Solo compras verificadas
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold">
            {isAuthenticated ? (
              <Link
                href="/mi-cuenta/pedidos"
                className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                Mis pedidos
              </Link>
            ) : (
              <>
                <Link
                  href={`/ingresar?next=${encodeURIComponent(returnPath)}`}
                  className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Iniciar sesión
                </Link>
                <Link
                  href="/rastrear"
                  className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4 outline-hidden hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Rastrear pedido
                </Link>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="reviews-public-title" id="resenas" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="reviews-public-title" className="text-xl font-bold tracking-tight sm:text-2xl">
            Reseñas verificadas
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {reviews.count === 0
              ? "Comparte tu experiencia con esta compra entregada."
              : `${reviews.averageRating?.toFixed(1)} de 5 en ${reviews.count} ${reviews.count === 1 ? "reseña" : "reseñas"} de compras entregadas.`}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-3 py-1 text-xs font-semibold text-foreground">
          <BadgeCheck className="size-3.5 text-primary" aria-hidden="true" />
          <span>100 % compras verificadas</span>
        </span>
      </div>

      {reviews.count > 0 && reviews.averageRating !== null ? (
        <div
          data-testid="pdp-reviews-histogram"
          className="mnt-store-surface grid gap-5 rounded-[22px] border border-border/80 p-5 lg:grid-cols-[240px_minmax(0,1fr)]"
        >
          <div className="mnt-obsidian-hero-card flex flex-col justify-center rounded-2xl border p-4 text-brand-surface-foreground">
            <p className="text-xs font-semibold tracking-widest text-brand-cyan uppercase">
              Calificación promedio
            </p>
            <p className="mt-1.5 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">
              {reviews.averageRating.toFixed(1)}
              <span className="text-base font-medium text-brand-surface-muted"> / 5</span>
            </p>
            <div
              className="mt-1.5 inline-flex items-center gap-1 text-brand-cyan"
              aria-hidden="true"
            >
              {[1, 2, 3, 4, 5].map((index) => (
                <Star
                  key={index}
                  className={`size-4 ${index <= Math.round(reviews.averageRating ?? 0) ? "fill-current" : "text-studio-frame-border"}`}
                  strokeWidth={1.8}
                />
              ))}
            </div>
            <p className="mt-2 text-xs text-brand-surface-muted tabular-nums">
              Basado en {reviews.count}{" "}
              {reviews.count === 1 ? "compra entregada" : "compras entregadas"}
            </p>
          </div>

          <ul
            aria-label="Distribución de calificaciones"
            className="flex flex-col justify-center space-y-2"
          >
            {reviews.distribution.map((row, index) => (
              <li key={row.rating} className="flex items-center gap-3 text-xs">
                <span className="w-20 shrink-0 font-semibold text-foreground tabular-nums">
                  {row.rating} {row.rating === 1 ? "estrella" : "estrellas"}
                </span>
                <div
                  aria-hidden="true"
                  className="h-2 flex-1 overflow-hidden rounded-full bg-studio-canvas"
                >
                  <div
                    className={`mnt-bar-grow h-full rounded-full bg-primary ${
                      index === 0
                        ? "mnt-stagger-1"
                        : index === 1
                          ? "mnt-stagger-2"
                          : index === 2
                            ? "mnt-stagger-3"
                            : index === 3
                              ? "mnt-stagger-4"
                              : "mnt-stagger-5"
                    }`}
                    style={{ width: `${row.percentage}%` }}
                  />
                </div>
                <span className="w-16 shrink-0 text-right font-mono text-muted-foreground tabular-nums">
                  {row.count} ({row.percentage}%)
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {eligibleItems.length > 0 ? (
        <PdpReviewForm eligibleItems={eligibleItems} defaultDisplayName={customerDisplayName} />
      ) : alreadyReviewedCount > 0 ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-secondary/40 p-4 text-sm text-muted-foreground"
        >
          Ya enviaste tu reseña verificada para este producto. Gracias por compartir tu experiencia.
        </p>
      ) : (
        <div
          data-testid="pdp-review-verified-policy"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs"
        >
          <p className="text-muted-foreground">
            {isAuthenticated
              ? "Solo puedes publicar reseñas sobre unidades ya entregadas en tus pedidos."
              : "Solo clientes con compra entregada pueden publicar una reseña verificada."}
          </p>
          <div className="flex flex-wrap gap-3 font-semibold">
            {isAuthenticated ? (
              <Link href="/mi-cuenta/pedidos" className="text-primary underline underline-offset-4">
                Ver mis pedidos
              </Link>
            ) : (
              <>
                <Link
                  href={`/ingresar?next=${encodeURIComponent(returnPath)}`}
                  className="text-primary underline underline-offset-4"
                >
                  Iniciar sesión
                </Link>
                <Link href="/rastrear" className="text-primary underline underline-offset-4">
                  Rastrear pedido (invitado)
                </Link>
              </>
            )}
          </div>
        </div>
      )}

      {reviews.items.length ? (
        <ol
          data-testid="pdp-reviews-track"
          tabIndex={0}
          aria-label="Reseñas de clientes verificados"
          className="mnt-scrollbar-none flex w-full max-w-full min-w-0 snap-x snap-mandatory gap-3.5 overflow-x-auto overscroll-x-contain pb-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring lg:grid lg:grid-cols-2 lg:gap-4 lg:overflow-visible lg:pb-0"
        >
          {reviews.items.map((review) => (
            <li
              key={review.id}
              className="w-[82%] max-w-[320px] shrink-0 snap-start sm:w-[48%] sm:max-w-[360px] lg:w-auto lg:max-w-none"
            >
              <article className="flex h-full flex-col rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-foreground">{review.title}</h3>
                  <div className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-flex items-center gap-0.5 text-warning"
                      aria-hidden="true"
                    >
                      {[1, 2, 3, 4, 5].map((index) => (
                        <Star
                          key={index}
                          className={`size-3.5 ${index <= review.rating ? "fill-current" : "text-border"}`}
                          strokeWidth={1.8}
                        />
                      ))}
                    </span>
                    <p
                      aria-label={`${review.rating} de 5`}
                      className="font-mono text-xs font-semibold tabular-nums"
                    >
                      {review.rating}/5
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 text-sm leading-6 break-words whitespace-pre-wrap text-foreground">
                  {review.body}
                </p>
                <footer className="mt-auto pt-3.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{review.authorDisplayName}</span> ·
                  compra verificada · {dateFormatter.format(review.createdAt)}
                </footer>
              </article>
            </li>
          ))}
        </ol>
      ) : null}

      {hasActiveCursor || reviews.nextCursor ? (
        <div className="flex flex-wrap gap-3">
          {hasActiveCursor ? (
            <Link
              href={firstPageHref}
              className="inline-flex min-h-11 items-center rounded-md border border-input px-4 py-2 text-sm font-medium outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Volver a las primeras reseñas
            </Link>
          ) : null}
          {reviews.nextCursor ? (
            <Link
              href={`/producto/${slug}?${nextQuery.toString()}#resenas`}
              className="inline-flex min-h-11 items-center rounded-md border border-input px-4 py-2 text-sm font-medium outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Ver siguiente página de reseñas
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
