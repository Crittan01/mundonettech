import { redirect } from "next/navigation";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Promociones y precios" };

export default async function LegacyPricingRedirectPage({
  searchParams,
}: PageProps<"/admin/precios">) {
  await requireAdminPage("pricing:read");
  const raw = await searchParams;
  const vista = (single(raw.vista) ?? "").trim().toLowerCase();
  const target =
    vista === "mayoristas" || vista === "mayorista"
      ? "/admin/mayorista"
      : vista === "bundles" || vista === "paquetes"
        ? "/admin/paquetes"
        : "/admin/cupones";

  const params = new URLSearchParams();
  for (const key of ["q", "estado", "pagina", "creado", "archivado"] as const) {
    const value = single(raw[key])?.trim();
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  redirect(qs ? `${target}?${qs}` : target);
}
