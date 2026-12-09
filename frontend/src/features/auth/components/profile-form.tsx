"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { updateProfileAction } from "@/features/auth/actions";

export function ProfileForm({
  defaultFullName,
  email,
}: {
  defaultFullName: string;
  email: string;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(defaultFullName);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmed = fullName.trim();

    if (trimmed.length < 2) {
      setFieldError("Name must be at least 2 characters.");
      return;
    }

    setFieldError(null);

    startTransition(async () => {
      const result = await updateProfileAction({ fullName: trimmed });

      if (!result.ok) {
        setFormError(result.error);
        toast.error("Could not update profile", {
          description: result.error,
        });
        return;
      }

      toast.success("Profile updated");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <FieldGroup>
        {formError ? (
          <Alert variant="destructive">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        ) : null}

        <Field>
          <FieldLabel htmlFor="profile-email">Email</FieldLabel>
          <Input id="profile-email" value={email} readOnly disabled />
          <FieldDescription>
            Email changes are managed by Supabase Auth.
          </FieldDescription>
        </Field>

        <Field data-invalid={Boolean(fieldError)}>
          <FieldLabel htmlFor="profile-name">Full name</FieldLabel>
          <Input
            id="profile-name"
            value={fullName}
            maxLength={120}
            onChange={(event) => setFullName(event.target.value)}
            aria-invalid={Boolean(fieldError)}
            disabled={isPending}
          />
          <FieldError>{fieldError}</FieldError>
        </Field>

        <Field orientation="horizontal">
          <Button type="submit" disabled={isPending}>
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Save changes
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
