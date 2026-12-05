import type { ResolvedPaymentMethodsConfig } from "@mundonettech/cms";

import { resolveActivePaymentIcons, type PaymentIconKey } from "@/lib/pdp-cro-helpers";

interface PaymentMiniIconSpec {
  readonly key: PaymentIconKey;
  readonly ariaLabel: string;
}

const paymentIconMeta: Readonly<Record<PaymentIconKey, PaymentMiniIconSpec>> = {
  visa: { key: "visa", ariaLabel: "Visa" },
  mastercard: { key: "mastercard", ariaLabel: "Mastercard" },
  pse: { key: "pse", ariaLabel: "PSE" },
  nequi: { key: "nequi", ariaLabel: "Nequi" },
  wompi: { key: "wompi", ariaLabel: "Wompi" },
  bancolombia: { key: "bancolombia", ariaLabel: "Bancolombia" },
  daviplata: { key: "daviplata", ariaLabel: "Daviplata" },
  cod: { key: "cod", ariaLabel: "Pago contraentrega" },
};

function PaymentMiniSvg({
  kind,
  ariaLabel,
}: {
  readonly kind: PaymentIconKey;
  readonly ariaLabel: string;
}) {
  switch (kind) {
    case "visa":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 38 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <text
            x="19"
            y="14.5"
            textAnchor="middle"
            fill="currentColor"
            fontSize="12"
            fontWeight="800"
            fontStyle="italic"
            letterSpacing="0.04em"
            fontFamily="var(--font-sans)"
          >
            VISA
          </text>
        </svg>
      );
    case "mastercard":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 30 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <circle cx="11.5" cy="10" r="6.5" fill="currentColor" fillOpacity="0.88" />
          <circle cx="18.5" cy="10" r="6.5" fill="currentColor" fillOpacity="0.46" />
        </svg>
      );
    case "pse":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 34 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <rect
            x="1"
            y="2.5"
            width="32"
            height="15"
            rx="7.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeOpacity="0.55"
          />
          <text
            x="17"
            y="13.5"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9.5"
            fontWeight="800"
            letterSpacing="0.06em"
            fontFamily="var(--font-sans)"
          >
            PSE
          </text>
        </svg>
      );
    case "nequi":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 42 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <rect x="2" y="7.5" width="3.5" height="3.5" rx="0.7" fill="currentColor" />
          <text
            x="24.5"
            y="14"
            textAnchor="middle"
            fill="currentColor"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.01em"
            fontFamily="var(--font-sans)"
          >
            nequi
          </text>
        </svg>
      );
    case "wompi":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 46 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <text
            x="23"
            y="14"
            textAnchor="middle"
            fill="currentColor"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.01em"
            fontFamily="var(--font-sans)"
          >
            wompi
          </text>
        </svg>
      );
    case "bancolombia":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 28 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <path
            d="M4 7.5C9 5.5 19 5.5 24 7.5"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M4 11C9 9 19 9 24 11"
            stroke="currentColor"
            strokeOpacity="0.72"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M4 14.5C9 12.5 19 12.5 24 14.5"
            stroke="currentColor"
            strokeOpacity="0.48"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "daviplata":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 54 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <text
            x="27"
            y="13.8"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9.5"
            fontWeight="700"
            letterSpacing="0.01em"
            fontFamily="var(--font-sans)"
          >
            Daviplata
          </text>
        </svg>
      );
    case "cod":
      return (
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 26 20"
          className="h-5 w-auto shrink-0"
          fill="none"
        >
          <rect
            x="2"
            y="4"
            width="22"
            height="12"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <circle cx="13" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M5.5 7.5v5M20.5 7.5v5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function PdpPaymentIcons({
  methods,
  codEnabled,
}: {
  readonly methods: ResolvedPaymentMethodsConfig;
  readonly codEnabled: boolean;
}) {
  const activeKeys = resolveActivePaymentIcons(methods, codEnabled, 6);
  if (activeKeys.length === 0) return null;

  return (
    <ul
      data-testid="pdp-micro-trust"
      data-cod-enabled={codEnabled ? "1" : "0"}
      aria-label="Medios de pago aceptados"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-muted-foreground"
    >
      {activeKeys.map((key) => {
        const meta = paymentIconMeta[key];
        return (
          <li
            key={key}
            data-payment-icon={key}
            title={meta.ariaLabel}
            className="inline-flex h-5 items-center"
          >
            <PaymentMiniSvg kind={key} ariaLabel={meta.ariaLabel} />
          </li>
        );
      })}
    </ul>
  );
}
