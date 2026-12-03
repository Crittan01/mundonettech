import { PostSaleQueueView } from "@/components/admin/views/postsale-queue-view";

export const metadata = { title: "Soporte y PQR" };

export default function AdminSupportPage({ searchParams }: PageProps<"/admin/soporte">) {
  return <PostSaleQueueView kind="TICKETS" searchParams={searchParams} />;
}
