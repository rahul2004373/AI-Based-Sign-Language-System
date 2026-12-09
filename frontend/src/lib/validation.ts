import type { ZodError } from "zod";

/** Returns the first human-readable validation issue. */
export function firstZodError(error: ZodError): string {
  const issue = error.issues[0];
  return issue?.message ?? "Invalid input.";
}
