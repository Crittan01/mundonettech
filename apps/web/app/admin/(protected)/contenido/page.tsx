import { redirect } from "next/navigation";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Páginas CMS" };

export default async function LegacyContentRedirectPage({
  searchParams,
}: PageProps<"/admin/contenido">) {
  await requireAdminPage("content:read");
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["q", "status", "page"] as const) {
    const value = single(raw[key])?.trim();
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  redirect(qs ? `/admin/paginas?${qs}` : "/admin/paginas");
}
