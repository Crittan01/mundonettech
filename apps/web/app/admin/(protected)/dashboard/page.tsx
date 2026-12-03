import { redirect } from "next/navigation";

import { requireAdminPage } from "@/lib/security/admin-auth";

export const metadata = { title: "Dashboard" };

const safeDaysParamPattern = /^[0-9a-zA-Z_-]{1,16}$/;

export default async function LegacyDashboardRedirectPage({
  searchParams,
}: PageProps<"/admin/dashboard">) {
  await requireAdminPage();
  const query = await searchParams;
  const rawDays = Array.isArray(query.days) ? query.days[0] : query.days;
  const trimmedDays = typeof rawDays === "string" ? rawDays.trim() : "";
  if (safeDaysParamPattern.test(trimmedDays)) {
    redirect(`/admin?days=${encodeURIComponent(trimmedDays)}`);
  }
  redirect("/admin");
}
