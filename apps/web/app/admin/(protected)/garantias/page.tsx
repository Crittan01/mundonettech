import { PostSaleQueueView } from "@/components/admin/views/postsale-queue-view";

export const metadata = { title: "Garantías por serial" };

export default function AdminWarrantiesPage({ searchParams }: PageProps<"/admin/garantias">) {
  return <PostSaleQueueView kind="WARRANTIES" searchParams={searchParams} />;
}
