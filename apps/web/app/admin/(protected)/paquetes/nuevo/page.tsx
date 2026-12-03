import { PricingCreateView } from "@/components/admin/views/pricing-create-view";

export const metadata = { title: "Crear paquete" };

export default function NewBundlePage() {
  return <PricingCreateView resource="paquetes" />;
}
