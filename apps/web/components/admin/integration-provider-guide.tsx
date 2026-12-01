import { BookOpenCheck, CircleAlert, KeyRound, Waypoints } from "lucide-react";
import { useId } from "react";

import { getIntegrationProviderGuide } from "./integration-provider-guides";

export function IntegrationProviderGuide({
  provider,
  environment,
  compact = false,
  headingLevel = "h3",
}: {
  readonly provider: string;
  readonly environment: string;
  readonly compact?: boolean;
  readonly headingLevel?: "h3" | "h4";
}) {
  const guide = getIntegrationProviderGuide(provider);
  const id = useId();
  if (!guide) return null;
  const Heading = headingLevel;
  const Subheading = headingLevel === "h3" ? "h4" : "h5";

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={`min-w-0 space-y-4 rounded-xl border border-info bg-info/10 ${compact ? "p-3" : "p-4 sm:p-5"}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <BookOpenCheck className="mt-0.5 size-5 shrink-0 text-info" aria-hidden="true" />
        <div className="min-w-0">
          <Heading id={`${id}-title`} className="font-semibold break-words text-foreground">
            Guía de conexión: {guide.title}
          </Heading>
          <p className="mt-1 text-sm text-muted-foreground">
            Revisa esta guía antes de copiar valores. El formulario nunca muestra una credencial
            guardada.
          </p>
        </div>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Subheading className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <KeyRound className="size-4 shrink-0 text-info" aria-hidden="true" />
            Qué necesitas
          </Subheading>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground marker:text-info">
            {guide.credentials.map((credential) => (
              <li key={credential} className="break-words">
                {credential}
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 space-y-2 text-sm">
          <Subheading className="font-semibold text-foreground">Dónde obtenerla</Subheading>
          <p className="break-words text-muted-foreground">{guide.source}</p>
          <a
            href={guide.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {guide.sourceLabel}
            <span className="sr-only"> (se abre en una nueva pestaña)</span>
          </a>
        </div>
      </div>

      <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
        <div className="min-w-0 rounded-lg bg-card/70 p-3">
          <dt className="font-semibold text-foreground">Ambiente actual: {environment}</dt>
          <dd className="mt-1 break-words text-muted-foreground">{guide.environment}</dd>
        </div>
        <div className="min-w-0 rounded-lg bg-card/70 p-3">
          <dt className="flex items-center gap-2 font-semibold text-foreground">
            <Waypoints className="size-4 shrink-0 text-info" aria-hidden="true" />
            Impacto operativo
          </dt>
          <dd className="mt-1 break-words text-muted-foreground">{guide.impact}</dd>
        </div>
      </dl>

      <div className="min-w-0 rounded-lg border border-warning bg-warning/10 p-3">
        <Subheading className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
          Antes de guardar
        </Subheading>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground marker:text-warning">
          {guide.warnings.map((warning) => (
            <li key={warning} className="break-words">
              {warning}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
