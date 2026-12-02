"use client";

import { BellRing } from "lucide-react";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

import { ValidatedEmailInput } from "@/components/forms";
import { validateEmail } from "@/components/forms/identity-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useHydrated } from "@/lib/use-hydrated";

export function backInStockFormError(email: string, consentAccepted: boolean): string | undefined {
  const emailError = validateEmail(email);
  if (emailError) return emailError;
  if (!consentAccepted) {
    return "Debes autorizar el tratamiento de tu correo conforme a la Ley 1581.";
  }
  return undefined;
}

export interface BackInStockStatus {
  readonly kind: "success" | "error";
  readonly text: string;
}

export function BackInStockFeedback({ status }: { readonly status: BackInStockStatus }) {
  return (
    <p
      role={status.kind === "error" ? "alert" : "status"}
      aria-live={status.kind === "success" ? "polite" : undefined}
      data-testid={`back-in-stock-${status.kind}`}
      className={`rounded-lg border p-3 text-xs font-medium ${
        status.kind === "error"
          ? "border-destructive bg-background text-destructive"
          : "border-success/40 bg-background text-success"
      }`}
    >
      {status.text}
    </p>
  );
}

export function BackInStockForm({
  variantId,
  productName,
  sku,
}: {
  readonly variantId: string;
  readonly productName: string;
  readonly sku: string;
}) {
  const hydrated = useHydrated();
  const emailId = useId();
  const consentId = useId();
  const honeypotId = useId();
  const [email, setEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);
  const [website, setWebsite] = useState("");
  const [pending, setPending] = useState(false);
  const [emailResetKey, setEmailResetKey] = useState(0);
  const [statusMessage, setStatusMessage] = useState<BackInStockStatus | null>(null);
  const emailError = emailTouched || email ? validateEmail(email) : undefined;
  const consentError =
    consentTouched && !consentAccepted
      ? "Debes autorizar el tratamiento de tu correo conforme a la Ley 1581."
      : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || pending) return;
    setStatusMessage(null);
    setEmailTouched(true);
    setConsentTouched(true);

    const emailValidationError = validateEmail(email);
    const validationError = backInStockFormError(email, consentAccepted);
    if (validationError) {
      document.getElementById(emailValidationError ? emailId : consentId)?.focus();
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/catalog/back-in-stock", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          variantId,
          email,
          consentAccepted: true,
          website,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok || payload?.ok !== true) {
        setStatusMessage({
          kind: "error",
          text:
            typeof payload?.error === "string"
              ? payload.error
              : "No pudimos registrar tu aviso. Inténtalo de nuevo.",
        });
        return;
      }

      setStatusMessage({
        kind: "success",
        text: `Listo. Te avisaremos por correo en cuanto vuelva a estar disponible ${productName} (${sku}).`,
      });
      setEmail("");
      setEmailTouched(false);
      setConsentAccepted(false);
      setConsentTouched(false);
      setEmailResetKey((current) => current + 1);
    } catch {
      setStatusMessage({
        kind: "error",
        text: "No pudimos conectar con el servidor. Inténtalo de nuevo.",
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      data-testid="back-in-stock-card"
      aria-label="Avísame cuando vuelva"
      className="space-y-4 rounded-xl border border-primary/25 bg-secondary/50 p-4"
    >
      <div className="flex items-start gap-2.5">
        <BellRing className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">Avísame cuando vuelva</h3>
          <p className="mt-1 text-xs leading-5 break-words text-muted-foreground">
            Esta variante (<span className="font-mono">{sku}</span>) está agotada. Deja tu correo y
            te notificaremos apenas ingrese inventario.
          </p>
        </div>
      </div>

      <form
        method="post"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
        aria-busy={pending}
        className="space-y-3"
      >
        <div className="sr-only" aria-hidden="true">
          <Label htmlFor={honeypotId}>Sitio web</Label>
          <Input
            id={honeypotId}
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>

        <ValidatedEmailInput
          key={emailResetKey}
          id={emailId}
          name="email"
          label="Correo para aviso de reposición"
          required
          disabled={pending}
          error={emailError}
          onValueChange={(value) => {
            setEmail(value);
            setEmailTouched(true);
            setStatusMessage(null);
          }}
        />

        <div className="space-y-1.5">
          <label
            htmlFor={consentId}
            className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground"
          >
            <input
              id={consentId}
              type="checkbox"
              checked={consentAccepted}
              onChange={(event) => {
                setConsentAccepted(event.target.checked);
                setConsentTouched(true);
                setStatusMessage(null);
              }}
              disabled={pending}
              aria-invalid={consentError ? true : undefined}
              aria-describedby={consentError ? `${consentId}-error` : undefined}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span>
              Autorizo recibir un aviso único cuando este producto vuelva a estar disponible, según
              la{" "}
              <Link
                href="/legal/privacidad"
                className="font-medium text-primary underline underline-offset-4"
              >
                política de tratamiento de datos (Ley 1581)
              </Link>
              .
            </span>
          </label>
          {consentError ? (
            <p
              id={`${consentId}-error`}
              role="alert"
              data-testid={!statusMessage ? "back-in-stock-error" : undefined}
              className="text-xs font-medium text-destructive"
            >
              {consentError}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          variant="secondary"
          disabled={pending || !hydrated}
          className="w-full"
        >
          {pending ? "Registrando aviso…" : "Avísame cuando vuelva"}
        </Button>

        {statusMessage ? <BackInStockFeedback status={statusMessage} /> : null}
      </form>
    </section>
  );
}
