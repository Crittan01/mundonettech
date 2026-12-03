import { PricingDetailView } from "@/components/admin/views/pricing-detail-view";

export const metadata = {
  title: "Editar paquete",
  robots: { index: false, follow: false },
};

export default async function EditBundlePage({
  params,
  searchParams,
}: PageProps<"/admin/paquetes/[id]">) {
  const { id } = await params;
  return <PricingDetailView resource="paquetes" id={id} searchParams={searchParams} />;
}
