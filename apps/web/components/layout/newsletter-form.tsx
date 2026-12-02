"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

import { ValidatedEmailInput } from "@/components/forms";
import { validateEmail } from "@/components/forms/identity-utils";
import { useHydrated } from "@/lib/use-hydrated";

export function newsletterFormError(email: string, consentAccepted: boolean): string | undefined {
  const emailError = validateEmail(email);
  if (emailError) return emailError;
  if (!consentAccepted) {
    return "Autoriza el tratamiento de datos personales para suscribirte al boletín.";
  }
  return undefined;
}

export function NewsletterFeedback({
  status,
  message,
  errorId,
}: {
  readonly status: "success" | "error";
  readonly message: string;
  readonly errorId: string;
}) {
  return (
    <p
      id={status === "error" ? errorId : undefined}
      role={status === "error" ? "alert" : "status"}
      aria-live={status === "success" ? "polite" : undefined}
      data-testid={`newsletter-${status}`}
      className={
        status === "error"
          ? "rounded-lg border border-destructive/50 bg-destructive/15 px-3 py-2 text-xs font-medium text-brand-surface-foreground"
          : "rounded-lg border border-brand-cyan/35 bg-brand-cyan-muted px-3 py-2 text-xs font-medium text-brand-cyan"
      }
    >
      {message}
    </p>
  );
}

export function NewsletterForm({
  storeName,
  source = "footer",
}: {
  readonly storeName: string;
  readonly source?: "footer" | "home" | "promo";
}) {
  const hydrated = useHydrated();
  const emailId = useId();
  const consentId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);
  const [website, setWebsite] = useState("");
  const [emailResetKey, setEmailResetKey] = useState(0);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const emailError = emailTouched || email ? validateEmail(email) : undefined;
  const consentError =
    consentTouched && !consentAccepted
      ? "Autoriza el tratamiento de datos personales para suscribirte al boletín."
      : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || status === "submitting") return;

    setEmailTouched(true);
    setConsentTouched(true);
    const emailValidationError = validateEmail(email);
    const validationError = newsletterFormError(email, consentAccepted);
    if (validationError) {
      document.getElementById(emailValidationError ? emailId : consentId)?.focus();
      return;
    }

    setStatus("submitting");
    setMessage("");
    try {
      const response = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          source,
          consentAccepted: true,
          website,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        readonly ok?: boolean;
        readonly message?: string;
        readonly error?: string;
      } | null;

      if (!response.ok || !data?.ok) {
        setStatus("error");
        setMessage(
          data?.error ??
            "No pudimos procesar tu suscripción en este momento. Inténtalo de nuevo más tarde.",
        );
        return;
      }

      setStatus("success");
      setMessage(
        data.message ??
          "¡Listo! Registramos tu suscripción al boletín. Puedes darte de baja en 1 clic cuando quieras.",
      );
      setEmail("");
      setEmailTouched(false);
      setConsentAccepted(false);
      setConsentTouched(false);
      setEmailResetKey((current) => current + 1);
    } catch {
      setStatus("error");
      setMessage("Error de conexión al registrar tu correo. Inténtalo de nuevo.");
    }
  }

  return (
    <form
      method="post"
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      aria-busy={status === "submitting"}
      aria-label={`Suscripción al boletín de ${storeName}`}
      className="min-w-0 space-y-3"
    >
      <div className="sr-only" aria-hidden="true">
        <label htmlFor={`${emailId}-website`}>Sitio web</label>
        <input
          id={`${emailId}-website`}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
      </div>

      <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 [&_input]:border-brand-surface-input [&_input]:bg-brand-surface [&_input]:text-brand-surface-foreground [&_input]:placeholder:text-brand-surface-muted [&_input]:focus-visible:ring-brand-cyan [&_input[aria-invalid='true']]:border-destructive [&_label]:text-brand-surface-foreground [&_p]:text-brand-surface-foreground">
          <ValidatedEmailInput
            key={emailResetKey}
            id={emailId}
            name="email"
            label="Correo electrónico para el boletín"
            required
            disabled={status === "submitting"}
            error={emailError}
            onValueChange={(value) => {
              setEmail(value);
              setEmailTouched(true);
              if (status !== "submitting") {
                setStatus("idle");
                setMessage("");
              }
            }}
          />
        </div>
        <button
          type="submit"
          disabled={!hydrated || status === "submitting"}
          className="inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-xl bg-brand-cyan px-5 text-sm font-semibold text-brand-cyan-foreground outline-hidden transition-colors hover:bg-brand-cyan/90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface disabled:cursor-wait sm:mt-6 sm:w-auto"
        >
          {status === "submitting" ? "Registrando…" : "Suscribirme"}
        </button>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor={consentId}
          className="flex items-start gap-2.5 text-xs leading-5 text-brand-surface-muted"
        >
          <input
            id={consentId}
            type="checkbox"
            name="consentAccepted"
            checked={consentAccepted}
            onChange={(event) => {
              setConsentAccepted(event.target.checked);
              setConsentTouched(true);
              if (status !== "submitting") {
                setStatus("idle");
                setMessage("");
              }
            }}
            disabled={status === "submitting"}
            aria-invalid={consentError ? true : undefined}
            aria-describedby={consentError ? `${consentId}-error` : undefined}
            required
            className="mt-0.5 size-4 shrink-0 rounded-xs accent-brand-cyan outline-hidden focus-visible:ring-2 focus-visible:ring-brand-cyan"
          />
          <span>
            Autorizo el envío de comunicaciones comerciales según la{" "}
            <Link
              href="/legal/tratamiento-datos-personales"
              prefetch={false}
              className="rounded-sm text-brand-cyan underline underline-offset-2 outline-hidden hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan"
            >
              política de datos personales (Ley 1581)
            </Link>{" "}
            y el{" "}
            <Link
              href="/legal/privacidad"
              prefetch={false}
              className="rounded-sm text-brand-cyan underline underline-offset-2 outline-hidden hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand-cyan"
            >
              aviso de privacidad
            </Link>
            .
          </span>
        </label>
        {consentError ? (
          <p
            id={`${consentId}-error`}
            role="alert"
            data-testid={status !== "error" ? "newsletter-error" : undefined}
            className="text-xs font-medium text-brand-surface-foreground"
          >
            {consentError}
          </p>
        ) : null}
      </div>

      {status === "success" || status === "error" ? (
        <NewsletterFeedback status={status} message={message} errorId={errorId} />
      ) : null}
    </form>
  );
}
