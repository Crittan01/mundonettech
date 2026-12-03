import { PostSaleQueueView } from "@/components/admin/views/postsale-queue-view";

export const metadata = { title: "Retractos y cambios" };

export default function AdminReturnsPage({ searchParams }: PageProps<"/admin/retractos">) {
  return <PostSaleQueueView kind="RETURNS" searchParams={searchParams} />;
}
