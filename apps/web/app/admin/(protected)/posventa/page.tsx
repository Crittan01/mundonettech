import { redirect } from "next/navigation";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Servicio al cliente" };

export default async function LegacyPostSaleRedirectPage({
  searchParams,
}: PageProps<"/admin/posventa">) {
  await requireAdminPage("postsale:read");
  const raw = await searchParams;
  const tipo = (single(raw.tipo) ?? "").trim().toUpperCase();
  const tab = (single(raw.tab) ?? "").trim().toLowerCase();
  const target =
    tipo === "REVIEWS" || tab === "resenas"
      ? "/admin/resenas"
      : tipo === "TICKETS" || tab === "pqr" || tab === "soporte" || tab === "tickets"
        ? "/admin/soporte"
        : tipo === "WARRANTIES" || tab === "garantias"
          ? "/admin/garantias"
          : "/admin/retractos";

  const params = new URLSearchParams();
  const q = single(raw.q)?.trim();
  const estado = single(raw.estado)?.trim();
  const pagina = single(raw.pagina)?.trim() ?? single(raw.page)?.trim();
  if (q) params.set("q", q);
  if (estado) params.set("estado", estado);
  if (pagina) params.set("pagina", pagina);
  const qs = params.toString();
  redirect(qs ? `${target}?${qs}` : target);
}
