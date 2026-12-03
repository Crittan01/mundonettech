import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = {
  title: "Editar promoción",
  robots: { index: false, follow: false },
};

export default async function LegacyEditPricingRedirectPage({
  params,
  searchParams,
}: PageProps<"/admin/precios/[tipo]/[id]">) {
  await requireAdminPage("pricing:read");
  const [{ tipo, id }, raw] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const base =
    tipo === "cupones"
      ? "/admin/cupones"
      : tipo === "mayoristas" || tipo === "mayorista"
        ? "/admin/mayorista"
        : tipo === "bundles" || tipo === "paquetes"
          ? "/admin/paquetes"
          : null;
  if (!base) notFound();
  const creado = single(raw.creado)?.trim();
  redirect(creado === "1" ? `${base}/${id}?creado=1` : `${base}/${id}`);
}
