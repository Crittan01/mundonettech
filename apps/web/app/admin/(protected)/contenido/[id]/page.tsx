import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { single } from "@/lib/admin-search-params";
import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = {
  title: "Editar página editorial",
  robots: { index: false, follow: false },
};

export default async function LegacyCmsDetailRedirectPage({
  params,
  searchParams,
}: PageProps<"/admin/contenido/[id]">) {
  await requireAdminPage("content:read");
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();
  const created = single(raw.created)?.trim();
  redirect(created === "1" ? `/admin/paginas/${id}?created=1` : `/admin/paginas/${id}`);
}
