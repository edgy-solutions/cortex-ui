import { describe, expect, it } from "vitest";
import { readSubjectCandidates } from "./routing";

// The generated RouteDecision types `candidates` as unknown[]; this reader is cortex's reading
// of the rows. Each case below pins one field's arm directly, not through a renderer.
describe("readSubjectCandidates", () => {
  it("keeps a row that has no uri key, reading the uri as empty", () => {
    expect(readSubjectCandidates([{ label: "Unidentified Candidate", score: 0.3 }])).toEqual([
      { uri: "", label: "Unidentified Candidate", score: 0.3 },
    ]);
  });

  it("drops a label that is not a string, and keeps the rest of the row", () => {
    expect(readSubjectCandidates([{ uri: "urn:a", label: 7, score: 0.5 }])).toEqual([
      { uri: "urn:a", score: 0.5 },
    ]);
  });

  it("keeps every field of a whole row, so the two cases above are not passing on an empty reader", () => {
    expect(readSubjectCandidates([{ uri: "urn:b", label: "B", score: 0.9 }])).toEqual([
      { uri: "urn:b", label: "B", score: 0.9 },
    ]);
  });
});
