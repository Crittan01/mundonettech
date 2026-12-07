import { randomUUID } from "node:crypto";

import { buildWhatsAppUrl } from "@mundonettech/cms";
import {
  formatCopCents,
  maskEmail,
  maskIdentifier,
  maskName,
  maskPhone,
  opportunityProposalStatusLabels,
} from "@mundonettech/core";
import { CartStateError } from "@mundonettech/db";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileText,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { ProposalAcceptanceForm } from "@/components/b2b/proposal-acceptance-form";
import { b2bService, hashProposalToken, receiptTokenForProposal } from "@/lib/b2b";
import { orderService } from "@/lib/checkout";
import { getStorefrontPublicSettings } from "@/lib/storefront";

const dateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "long",
  timeStyle: "short",
});

export async function generateMetadata() {
  return {
    title: "Propuesta comercial",
    robots: { index: false, follow: false, nocache: true, noarchive: true },
  };
}

export default async function ProposalPage({ params }: PageProps<"/propuesta/[token]">) {
  await connection();
  const { token } = await params;
  let proposal;
  try {
    proposal = await b2bService().getPublicProposal(hashProposalToken(token));
  } catch (error) {
    if (error instanceof TypeError) notFound();
    throw error;
  }
  if (!proposal) notFound();

  const [preview, storefrontSettings] = await Promise.all([
    proposal.available && proposal.cartId
      ? orderService()
          .preview({ cartId: proposal.cartId })
          .catch((error: unknown) => {
            if (error instanceof CartStateError) return null;
            throw error;
          })
      : Promise.resolve(null),
    getStorefrontPublicSettings(),
  ]);

  const canAccept = Boolean(preview?.cart.canContinue);
  const totalsDiverged = Boolean(
    preview && preview.homeDelivery.totalCents !== proposal.totalCents,
  );
  const maskedContactName = `${maskName(proposal.contact.givenName)} ${maskName(proposal.contact.familyName)}`;
  const maskedEmail = maskEmail(proposal.contact.email);
  const maskedPhone = maskPhone(proposal.contact.phoneE164);
  const maskedTaxId = maskIdentifier(proposal.contact.documentNumber);
  const whatsappB2bHref = buildWhatsAppUrl(
    storefrontSettings.whatsappE164,
    storefrontSettings.whatsapp.b2bMessage,
  );
  const totalDiscountCents = BigInt(proposal.discountCents);
  const effectiveStatus = proposal.unavailableReason ?? proposal.status;
  const heroStatusLabel =
    proposal.available && !preview && effectiveStatus === "SENT"
      ? "No disponible para aceptación"
      : opportunityProposalStatusLabels[effectiveStatus];
  const expiryDateText = dateFormatter.format(new Date(proposal.expiresAt));
  const expirySummary =
    effectiveStatus === "EXPIRED"
      ? `Venció el ${expiryDateText} (hora de Colombia).`
      : effectiveStatus === "SENT"
        ? `Vigente hasta ${expiryDateText} (hora de Colombia).`
        : `Vigencia original hasta ${expiryDateText} (hora de Colombia).`;
  const unavailableHeading =
    proposal.unavailableReason === "EXPIRED"
      ? "Esta propuesta venció"
      : proposal.unavailableReason === "SUPERSEDED"
        ? "Esta versión fue reemplazada"
        : proposal.unavailableReason === "CANCELLED"
          ? "Esta propuesta fue cancelada"
          : "Esta versión no admite aceptación";
  const unavailableDescription =
    proposal.unavailableReason === "EXPIRED"
      ? "El plazo de vigencia expiró y el enlace ya no puede aceptarse. Solicita a tu asesor una versión actualizada."
      : proposal.unavailableReason === "SUPERSEDED"
        ? "Tu asesor emitió una versión más reciente para esta oportunidad. Usa el enlace nuevo para continuar."
        : proposal.unavailableReason === "CANCELLED"
          ? "Esta propuesta fue cancelada comercialmente y no admite confirmación."
          : "Solicita a tu asesor un enlace vigente. No se creó ningún pedido desde esta pantalla.";

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-8">
      <header className="mnt-store-hero relative overflow-hidden rounded-[26px] border border-studio-frame-border p-7 text-brand-surface-foreground sm:p-10 print:border-border print:bg-background print:bg-none print:text-foreground">
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-surface-border bg-brand-cyan-muted px-3 py-1 text-xs font-semibold tracking-wider text-brand-cyan uppercase tabular-nums print:border-border print:bg-transparent print:text-foreground">
                <FileText className="size-3.5" aria-hidden="true" />
                <span>Propuesta comercial · versión {proposal.version}</span>
              </span>
              <span className="inline-flex items-center rounded-full border border-brand-surface-border bg-brand-surface-elevated px-3 py-1 text-xs font-medium text-brand-surface-foreground print:border-border print:bg-transparent print:text-foreground">
                Estado: {heroStatusLabel}
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight break-words sm:text-4xl">
              {proposal.organizationName}
            </h1>
            <p className="inline-flex items-center gap-2 text-sm text-brand-surface-muted print:text-muted-foreground">
              <CalendarClock
                className="size-4 shrink-0 text-brand-cyan print:text-foreground"
                aria-hidden="true"
              />
              <span>{expirySummary}</span>
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 lg:items-end">
            <div className="rounded-2xl border border-brand-surface-border bg-brand-surface-elevated px-5 py-3.5 print:border-border print:bg-transparent">
              <p className="text-xs font-medium tracking-wider text-brand-surface-muted uppercase print:text-muted-foreground">
                Total de la propuesta
              </p>
              <p className="mt-1 text-2xl font-bold text-brand-surface-foreground tabular-nums sm:text-3xl print:text-foreground">
                {formatCopCents(proposal.totalCents)}
              </p>
            </div>
            {whatsappB2bHref ? (
              <a
                href={whatsappB2bHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-brand-cyan/45 bg-brand-cyan-muted px-4 text-xs font-semibold text-brand-cyan outline-hidden transition-colors hover:border-brand-cyan hover:bg-brand-cyan hover:text-brand-cyan-foreground focus-visible:ring-2 focus-visible:ring-brand-cyan print:hidden"
              >
                <MessageCircle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Consultar con asesoría B2B por WhatsApp</span>
                <span className="sr-only"> (se abre en una nueva pestaña)</span>
              </a>
            ) : null}
          </div>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-12 lg:items-start print:block">
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <section
            aria-labelledby="proposal-lines"
            className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs print:overflow-visible print:shadow-none"
          >
            <div className="border-b border-border px-5 py-4 sm:px-6">
              <h2 id="proposal-lines" className="text-lg font-semibold">
                Detalle de la propuesta
              </h2>
            </div>
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabla de ítems de la propuesta"
              className="overflow-x-auto outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset print:overflow-visible"
            >
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/40 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    <th scope="col" className="px-5 py-3 sm:px-6">
                      Producto
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Cant.
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Unitario
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      IVA
                    </th>
                    <th scope="col" className="px-5 py-3 text-right sm:px-6">
                      Total línea
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {proposal.items.map((item) => {
                    const itemDiscount = BigInt(item.discountCents);
                    const lineGrossTotalCents = BigInt(item.lineTotalCents) + BigInt(item.taxCents);
                    return (
                      <tr key={item.variantId} className="align-top">
                        <td className="px-5 py-4 sm:px-6">
                          <p className="font-semibold break-words text-foreground">{item.title}</p>
                          <p className="mt-1 font-mono text-xs text-muted-foreground">{item.sku}</p>
                          {itemDiscount > 0n ? (
                            <p className="mt-1 text-xs font-medium text-success tabular-nums">
                              Descuento: −{formatCopCents(itemDiscount)}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-4 text-right font-medium text-foreground tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="px-4 py-4 text-right text-muted-foreground tabular-nums">
                          {itemDiscount > 0n ? (
                            <span className="block text-xs text-muted-foreground line-through">
                              {formatCopCents(item.catalogUnitPriceCents)}
                            </span>
                          ) : null}
                          <span className="text-foreground">
                            {formatCopCents(item.unitPriceCents)}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-right text-muted-foreground tabular-nums">
                          {formatCopCents(item.taxCents)}
                        </td>
                        <td className="px-5 py-4 text-right font-semibold text-foreground tabular-nums sm:px-6">
                          {formatCopCents(lineGrossTotalCents)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <dl className="space-y-3 border-t border-border bg-secondary/30 p-5 text-sm sm:p-6">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Subtotal de catálogo</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {formatCopCents(proposal.subtotalCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Descuento comercial</dt>
                <dd
                  className={
                    totalDiscountCents > 0n
                      ? "font-medium text-success tabular-nums"
                      : "font-medium text-foreground tabular-nums"
                  }
                >
                  {totalDiscountCents > 0n
                    ? `−${formatCopCents(totalDiscountCents)}`
                    : formatCopCents(0n)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">
                  Impuestos (
                  {proposal.taxRegime === "RESPONSABLE_IVA"
                    ? "régimen responsable de IVA"
                    : "régimen no responsable de IVA"}
                  )
                </dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {formatCopCents(proposal.taxCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Envío estándar</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {formatCopCents(proposal.shippingCents)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-t border-border pt-3 text-lg font-bold sm:text-xl">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatCopCents(proposal.totalCents)}</dd>
              </div>
            </dl>
          </section>

          {proposal.commercialNotes ? (
            <section
              aria-labelledby="proposal-commercial-notes"
              className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6"
            >
              <h2 id="proposal-commercial-notes" className="text-base font-semibold">
                Condiciones comerciales
              </h2>
              <div className="cms-markdown mt-2 text-sm">
                <p className="break-words whitespace-pre-wrap">{proposal.commercialNotes}</p>
              </div>
            </section>
          ) : null}
        </div>

        <div className="min-w-0 lg:sticky lg:top-28 lg:col-span-5 print:hidden">
          {proposal.status === "CONVERTED" ? (
            <section className="rounded-2xl border border-success bg-card p-6 shadow-xs sm:p-8">
              <div className="flex items-start gap-3">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-success/40 bg-secondary text-success">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-xl font-semibold">Propuesta convertida en pedido</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    La aceptación quedó registrada. Consulta el estado actual y el comprobante del
                    pedido en tu recibo.
                  </p>
                  <Link
                    href={`/recibo/${receiptTokenForProposal(token)}`}
                    className="mt-5 inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-semibold text-primary-foreground outline-hidden transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    Abrir recibo del pedido
                  </Link>
                </div>
              </div>
            </section>
          ) : !proposal.available || !preview ? (
            <section
              role="alert"
              className="space-y-4 rounded-2xl border border-warning bg-card p-6 shadow-xs sm:p-8"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold">{unavailableHeading}</h2>
                  <p className="text-sm leading-6 text-muted-foreground">
                    {unavailableDescription}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-sm font-medium">
                <Link
                  href="/empresas"
                  className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Solicitar nueva propuesta B2B
                </Link>
                <Link
                  href="/ayuda"
                  className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Ir al Centro de ayuda
                </Link>
                {whatsappB2bHref ? (
                  <a
                    href={whatsappB2bHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-input bg-secondary px-4 font-semibold text-foreground no-underline outline-hidden transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>Hablar por WhatsApp</span>
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </a>
                ) : null}
              </div>
            </section>
          ) : totalsDiverged ? (
            <section
              role="alert"
              className="space-y-4 rounded-2xl border border-warning bg-card p-6 shadow-xs sm:p-8"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold">
                    Los valores de la propuesta requieren actualización
                  </h2>
                  <p className="text-sm leading-6 text-muted-foreground">
                    Las condiciones vigentes de entrega o impuestos cambiaron respecto al total
                    sellado en esta versión. Solicita a tu asesor comercial una propuesta
                    actualizada; no se creó ningún pedido ni reserva.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-sm font-medium">
                <Link
                  href="/empresas"
                  className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Solicitar nueva propuesta B2B
                </Link>
                <Link
                  href="/ayuda"
                  className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Ir al Centro de ayuda
                </Link>
                {whatsappB2bHref ? (
                  <a
                    href={whatsappB2bHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-input bg-secondary px-4 font-semibold text-foreground no-underline outline-hidden transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>Hablar por WhatsApp</span>
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </a>
                ) : null}
              </div>
            </section>
          ) : !canAccept ? (
            <section
              role="alert"
              className="space-y-4 rounded-2xl border border-warning bg-card p-6 shadow-xs sm:p-8"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold">La disponibilidad cambió</h2>
                  <p className="text-sm leading-6 text-muted-foreground">
                    No hay existencias suficientes para toda la propuesta. Solicita una nueva
                    versión; no se reservó stock ni se creó un pedido.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-sm font-medium">
                <Link
                  href="/empresas"
                  className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Solicitar nueva propuesta B2B
                </Link>
                <Link
                  href="/ayuda"
                  className="text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Ir al Centro de ayuda
                </Link>
                {whatsappB2bHref ? (
                  <a
                    href={whatsappB2bHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-input bg-secondary px-4 font-semibold text-foreground no-underline outline-hidden transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>Hablar por WhatsApp</span>
                    <span className="sr-only"> (se abre en una nueva pestaña)</span>
                  </a>
                ) : null}
              </div>
            </section>
          ) : (
            <section
              aria-labelledby="proposal-acceptance-title"
              className="rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8"
            >
              <div className="mb-6 space-y-3 border-b border-border pb-5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
                  <h2 id="proposal-acceptance-title" className="text-lg font-semibold">
                    Aceptación y firma de propuesta
                  </h2>
                </div>
                <div className="rounded-xl border border-border bg-secondary/40 p-3.5 text-xs break-words text-muted-foreground">
                  <p className="break-words">
                    Contacto registrado: {maskedContactName} · {maskedEmail} · {maskedPhone}
                  </p>
                  <p className="mt-1 break-words">Documento fiscal de la empresa: {maskedTaxId}</p>
                </div>
              </div>
              <ProposalAcceptanceForm
                proposalId={proposal.id}
                token={token}
                reviewFingerprint={preview.homeDelivery.reviewFingerprint}
                submissionId={randomUUID()}
                departments={preview.departments}
                municipalities={preview.municipalities}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
