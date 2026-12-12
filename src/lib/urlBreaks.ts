/**
 * WHERE A LINE MAY BREAK INSIDE A URL — the architect's 2026-12-11 order, from Chris's screenshots
 * of the HUD at narrow width: "Wrap at word boundaries, and let long URLs break only at slashes or
 * dots."
 *
 * The HUD used `break-all`, which breaks ANY word at ANY letter — a slot label or a measure name
 * split mid-word. The classes are now `break-normal` (spaces only), and a URL, which has no spaces,
 * gets explicit break opportunities (`<wbr>`) after each `/` and `.` and nowhere else.
 *
 * A URL TOKEN is a whitespace-delimited run that starts with a scheme and `://`, with `urn:`, or
 * with `/` (an absolute path). Anything else keeps its dots: `3.14`, `e.g.` and `v1.2` are words,
 * and a break after their dot would be the very mid-word break this replaces.
 *
 * A run of separators breaks once, after the last of it — `https://` never splits between its two
 * slashes, `a/../b` never inside the `..`.
 *
 * Pure: returns the pieces; a `<wbr>` belongs between each consecutive pair. `pieces.join("")` is
 * the input, unchanged.
 */
const URL_TOKEN = /^(?:[a-z][a-z0-9+.-]*:\/\/|urn:|\/)/i;

/** After a `/` or `.` not followed by another. (`split` yields no empty last piece, so a trailing dot
 *  gets no break without an end-of-text arm — the 2026-12-11 mutant showed such an arm was decoration.) */
const BREAK_AFTER = /(?<=[/.])(?![/.])/;

export function urlBreakPieces(text: string): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const token of text.split(/(\s+)/)) {
    if (!URL_TOKEN.test(token)) {
      current += token;
      continue;
    }
    const parts = token.split(BREAK_AFTER);
    current += parts[0];
    for (const part of parts.slice(1)) {
      pieces.push(current);
      current = part;
    }
  }
  pieces.push(current);
  return pieces;
}
