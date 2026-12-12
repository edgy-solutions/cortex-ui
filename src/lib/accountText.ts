/**
 * THE ANSWER'S ACCOUNT SENTENCE — what the answer covered, left out or did not answer, in the
 * producer's own words. Ruled 2026-12-12: it is declared at the ANSWER level (`account_text`,
 * beside `components`, never on one) and cortex draws it under any card kind. `AnswerBody` is the
 * one place it is drawn.
 *
 * THE PRODUCER ALSO APPENDS IT TO A DOCUMENT. invincible-agent `dynamic_supervisor._attach_account`
 * adds `"\n\n" + text` to the first component carrying a string `markdown_content`, for clients
 * that read only the document. Drawn as sent, a document card would say it twice, so that exact
 * suffix is taken off here and the line below the card says it once, in the same place for every
 * kind. Anything but the exact suffix is the document's own text and is left alone.
 *
 * Pure: the components handed in are never mutated (the store and the exports keep what was sent).
 */
export interface SplitAccount {
  /** The sentences, newline-separated, exactly as sent; null when the producer stated none. */
  text: string | null;
  /** The components to draw: the same array unless a document's appended copy was taken off. */
  components: unknown[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function splitAccount(envelope: unknown, components: unknown[]): SplitAccount {
  const text = isRecord(envelope) ? envelope.account_text : undefined;
  if (typeof text !== "string" || text.trim() === "") return { text: null, components };

  const suffix = `\n\n${text}`;
  const at = components.findIndex(
    (c) => isRecord(c) && typeof c.markdown_content === "string" && c.markdown_content.endsWith(suffix),
  );
  if (at < 0) return { text, components };
  const doc = components[at] as { markdown_content: string };
  const copy = [...components];
  copy[at] = { ...doc, markdown_content: doc.markdown_content.slice(0, -suffix.length) };
  return { text, components: copy };
}
