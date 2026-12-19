import { AUTHZ_UNAVAILABLE_LINE, httpStatusOf, signInLine } from "@/auth/authGate";

/**
 * The line for a failed `GET /data_module/figures`, shared by InlineFigures and FiguresSlideIn so the two never drift:
 * a 401 is the sign-in sentence, a 503 is the permission service being down (saf #854: never a missing or empty list),
 * anything else keeps "Could not load figures: <status> <statusText>". Keyed on the status number, never the message.
 */
export function figuresFailureLine(err: unknown): string {
  const signIn = signInLine(err);
  if (signIn !== null) return signIn;
  if (httpStatusOf(err) === 503) return AUTHZ_UNAVAILABLE_LINE;
  return `Could not load figures: ${err instanceof Error ? err.message : String(err)}`;
}
