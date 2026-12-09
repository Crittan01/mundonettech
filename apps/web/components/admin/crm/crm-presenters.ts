import type { ContactVerificationLevel } from "@mundonettech/db";

import type { AdminDataTableColumn } from "@/components/admin/ui";

export const crmDateFormatter = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  dateStyle: "medium",
  timeStyle: "short",
});

export const crmNumberFormatter = new Intl.NumberFormat("es-CO");

export const contactColumns: readonly AdminDataTableColumn[] = [
  { key: "contact", header: "Contacto", hideOnMobile: true },
  { key: "organization", header: "Organización" },
  { key: "verification", header: "Verificación", hideOnMobile: true },
  { key: "activity", header: "Actividad" },
  { key: "retention", header: "Revisión retención" },
];

export const customerStatusLabels: Record<string, string> = {
  ACTIVE: "Activa",
  GUEST: "Invitado",
  ANONYMIZED: "Anonimizada",
};

export function parsePositivePage(value: string | undefined, maxPage = 10_000): number {
  const trimmed = value?.trim() ?? "";
  if (!/^[1-9]\d*$/.test(trimmed)) return 1;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) return maxPage;
  return Math.max(1, Math.min(maxPage, parsed));
}

export function crmHref(options: {
  q?: string;
  status?: "ACTIVE" | "MERGED" | "ANONYMIZED";
  tasks?: "all" | "mine";
  cursor?: string;
  tareasPagina?: number;
}): string {
  const params = new URLSearchParams();
  if (options.q) params.set("q", options.q);
  if (options.status) params.set("status", options.status);
  if (options.tasks) params.set("tasks", options.tasks);
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.tareasPagina && options.tareasPagina > 1) {
    params.set("tareasPagina", String(options.tareasPagina));
  }
  const qs = params.toString();
  return qs ? `/admin/crm?${qs}` : "/admin/crm";
}

export function verificationTone(level: ContactVerificationLevel): "success" | "info" | "warning" {
  switch (level) {
    case "IDENTITY_VERIFIED":
    case "DUAL_CHANNEL_VERIFIED":
      return "success";
    case "SINGLE_CHANNEL_VERIFIED":
      return "info";
    case "UNVERIFIED":
      return "warning";
  }
}

export function taskPriorityTone(priority: string): "destructive" | "warning" | "info" | "neutral" {
  if (priority === "URGENT") return "destructive";
  if (priority === "HIGH") return "warning";
  if (priority === "NORMAL") return "info";
  return "neutral";
}
