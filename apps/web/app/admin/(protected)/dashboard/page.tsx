import { redirect } from "next/navigation";

import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Dashboard" };

const allowedDays = new Set(["7", "30", "90"]);

export default async function LegacyDashboardRedirectPage({
  searchParams,
}: PageProps<"/admin/dashboard">) {
  await requireAdminPage();
  const query = await searchParams;
  const rawDays = Array.isArray(query.days) ? query.days[0] : query.days;
  const trimmedDays = typeof rawDays === "string" ? rawDays.trim() : "";
  if (allowedDays.has(trimmedDays)) {
    redirect(`/admin?days=${encodeURIComponent(trimmedDays)}`);
  }
  redirect("/admin");
}
