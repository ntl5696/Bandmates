import { Suspense } from "react";
import MusicianProfile from "../../MusicianProfile";

export default function MusicianPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="page-loading" role="status">Loading musician profile...</p>}>
      <ProfileFromParams params={params} />
    </Suspense>
  );
}

async function ProfileFromParams({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MusicianProfile id={id} />;
}
