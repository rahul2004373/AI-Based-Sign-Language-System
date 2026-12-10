import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Upload } from "lucide-react";

import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { LibraryView } from "@/features/videos/components/library-view";
import { listVideosForUser } from "@/features/videos/queries";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "My Library" };

export const instant = false;

export default async function LibraryPage() {
  await connection();

  const user = await requireUser();
  const videos = await listVideosForUser(user.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Library"
        description="Every video you have uploaded, with its pipeline status and details."
        actions={
          <Button asChild>
            <Link href="/upload">
              <Upload className="size-4" />
              Upload video
            </Link>
          </Button>
        }
      />

      <LibraryView videos={videos} />
    </div>
  );
}
