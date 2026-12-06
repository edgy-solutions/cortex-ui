import { readFileSync } from "node:fs";
import path from "node:path";
/**
 * ORDER IS THE ANSWER, AND THE SHARE IS THE POINT.
 *
 * `DELTA_SET` was the candidate for this payload and the argument against it was an
 * abstraction — "the axis is inverted" — so it was tested by mapping the producer's real
 * fields. It fails in four concrete places, and three of them are testable here: there is no
 * slot for `share_of_total` (the field that answers the question), `affected[]` would be
 * permanently empty, and DELTA_SET groups by direction and discards ordering.
 *
 * What this archetype must never do is the thing reuse would have forced: infer a verdict from
 * a sign, or re-sort what the producer ranked.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ContributionRanking, readWithheldTail } from "./Card";
import { formatAmount } from "@/lib/formatAmount";
import { FINANCE_VARIANCE_DRIVERS_ROWS, CONTRIBUTION_RANKING_FIXTURES } from "./fixtures";
import type { ContributionRow } from "./contract";

/** The row buttons, taken BEFORE a click — the inspector adds a Close button. */
const rowButtons = () =>
  Array.from(document.querySelector("ol")!.querySelectorAll("button")) as HTMLButtonElement[];
/** The detail view's extras list, after clicking row `i`. Null when it has none. */
const openExtras = (i: number) => {
  fireEvent.click(rowButtons()[i]);
  return document.querySelector("[data-cell-inspector] [data-inspector-extras]");
};

afterEach(cleanup);

/** The producer's real row shape, field for field. */
const rows = () => [
  { entity_id: "CA1", entity_name: "Control Account 3.1", contribution: -800000, share_of_total: 0.62, favourable: false, bcws: 3000000, bcwp: 2200000, acwp: 3000000 },
  { entity_id: "CA2", entity_name: "Control Account 4.2", contribution: -300000, share_of_total: 0.23, favourable: false },
  { entity_id: "CA3", entity_name: "Control Account 2.7", contribution: 120000, share_of_total: 0.09, favourable: true },
];

describe("the producer's order is rendered verbatim", () => {
  it("does NOT re-sort — the ranking is upstream", () => {
    // Re-sorting here would be a second implementation of the ranking, and the two would
    // disagree the first time the producer changed its tie-break. Given deliberately
    // out-of-magnitude order, the render must follow the array.
    const scrambled = [rows()[2], rows()[0], rows()[1]];
    render(<ContributionRanking rows={scrambled} value_unit="USD" />);
    const names = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(names[0]).toContain("Control Account 2.7");
    expect(names[1]).toContain("Control Account 3.1");
  });
});

describe("the verdict is the producer's, never inferred from the sign", () => {
  it("a positive contribution marked ADVERSE renders adverse", () => {
    // The trap reuse would have set: in cost variance a positive number is favourable, in
    // another measure it is not. A renderer deciding from `contribution > 0` is right on this
    // payload and wrong on the next.
    render(
      <ContributionRanking
        rows={[{ entity_id: "x", entity_name: "X", contribution: 5000, favourable: false, share_of_total: 1 }]}
        value_unit="USD"
      />,
    );
    const amount = screen.getByText(/5(\.0)?K USD/);
    expect(amount.className).toMatch(/rose/);
  });

  it("an UNSTATED verdict is neutral, not a guess", () => {
    render(
      <ContributionRanking
        rows={[{ entity_id: "x", entity_name: "X", contribution: 5000, share_of_total: 1 }]}
        value_unit="USD"
      />,
    );
    const amount = screen.getByText(/5(\.0)?K USD/);
    expect(amount.className).not.toMatch(/rose|emerald/);
  });
});

describe("the share carries the meaning", () => {
  it("a NULL share renders absent, never 0%", () => {
    // Null means the total was zero — there is no share of nothing. "0%" would read as
    // "contributes nothing", which is the opposite of "we cannot say".
    render(
      <ContributionRanking
        rows={[{ entity_id: "x", entity_name: "X", contribution: 400, share_of_total: null }]}
      />,
    );
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.queryByText("0%")).toBeNull();
  });

  it("bars scale to the LARGEST share present, not to 100%", () => {
    // A set whose biggest driver is 9% would otherwise draw four invisible bars.
    const small = [
      { entity_id: "a", entity_name: "A", contribution: 90, share_of_total: 0.09 },
      { entity_id: "b", entity_name: "B", contribution: 30, share_of_total: 0.03 },
    ];
    const { container } = render(<ContributionRanking rows={small} />);
    const widths = [...container.querySelectorAll("span[style]")].map(
      (el) => (el as HTMLElement).style.width,
    );
    expect(widths[0]).toBe("100%");
    expect(parseFloat(widths[1])).toBeCloseTo(33.3, 0);
  });
});

