/** Discriminated union returned by every Server Action. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail<T = never>(error: string): ActionResult<T> {
  return { ok: false, error };
}

/** Generic message for unexpected failures (constraint errors, network, ...). */
export const GENERIC_ERROR =
  "Something went wrong. Please try again in a moment.";
