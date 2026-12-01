import Link from "next/link";

export function FieldHelpHint({
  id,
  description,
  impact,
  impactHref,
}: {
  readonly id?: string | undefined;
  readonly description?: string | undefined;
  readonly impact?: string | undefined;
  readonly impactHref?: string | undefined;
}) {
  if (!description && !impact) return null;
  return (
    <div id={id} className="space-y-1 text-xs leading-relaxed text-muted-foreground">
      {description ? <p>{description}</p> : null}
      {impact ? (
        <p>
          <span className="font-medium text-foreground">Impacta en: </span>
          {impactHref ? (
            <Link
              href={impactHref}
              className="font-medium text-primary underline underline-offset-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {impact}
            </Link>
          ) : (
            impact
          )}
        </p>
      ) : null}
    </div>
  );
}
