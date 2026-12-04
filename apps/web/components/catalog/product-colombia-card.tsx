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
      className="mnt-store-surface space-y-4 rounded-[24px] border border-border/80 p-5 sm:p-6"
    >
      <div className="flex items-center gap-2.5 border-b border-border/80 pb-3.5">
        <span className="inline-flex size-8 items-center justify-center rounded-xl bg-studio-frame text-brand-cyan">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
        </span>
        <h2 id="pdp-colombia-title" className="text-xs font-bold tracking-widest uppercase">
          Envío, Pago y Garantía Colombia
        </h2>
      </div>

      <ul className="grid gap-3 text-xs leading-5 text-muted-foreground sm:grid-cols-2">
        <li className="flex items-start gap-2.5 rounded-2xl border border-border/70 bg-studio-canvas p-3">
          <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Cobertura nacional:</strong>{" "}
            {daneCoverageText}
            {deliveryPromiseText ? ` · ${deliveryPromiseText}` : ""}
          </span>
        </li>
        <li className="flex items-start gap-2.5 rounded-2xl border border-border/70 bg-studio-canvas p-3">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">{authenticityLabel}:</strong> garantía
            de {warrantyMonths} {warrantyMonths === 1 ? "mes" : "meses"}.{" "}
            <Link
              href="/legal/garantias"
              className="font-semibold text-primary underline underline-offset-4"
            >
              Condiciones de garantía
            </Link>
          </span>
        </li>
        <li
          className={`flex items-start gap-2.5 rounded-2xl border border-border/70 bg-studio-canvas p-3 ${trackSerial ? "" : "sm:col-span-2"}`}
        >
          <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-foreground">Protección al consumidor:</strong>{" "}
            {retractLabels[retractPolicy]}.{" "}
            <Link
              href="/legal/retracto-y-devoluciones"
              className="font-semibold text-primary underline underline-offset-4"
            >
              Derecho de retracto
            </Link>
          </span>
        </li>
        {trackSerial ? (
          <li className="flex items-start gap-2.5 rounded-2xl border border-primary/30 bg-accent/55 p-3 text-foreground">
            <ScanBarcode className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Control individual por Serial / IMEI:</strong> cada
              unidad despachada queda trazada en tu recibo para validar autenticidad y garantía.
            </span>
          </li>
        ) : null}
      </ul>

      <div className="border-t border-border/80 pt-3.5">
        <PaymentMethodBadges methods={paymentMethods} codEnabled={codEnabled} variant="on-light" />
      </div>

      {whatsappProductHref ? (
        <div className="border-t border-border/80 pt-3.5">
          <a
            href={whatsappProductHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pdp-whatsapp-link"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-studio-canvas px-4 text-sm font-semibold text-foreground outline-hidden transition-all duration-150 hover:border-primary/60 hover:bg-card hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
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
