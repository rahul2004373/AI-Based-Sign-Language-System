import type { Metadata } from "next";
import { connection } from "next/server";

import { PageHeader } from "@/components/app/page-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ProfileForm } from "@/features/auth/components/profile-form";
import { ensureUserRecord, requireUser } from "@/lib/auth";
import { formatDate, getInitials } from "@/lib/format";

export const metadata: Metadata = { title: "Profile" };

export const instant = false;

export default async function ProfilePage() {
  await connection();

  const user = await requireUser();
  const record = await ensureUserRecord(user);

  const displayName = record.fullName ?? user.email;
  const initials = getInitials(displayName);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        description="Your account details and how you appear in the app."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card className="h-fit">
          <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
            <Avatar className="size-16">
              {user.avatarUrl ? (
                <AvatarImage src={user.avatarUrl} alt={displayName} />
              ) : null}
              <AvatarFallback className="text-lg">{initials}</AvatarFallback>
            </Avatar>
            <div className="space-y-1">
              <p className="font-medium">{displayName}</p>
              <p className="text-sm text-muted-foreground">{user.email}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Member since {formatDate(record.createdAt)}
            </p>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">Account details</CardTitle>
            <CardDescription>
              Update the name shown across your workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileForm
              defaultFullName={record.fullName ?? ""}
              email={user.email}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
