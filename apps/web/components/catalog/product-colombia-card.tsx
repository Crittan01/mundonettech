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
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs"
    >
      <div className="flex items-center gap-2 border-b border-border/80 pb-3">
        <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <h2 id="pdp-colombia-title" className="text-sm font-bold tracking-wide uppercase">
          Envío, Pago y Garantía Colombia
        </h2>
      </div>

      <ul className="space-y-3 text-xs leading-5 text-muted-foreground">
        <li className="flex items-start gap-2.5">
          <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Cobertura nacional:</strong>{" "}
            {daneCoverageText}
            {deliveryPromiseText ? ` · ${deliveryPromiseText}` : ""}
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">{authenticityLabel}:</strong> garantía
            de {warrantyMonths} {warrantyMonths === 1 ? "mes" : "meses"}.{" "}
            <Link
              href="/legal/garantias"
              className="font-medium text-primary underline underline-offset-4"
            >
              Condiciones de garantía
            </Link>
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Protección al consumidor:</strong>{" "}
            {retractLabels[retractPolicy]}.{" "}
            <Link
              href="/legal/retracto-y-devoluciones"
              className="font-medium text-primary underline underline-offset-4"
            >
              Derecho de retracto
            </Link>
          </span>
        </li>
        {trackSerial ? (
          <li className="flex items-start gap-2.5 rounded-xl border border-primary/25 bg-accent/45 p-2.5 text-foreground">
            <ScanBarcode className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Control individual por Serial / IMEI:</strong> cada
              unidad despachada queda trazada en tu recibo para validar autenticidad y garantía.
            </span>
          </li>
        ) : null}
      </ul>

      <div className="border-t border-border/80 pt-3">
        <PaymentMethodBadges methods={paymentMethods} codEnabled={codEnabled} variant="on-light" />
      </div>

      {whatsappProductHref ? (
        <div className="border-t border-border/80 pt-3">
          <a
            href={whatsappProductHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pdp-whatsapp-link"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input bg-secondary px-4 text-sm font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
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
