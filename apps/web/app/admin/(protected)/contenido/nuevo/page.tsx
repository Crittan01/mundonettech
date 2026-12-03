import { redirect } from "next/navigation";

import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Crear página editorial" };

export default async function LegacyNewCmsRedirectPage() {
  await requireAdminPage("content:write");
  redirect("/admin/paginas/nuevo");
}
