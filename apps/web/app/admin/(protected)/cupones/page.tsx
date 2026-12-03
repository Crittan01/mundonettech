import { PricingListView } from "@/components/admin/views/pricing-list-view";

export const metadata = { title: "Cupones" };

export default function AdminCouponsPage({ searchParams }: PageProps<"/admin/cupones">) {
  return <PricingListView resource="cupones" searchParams={searchParams} />;
}
