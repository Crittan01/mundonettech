export function AdminPageLoading() {
  return (
    <div className="space-y-6" role="status" aria-live="polite" aria-label="Cargando panel">
      {/* Compact Editorial Header Skeleton */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-full min-w-0 space-y-2">
          <div className="mnt-shimmer h-3.5 w-28 rounded-full bg-secondary" />
          <div className="mnt-shimmer h-8 w-64 max-w-full rounded-xl bg-secondary" />
          <div className="mnt-shimmer h-4 w-96 max-w-full rounded-full bg-secondary/80" />
        </div>
        <div className="mnt-shimmer h-10 w-44 rounded-full bg-secondary" />
      </div>

      {/* Asymmetric KPI Bento Strip (1 Obsidian Hero + 3 Light Cards) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="mnt-obsidian-hero-card mnt-shimmer mnt-shimmer-dark h-32 rounded-[22px] border p-5">
          <div className="h-3 w-24 rounded-full bg-studio-frame-border/80" />
          <div className="mt-4 h-7 w-36 rounded-lg bg-studio-frame-border/70" />
          <div className="mt-4 h-3 w-32 rounded-full bg-studio-frame-border/50" />
        </div>
        <div className="mnt-admin-surface mnt-shimmer h-32 rounded-[22px] border border-border/75 bg-card p-5">
          <div className="h-3 w-24 rounded-full bg-secondary" />
          <div className="mt-4 h-7 w-28 rounded-lg bg-secondary" />
          <div className="mt-4 h-3 w-36 rounded-full bg-secondary/80" />
        </div>
        <div className="mnt-admin-surface mnt-shimmer h-32 rounded-[22px] border border-border/75 bg-card p-5">
          <div className="h-3 w-28 rounded-full bg-secondary" />
          <div className="mt-4 h-7 w-24 rounded-lg bg-secondary" />
          <div className="mt-4 h-3 w-32 rounded-full bg-secondary/80" />
        </div>
        <div className="mnt-admin-surface mnt-shimmer h-32 rounded-[22px] border border-border/75 bg-card p-5">
          <div className="h-3 w-24 rounded-full bg-secondary" />
          <div className="mt-4 h-7 w-28 rounded-lg bg-secondary" />
          <div className="mt-4 h-3 w-28 rounded-full bg-secondary/80" />
        </div>
      </div>

      {/* Bento 8 / 4 Content Skeleton */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="mnt-admin-surface mnt-shimmer h-72 rounded-[22px] border border-border/75 bg-card xl:col-span-8" />
        <div className="mnt-admin-surface mnt-shimmer h-72 rounded-[22px] border border-border/75 bg-card xl:col-span-4" />
      </div>
    </div>
  );
}
