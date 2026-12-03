import { redirect } from "next/navigation";

import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Dashboard" };

export default async function LegacyDashboardRedirectPage({
  searchParams,
}: PageProps<"/admin/dashboard">) {
  await requireAdminPage();
  const query = await searchParams;
  const rawDays = Array.isArray(query.days) ? query.days[0] : query.days;
  if (rawDays !== undefined && rawDays.trim().length > 0) {
    redirect(`/admin?days=${encodeURIComponent(rawDays)}`);
  }
  redirect("/admin");
}
