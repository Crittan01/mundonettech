import { PricingListView } from "@/components/admin/views/pricing-list-view";

export const metadata = { title: "Escalas mayoristas" };

export default function AdminWholesalePage({ searchParams }: PageProps<"/admin/mayorista">) {
  return <PricingListView resource="mayorista" searchParams={searchParams} />;
}
