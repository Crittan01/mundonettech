import { ArrowLeft, KeyRound, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { storeConfig } from "@mundonettech/config/store";
import { BrandWordmark } from "@/components/brand/brand-mark";

const storeAuthHighlights = [
  {
    icon: KeyRound,
    title: "Acceso sin fricción con OTP",
    description: "Códigos de un solo uso y recuperación protegida con expiración corta.",
  },
  {
    icon: ShieldCheck,
    title: "Sesiones firmadas y trazables",
    description: "Protección criptográfica para tus pedidos, direcciones, garantías y beneficios.",
  },
  {
    icon: Lock,
    title: "Privacidad bajo Ley 1581",
    description: "Tus datos personales nunca se exponen en enlaces ni en consultas públicas.",
  },
] as const;

const adminAuthHighlights = [
  {
    icon: ShieldCheck,
    title: "Autenticador TOTP aal2 obligatorio",
    description: "Cada sesión operativa exige doble factor y revalidación step-up (≤ 10 min).",
  },
  {
    icon: KeyRound,
    title: "Gobierno RBAC en 3 anillos",
    description: "Mínimo privilegio por rol sobre los 39 módulos, con máscara PII en servidor.",
  },
  {
    icon: Lock,
    title: "Auditoría inmutable y bóveda AES-256-GCM",
    description:
      "Trazabilidad completa de mutaciones administrativas y control contra auto-operaciones.",
  },
] as const;

export function AuthShell({
  title,
  description,
  children,
  footer,
  context = "store",
}: Readonly<{
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
  context?: "store" | "admin";
}>) {
  const isAdmin = context === "admin";
  const highlights = isAdmin ? adminAuthHighlights : storeAuthHighlights;

  return (
    <div
      className={`relative flex min-h-screen flex-col justify-center overflow-hidden px-4 py-10 text-brand-surface-foreground sm:px-6 lg:px-8 ${
        isAdmin ? "mnt-obsidian-frame bg-studio-frame" : "bg-brand-surface"
      }`}
    >
      {/* Animated Ambient Obsidian + Electric Sky Backdrop */}
      <div
        aria-hidden="true"
        className="mnt-auth-grid pointer-events-none absolute inset-0 opacity-60"
      />
      <div
        aria-hidden="true"
        className="mnt-auth-orb-a pointer-events-none absolute -top-28 -left-24 h-[30rem] w-[30rem] rounded-full blur-3xl"
      />
      <div
        aria-hidden="true"
        className="mnt-auth-orb-b pointer-events-none absolute -right-28 -bottom-32 h-[32rem] w-[32rem] rounded-full blur-3xl"
      />

      <a
        href="#auth-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:border focus:border-input focus:bg-background focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring focus:outline-hidden"
      >
        Saltar al contenido principal
      </a>

      <div className="relative z-10 mx-auto grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12">
        {/* Desktop Editorial Security Showcase */}
        <aside
          className={`hidden flex-col justify-between space-y-8 rounded-[26px] border p-9 backdrop-blur-md lg:flex ${
            isAdmin
              ? "border-studio-frame-border bg-studio-frame-elevated/80 shadow-2xl"
              : "border-brand-surface-border bg-brand-surface-elevated/75"
          }`}
        >
          <div className="space-y-6">
            <Link
              href="/"
              className="inline-flex rounded-xl outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
            >
              <BrandWordmark
                variant="on-dark"
                size={38}
                subtitle={isAdmin ? "Consola operativa" : storeConfig.domain}
              />
              <span className="sr-only">, inicio</span>
            </Link>

            <div className="space-y-3">
              <p className="inline-flex items-center gap-2 rounded-full border border-brand-cyan/30 bg-brand-cyan-muted px-3 py-1 text-xs font-semibold tracking-wider text-brand-cyan uppercase">
                <span className="size-1.5 rounded-full bg-brand-cyan" aria-hidden="true" />
                {isAdmin
                  ? "Consola Obsidian · Acceso restringido"
                  : `Acceso seguro ${storeConfig.name}`}
              </p>
              <p className="text-3xl leading-tight font-bold tracking-tight text-brand-surface-foreground">
                {isAdmin
                  ? "Estudio operativo blindado para comercio retail y B2B."
                  : "Identidad protegida para cada compra y operación."}
              </p>
              <p className="text-sm leading-6 text-brand-surface-muted">
                {isAdmin
                  ? "Controla catálogo, pedidos, conciliación Wompi, vigilancia 3.500 UVT y logística con protección criptográfica en tiempo real."
                  : "Gestiona tus pedidos, garantías, direcciones y beneficios con controles criptográficos en tiempo real."}
              </p>
            </div>
          </div>

          <ul className="space-y-4 border-t border-studio-frame-border/80 pt-6">
            {highlights.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-studio-frame-border bg-studio-frame text-brand-cyan">
                    <Icon className="size-4" strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-brand-surface-foreground">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-brand-surface-muted">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Auth Card Column */}
        <div className="mnt-fade-up mx-auto w-full max-w-md lg:max-w-none">
          <header className="mb-7 flex justify-center lg:hidden">
            <Link
              href="/"
              className="rounded-xl outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
            >
              <BrandWordmark
                variant="on-dark"
                size={34}
                subtitle={isAdmin ? "Consola operativa" : storeConfig.domain}
              />
              <span className="sr-only">, inicio</span>
            </Link>
          </header>

          <main id="auth-content" tabIndex={-1} className="outline-hidden">
            <section
              className={`relative overflow-hidden rounded-[26px] border bg-card text-card-foreground shadow-2xl ${
                isAdmin ? "border-brand-surface-foreground/15" : "border-brand-surface-border"
              }`}
            >
              <div
                aria-hidden="true"
                className="h-1 w-full bg-gradient-to-r from-primary via-brand-cyan to-success"
              />
              <div className="p-6 sm:p-8">
                <div className="mb-6 space-y-2">
                  <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[1.65rem]">
                    {title}
                  </h1>
                  <p className="text-sm leading-6 text-muted-foreground">{description}</p>
                </div>
                {children}
              </div>
              {footer ? (
                <div className="border-t border-border bg-secondary/75 px-6 py-4 text-center text-sm text-muted-foreground sm:px-8">
                  {footer}
                </div>
              ) : null}
            </section>
          </main>
        </div>

        <footer className="text-center text-sm lg:col-span-2">
          <Link
            href="/"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-brand-surface-muted underline-offset-4 outline-hidden transition-colors hover:text-brand-cyan hover:underline focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Volver a la tienda</span>
          </Link>
        </footer>
      </div>
    </div>
  );
}
