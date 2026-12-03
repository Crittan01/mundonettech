import { PricingCreateView } from "@/components/admin/views/pricing-create-view";

export const metadata = { title: "Crear escala mayorista" };

export default function NewWholesalePage() {
  return <PricingCreateView resource="mayorista" />;
}
