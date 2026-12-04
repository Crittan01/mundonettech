import type { ConsentPurpose } from "@mundonettech/db";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";

import { AnonymizeAccountForm } from "@/components/account/account-forms";
import { accountService } from "@/lib/account";
import { requireCustomerPage } from "@/lib/security/customer-auth";

export const metadata = {
  title: "Privacidad y eliminación de cuenta",
  robots: { index: false, follow: false, nocache: true },
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const purposeLabels: Record<ConsentPurpose, string> = {
  DATA_PROCESSING: "Tratamiento de datos contractuales",
  FUNCTIONAL: "Cookies y preferencias funcionales",
  MARKETING_EMAIL: "Comunicaciones comerciales por correo",
  MARKETING_SMS: "Comunicaciones comerciales por SMS",
  ANALYTICS: "Analítica opcional",
  ADVERTISING: "Publicidad y atribución mediante Meta",
};
const consentStatusLabels: Record<string, string> = {
  GRANTED: "Otorgado",
  REVOKED: "Revocado",
};
const consentSourceLabels: Record<string, string> = {
  "customer-account": "Mi cuenta",
  "customer-anonymization": "Anonimización de cuenta",
  checkout: "Proceso de compra",
  "storefront-b2b": "Formulario empresarial B2B",
  "admin-crm": "Gestión administrativa CRM",
  "cookie-banner": "Banner de cookies",
  "cookie-modal": "Preferencias de cookies",
  "cookie-legal-page": "Página legal de cookies",
  "newsletter:footer": "Boletín en pie de página",
  "newsletter:home": "Boletín en inicio",
  "newsletter:promo": "Boletín promocional",
  "newsletter:one_click_unsubscribe": "Baja del boletín en 1 clic",
  "newsletter:admin_unsubscribe": "Baja administrativa del boletín",
  "crm-retention-suppression": "Supresión por política de retención",
};

export default async function PrivacyPage() {
  const { profile } = await requireCustomerPage();
  const account = await accountService().getProfile(profile.id);
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Privacidad y eliminación</h1>
          <p className="max-w-3xl text-muted-foreground">
            Consulta el historial reciente de consentimientos y ejerce la supresión o anonimización
            de tus datos conforme a la Ley 1581.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-xs">
          <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
          <span>Ley 1581 · Hábeas Data</span>
        </span>
      </header>
      <section aria-labelledby="consent-history" className="space-y-4">
        <h2 id="consent-history" className="text-2xl font-semibold">
          Consentimientos recientes
        </h2>
        {account.consents.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-5 text-muted-foreground shadow-xs">
            No hay eventos de consentimiento para mostrar.
          </p>
        ) : (
          <ol className="space-y-3">
            {account.consents.map((consent) => (
              <li
                key={consent.id}
                className="mnt-store-surface flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border/80 p-4 text-sm"
              >
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-foreground">
                    {purposeLabels[consent.purpose] ?? consent.purpose} · v{consent.policyVersion}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {dateFormatter.format(consent.occurredAt)} ·{" "}
                    {consentSourceLabels[consent.source] ?? consent.source}
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    consent.status === "GRANTED"
                      ? "bg-success text-success-foreground"
                      : "border border-border bg-secondary text-secondary-foreground"
                  }`}
                >
                  {consentStatusLabels[consent.status] ?? consent.status}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-sm text-muted-foreground">
          Los eventos son inmutables (solo admiten nuevos registros) para conservar evidencia legal.{" "}
          <Link
            href="/legal/tratamiento-datos-personales"
            className="font-medium text-primary underline underline-offset-4"
          >
            Consulta la política de tratamiento de datos
          </Link>
          .
        </p>
      </section>
      <section aria-labelledby="delete-account" className="space-y-4">
        <h2 id="delete-account" className="text-2xl font-semibold">
          Anonimizar cuenta
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Debes usar o resolver primero cualquier saldo de crédito a favor; al continuar renunciarás
          de forma trazada a tus puntos disponibles. Las direcciones y preferencias se eliminan; los
          pedidos conservan solo la información financiera y los documentos legalmente exigidos,
          disociados de tus identificadores personales.
        </p>
        <AnonymizeAccountForm />
      </section>
    </div>
  );
}
