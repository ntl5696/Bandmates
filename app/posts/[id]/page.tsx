import { Suspense } from "react";
import PostView from "../PostView";

export default function PostPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="page-loading" role="status">Loading post...</p>}>
      <PostFromParams params={params} />
    </Suspense>
  );
}

async function PostFromParams({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PostView id={id} />;
}
