export function AdminPageLoading() {
  return (
    <div className="space-y-5" role="status" aria-live="polite" aria-label="Cargando panel">
      {/* Header Card Skeleton */}
      <div className="rounded-xl border border-border/80 bg-card px-4 py-4 shadow-2xs sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="mnt-shimmer size-10 shrink-0 rounded-xl bg-secondary sm:size-11" />
            <div className="max-w-full min-w-0 space-y-2">
              <div className="mnt-shimmer h-3 w-24 rounded-md bg-secondary" />
              <div className="mnt-shimmer h-7 w-56 max-w-full rounded-lg bg-secondary" />
              <div className="mnt-shimmer h-4 w-80 max-w-full rounded-md bg-secondary/80" />
            </div>
          </div>
          <div className="mnt-shimmer h-9 w-36 rounded-lg bg-secondary" />
        </div>
      </div>

      {/* KPI Strip (1 Obsidian Hero + 3 Light Cards) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="mnt-obsidian-hero-card mnt-shimmer mnt-shimmer-dark h-32 rounded-xl border p-5">
          <div className="h-3 w-24 rounded-md bg-studio-frame-border/80" />
          <div className="mt-4 h-7 w-36 rounded-lg bg-studio-frame-border/70" />
          <div className="mt-4 h-3 w-32 rounded-md bg-studio-frame-border/50" />
        </div>
        <div className="mnt-admin-surface mnt-shimmer h-32 rounded-xl border border-border/80 bg-card p-5">
          <div className="h-3 w-24 rounded-md bg-secondary" />
          <div className="mt-4 h-7 w-28 rounded-lg bg-secondary" />
          <div className="mt-4 h-3 w-36 rounded-md bg-secondary/80" />
        </div>
        <div className="mnt-admin-surface mnt-shimmer h-32 rounded-xl border border-border/80 bg-card p-5">
          <div className="h-3 w-28 rounded-md bg-secondary" />
          <div className="mt-4 h-7 w-24 rounded-lg bg-secondary" />
          <div className="mt-4 h-3 w-32 rounded-md bg-secondary/80" />
        </div>
        <div className="mnt-admin-surface mnt-shimmer h-32 rounded-xl border border-border/80 bg-card p-5">
          <div className="h-3 w-24 rounded-md bg-secondary" />
          <div className="mt-4 h-7 w-28 rounded-lg bg-secondary" />
          <div className="mt-4 h-3 w-28 rounded-md bg-secondary/80" />
        </div>
      </div>

      {/* Main Content Skeleton */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="mnt-admin-surface mnt-shimmer h-68 rounded-xl border border-border/80 bg-card xl:col-span-8" />
        <div className="mnt-admin-surface mnt-shimmer h-68 rounded-xl border border-border/80 bg-card xl:col-span-4" />
      </div>
    </div>
  );
}
