import {
  formatCopCents,
  loyaltyTxnTypeLabels,
  referralRejectionReasonLabels,
  referralStatusLabels,
} from "@mundonettech/core";
import { Award, Coins, Gift, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import {
  AttributeReferralForm,
  CopyReferralValueButton,
  CreateReferralCodeForm,
} from "@/components/account/growth-forms";
import { Input } from "@/components/ui/input";
import { growthService } from "@/lib/growth";
import { getPublicSiteUrl } from "@/lib/integrations";
import { requireCustomerPage } from "@/lib/security/customer-auth";
import { readReferralCode } from "@/lib/security/referral";

export const metadata = {
  title: "Puntos y referidos",
  robots: { index: false, follow: false, nocache: true },
};

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormatter = new Intl.NumberFormat("es-CO");
const codeSchema = z.string().regex(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/i);

function single(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

function buildBenefitsHref(params: {
  codigo?: string;
  movimientosPagina?: number;
  referidosPagina?: number;
}): string {
  const query = new URLSearchParams();
  if (params.codigo) query.set("codigo", params.codigo);
  if (params.movimientosPagina && params.movimientosPagina > 1) {
    query.set("movimientosPagina", String(params.movimientosPagina));
  }
  if (params.referidosPagina && params.referidosPagina > 1) {
    query.set("referidosPagina", String(params.referidosPagina));
  }
  const serialized = query.toString();
  return serialized ? `/mi-cuenta/beneficios?${serialized}` : "/mi-cuenta/beneficios";
}

function referralBadgeClasses(status: string): string {
  switch (status) {
    case "QUALIFIED":
    case "REWARDED":
      return "bg-success text-success-foreground";
    case "REJECTED":
    case "EXPIRED":
    case "REVERSED":
      return "bg-destructive text-destructive-foreground";
    default:
      return "bg-warning text-warning-foreground";
  }
}

export default async function BenefitsPage({ searchParams }: PageProps<"/mi-cuenta/beneficios">) {
  const { profile } = await requireCustomerPage();
  const raw = await searchParams;
  const parsedCode = codeSchema.safeParse(single(raw.codigo).trim());
  const requestedTxnPage = parsePositivePage(
    single(raw.movimientosPagina) || single(raw.page) || undefined,
  );
  const requestedReferralPage = parsePositivePage(
    single(raw.referidosPagina) || single(raw.refPage) || undefined,
  );
  const overview = await growthService().getAccountOverview(profile.id, {
    txnPage: requestedTxnPage,
    txnPageSize: 10,
    referralPage: requestedReferralPage,
    referralPageSize: 10,
  });
  const cookieCode = parsedCode.success ? null : await readReferralCode();
  const initialCode = parsedCode.success ? parsedCode.data.toUpperCase() : (cookieCode ?? "");
  const shareUrl = overview.referralCode
    ? `${getPublicSiteUrl()}/referido/${encodeURIComponent(overview.referralCode)}`
    : null;
  const preservedCode = parsedCode.success ? parsedCode.data.toUpperCase() : undefined;

  const referralPagination = overview.pagination.referrals;
  const txnPagination = overview.pagination.txns;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Puntos y referidos</h1>
        <p className="max-w-3xl text-muted-foreground">
          Consulta movimientos confirmados y comparte tu código. Las recompensas se otorgan solo
          sobre compras pagadas elegibles y se reversan proporcionalmente con reembolsos y
          anulaciones.
        </p>
      </header>
      {!parsedCode.success && single(raw.codigo) ? (
        <p role="alert" className="rounded-xl border border-destructive bg-card p-4 text-sm">
          El enlace de referido no contiene un código válido. Puedes ingresarlo manualmente.
        </p>
      ) : null}
      <section aria-label="Resumen de puntos y referidos" className="grid gap-4 sm:grid-cols-3">
        <div className="mnt-obsidian-hero-card rounded-[22px] border p-5 text-brand-surface-foreground">
          <div className="flex items-center justify-between gap-2 text-sm text-brand-surface-muted">
            <h2>Puntos disponibles</h2>
            <Coins className="size-4 text-brand-cyan" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold tracking-tight text-brand-surface-foreground tabular-nums">
            {numberFormatter.format(overview.loyaltyPoints)}
          </p>
        </div>
        <div className="mnt-store-surface rounded-[22px] border border-border/80 p-5">
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <h2>Acumulación</h2>
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 font-semibold tabular-nums">
            1 punto por cada {formatCopCents(overview.earnUnitCents)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Neto de descuentos, sin IVA ni flete.
          </p>
        </div>
        <div className="mnt-store-surface rounded-[22px] border border-border/80 p-5">
          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <h2>Bono por referido</h2>
            <Gift className="size-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 font-semibold tabular-nums">
            {numberFormatter.format(overview.referralPoints)} puntos para cada parte
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Primera compra pagada que alcance el mínimo de acumulación.
          </p>
        </div>
      </section>

      <section aria-labelledby="share-title" className="space-y-4">
        <h2 id="share-title" className="text-2xl font-semibold">
          Tu código de referidos
        </h2>
        {overview.referralCode && shareUrl ? (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  Código único
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-wider break-all text-foreground">
                  {overview.referralCode}
                </p>
              </div>
              <CopyReferralValueButton
                value={overview.referralCode}
                label="Copiar código"
                copiedAnnouncement="Código de referidos copiado al portapapeles."
                testId="copy-referral-code"
              />
            </div>
            <div className="space-y-2 border-t border-border/70 pt-4">
              <label htmlFor="share-url" className="text-sm font-medium">
                Enlace para compartir
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  id="share-url"
                  readOnly
                  value={shareUrl}
                  className="font-mono text-base sm:text-xs"
                />
                <CopyReferralValueButton
                  value={shareUrl}
                  label="Copiar enlace"
                  copiedAnnouncement="Enlace de referido copiado al portapapeles."
                  testId="copy-referral-url"
                />
              </div>
            </div>
          </div>
        ) : overview.referralCodeDisabled ? (
          <div className="space-y-2 rounded-2xl border border-border bg-card p-5 shadow-xs">
            <p className="text-sm font-medium text-foreground">
              Tu código de referidos está desactivado
            </p>
            <p className="text-sm text-muted-foreground">
              No admite nuevas atribuciones ni puede regenerarse desde esta pantalla. Si necesitas
              revisión, radica una consulta en{" "}
              <Link href="/mi-cuenta/soporte" className="text-primary underline underline-offset-4">
                soporte y PQR
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs">
            <p className="text-sm text-muted-foreground">
              Aún no has generado tu código. La creación es única y quedará asociada a tu cuenta.
            </p>
            <CreateReferralCodeForm />
          </div>
        )}
      </section>

      <section aria-labelledby="received-title" className="space-y-4">
        <h2 id="received-title" className="text-2xl font-semibold">
          ¿Te refirieron?
        </h2>
        {overview.referralReceived ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 text-sm shadow-xs">
            <p>
              Estado de tu atribución: {referralStatusLabels[overview.referralReceived.status]}
              {overview.referralReceived.rejectionReason
                ? ` · ${referralRejectionReasonLabels[overview.referralReceived.rejectionReason]}`
                : ""}
              {overview.referralReceived.orderNumber
                ? ` · Pedido ${overview.referralReceived.orderNumber}`
                : ""}
              .
            </p>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${referralBadgeClasses(overview.referralReceived.status)}`}
            >
              <Award className="size-3.5" aria-hidden="true" />
              <span>{referralStatusLabels[overview.referralReceived.status]}</span>
            </span>
          </div>
        ) : (
          <AttributeReferralForm initialCode={initialCode} />
        )}
      </section>

      <section aria-labelledby="made-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="made-title" className="text-2xl font-semibold">
            Referidos compartidos
          </h2>
          {referralPagination.total > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground tabular-nums">
              <Users className="size-3.5 text-primary" aria-hidden="true" />
              <span>
                {numberFormatter.format(referralPagination.total)}{" "}
                {referralPagination.total === 1 ? "referido" : "referidos"}
              </span>
            </span>
          ) : null}
        </div>
        {referralPagination.total === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground shadow-xs">
            Todavía no hay cuentas con tu código atribuido.
          </p>
        ) : (
          <>
            <ul className="space-y-3">
              {overview.referralsMade.map((referral) => (
                <li
                  key={referral.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-xs"
                >
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${referralBadgeClasses(referral.status)}`}
                  >
                    {referralStatusLabels[referral.status]}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {dateFormatter.format(referral.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
            <nav
              aria-label="Paginación de referidos"
              className="flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <span className="text-muted-foreground tabular-nums">
                Página {referralPagination.page} de {referralPagination.totalPages} ·{" "}
                {numberFormatter.format(referralPagination.total)}{" "}
                {referralPagination.total === 1 ? "referido" : "referidos"}
              </span>
              <div className="flex flex-wrap gap-3">
                {referralPagination.page > 1 ? (
                  <Link
                    href={buildBenefitsHref({
                      ...(preservedCode ? { codigo: preservedCode } : {}),
                      movimientosPagina: txnPagination.page,
                      referidosPagina: referralPagination.page - 1,
                    })}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-1.5 font-medium transition-colors hover:border-primary/60 hover:bg-studio-canvas hover:text-primary"
                  >
                    Página anterior
                  </Link>
                ) : null}
                {referralPagination.page < referralPagination.totalPages ? (
                  <Link
                    href={buildBenefitsHref({
                      ...(preservedCode ? { codigo: preservedCode } : {}),
                      movimientosPagina: txnPagination.page,
                      referidosPagina: referralPagination.page + 1,
                    })}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-1.5 font-medium transition-colors hover:border-primary/60 hover:bg-studio-canvas hover:text-primary"
                  >
                    Siguiente página
                  </Link>
                ) : null}
              </div>
            </nav>
          </>
        )}
      </section>

      <section aria-labelledby="ledger-title" className="space-y-4">
        <h2 id="ledger-title" className="text-2xl font-semibold">
          Movimientos de puntos
        </h2>
        {txnPagination.total === 0 ? (
          <p className="mnt-store-surface rounded-[22px] border border-border/80 p-5 text-sm text-muted-foreground">
            Aún no tienes movimientos. Los puntos aparecerán cuando se confirme el pago completo de
            una compra elegible.
          </p>
        ) : (
          <>
            <div
              role="region"
              aria-label="Tabla de historial de puntos y reversas"
              tabIndex={0}
              className="mnt-store-surface overflow-x-auto rounded-[22px] border border-border/80 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <table className="w-full min-w-[42rem] text-left text-sm">
                <caption className="sr-only">Historial de puntos y reversas</caption>
                <thead className="border-b border-border bg-studio-canvas">
                  <tr>
                    <th scope="col" className="p-4">
                      Fecha
                    </th>
                    <th scope="col" className="p-4">
                      Movimiento
                    </th>
                    <th scope="col" className="p-4">
                      Pedido
                    </th>
                    <th scope="col" className="p-4 text-right">
                      Puntos
                    </th>
                    <th scope="col" className="p-4 text-right">
                      Saldo
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {overview.ledger.map((entry) => (
                    <tr key={entry.id} className="border-b border-border last:border-0">
                      <td className="p-4 tabular-nums">{dateFormatter.format(entry.createdAt)}</td>
                      <td className="p-4">{loyaltyTxnTypeLabels[entry.type]}</td>
                      <td className="p-4 font-mono text-xs">{entry.orderNumber ?? "—"}</td>
                      <td className="p-4 text-right font-medium tabular-nums">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                            entry.points > 0
                              ? "bg-success text-success-foreground"
                              : entry.points < 0
                                ? "bg-destructive text-destructive-foreground"
                                : "bg-secondary text-secondary-foreground"
                          }`}
                        >
                          {entry.points > 0
                            ? `+${numberFormatter.format(entry.points)}`
                            : numberFormatter.format(entry.points)}
                        </span>
                      </td>
                      <td className="p-4 text-right font-semibold tabular-nums">
                        {numberFormatter.format(entry.balanceAfter)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav
              aria-label="Paginación de movimientos de puntos"
              className="flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <span className="text-muted-foreground tabular-nums">
                Página {txnPagination.page} de {txnPagination.totalPages} ·{" "}
                {numberFormatter.format(txnPagination.total)}{" "}
                {txnPagination.total === 1 ? "movimiento" : "movimientos"}
              </span>
              <div className="flex flex-wrap gap-3">
                {txnPagination.page > 1 ? (
                  <Link
                    href={buildBenefitsHref({
                      ...(preservedCode ? { codigo: preservedCode } : {}),
                      movimientosPagina: txnPagination.page - 1,
                      referidosPagina: referralPagination.page,
                    })}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-1.5 font-medium transition-colors hover:border-primary/60 hover:bg-studio-canvas hover:text-primary"
                  >
                    Página anterior
                  </Link>
                ) : null}
                {txnPagination.page < txnPagination.totalPages ? (
                  <Link
                    href={buildBenefitsHref({
                      ...(preservedCode ? { codigo: preservedCode } : {}),
                      movimientosPagina: txnPagination.page + 1,
                      referidosPagina: referralPagination.page,
                    })}
                    className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 py-1.5 font-medium transition-colors hover:border-primary/60 hover:bg-studio-canvas hover:text-primary"
                  >
                    Siguiente página
                  </Link>
                ) : null}
              </div>
            </nav>
          </>
        )}
      </section>
    </div>
  );
}
