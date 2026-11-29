import type { ResolvedPaymentMethodsConfig } from "@mundonettech/cms";
import { Banknote, Building2, CreditCard, MapPin, ShieldCheck, Smartphone } from "lucide-react";

interface PaymentBadgeDefinition {
  readonly key: keyof ResolvedPaymentMethodsConfig;
  readonly label: string;
  readonly icon: "card" | "bank" | "wallet" | "gateway";
}

const paymentDefinitions: readonly PaymentBadgeDefinition[] = [
  { key: "wompi", label: "Wompi", icon: "gateway" },
  { key: "visa", label: "Visa", icon: "card" },
  { key: "mastercard", label: "Mastercard", icon: "card" },
  { key: "pse", label: "PSE", icon: "bank" },
  { key: "nequi", label: "Nequi", icon: "wallet" },
  { key: "bancolombia", label: "Bancolombia", icon: "bank" },
  { key: "daviplata", label: "Daviplata", icon: "wallet" },
];

function BadgeIcon({
  kind,
  className,
}: {
  readonly kind: PaymentBadgeDefinition["icon"];
  readonly className: string;
}) {
  switch (kind) {
    case "gateway":
      return <ShieldCheck className={className} strokeWidth={1.9} aria-hidden="true" />;
    case "card":
      return <CreditCard className={className} strokeWidth={1.9} aria-hidden="true" />;
    case "bank":
      return <Building2 className={className} strokeWidth={1.9} aria-hidden="true" />;
    case "wallet":
      return <Smartphone className={className} strokeWidth={1.9} aria-hidden="true" />;
  }
}

export function PaymentMethodBadges({
  methods,
  codEnabled,
  daneCoverageText,
  variant = "on-dark",
  testId,
}: {
  readonly methods: ResolvedPaymentMethodsConfig;
  readonly codEnabled: boolean;
  readonly daneCoverageText?: string;
  readonly variant?: "on-dark" | "on-light";
  readonly testId?: string;
}) {
  const activeMethods = paymentDefinitions.filter((item) => methods[item.key]);
  const isDark = variant === "on-dark";

  const pillClass = isDark
    ? "inline-flex items-center gap-1.5 rounded-lg border border-brand-surface-border bg-brand-surface-elevated px-2.5 py-1.5 text-xs font-semibold tracking-tight text-brand-surface-foreground"
    : "inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/70 px-2.5 py-1.5 text-xs font-semibold tracking-tight text-foreground";
  const iconClass = isDark ? "size-3.5 shrink-0 text-brand-cyan" : "size-3.5 shrink-0 text-primary";

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-4"
      data-testid={testId ?? (isDark ? "footer-payment-methods" : "pdp-payment-methods")}
      data-cod-enabled={codEnabled ? "1" : "0"}
    >
      <div className="space-y-2">
        <p
          className={`text-[11px] font-semibold tracking-wider uppercase ${
            isDark ? "text-brand-surface-muted" : "text-muted-foreground"
          }`}
        >
          Medios de pago aceptados
        </p>
        <ul className="flex flex-wrap items-center gap-2" aria-label="Medios de pago aceptados">
          {activeMethods.map((item) => (
            <li key={item.key} className={pillClass} data-payment-badge={item.key}>
              <BadgeIcon kind={item.icon} className={iconClass} />
              <span>{item.label}</span>
            </li>
          ))}
          {codEnabled ? (
            <li
              className={
                isDark
                  ? "inline-flex items-center gap-1.5 rounded-lg border border-brand-cyan/40 bg-brand-cyan-muted px-2.5 py-1.5 text-xs font-semibold tracking-tight text-brand-cyan"
                  : "inline-flex items-center gap-1.5 rounded-lg border border-success/40 bg-card px-2.5 py-1.5 text-xs font-semibold tracking-tight text-success"
              }
              data-payment-badge="cod"
            >
              <Banknote className="size-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span>Contraentrega</span>
            </li>
          ) : null}
        </ul>
      </div>

      {daneCoverageText ? (
        <div
          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
            isDark
              ? "border-brand-surface-border bg-brand-surface-elevated text-brand-surface-muted"
              : "border-border bg-secondary/60 text-muted-foreground"
          }`}
        >
          <MapPin className={iconClass} strokeWidth={1.9} aria-hidden="true" />
          <span>{daneCoverageText}</span>
        </div>
      ) : null}
    </div>
  );
}
