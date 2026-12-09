import { EmailTemplateForm, type EmailTemplateView } from "@/components/admin/email-template-form";
import { AdminCard, AdminEmptyState, AdminStatusBadge } from "@/components/admin/ui";
import { emailTemplateLabels } from "@/lib/admin-presenters";

import { templateStatusLabels } from "./communications-presenters";

interface TemplateVersionSummary {
  readonly id: string;
  readonly templateKey: string;
  readonly version: number;
  readonly status: string;
  readonly subject: string;
}

export function EmailTemplatesPanel({
  canWrite,
  defaults,
  idempotencyKey,
  storeName,
  templates,
}: {
  readonly canWrite: boolean;
  readonly defaults: Record<string, EmailTemplateView>;
  readonly idempotencyKey: string;
  readonly storeName: string;
  readonly templates: readonly TemplateVersionSummary[];
}) {
  return (
    <div className="min-w-0 space-y-6">
      {canWrite ? (
        <AdminCard headingId="template-editor" title="Nueva versión de plantilla">
          <EmailTemplateForm
            templates={defaults}
            idempotencyKey={idempotencyKey}
            previewValues={{ storeName }}
          />
        </AdminCard>
      ) : null}
      <AdminCard headingId="template-history" title="Versiones personalizadas">
        {templates.length === 0 ? (
          <AdminEmptyState description="Las plantillas predeterminadas están vigentes; aún no hay versiones personalizadas." />
        ) : (
          <ul className="space-y-3">
            {templates.map((template) => (
              <li
                key={template.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-2xs"
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold wrap-break-word">
                    {emailTemplateLabels[template.templateKey] ?? template.templateKey} · versión{" "}
                    {template.version}
                  </h3>
                  <p className="text-sm wrap-break-word text-muted-foreground">
                    {template.subject}
                  </p>
                </div>
                <AdminStatusBadge
                  status={template.status}
                  label={templateStatusLabels[template.status] ?? template.status}
                  dot
                  className="shrink-0 whitespace-nowrap"
                />
              </li>
            ))}
          </ul>
        )}
      </AdminCard>
    </div>
  );
}
