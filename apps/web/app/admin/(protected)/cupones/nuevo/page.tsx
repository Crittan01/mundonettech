import { PricingCreateView } from "@/components/admin/views/pricing-create-view";

export const metadata = { title: "Crear cupón" };

export default function NewCouponPage() {
  return <PricingCreateView resource="cupones" />;
}
