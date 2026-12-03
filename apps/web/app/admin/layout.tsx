import { Suspense, type ReactNode } from "react";

export const instant = false;

export default function AdminRootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <Suspense
      fallback={
        <main className="mnt-obsidian-frame flex min-h-screen items-center justify-center bg-studio-frame px-6 text-brand-surface-foreground">
          <p role="status" className="text-sm text-brand-surface-muted">
            Verificando sesión administrativa…
          </p>
        </main>
      }
    >
      {children}
    </Suspense>
  );
}