describe("a caveat is rendered on the row it qualifies", () => {
  it("shows the producer's note beside its own contributor", () => {
    // The level-of-effort case: a schedule variance that is structurally zero and carries no
    // information about progress. Shown anywhere else, it is a caveat nobody connects to the
    // number it qualifies.
    render(
      <ContributionRanking
        rows={[
          { entity_id: "a", entity_name: "A", contribution: 1, share_of_total: 1 },
          { entity_id: "b", entity_name: "B", contribution: 2, share_of_total: 1, note: "LEVEL_OF_EFFORT: carries no information about progress." },
        ]}
      />,
    );
    const noted = screen.getAllByRole("button")[1];
    expect(noted.textContent).toContain("LEVEL_OF_EFFORT");
  });
});

describe("it refuses rather than drawing an empty ranking", () => {
  it("no rows", () => {
    render(<ContributionRanking rows={[]} />);
    expect(screen.getByText(/no contributors recorded/)).toBeTruthy();
  });

  it("a contributor with no contribution", () => {
    render(<ContributionRanking rows={[{ entity_id: "a", entity_name: "A" }]} />);
    expect(screen.getByText(/carries no contribution/)).toBeTruthy();
  });

  it("a contributor with no name", () => {
    // A row that cannot be identified cannot be ranked against anything. Rendering it as a
    // blank line in an ordered list would put an anonymous entry between two named ones and
    // let a reader think the gap was the data.
    render(<ContributionRanking rows={[{ entity_id: "a", contribution: 5 }]} />);
    expect(screen.getByText(/missing its name/)).toBeTruthy();
  });
  it("inspects through the shared panel", () => {
    render(<ContributionRanking rows={rows()} value_unit="USD" />);
    expect(document.querySelector("[data-cell-inspector]")).toBeNull();
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(document.querySelector("[data-cell-inspector]")).not.toBeNull();
  });
});

describe("direction is legible without colour", () => {
  it("shows the SIGN explicitly, plus included", () => {
    // In a list where some contributions push a total up and others pull it down, a bare number
    // reads as a magnitude and the direction has to be inferred from a colour — the channel a
    // projector loses first. `formatAmount` already carries a minus; only the plus is added.
    render(
      <ContributionRanking
        rows={[
          { entity_id: "a", entity_name: "A", contribution: 120000, share_of_total: 0.1, favourable: true },
          { entity_id: "b", entity_name: "B", contribution: -800000, share_of_total: 0.6, favourable: false },
        ]}
        value_unit="USD"
      />,
    );
    const rows = screen.getAllByRole("button");
    expect(rows[0].textContent, "a favourable contribution shows no plus").toMatch(/\+120(\.0)?K USD/);
    expect(rows[1].textContent).toMatch(/-800(\.0)?K USD/);
  });
});

/**
 * A CARD THAT DRAWS WITHOUT ITS DISTINCTION IS HARDER TO CATCH THAN ONE THAT DOES NOT DRAW.
 *
 * `favourable` absent renders grey, which is right. On its own it was also invisible: a payload
 * where NO row carries a verdict drew a full ranking of grey bars under a legend advertising two
 * colours that never appeared, and it looked complete.
 *
 * The live case is exactly this. `cost_category_breakdown` emits `direction: up|down|flat` where
 * this component reads `favourable`, so every row arrives unjudged — while a sibling cost verb
 * emits `neutral|degraded|improved` and lines up. Name AND vocabulary differ, in one file. With
 * the cost subject bindings landed the card is now SELECTED and DRAWS; it just draws flattened,
 * which is the shape most likely to be scored as a pass.
 *
 * NOTHING HERE INFERS THE VERDICT. Deciding that a cost category rising is adverse is the
 * producer's semantic call. Cortex owes the reader the fact that it is MISSING.
 */
