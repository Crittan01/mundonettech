import { redirect } from "next/navigation";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Mediateca" };

export default async function LegacyMediaRedirectPage({
  searchParams,
}: PageProps<"/admin/contenido/medios">) {
  await requireAdminPage("content:read");
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["q", "cursor", "archived"] as const) {
    const value = single(raw[key])?.trim();
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  redirect(qs ? `/admin/medios?${qs}` : "/admin/medios");
}
