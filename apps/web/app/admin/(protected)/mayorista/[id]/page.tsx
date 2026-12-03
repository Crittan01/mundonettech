import { PricingDetailView } from "@/components/admin/views/pricing-detail-view";

export const metadata = {
  title: "Editar escala mayorista",
  robots: { index: false, follow: false },
};

export default async function EditWholesalePage({
  params,
  searchParams,
}: PageProps<"/admin/mayorista/[id]">) {
  const { id } = await params;
  return <PricingDetailView resource="mayorista" id={id} searchParams={searchParams} />;
}
