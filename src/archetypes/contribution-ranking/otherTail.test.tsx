/**
 * The remainder as one served row (`node_kind: "other"`), to the shape agreed with engine-fin on
 * 2026-11-23. Every payload here is COMPOSED: no engine serves the row yet, so nothing in this file says
 * what engine-fin will send, only what this card does with the agreed shape.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ContributionRanking } from "./Card";
import { partitionRows } from "./otherTail";
import { OTHER_ROW } from "./fixtures";
import { readDrillTargets } from "@/lib/drillRows";

afterEach(cleanup);

type Row = Record<string, unknown>;
const ITEMS: Row[] = [
  { entity_id: "A", entity_name: "Alpha", contribution: -800, share_of_total: 0.6, favourable: false, node_kind: "item" },
  { entity_id: "B", entity_name: "Beta", contribution: 300, share_of_total: 0.3, favourable: true },
];
const other = (over: Row = {}): Row => ({ ...(OTHER_ROW as unknown as Row), ...over });
const draw = (rows: unknown) => render(<ContributionRanking rows={rows} value_unit="USD" />).container;
const ranks = (c: HTMLElement) => [...c.querySelectorAll("ol > li > button")].map((b) => b.querySelector("span")?.textContent);
const refusedText = (c: HTMLElement) => [...c.querySelectorAll("[data-other-refused]")].map((n) => n.textContent);

describe("the other row is drawn last and is never a ranked driver", () => {
  it.each([["last", [...ITEMS, other()]], ["first", [other(), ...ITEMS]]])("served %s", (_at, rows) => {
    const c = draw(rows);
    expect(ranks(c)).toEqual(["1", "2"]);
    expect([...c.querySelectorAll("ol > li > button")].map((b) => b.textContent)).not.toContainEqual(expect.stringContaining("All other"));
    expect(c.querySelector("h3 + span")?.textContent).toContain("2 contributors");
    const lis = c.querySelectorAll("ol > li");
    expect(lis).toHaveLength(3);
    expect(lis[2].hasAttribute("data-other-tail")).toBe(true);
    expect(lis[2].querySelector("summary")?.textContent).toBe("All other · 2 contributors · open-40K USD5%");
  });

  it("opens to its members in place, without a click on the canvas reaching the card's parent", () => {
    const down = vi.fn();
    const c = render(
      <div onPointerDown={down}>
        <ContributionRanking rows={[...ITEMS, other()]} value_unit="USD" />
      </div>,
    ).container;
    const tail = c.querySelector("[data-other-tail]")!;
    const details = tail.querySelector("details")!;
    expect(details.open).toBe(false);
    expect([...details.querySelectorAll("ul > li")].map((li) => li.querySelector("span > span")?.textContent)).toEqual([
      "Control Account 5.5",
      "Control Account 6.1",
    ]);
    expect(details.querySelector("ul")?.textContent).toContain("+30K USD");
    fireEvent.pointerDown(tail.querySelector("summary")!);
    expect(down).not.toHaveBeenCalled();
    fireEvent.pointerDown(c.querySelector("h3")!);
    expect(down).toHaveBeenCalledTimes(1);
  });

  it("its bar and its signs share the ranked rows' scale", () => {
    // Every ranked share is below the remainder's, and every ranked amount is positive.
    const c = draw([
      { entity_id: "A", entity_name: "Alpha", contribution: 800, share_of_total: 0.2, favourable: true },
      other({ share_of_total: 0.8 }),
    ]);
    const widths = [...c.querySelectorAll<HTMLElement>("ol [style]")].map((n) => n.style.width);
    expect(widths).toEqual(["25%", "100%"]);
    expect(c.querySelector("[data-sign-withheld]")).toBeNull();
    expect(c.querySelector("ol > li > button")?.textContent).toContain("+800 USD");
  });

  it("an unjudged remainder is said in the legend, as any grey bar is", () => {
    const c = draw([...ITEMS, other({ favourable: undefined })]);
    expect(c.querySelector("[data-legend-partial]")).not.toBeNull();
    expect(draw([...ITEMS, other()]).querySelectorAll("[data-legend-partial]")).toHaveLength(0);
  });

  it("its row count, its note and its further fields are kept; its drill is offered by name", () => {
    const row = other({ row_count: 7, note: "netted", extra_field: "x9", drill: "fd1.zz" });
    const c = draw([...ITEMS, row]);
    const tail = c.querySelector("[data-other-tail]")!;
    expect(tail.textContent).toContain("Row count: 7");
    expect(tail.textContent).toContain("netted");
    expect(tail.querySelector("details")?.textContent).toContain("extra_fieldx9");
    expect(c.textContent).not.toContain("fd1.zz");
    expect(c.textContent).not.toContain("node_kind");
    expect(readDrillTargets({ archetype: "X", rows: [...ITEMS, row] })).toEqual([{ path: ["All other"], drill: "fd1.zz", rowCount: 7 }]);
  });

  it("no such row: nothing is drawn for one, and a node_kind of item is an ordinary row", () => {
    const c = draw(ITEMS);
    expect(c.querySelector("[data-other-tail], [data-other-refused]")).toBeNull();
    expect(c.querySelector("[data-extra-columns]")).toBeNull();
  });
});

describe("a row that does not match its members is refused by itself", () => {
  const MEMBERS = OTHER_ROW as unknown as { members: Row[] };
  const cases: [string, Row[], string][] = [
    ["members off by one cent", [other({ contribution_exact: "-40000.01" })], "All other: its members sum to -40000.00 but it is -40000.01"],
    ["a member's sign flipped", [other({ members: [MEMBERS.members[0], { ...MEMBERS.members[1], contribution_exact: "-30000.5" }] })], "All other: its members sum to -100001.00 but it is -40000.00"],
    ["no members", [other({ members: [] })], "All other: it carries no members"],
    ["members absent", [other({ members: undefined })], "All other: it carries no members"],
    ["a member with no name", [other({ members: [{ contribution: 1 }] })], "All other: a member is missing its name or its contribution"],
    ["a member with no amount", [other({ members: [{ entity_name: "M" }] })], "All other: a member is missing its name or its contribution"],
    ["no amount", [other({ contribution: "40" })], "All other: it carries no contribution"],
    ["no name", [other({ entity_name: "" })], "the remaining row has no name"],
    ["two of them", [other(), other()], "2 rows each claim to be the remainder"],
    ["a kind the card does not know", [other({ node_kind: "subtotal" })], "a row carries a kind this card does not know: subtotal"],
  ];
  it.each(cases)("%s", (_name, extra, why) => {
    const c = draw([...ITEMS, ...extra]);
    expect(refusedText(c)).toEqual([`not drawn: ${why}`]);
    expect(c.querySelector("[data-other-tail]")).toBeNull();
    expect(ranks(c)).toEqual(["1", "2"]);
  });

  it("an exact amount missing anywhere is said, not refused and not passed as checked", () => {
    for (const row of [other({ contribution_exact: undefined }), other({ members: [{ entity_name: "M", contribution: -40000, contribution_exact: 4 }] })]) {
      cleanup();
      const c = draw([...ITEMS, row]);
      expect(c.querySelector("[data-other-unchecked]")?.textContent).toBe("not checked against its contributors: an exact amount was not served");
      expect(refusedText(c)).toEqual([]);
    }
    cleanup();
    expect(draw([...ITEMS, other()]).querySelector("[data-other-unchecked]")).toBeNull();
  });

  it("the sum is exact where floats are not", () => {
    const tenths = ["0.1", "0.2"].map((e) => ({ entity_name: e, contribution: Number(e), contribution_exact: e }));
    expect(partitionRows([other({ contribution: 0.3, contribution_exact: "0.30", members: tenths })]).other?.checked).toBe(true);
  });
});

describe("beside the per-row withheld pair", () => {
  const withPair = (n: unknown, total: unknown) => ITEMS.map((r) => ({ ...r, withheld_contributors: n, withheld_contribution: total }));
  it("in agreement, the remainder is drawn once", () => {
    const c = draw([...withPair(2, -40000), other()]);
    expect(c.querySelectorAll("[data-other-tail]")).toHaveLength(1);
    expect(c.querySelector("[data-withheld-tail], [data-withheld-disagree], [data-other-refused]")).toBeNull();
  });
  it.each([[3, -40000], [2, -40001]])("in disagreement (%s, %s), the row is refused and the pair is drawn as before", (n, total) => {
    const c = draw([...withPair(n, total), other()]);
    expect(refusedText(c)).toEqual(["not drawn: All other: the ranked rows state a different remainder"]);
    expect(c.querySelectorAll("[data-withheld-tail]")).toHaveLength(1);
  });
});

describe("what is not a list of rows is still the validator's to refuse", () => {
  it.each([[null], [undefined], [{}], [[]]])("%j", (rows) => {
    expect(partitionRows(rows)).toEqual({ items: rows, other: null, refused: [] });
    expect(draw(rows).textContent).toContain("no contributors recorded");
  });
  it("a row that is not an object stays among the ranked rows, where the validator refuses the card", () => {
    expect(draw([...ITEMS, "x"]).textContent).toContain("contributor is missing its name");
  });
});
