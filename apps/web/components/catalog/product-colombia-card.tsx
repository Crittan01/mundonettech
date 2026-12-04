import type { ResolvedPaymentMethodsConfig } from "@mundonettech/cms";
import { MessageCircle, RotateCcw, ScanBarcode, ShieldCheck, Truck } from "lucide-react";
import Link from "next/link";

import { PaymentMethodBadges } from "@/components/layout/payment-method-badges";

const retractLabels = {
  STANDARD: "Derecho de retracto estándar (5 días hábiles · Ley 1480)",
  LEGAL_EXCEPTION_REVIEW: "Sujeto a revisión de excepción legal (Ley 1480)",
} as const;

export function ProductColombiaCard({
  authenticityLabel,
  warrantyMonths,
  retractPolicy,
  trackSerial,
  paymentMethods,
  codEnabled,
  daneCoverageText,
  deliveryPromiseText,
  whatsappProductHref,
}: {
  readonly authenticityLabel: string;
  readonly warrantyMonths: number;
  readonly retractPolicy: "STANDARD" | "LEGAL_EXCEPTION_REVIEW";
  readonly trackSerial: boolean;
  readonly paymentMethods: ResolvedPaymentMethodsConfig;
  readonly codEnabled: boolean;
  readonly daneCoverageText: string;
  readonly deliveryPromiseText?: string;
  readonly whatsappProductHref: string | null;
}) {
  return (
    <section
      data-testid="pdp-colombia-card"
      aria-labelledby="pdp-colombia-title"
      className="mnt-store-surface space-y-4 rounded-[22px] border border-border/80 p-4 sm:p-5"
    >
      <h2 id="pdp-colombia-title" className="sr-only">
        Medios de pago, envío y garantías en Colombia
      </h2>

      <PaymentMethodBadges methods={paymentMethods} codEnabled={codEnabled} variant="on-light" />

      <ul
        aria-label="Garantías y respaldo de tu compra"
        className="space-y-2.5 border-t border-border/80 pt-3.5 text-xs leading-5 text-muted-foreground"
      >
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">{authenticityLabel}:</strong> garantía
            de {warrantyMonths} {warrantyMonths === 1 ? "mes" : "meses"}
            {trackSerial ? " · Control individual por Serial / IMEI" : ""}.{" "}
            <Link
              href="/legal/garantias"
              className="font-semibold text-primary underline underline-offset-4"
            >
              Ver garantía
            </Link>
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Cambios y retracto:</strong>{" "}
            {retractLabels[retractPolicy]}.{" "}
            <Link
              href="/legal/retracto-y-devoluciones"
              className="font-semibold text-primary underline underline-offset-4"
            >
              Ver política
            </Link>
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          {trackSerial ? (
            <ScanBarcode className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          )}
          <span>
            <strong className="font-semibold text-foreground">Despacho verificado:</strong>{" "}
            {daneCoverageText}
            {deliveryPromiseText ? ` · ${deliveryPromiseText}` : ""}
          </span>
        </li>
      </ul>

      {whatsappProductHref ? (
        <div className="border-t border-border/80 pt-3.5">
          <a
            href={whatsappProductHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pdp-whatsapp-link"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-border bg-studio-canvas px-4 text-sm font-semibold text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:bg-card hover:text-primary focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
          >
            <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>Consultar este producto por WhatsApp</span>
            <span className="sr-only"> (se abre en una nueva pestaña)</span>
          </a>
        </div>
      ) : null}
    </section>
  );
}
