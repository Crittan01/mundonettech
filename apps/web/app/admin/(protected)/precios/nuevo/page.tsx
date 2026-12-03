import { redirect } from "next/navigation";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Crear promoción" };

export default async function LegacyNewPricingRedirectPage({
  searchParams,
}: PageProps<"/admin/precios/nuevo">) {
  await requireAdminPage("pricing:write");
  const raw = await searchParams;
  const tipo = (single(raw.tipo) ?? "").trim().toLowerCase();
  if (tipo === "cupones") redirect("/admin/cupones/nuevo");
  if (tipo === "bundles" || tipo === "paquetes") redirect("/admin/paquetes/nuevo");
  redirect("/admin/mayorista/nuevo");
}
