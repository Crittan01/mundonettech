import { PricingDetailView } from "@/components/admin/views/pricing-detail-view";

export const metadata = {
  title: "Editar cupón",
  robots: { index: false, follow: false },
};

export default async function EditCouponPage({
  params,
  searchParams,
}: PageProps<"/admin/cupones/[id]">) {
  const { id } = await params;
  return <PricingDetailView resource="cupones" id={id} searchParams={searchParams} />;
}