describe("an unjudged ranking says so", () => {
  const unjudgedRows = (n = 3) =>
    Array.from({ length: n }, (_, i) => ({
      rank: i + 1,
      entity_id: `E${i}`,
      entity_name: `Category ${i}`,
      contribution: 100 - i * 10,
      share_of_total: 0.4 - i * 0.1,
      // `direction`, which this component does not read — the live shape.
      direction: "up",
    }));

  it("says NO DIRECTION STATED when the producer judged nothing", () => {
    render(<ContributionRanking rows={unjudgedRows()} scope_label="Lot 4" />);
    expect(document.querySelector("[data-no-verdict]")).toBeTruthy();
    expect(screen.getByText(/no direction stated/)).toBeTruthy();
  });

  it("does not advertise colours that are not on screen", () => {
    // The legend told a reader green and red meant something here, which invites reading the
    // absence of green as "nothing was favourable" rather than "nothing was judged".
    render(<ContributionRanking rows={unjudgedRows()} scope_label="Lot 4" />);
    expect(document.querySelector("[data-legend-unjudged]")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/favourable/);
    expect(document.body.textContent).not.toMatch(/adverse/);
  });

  it("still draws the ranking — the distinction is missing, the answer is not", () => {
    // The rows are real and the shares are real. Refusing to draw would discard a good answer
    // over a field the producer did not send.
    render(<ContributionRanking rows={unjudgedRows()} scope_label="Lot 4" />);
    expect(screen.getByText("Category 0")).toBeTruthy();
    expect(document.querySelectorAll("li").length).toBe(3);
  });

  it("says NOTHING when the producer DID judge — the control", () => {
    // Without this, a component that always warned would pass every assertion above.
    const judged = unjudgedRows().map((r, i) => ({ ...r, favourable: i === 0 }));
    render(<ContributionRanking rows={judged} scope_label="Lot 4" />);
    expect(document.querySelector("[data-no-verdict]")).toBeNull();
    expect(document.querySelector("[data-legend-unjudged]")).toBeNull();
    expect(document.body.textContent).toMatch(/favourable/);
  });

  it("marks a MIXED set, where grey sits beside colours", () => {
    // Some judged and some not is a different payload from all judged, and grey among colours
    // must not read as a third verdict.
    const mixed = unjudgedRows().map((r, i) => (i === 0 ? { ...r, favourable: true } : r));
    render(<ContributionRanking rows={mixed} scope_label="Lot 4" />);
    expect(document.querySelector("[data-legend-partial]")).toBeTruthy();
    expect(document.querySelector("[data-no-verdict]")).toBeNull();
  });

  it("does NOT read `direction`, however tempting the field name is", () => {
    // The semantic call belongs to the producer: a cost category rising may or may not be bad,
    // and one cost verb already uses `neutral|degraded|improved` for the same field name while
    // another uses `up|down|flat`. Reading either here would be a guess dressed as a judgement.
    // ASSERTS AN ACCESS, NOT THE WORD. Written as `/\bdirection\b/` this failed on the
    // component's own user-facing copy — "no direction stated" and the legend label — which is
    // prose ABOUT the field being absent, accused of being a read of it. The instrument and the
    // subject sharing a surface; the fix is to match the shape of a field access instead.
    const src = readFileSync(path.join(__dirname, "Card.tsx"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toMatch(/\.\s*direction\b/);
    expect(src).not.toMatch(/\[["']direction["']\]/);
    // Positive control: the read it DOES make is present, so a stripped file cannot pass this.
    expect(src).toMatch(/\.\s*favourable\b/);
  });
});

/**
 * THE COST CARD WALK — two findings measured on the rolled fleet, both render-side.
 *
 * The engine payload was correct in both cases. That is what makes them the dangerous kind: the
 * card drew, the numbers matched the walk sheet to the decimal, and the defects were in what it
 * did NOT draw and what it asserted on the data's behalf.
 *
 * `expected_fields` cannot catch either. Every archetype but CHART_WIDGET returns NOT_EVALUATED,
 * so a card with a missing column satisfies its declaration and scores as a pass.
 */
describe("the payload's own columns are not dropped", () => {
  /** Q6's labour rows, field for field — a breakdown that carries hours and a rate. */
  const labour = () => [
    { entity_id: "L1", entity_name: "Direct labour", contribution: 4938800.0, share_of_total: 0.6236, hours: "61735", rate: "80" },
    { entity_id: "L2", entity_name: "Overhead", contribution: 1888300.0, share_of_total: 0.2385, hours: "23604", rate: "80" },
    { entity_id: "L3", entity_name: "Fringe", contribution: 1092000.0, share_of_total: 0.1379, hours: "13650", rate: "80" },
  ];

  it("SHOWS hours and rate, which the card was dropping", () => {
    // The walk sheet predicted this and said why it is invisible: if the card shows only money,
    // the extra columns are being dropped and nothing reports it.
    render(<ContributionRanking rows={labour()} value_unit="USD" />);
    const first = rowButtons()[0];
    expect(first.querySelector("[data-extra-columns]")).not.toBeNull();
    const extras = openExtras(0)!;
    expect(extras.textContent).toContain("61735");
    expect(extras.textContent).toContain("hours");
    expect(extras.textContent).toContain("rate");
  });

  it("labels them with the PRODUCER's field names, not prettified", () => {
    // A title-cased local synonym is the translation layer ADR-0045 refused — and the cost lane
    // hit exactly that when one verb title-cased its keys while another read a label table.
    const rows = [{ ...labour()[0], rate_vintage: "2021-02-01" }, labour()[1]];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    expect(openExtras(0)!.textContent).toContain("rate_vintage");
  });

  it("does NOT format a NUMERIC extra as money either", () => {
    // Q6 sends hours and rate as STRINGS, so the string path alone left a money-formatting
    // mutation alive — it only fires on numbers. Another verb sending a numeric hours count is
    // the case that would have shipped wrong: the money formatter prints it as dollars, a unit
    // this card was never told the column carries.
    const rows = [
      { entity_id: "a", entity_name: "A", contribution: 100, share_of_total: 0.5, quantity: 61735 },
      { entity_id: "b", entity_name: "B", contribution: 50, share_of_total: 0.5 },
    ];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    const extras = openExtras(0)!;
    expect(extras.textContent).toContain("61735");
    // The money formatter prefixes and abbreviates; the raw figure does neither. Asserted as
    // plain containment, because the regex written here carried literal BACKSPACE bytes — a
    // shell heredoc turned each \b into 0x08 — leaving a bare end-of-string anchor that
    // matched everything and failed against a correct render.
    expect(extras.textContent).not.toContain("$");
    expect(extras.textContent).not.toContain("61.7K");
  });

  it("does NOT format them as money — hours are not dollars", () => {
    // The money formatter would print an hours count as dollars, a unit this card was never
    // told they carry. Asserted by requiring the raw figure and forbidding a currency mark on it.
    render(<ContributionRanking rows={labour()} value_unit="USD" />);
    const extras = openExtras(0)!;
    expect(extras.textContent).toContain("61735");
    expect(extras.textContent).not.toContain("$61");
  });

  it("shows NOTHING when the row carries nothing extra — the control", () => {
    // Without this, a card that always drew an empty extras strip would pass the assertions
    // above while adding a blank line to every row in the list.
    render(<ContributionRanking rows={rows()} value_unit="USD" />);
    expect(document.querySelector("[data-extra-columns]")).toBeNull();
    expect(openExtras(0)).toBeNull();
  });

  it("does not re-show a field the card already speaks for", () => {
    // share_of_total, favourable and the note are rendered in their own places; repeating them
    // as raw columns would be the same figure twice with two formattings.
    render(<ContributionRanking rows={rows()} value_unit="USD" />);
    const first = rowButtons()[0];
    expect(first.textContent).not.toContain("share_of_total");
    expect(first.textContent).not.toContain("favourable");
    fireEvent.click(first);
    const opened = document.querySelector("[data-cell-inspector]")!.textContent!;
    expect(opened).not.toContain("share_of_total");
    expect(opened).not.toContain("favourable");
  });

  it("does not resurrect `direction` as a column", () => {
    // It is deliberately not read as a judgement. Showing it as a column would reintroduce it
    // as one, with the reader doing the inference this card refuses to.
    const rows = [
      { entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 0.5, direction: "up" },
      { entity_id: "b", entity_name: "B", contribution: 10, share_of_total: 0.5, direction: "down" },
    ];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    expect(document.body.textContent).not.toContain("direction up");
    openExtras(0);
    expect(document.querySelector("[data-cell-inspector]")!.textContent).not.toContain("direction");
    expect(document.body.textContent).not.toContain("direction up");
  });

  it("skips a field that is null or blank rather than printing a hole", () => {
    const rows = [
      { entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1, vintage: null, tag: "   " },
      { entity_id: "b", entity_name: "B", contribution: 5, share_of_total: 1 },
    ];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    expect(document.querySelector("[data-extra-columns]")).toBeNull();
    expect(openExtras(0)).toBeNull();
  });
});

describe("a share is not signed like a delta", () => {
  it("a wholly positive breakdown carries NO plus", () => {
    // `+$4.9M` reads as a RISE of 4.9M when the figure is 62% of the spend. The payload sends a
    // plain positive number and asserts no direction; the plus asserted one for it.
    const rows = [
      { entity_id: "L1", entity_name: "Direct labour", contribution: 4938800.0, share_of_total: 0.6236 },
      { entity_id: "L2", entity_name: "Overhead", contribution: 1888300.0, share_of_total: 0.2385 },
    ];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    expect(document.body.textContent).not.toContain("+10K USD");
    expect(document.body.textContent).toMatch(/4\.9M USD/);
  });

  it("a SIGNED set keeps its plus — the control, and the case it was built for", () => {
    // A variance decomposition where some rows push the total up and others pull it down. There
    // a bare number reads as a magnitude and the direction has to come from a colour, which is
    // the channel a projector loses first. Removing the plus outright would have broken this.
    const rows = [
      { entity_id: "a", entity_name: "A", contribution: 120000, share_of_total: 0.1, favourable: true },
      { entity_id: "b", entity_name: "B", contribution: -800000, share_of_total: 0.6, favourable: false },
    ];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    expect(document.body.textContent).toMatch(/\+120(\.0)?K USD/);
    expect(document.body.textContent).toMatch(/-800(\.0)?K USD/);
  });

  it("ONE negative row is enough to make the whole set signed", () => {
    // The discriminator is the SET, not the row: in a mixed list every positive figure needs to
    // be distinguishable from the negatives beside it.
    const rows = [
      { entity_id: "a", entity_name: "A", contribution: 10000, share_of_total: 0.5 },
      { entity_id: "b", entity_name: "B", contribution: -1, share_of_total: 0.5 },
    ];
    render(<ContributionRanking rows={rows} value_unit="USD" />);
    expect(document.body.textContent).toContain("+10K USD");
  });
});

/**
 * THE SIGN IS A DECLARED ABSENCE NOW, AND THESE ARE WHAT MAKE THAT LOAD-BEARING.
 *
 * ADR-0055 §2 requires a fixture to discriminate against the card's DECLARED ABSENCES — each
 * flips at least one — and rules that a decision no attribute names may not be packaged. This
 * card was the worked case: SIXTEEN branch points against FOUR attributes, with its sharpest
 * decision living as one character of rendered text.
 *
 * ⛔ THE HOLE THAT RULING CLOSES: a replacement card that DROPPED the signed-set gating would
 * have passed an attribute-level parity seal. Every declared absence still declared; the card
 * printing a `+` on a set of pure shares, asserting a movement the payload never claimed; the
 * seal green. `data-sign-withheld` is what makes that assertable, and the pairing below is what
 * stops the attribute becoming decoration — a declared absence nobody asserts is the mechanism
 * failing inside the contract written to require it.
 */
describe("the withheld sign is declared, and the declaration is checked", () => {
  /** All positive: shares of one total, no second direction. */
  const unsigned = () => [
    { entity_id: "A", entity_name: "Labour", contribution: 4900000, share_of_total: 0.62 },
    { entity_id: "B", entity_name: "Materials", contribution: 3000000, share_of_total: 0.38 },
  ];

  it("declares the withholding, and withholds — the PAIRING, not either half", () => {
    // Either alone is satisfiable by a wrong card: an attribute with a `+` beside it is a lie,
    // and a missing `+` with nothing declaring why is the invisible decision this closes.
    render(<ContributionRanking rows={unsigned()} value_unit="USD" />);
    const said = document.querySelector("[data-sign-withheld]");
    expect(said, "the card withheld the sign and did not say so").not.toBeNull();
    expect(said!.textContent).toMatch(/unsigned/i);
    // And no figure carries a plus.
    const figures = screen.getAllByRole("button").map((b) => b.textContent ?? "").join(" ");
    expect(figures).not.toContain("+");
  });

  it("does NOT declare it on a signed set, and shows the sign — the control", () => {
    // Without this, a card that always declared withholding would pass the test above while
    // stripping the `+` from a variance decomposition, where the direction IS the finding.
    const signed = [...unsigned(), { entity_id: "C", entity_name: "Rework", contribution: -800000 }];
    render(<ContributionRanking rows={signed} value_unit="USD" />);
    expect(document.querySelector("[data-sign-withheld]")).toBeNull();
    const figures = screen.getAllByRole("button").map((b) => b.textContent ?? "").join(" ");
    expect(figures).toContain("+");
  });

  it("is a DIFFERENT fact from `no-verdict`, though both say 'direction'", () => {
    // `no-verdict` is the PRODUCER stating no judgement; this is the DATA carrying one direction.
    // Both true at once, and they have different repairs — the first is answered by a producer
    // emitting a verdict, the second never is, because a pure breakdown is not missing anything.
    render(<ContributionRanking rows={unsigned()} value_unit="USD" />);
    expect(document.querySelector("[data-sign-withheld]")).not.toBeNull();
    expect(document.querySelector("[data-no-verdict]")).not.toBeNull();
    expect(document.querySelector("[data-sign-withheld]")).not.toBe(
      document.querySelector("[data-no-verdict]"),
    );
  });
});

/**
 * THE POPULATION, NOT THE INSTANCE.
 *
 * `signedSet` was the branch I looked at hardest and declaring it alone would have fixed ONE of
 * twelve unattributed decisions. Ruled 2026-09-18: derive which carry a SEMANTIC CLAIM — a
 * decision a reader would act on — declare an absence for each, and write the presentational ones
 * down as excluded, because an exclusion nobody recorded is indistinguishable from a branch
 * nobody looked at.
 *
 * Two more carried claims. The rest are excluded with reasons, in the card.
 */
describe("the other decisions that carry a claim", () => {
  it("declares a NULL SHARE as absent, not as zero", () => {
    // The card already argued this — "the total was nought; 0% would read as contributes
    // nothing" — and the whole of the claim was an em-dash. A replacement rendering 0% would
    // have passed every seal, asserting that a contributor contributes nothing.
    render(
      <ContributionRanking
        rows={[{ entity_id: "a", entity_name: "A", contribution: 10, share_of_total: null }]}
        value_unit="USD"
      />,
    );
    const said = document.querySelector("[data-share-absent]");
    expect(said, "a null share was drawn with nothing naming it").not.toBeNull();
    expect(document.body.textContent).not.toContain("0%");
  });

  it("does NOT declare it when a share is present — the control", () => {
    render(
      <ContributionRanking
        rows={[{ entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 0.5 }]}
        value_unit="USD"
      />,
    );
    expect(document.querySelector("[data-share-absent]")).toBeNull();
  });

  it("names a field that ARRIVED and cannot be drawn here", () => {
    // An object has no one-cell rendering, correctly. Dropping it silently shows a
    // complete-looking row with a key missing from it — the same defect ExtraColumns exists to
    // repair, one level down.
    render(
      <ContributionRanking
        rows={[
          {
            entity_id: "a",
            entity_name: "A",
            contribution: 10,
            share_of_total: 1,
            breakdown: { labour: 4, materials: 6 },
          },
        ]}
        value_unit="USD"
      />,
    );
    const el = document.querySelector("[data-extras-dropped]")!;
    expect(el).not.toBeNull();
    expect(el.getAttribute("data-extras-dropped")).toBe("breakdown");
    fireEvent.click(rowButtons()[0]);
    expect(
      document.querySelector("[data-cell-inspector] [data-inspector-dropped]")!.textContent,
    ).toContain("breakdown");
  });

  it("⛔ NAMES THE KEY AND NEVER THE VALUE", () => {
    // Same rule as the HUD's unread-fields panel: a value this card has no treatment for has no
    // units and no formatter, and may carry what the classification does not permit here.
    render(
      <ContributionRanking
        rows={[
          {
            entity_id: "a",
            entity_name: "A",
            contribution: 10,
            share_of_total: 1,
            breakdown: { secret: "COMMERCIALLY-SENSITIVE-9912" },
          },
        ]}
        value_unit="USD"
      />,
    );
    fireEvent.click(rowButtons()[0]);
    expect(document.body.innerHTML).not.toContain("COMMERCIALLY-SENSITIVE-9912");
    expect(
      document.querySelector("[data-cell-inspector] [data-inspector-dropped]")!.textContent,
    ).toContain("breakdown");
  });

  it("⛔ A DEFAULTED BOUND AND A CHOSEN ONE MUST RENDER DIFFERENTLY", () => {
    // W4-2's seal, and a DISCRIMINATION test for the same reason W4-1's is: a card that printed
    // `threshold` and dropped `threshold_defaulted` would draw these two payloads identically
    // and would pass any assertion that merely checks the bound is on screen.
    //
    // THE TWO FACTS HAVE DIFFERENT CONSEQUENCES, which is why the producer went to the trouble of
    // resolving its default inside the function instead of in the signature: a bound the caller
    // never chose is an assumption, and a bound they named is a decision.
    const rows = [{ entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1 }];
    render(<ContributionRanking rows={rows} value_unit="USD" threshold="0.25" threshold_defaulted />);
    const defaulted = document.querySelector("[data-card-extras]")!.textContent;
    cleanup();
    render(
      <ContributionRanking rows={rows} value_unit="USD" threshold="0.25" threshold_defaulted={false} />,
    );
    const chosen = document.querySelector("[data-card-extras]")!.textContent;
    expect(defaulted).not.toBe(chosen);
    expect(defaulted).toContain("true");
    expect(chosen).toContain("false");
  });

  it("shows the bound under the PRODUCER'S name, verbatim — 0.25 is not 25%", () => {
    // The value is a STRING from the producer (`str(Decimal)`) and stays one. Reparsing it into a
    // percentage would be this card doing arithmetic on a number whose units it was never told,
    // and rescaling a bound is how a 0.25 becomes a 25 that later reads as 2500%.
    render(
      <ContributionRanking
        rows={[{ entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1 }]}
        value_unit="USD"
        threshold="0.25"
        threshold_defaulted
      />,
    );
    const el = document.querySelector("[data-card-extras]")!;
    expect(el.textContent).toContain("threshold");
    expect(el.textContent).toContain("0.25");
    expect(el.textContent).not.toContain("25%");
    // NOT FORMATTED AS MONEY either — a share bound is not currency, and `value_unit` is USD here.
    expect(el.textContent).not.toContain("$");
  });

  it("says NOTHING when no bound arrived — a ranking with no bound is complete", () => {
    // THE CONTROL, and the half that keeps the two above honest. Without it a card that printed
    // a bound unconditionally — "threshold undefined" — would satisfy every assertion that only
    // ever looks at payloads carrying one.
    render(
      <ContributionRanking
        rows={[{ entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1 }]}
        value_unit="USD"
      />,
    );
    expect(document.querySelector("[data-card-extras]")).toBeNull();
    expect(document.body.textContent).not.toContain("threshold");
    expect(document.body.textContent).not.toContain("undefined");
  });

  it("⛔ DOES NOT READ OR DERIVE suppliers_above_threshold", () => {
    // RULED EXPLICITLY. The count is the producer's verdict. A card that recomputed it from the
    // rows would be a second implementation of the comparison and would disagree the first time
    // the producer's `>` became `>=` — the same reason this card refuses to re-sort a ranking
    // or infer a verdict from a sign.
    //
    // Sealed by handing it a count that CONTRADICTS the rows: two rows sit above 0.25 and the
    // envelope says 99. A card doing its own arithmetic prints 2; a card reading the field
    // prints 99; THIS card prints neither, and that is what is asserted.
    render(
      <ContributionRanking
        rows={[
          { entity_id: "a", entity_name: "A", contribution: 41, share_of_total: 0.41 },
          { entity_id: "b", entity_name: "B", contribution: 27, share_of_total: 0.27 },
          { entity_id: "c", entity_name: "C", contribution: 19, share_of_total: 0.19 },
        ]}
        value_unit="USD"
        threshold="0.25"
        threshold_defaulted
        {...({ suppliers_above_threshold: 99 } as Record<string, unknown>)}
      />,
    );
    const el = document.querySelector("[data-card-extras]")!;
    expect(el.textContent).not.toContain("99");
    expect(el.textContent).not.toContain("suppliers_above_threshold");
    // and it did not quietly count them itself
    expect(el.textContent).not.toContain("2 above");
    expect(el.textContent!.trim()).toBe("threshold 0.25threshold_defaulted true");
  });

  it("⛔ TWO ROWS DIFFERING ONLY IN A BOOLEAN EXTRA MUST RENDER DIFFERENTLY", () => {
    // THE SEAL THE WALK EARNED, and it is a DISCRIMINATION test rather than a presence test on
    // purpose. Asserting only that "true" appears would pass against a card that printed the
    // word unconditionally; asserting the two rows DIFFER cannot. The defect being sealed was
    // precisely an indistinguishability — `above_threshold` rendered the same sentence,
    // "above_threshold — not drawable here", for the suppliers over the bound and under it.
    //
    // The rows are identical in EVERY other field, so the flag is the only thing that can
    // account for a difference. That is what makes this catchable: a bug hidden because two
    // values render alike is only visible where they are forced to diverge.
    render(
      <ContributionRanking
        rows={[
          { entity_id: "a", entity_name: "Shared Name", contribution: 10, share_of_total: 0.5, above_threshold: true },
          { entity_id: "b", entity_name: "Shared Name", contribution: 10, share_of_total: 0.5, above_threshold: false },
        ]}
        value_unit="USD"
      />,
    );
    const over = openExtras(0)!;
    expect(over, "the row carrying a boolean drew no extras list at all").not.toBeNull();
    const overText = over.textContent!;
    const under = openExtras(1)!;
    expect(under).not.toBeNull();
    const underText = under.textContent!;
    expect(overText).not.toBe(underText);

    // AND THE DIFFERENCE IS THE PRODUCER'S OWN VOCABULARY, verbatim — not a tick, not "Yes",
    // not a local synonym. The field name is unprettified for the same reason every other
    // extra's is: a title-cased synonym is the translation layer ADR-0045 refused.
    expect(overText).toContain("above_threshold");
    expect(overText).toContain("true");
    expect(underText).toContain("above_threshold");
    expect(underText).toContain("false");

    // A BOOLEAN IS NOT UNDRAWABLE. It has a one-cell form, so it must not be named as a value
    // this card had to drop — which is the whole finding, stated in the negative.
    expect(document.querySelector("[data-extras-dropped]")).toBeNull();
  });

  it("does not key any behaviour on the WORD 'threshold' — the card knows no domain", () => {
    // The ruling was explicit: no highlight keyed on the field's name. A card that toned
    // `above_threshold` would be making the producer's semantic call — whether true is the good
    // outcome — which is the same guess-dressed-as-a-judgement it refuses for `favourable`.
    // Sealed by RENAMING the field: a card that special-cased the word would render the two
    // differently, and a card that treats it as an ordinary boolean renders them alike.
    const base = { entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1 };
    render(<ContributionRanking rows={[{ ...base, above_threshold: true }]} value_unit="USD" />);
    const named = openExtras(0)!.textContent!.replace("above_threshold", "FIELD");
    cleanup();
    render(<ContributionRanking rows={[{ ...base, ordinary_flag: true }]} value_unit="USD" />);
    const plain = openExtras(0)!.textContent!.replace("ordinary_flag", "FIELD");
    expect(named).toBe(plain);
  });

  it("does NOT name a key the producer left empty — absent is not undrawable", () => {
    // THE DISTINCTION AN EXISTING SEAL CAUGHT ME ON. `null`, `undefined` and a blank string are
    // the producer declining to fill the key: nothing was lost and naming it prints a hole.
    // Only a value that ARRIVED and cannot be rendered is this card dropping something.
    render(
      <ContributionRanking
        rows={[
          { entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1, vintage: null, tag: "   " },
        ]}
        value_unit="USD"
      />,
    );
    expect(document.querySelector("[data-extras-dropped]")).toBeNull();
  });
});

describe("the row shows labelled values; the field names live in the detail view (11-23)", () => {
  const KEYS = [
    "instance_id", "instance_label", "property_label", "value", "variance_kind", "value_unit",
    "scope_label", "wbs_id", "obs_id", "bac", "contribution_exact", "bcws_exact", "bcwp_exact",
    "acwp_exact", "share_of_total_exact",
  ];

  it("⛔ THE ROW PRINTS NO FIELD NAME — acwp_exact and share_of_total_exact are what the architect saw", () => {
    render(<ContributionRanking rows={FINANCE_VARIANCE_DRIVERS_ROWS} value_unit="USD" />);
    const buttons = rowButtons();
    expect(buttons.length).toBe(3);
    // `value` and `bac` are too short to search for as text, so for them the row must hold no
    // dt/dd/list and no "key value" pair — the old strip rendered each key as its own span.
    const searchable = KEYS.filter((k) => k !== "value" && k !== "bac");
    for (const b of buttons) {
      for (const k of searchable) expect(b.textContent, k).not.toContain(k);
      expect(b.querySelector("dt, dd, [data-inspector-extras]")).toBeNull();
      expect(b.textContent).not.toMatch(/\bvalue \S/);
      expect(b.textContent).not.toMatch(/\bbac \S/);
      expect(b.textContent).toContain("USD");
      expect(b.textContent).toContain("%");
    }
    expect(buttons[0].textContent).toContain("Integration and Test");
  });

  it("the row COUNTS what the detail view NAMES — cardinality, not containment", () => {
    render(<ContributionRanking rows={FINANCE_VARIANCE_DRIVERS_ROWS} value_unit="USD" />);
    const marker = rowButtons()[0].querySelector("[data-extra-count]")!;
    expect(marker.getAttribute("data-extra-count")).toBe("15");
    const extras = openExtras(0)!;
    const dts = Array.from(extras.querySelectorAll("dt")).map((d) => d.textContent);
    expect(dts.length).toBe(15);
    expect([...dts].sort()).toEqual([...KEYS].sort());
  });

  it("the detail view shows the exact twin verbatim", () => {
    render(<ContributionRanking rows={FINANCE_VARIANCE_DRIVERS_ROWS} value_unit="USD" />);
    const t = openExtras(0)!.textContent!;
    expect(t).toContain("acwp_exact");
    expect(t).toContain("2600000.00");
    expect(t).toContain("share_of_total_exact");
    expect(t).toContain("0.9734513274336283185840707965");
    expect(t).not.toContain("$2.6M");
  });

  it("a dropped-only row still counts on the row", () => {
    render(
      <ContributionRanking
        rows={[{ entity_id: "a", entity_name: "A", contribution: 10, share_of_total: 1, breakdown: { a: 1 } }]}
        value_unit="USD"
      />,
    );
    const marker = rowButtons()[0].querySelector("[data-extra-count]")!;
    expect(marker.getAttribute("data-extra-count")).toBe("1");
    expect(marker.textContent).toContain("1 more field in detail");
    expect(openExtras(0)).toBeNull();
    expect(
      document.querySelector("[data-cell-inspector] [data-inspector-dropped]")!.textContent,
    ).toContain("breakdown");
  });
});

describe("a truncated ranking says so (the producer's declared tail)", () => {
  const fixtureRows = (name: string) =>
    CONTRIBUTION_RANKING_FIXTURES.find((f) => f.name === name)!.rows;
  const TRUNCATED = () => fixtureRows("finance variance drivers truncated — the producer declared its tail");
  const DISAGREE = () => fixtureRows("a tail the rows disagree on");

  it("draws the tail as the last row of the list, with the card's own money format", () => {
    render(<ContributionRanking rows={TRUNCATED()} value_unit="USD" />);
    const el = document.querySelector("[data-withheld-tail]")!;
    expect(el).not.toBeNull();
    expect(el.getAttribute("data-withheld-count")).toBe("2");
    expect(el.parentElement).toBe(document.querySelector("ol"));
    expect(el.textContent).toContain(formatAmount(-40000, "USD"));
    expect(el.textContent).toContain("2 more");
    expect(document.querySelector("[data-withheld-disagree]")).toBeNull();
  });

  it("the two fields are not extras: the count is 16 (the 15 plus the exact twin, which stays an extra)", () => {
    render(<ContributionRanking rows={TRUNCATED()} value_unit="USD" />);
    for (const b of rowButtons()) {
      expect(b.querySelector("[data-extra-count]")!.getAttribute("data-extra-count")).toBe("16");
    }
    const t = openExtras(0)!.textContent!;
    expect(t).toContain("withheld_contribution_exact");
    expect(t).not.toContain("withheld_contributors");
  });

  it("rows that disagree on the tail say so, and the ranked rows still draw", () => {
    render(<ContributionRanking rows={DISAGREE()} value_unit="USD" />);
    expect(document.querySelector("[data-withheld-disagree]")).not.toBeNull();
    expect(document.querySelector("[data-withheld-tail]")).toBeNull();
    expect(rowButtons().length).toBe(3);
  });

  it("an untruncated ranking declares neither", () => {
    render(<ContributionRanking rows={FINANCE_VARIANCE_DRIVERS_ROWS} value_unit="USD" />);
    expect(document.querySelector("[data-withheld-tail]")).toBeNull();
    expect(document.querySelector("[data-withheld-disagree]")).toBeNull();
  });

  describe("readWithheldTail", () => {
    const row = (extra: Record<string, unknown> = {}) =>
      ({ entity_id: "a", entity_name: "A", contribution: 1, ...extra }) as unknown as ContributionRow;
    const w = (n: unknown, c: unknown) => row({ withheld_contributors: n, withheld_contribution: c });
    it("none", () => {
      expect(readWithheldTail([row(), row(), row()]).kind).toBe("none");
    });
    it("tail", () => {
      expect(readWithheldTail([w(2, -5), w(2, -5), w(2, -5)])).toEqual({ kind: "tail", count: 2, contribution: -5 });
    });
    it("disagree: present on 2 of 3 rows", () => {
      expect(readWithheldTail([w(2, -5), w(2, -5), row()]).kind).toBe("disagree");
    });
    it("disagree: count 0", () => {
      expect(readWithheldTail([w(0, -5), w(0, -5)]).kind).toBe("disagree");
    });
    it("disagree: count 1.5", () => {
      expect(readWithheldTail([w(1.5, -5), w(1.5, -5)]).kind).toBe("disagree");
    });
    it("disagree: contribution NaN", () => {
      expect(readWithheldTail([w(2, NaN), w(2, NaN)]).kind).toBe("disagree");
    });
    it("disagree: contributions differ", () => {
      expect(readWithheldTail([w(2, -5), w(2, -6)]).kind).toBe("disagree");
    });
  });
});
