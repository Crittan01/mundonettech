import {
  adminHelpAreaLabels,
  buildInteractiveSteps,
  canRoleWriteModule,
  getModuleProceduresForRole,
  type AdminModuleGuide,
  type AdminRolePlaybook,
  type AdminRoleValue,
} from "@mundonettech/core";
import type { AdminHelpFeedbackView, AdminHelpProgressView } from "@mundonettech/db";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  ShieldAlert,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import Link from "next/link";

import { AdminHelpFeedback } from "@/components/admin/help/admin-help-feedback";
import { AdminInteractiveGuide } from "@/components/admin/help/admin-interactive-guide";
import { AdminCard, AdminPageHeader, AdminStatusBadge } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { roleLabels } from "@/lib/admin-presenters";

function withRoleParam(href: string, roleParam?: string): string {
  if (!roleParam) return href;
  const separator = href.includes("?") ? "&" : "?";
  return `${href}${separator}rol=${encodeURIComponent(roleParam)}`;
}

export function AdminModuleGuideView({
  guide,
  effectiveRole,
  backHref,
  relatedModules,
  relatedPlaybooks,
  initialProgress,
  initialFeedback,
  isSimulatingRole,
  roleParam,
}: {
  readonly guide: AdminModuleGuide;
  readonly effectiveRole: AdminRoleValue;
  readonly backHref: string;
  readonly relatedModules: readonly { readonly id: string; readonly title: string }[];
  readonly relatedPlaybooks: readonly { readonly id: string; readonly title: string }[];
  readonly initialProgress: AdminHelpProgressView | null;
  readonly initialFeedback: AdminHelpFeedbackView | null;
  readonly isSimulatingRole: boolean;
  readonly roleParam?: string | undefined;
}) {
  const canWrite = canRoleWriteModule(guide, effectiveRole);
  const procedures = getModuleProceduresForRole(guide, effectiveRole);
  const interactiveSteps = buildInteractiveSteps(guide, effectiveRole);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link href={backHref}>
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            Volver a Módulos
          </Link>
        </Button>
      </div>

      <AdminPageHeader
        eyebrow={`${guide.groupTitle} · ${adminHelpAreaLabels[guide.area]}`}
        title={guide.title}
        description={guide.purpose}
        badge={
          <AdminStatusBadge
            tone={canWrite ? "success" : "info"}
            label={canWrite ? "Lectura y escritura" : "Solo lectura para tu rol"}
            dot
          />
        }
        meta={`Ruta: ${guide.route} · Rol activo: ${roleLabels[effectiveRole]}${guide.requiresStepUpMfa && canWrite ? " · Step-up MFA (≤ 10 min) al mutar" : ""}`}
        actions={
          <Button asChild size="sm" className="rounded-full">
            <Link href={guide.route}>
              <span>Abrir {guide.title}</span>
              <ExternalLink className="ml-1.5 size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        }
      />

      <AdminInteractiveGuide
        guideId={guide.id}
        title={`Recorrido paso a paso · ${guide.title}`}
        version={guide.version}
        steps={interactiveSteps}
        initialProgress={initialProgress}
        readOnly={isSimulatingRole}
        defaultExpanded
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <AdminCard title="Cuándo usar este módulo" headingId="module-when-heading">
            <ul className="space-y-2 text-sm leading-6 text-foreground">
              {guide.whenToUse.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </AdminCard>

          <AdminCard
            title={`Procedimientos para ${roleLabels[effectiveRole]}`}
            description={
              canWrite
                ? "Pasos operativos habilitados con tus permisos de escritura."
                : "Tu rol consulta este módulo en modo lectura segura."
            }
            headingId="module-procedures-heading"
          >
            <div className="space-y-4">
              {procedures.map((proc) => (
                <article
                  key={proc.id}
                  className="space-y-3 rounded-2xl border border-border/80 bg-secondary/35 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-foreground">{proc.title}</h3>
                    {proc.requiresWrite ? (
                      <AdminStatusBadge tone="warning" label="Requiere MFA vigente" />
                    ) : (
                      <AdminStatusBadge tone="neutral" label="Consulta" />
                    )}
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">{proc.goal}</p>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-6 text-foreground">
                    {proc.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <p className="rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-xs font-medium text-foreground">
                    <strong>Resultado esperado:</strong> {proc.expected}
                  </p>
                </article>
              ))}
            </div>
          </AdminCard>

          {guide.concepts.length > 0 ? (
            <AdminCard title="Conceptos clave" headingId="module-concepts-heading">
              <dl className="grid gap-3 sm:grid-cols-2">
                {guide.concepts.map((concept) => (
                  <div
                    key={concept.term}
                    className="rounded-xl border border-border/80 bg-secondary/30 p-3.5"
                  >
                    <dt className="text-xs font-bold text-foreground">{concept.term}</dt>
                    <dd className="mt-1 text-xs leading-5 text-muted-foreground">
                      {concept.definition}
                    </dd>
                  </div>
                ))}
              </dl>
            </AdminCard>
          ) : null}

          {guide.faqs.length > 0 ? (
            <AdminCard title="Preguntas frecuentes" headingId="module-faq-heading">
              <div className="space-y-3">
                {guide.faqs.map((faq) => (
                  <details
                    key={faq.question}
                    className="rounded-xl border border-border/80 bg-secondary/30 p-3.5"
                  >
                    <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                      <HelpCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>{faq.question}</span>
                    </summary>
                    <p className="mt-2 pl-6 text-sm leading-6 text-muted-foreground">
                      {faq.answer}
                    </p>
                  </details>
                ))}
              </div>
            </AdminCard>
          ) : null}
        </div>

        <aside className="space-y-6">
          <AdminCard title="Lista de verificación rápida" headingId="module-checklist-heading">
            <ul className="space-y-2 text-xs leading-5 text-foreground">
              {guide.checklist.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 rounded-xl border border-border/70 bg-secondary/35 px-3 py-2"
                >
                  <CheckCircle2
                    className="mt-0.5 size-3.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </AdminCard>

          <section
            aria-labelledby="module-dont-touch-heading"
            className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5"
          >
            <h2
              id="module-dont-touch-heading"
              className="flex items-center gap-2 text-sm font-bold text-foreground"
            >
              <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
              <span>Qué NO tocar</span>
            </h2>
            <ul className="list-disc space-y-1.5 pl-4 text-xs leading-5 text-foreground/90">
              {guide.dontTouch.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="module-cautions-heading"
            className="space-y-3 rounded-2xl border border-warning/40 bg-warning/10 p-5"
          >
            <h2
              id="module-cautions-heading"
              className="flex items-center gap-2 text-sm font-bold text-foreground"
            >
              <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
              <span>Controles y precauciones</span>
            </h2>
            <ul className="list-disc space-y-1.5 pl-4 text-xs leading-5 text-foreground/90">
              {guide.cautions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          {relatedPlaybooks.length > 0 || relatedModules.length > 0 ? (
            <AdminCard title="Rutas relacionadas" headingId="module-related-heading">
              <div className="space-y-4">
                {relatedPlaybooks.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Flujos E2E
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {relatedPlaybooks.map((pb) => (
                        <Link
                          key={pb.id}
                          href={withRoleParam(`/admin/ayuda?flujo=${pb.id}`, roleParam)}
                          className="inline-flex min-h-9 items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <Workflow
                              className="size-3.5 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                            <span className="truncate">{pb.title}</span>
                          </span>
                          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}
                {relatedModules.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Módulos vecinos
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {relatedModules.map((mod) => (
                        <Link
                          key={mod.id}
                          href={withRoleParam(`/admin/ayuda?guia=${mod.id}`, roleParam)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 text-xs font-medium text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <BookOpen className="size-3 text-primary" aria-hidden="true" />
                          <span>{mod.title}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </AdminCard>
          ) : null}
        </aside>
      </div>

      {!isSimulatingRole ? (
        <AdminHelpFeedback guideId={guide.id} initialFeedback={initialFeedback} />
      ) : null}
    </div>
  );
}

export function AdminPlaybookDetailView({
  playbook,
  effectiveRole,
  allowedHrefs,
  backHref,
  relatedModules,
  initialProgress,
  initialFeedback,
  isSimulatingRole,
  roleParam,
}: {
  readonly playbook: AdminRolePlaybook;
  readonly effectiveRole: AdminRoleValue;
  readonly allowedHrefs: readonly string[];
  readonly backHref: string;
  readonly relatedModules: readonly { readonly id: string; readonly title: string }[];
  readonly initialProgress: AdminHelpProgressView | null;
  readonly initialFeedback: AdminHelpFeedbackView | null;
  readonly isSimulatingRole: boolean;
  readonly roleParam?: string | undefined;
}) {
  const allowedHrefSet = new Set(allowedHrefs);
  const interactiveSteps = buildInteractiveSteps(playbook, effectiveRole);

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link href={backHref}>
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            Volver a Flujos E2E
          </Link>
        </Button>
      </div>

      <AdminPageHeader
        eyebrow={`Flujo E2E · ${adminHelpAreaLabels[playbook.area]}`}
        title={playbook.title}
        description={playbook.summary}
        badge={
          <AdminStatusBadge
            tone="primary"
            label={`${playbook.steps.length} pasos · ${playbook.durationHint}`}
            dot
          />
        }
        meta={`Cuándo ejecutarlo: ${playbook.trigger}`}
      />

      <AdminInteractiveGuide
        guideId={playbook.id}
        title={`Práctica paso a paso · ${playbook.title}`}
        version={playbook.version}
        steps={interactiveSteps}
        initialProgress={initialProgress}
        readOnly={isSimulatingRole}
        defaultExpanded
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <AdminCard
            title="Secuencia operativa de punta a punta"
            description={`Destacamos los pasos que ejecuta ${roleLabels[effectiveRole]} frente a otros equipos.`}
            headingId="playbook-steps-heading"
          >
            <ol className="space-y-4">
              {playbook.steps.map((step, index) => {
                const isOwner = step.ownerRoles.includes(effectiveRole);
                const canOpen = allowedHrefSet.has(step.route);
                return (
                  <li
                    key={step.id}
                    className={`space-y-2.5 rounded-2xl border p-4 ${
                      isOwner
                        ? "border-primary/40 bg-primary/5"
                        : "border-border/80 bg-secondary/35"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary font-mono text-xs font-bold text-primary-foreground tabular-nums">
                          {index + 1}
                        </span>
                        <h3 className="text-sm font-bold text-foreground">{step.title}</h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <AdminStatusBadge
                          tone={isOwner ? "primary" : "neutral"}
                          label={isOwner ? "Tu paso" : "Otro equipo"}
                        />
                        {step.gateBadge ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                            <ShieldCheck className="size-3 text-warning" aria-hidden="true" />
                            {step.gateBadge}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <p className="text-sm leading-6 text-foreground">{step.action}</p>
                    <p className="text-xs leading-5 text-muted-foreground">
                      <strong className="text-foreground">Verificación:</strong> {step.verification}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Clock className="size-3.5" aria-hidden="true" />
                        <span>Módulo: {step.moduleLabel}</span>
                      </span>
                      {canOpen ? (
                        <Button asChild variant="outline" size="sm" className="rounded-full">
                          <Link href={step.route}>
                            <span>Abrir {step.moduleLabel}</span>
                            <ExternalLink className="ml-1.5 size-3" aria-hidden="true" />
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </AdminCard>

          {playbook.edgeCases.length > 0 ? (
            <AdminCard title="Casos borde y excepciones" headingId="playbook-edge-heading">
              <div className="space-y-3">
                {playbook.edgeCases.map((item) => (
                  <div
                    key={item.scenario}
                    className="rounded-xl border border-border/80 bg-secondary/30 p-3.5"
                  >
                    <p className="text-xs font-bold text-foreground">{item.scenario}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {item.resolution}
                    </p>
                  </div>
                ))}
              </div>
            </AdminCard>
          ) : null}
        </div>

        <aside className="space-y-6">
          <section
            aria-labelledby="playbook-dont-touch-heading"
            className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5"
          >
            <h2
              id="playbook-dont-touch-heading"
              className="flex items-center gap-2 text-sm font-bold text-foreground"
            >
              <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
              <span>Qué NO hacer en este flujo</span>
            </h2>
            <ul className="list-disc space-y-1.5 pl-4 text-xs leading-5 text-foreground/90">
              {playbook.dontTouch.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>

          {relatedModules.length > 0 ? (
            <AdminCard title="Guías de módulo involucradas" headingId="playbook-modules-heading">
              <div className="flex flex-col gap-2">
                {relatedModules.map((mod) => (
                  <Link
                    key={mod.id}
                    href={withRoleParam(`/admin/ayuda?guia=${mod.id}`, roleParam)}
                    className="inline-flex min-h-9 items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs font-semibold text-foreground outline-hidden transition-colors hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <BookOpen className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate">{mod.title}</span>
                    </span>
                    <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </AdminCard>
          ) : null}
        </aside>
      </div>

      {!isSimulatingRole ? (
        <AdminHelpFeedback guideId={playbook.id} initialFeedback={initialFeedback} />
      ) : null}
    </div>
  );
}
