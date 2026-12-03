import { PricingListView } from "@/components/admin/views/pricing-list-view";

export const metadata = { title: "Paquetes y bundles" };

export default function AdminBundlesPage({ searchParams }: PageProps<"/admin/paquetes">) {
  return <PricingListView resource="paquetes" searchParams={searchParams} />;
}
