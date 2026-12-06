import { ArrowUpRight, BadgeCheck, ShieldCheck, Star } from "lucide-react";
import Link from "next/link";

const reviewDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
});

export interface VerifiedHomeReviewItem {
  readonly id: string;
  readonly rating: number;
  readonly title: string;
  readonly body: string;
  readonly authorDisplayName: string;
  readonly featured: boolean;
  readonly createdAt: string;
  readonly productSlug: string;
  readonly productName: string;
  readonly brandName: string;
}

export interface VerifiedHomeReviewsData {
  readonly mode: "featured" | "top_rated";
  readonly totalPublishedCount: number;
  readonly overallAverageRating: number | null;
  readonly items: readonly VerifiedHomeReviewItem[];
}

function StarRow({ rating }: { readonly rating: number }) {
  return (
    <div
      role="img"
      className="inline-flex items-center gap-0.5 text-warning"
      aria-label={`${rating} de 5 estrellas`}
    >
      {[1, 2, 3, 4, 5].map((index) => (
        <Star
          key={index}
          className={`size-4 ${index <= rating ? "fill-current" : "text-border"}`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function VerifiedReviewsSection({ data }: { readonly data: VerifiedHomeReviewsData }) {
  return (
    <section
      aria-labelledby="home-verified-reviews"
      className="space-y-6"
      data-testid="home-verified-reviews"
      data-reviews-mode={data.mode}
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-5">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-widest text-primary uppercase">
            <BadgeCheck className="size-4" aria-hidden="true" />
            100 % compra verificada
          </p>
          <h2
            id="home-verified-reviews"
            className="mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl"
          >
            Reseñas de clientes verificados
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Cada opinión corresponde a una orden entregada y moderada antes de publicarse.
          </p>
        </div>

        {data.totalPublishedCount > 0 && data.overallAverageRating !== null ? (
          <div className="inline-flex items-center gap-3 rounded-full border border-studio-frame-border bg-studio-frame px-4 py-2 text-brand-surface-foreground shadow-xs">
            <div className="flex items-center gap-1.5 text-brand-cyan">
              <Star className="size-4 fill-current" aria-hidden="true" />
              <span className="font-mono text-base font-bold text-brand-surface-foreground tabular-nums">
                {data.overallAverageRating.toFixed(1)}
              </span>
            </div>
            <span className="h-4 w-px bg-studio-frame-border" aria-hidden="true" />
            <span className="text-xs font-medium text-brand-surface-muted tabular-nums">
              {data.totalPublishedCount}{" "}
              {data.totalPublishedCount === 1 ? "reseña verificada" : "reseñas verificadas"}
            </span>
          </div>
        ) : null}
      </div>

      {data.items.length > 0 ? (
        <div className="mnt-scrollbar-none -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
          {data.items.map((review) => (
            <article
              key={review.id}
              data-testid="home-review-card"
              data-review-featured={review.featured ? "1" : "0"}
              className="mnt-store-surface flex h-full w-[84vw] max-w-[320px] shrink-0 snap-start flex-col justify-between rounded-[24px] border border-border/80 p-5 text-card-foreground sm:w-auto sm:max-w-none sm:p-6 hover-fine:hover:-translate-y-0.5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <StarRow rating={review.rating} />
                  <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-card px-2.5 py-0.5 text-[11px] font-semibold text-success">
                    <ShieldCheck className="size-3" aria-hidden="true" />
                    Compra verificada
                  </span>
                </div>
                <h3 className="text-base font-semibold text-foreground">{review.title}</h3>
                <p className="line-clamp-4 text-sm leading-6 text-muted-foreground">
                  {review.body}
                </p>
              </div>

              <div className="mt-5 space-y-2.5 border-t border-border/80 pt-4">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">{review.authorDisplayName}</span>
                  <time dateTime={review.createdAt}>
                    {reviewDateFormatter.format(new Date(review.createdAt))}
                  </time>
                </div>
                <Link
                  href={`/producto/${review.productSlug}`}
                  prefetch={false}
                  className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-primary outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate">
                    {review.brandName} · {review.productName}
                  </span>
                  <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          <p className="font-semibold text-foreground">
            Reseñas abiertas únicamente tras la entrega verificada
          </p>
          <p className="mt-1.5 leading-6">
            No publicamos opiniones anónimas ni testimonios sin compra. Cuando recibas tu pedido,
            podrás calificar tus productos desde Mi cuenta o con el enlace de tu orden.
          </p>
        </div>
      )}
    </section>
  );
}
