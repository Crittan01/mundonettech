export function StorefrontLoadingView({
  message = "Cargando el contenido de la tienda…",
}: {
  readonly message?: string;
}) {
  return (
    <section
      className="min-h-[75vh] space-y-8 py-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="mnt-shimmer mnt-shimmer-dark rounded-[26px] border border-studio-frame-border bg-studio-frame p-8">
        <div className="h-3 w-32 rounded-full bg-studio-frame-elevated" />
        <div className="mt-4 h-9 w-2/3 max-w-lg rounded-xl bg-studio-frame-elevated" />
        <div className="mt-3 h-4 w-1/2 max-w-md rounded-lg bg-studio-frame-elevated/80" />
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="mnt-shimmer overflow-hidden rounded-[22px] border border-border/80 bg-card p-5"
          >
            <div className="aspect-[4/3] rounded-2xl bg-studio-canvas" />
            <div className="mt-4 h-3 w-20 rounded-full bg-secondary" />
            <div className="mt-2 h-5 w-4/5 rounded-lg bg-secondary" />
            <div className="mt-4 h-6 w-28 rounded-lg bg-secondary" />
          </div>
        ))}
      </div>

      <p className="text-center text-sm text-muted-foreground">{message}</p>
    </section>
  );
}
