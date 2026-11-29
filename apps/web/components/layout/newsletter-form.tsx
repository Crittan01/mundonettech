"use client";

import { useId, useState, type FormEvent } from "react";

export function NewsletterForm({
  storeName,
  source = "footer",
}: {
  readonly storeName: string;
  readonly source?: "footer" | "home" | "promo";
}) {
  const emailId = useId();
  const consentId = useId();
  const [email, setEmail] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "submitting") return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !consentAccepted) {
      setStatus("error");
      setMessage("Ingresa tu correo electrónico y autoriza el tratamiento de datos Ley 1581.");
      return;
    }

    setStatus("submitting");
    setMessage("");
    try {
      const response = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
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
      setConsentAccepted(false);
    } catch {
      setStatus("error");
      setMessage("Error de conexión al registrar tu correo. Inténtalo de nuevo.");
    }
  }

  return (
    <form
      method="post"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={status === "submitting"}
      aria-label={`Suscripción al boletín de ${storeName}`}
      className="space-y-3"
    >
      {/* Honeypot invisible para bots */}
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

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <label htmlFor={emailId} className="sr-only">
          Correo electrónico para el boletín
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          required
          autoComplete="email"
          maxLength={320}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={status === "submitting"}
          placeholder="tu@correo.com"
          className="min-h-11 flex-1 rounded-xl border border-brand-surface-input bg-brand-surface px-4 text-base text-brand-surface-foreground outline-hidden placeholder:text-brand-surface-muted focus-visible:ring-2 focus-visible:ring-brand-cyan sm:text-sm"
        />
        <button
          type="submit"
          disabled={status === "submitting"}
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-brand-cyan px-5 text-sm font-semibold text-brand-cyan-foreground outline-hidden transition-colors hover:bg-brand-cyan/90 focus-visible:ring-2 focus-visible:ring-brand-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-brand-surface disabled:cursor-wait"
        >
          {status === "submitting" ? "Registrando…" : "Suscribirme"}
        </button>
      </div>

      <label
        htmlFor={consentId}
        className="flex items-start gap-2.5 text-xs leading-5 text-brand-surface-muted"
      >
        <input
          id={consentId}
          type="checkbox"
          name="consentAccepted"
          checked={consentAccepted}
          onChange={(event) => setConsentAccepted(event.target.checked)}
          disabled={status === "submitting"}
          required
          className="mt-0.5 size-4 shrink-0 accent-brand-cyan"
        />
        <span>
          Autorizo el envío de comunicaciones comerciales según la{" "}
          <a
            href="/legal/tratamiento-datos-personales"
            className="text-brand-cyan underline underline-offset-2 hover:opacity-90"
          >
            política de datos personales (Ley 1581)
          </a>{" "}
          y el{" "}
          <a
            href="/legal/privacidad"
            className="text-brand-cyan underline underline-offset-2 hover:opacity-90"
          >
            aviso de privacidad
          </a>
          .
        </span>
      </label>

      {status === "success" ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="newsletter-success"
          className="rounded-lg border border-brand-cyan/35 bg-brand-cyan-muted px-3 py-2 text-xs font-medium text-brand-cyan"
        >
          {message}
        </p>
      ) : null}

      {status === "error" ? (
        <p
          role="alert"
          data-testid="newsletter-error"
          className="rounded-lg border border-destructive/50 bg-destructive/15 px-3 py-2 text-xs font-medium text-brand-surface-foreground"
        >
          {message}
        </p>
      ) : null}
    </form>
  );
}
