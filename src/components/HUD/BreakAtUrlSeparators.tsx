import { Fragment } from "react";
import { urlBreakPieces } from "@/lib/urlBreaks";

/**
 * Text that wraps at word boundaries, with a URL breakable only after its slashes and dots. See
 * `urlBreaks.ts`. The container carries `break-normal`; this supplies the URL's break points.
 */
export function BreakAtUrlSeparators({ text }: { text: string }) {
  const pieces = urlBreakPieces(text);
  return (
    <>
      {pieces.map((piece, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {piece}
        </Fragment>
      ))}
    </>
  );
}
