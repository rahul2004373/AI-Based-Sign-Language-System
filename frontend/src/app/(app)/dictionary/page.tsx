import type { Metadata } from "next";
import { BookOpen } from "lucide-react";

import { ComingSoon } from "@/components/app/coming-soon";
import { PageHeader } from "@/components/app/page-header";

export const metadata: Metadata = { title: "Data Dictionary" };

export default function DataDictionaryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Dictionary"
        description="The word-to-sign dictionary used to map transcripts."
      />

      <ComingSoon
        icon={BookOpen}
        title="Dictionary management is coming soon"
        description="You will be able to review dictionary entries, add missing words and tune how transcripts are mapped to signs."
        features={[
          "Browse and search the word → sign dictionary",
          "Add, edit and retire entries",
          "Import / export dictionaries (CSV or JSON)",
          "See which entries were matched in each video",
        ]}
      />
    </div>
  );
}
