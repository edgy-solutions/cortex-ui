import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ABSENT_MARK } from "@/lib/cardExport";
import type { DrillDownloadParams, DrillFile, DrillPageParams, DrillSource, DrillTarget } from "@/lib/drillRows";
import { DRILL_EDGE, DRILL_PROVENANCE, POLICY_DETAIL, REFUSALS, drillPage, refusal } from "@/lib/drillRows.fixtures";

const saveBlob = vi.hoisted(() => vi.fn());
vi.mock("@/lib/saveBlob", () => ({ saveBlob }));

import { DrillRows } from "./DrillRows";

beforeEach(() => saveBlob.mockReset());
afterEach(() => cleanup());

const target = (over: Partial<DrillTarget> = {}): DrillTarget => ({ path: ["PRG-B", "1.1"], kind: "edge", drill: DRILL_EDGE, rowCount: null, ...over });
const file = (filename: string | null): DrillFile => ({ blob: new Blob(["x"]), filename });

/** A source that serves `total` rows, and the record of what it was asked. */
function serving(total: number, over: Partial<DrillSource> = {}) {
  const page = vi.fn(async (p: DrillPageParams): Promise<unknown> => drillPage(total, p.offset, p.limit));
  const download = vi.fn(async (_p: DrillDownloadParams): Promise<DrillFile> => file("fin_b_flow_wbs_by_period-PRG-B-rows.csv"));
  return { page, download, ...(over as object) };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel));
const text = (sel: string) => $(sel)?.textContent ?? null;
const drawn = async (sel: string) => waitFor(() => expect($(sel)).not.toBeNull());
const packages = () => $$("[data-drill-row]").map((tr) => tr.children[2].textContent);

describe("paging", () => {
  it("asks for the first page with the served value, and draws what it declares", async () => {
    const s = serving(3);
    render(<DrillRows target={target()} source={s} />);
    await drawn("[data-drill-row]");
    expect(s.page.mock.calls).toEqual([[{ drill: DRILL_EDGE, offset: 0, limit: 50 }]]);
    expect($$("[data-drill-column]").map((th) => th.textContent)).toEqual(["program_id", "wbs_1", "work_package", "period", "acwp"]);
    expect($$("[data-drill-row]")[0].lastElementChild?.textContent).toBe("1.00");
    expect($$("[data-drill-row]")[0].lastElementChild?.className).toContain("text-right");
    expect($$("[data-drill-row]")[0].firstElementChild?.className).not.toContain("text-right");
    expect(text("[data-served-provenance]")).toBe(DRILL_PROVENANCE);
    expect(text("[data-drill-range]")).toBe("rows 1–3 of 3");
    expect($("[data-drill-rows]")?.textContent).toContain("PRG-B / 1.1");
  });

  it("walks every row once, forward to the last page and back to the first", async () => {
    const s = serving(5);
    render(<DrillRows target={target({ rowCount: 5 })} source={s} pageSize={2} />);
    const seen: (string | null)[] = [];
    for (const range of ["rows 1–2 of 5", "rows 3–4 of 5", "rows 5–5 of 5"]) {
      await waitFor(() => expect(text("[data-drill-range]")).toBe(range));
      seen.push(...packages());
      const atEnd = range.startsWith("rows 5");
      expect($("[data-drill-next]"), range).toHaveProperty("disabled", atEnd);
      if (!atEnd) fireEvent.click($("[data-drill-next]")!);
    }
    expect(seen).toEqual(["WP-001", "WP-002", "WP-003", "WP-004", "WP-005"]);
    fireEvent.click($("[data-drill-previous]")!);
    await waitFor(() => expect(text("[data-drill-range]")).toBe("rows 3–4 of 5"));
    fireEvent.click($("[data-drill-previous]")!);
    await waitFor(() => expect(text("[data-drill-range]")).toBe("rows 1–2 of 5"));
    expect($("[data-drill-previous]")).toHaveProperty("disabled", true);
    expect(s.page.mock.calls.map(([p]) => p.offset)).toEqual([0, 2, 4, 2, 0]);
  });

  it("the next page starts after the rows served, not after the rows asked for", async () => {
    const short = vi.fn(async (p: DrillPageParams) => drillPage(6, p.offset, 2)); // the server serves 2 whatever is asked
    render(<DrillRows target={target()} source={serving(6, { page: short })} pageSize={3} />);
    await drawn("[data-drill-row]");
    fireEvent.click($("[data-drill-next]")!);
    await waitFor(() => expect(text("[data-drill-range]")).toBe("rows 3–4 of 6"));
  });

  it("no rows is said, with nothing to page to", async () => {
    render(<DrillRows target={target({ rowCount: 0 })} source={serving(0)} />);
    await waitFor(() => expect(text("[data-drill-range]")).toBe("no rows"));
    expect($("[data-drill-next]")).toHaveProperty("disabled", true);
    expect($("[data-drill-previous]")).toHaveProperty("disabled", true);
    expect($("[data-drill-count-note]")).toBeNull();
  });

  it("a null cell says absent", async () => {
    const page = async () => {
      const body = drillPage(1, 0, 50);
      return { ...body, rows: [{ ...(body.rows as object[])[0], acwp: null, acwp_exact: null }] };
    };
    render(<DrillRows target={target()} source={serving(1, { page })} />);
    await drawn("[data-drill-row]");
    expect($("[data-drill-row]")?.lastElementChild?.textContent).toBe(ABSENT_MARK);
  });

  it("stands for the pointer: a press inside does not reach the canvas", async () => {
    const onPointerDown = vi.fn();
    render(
      <div onPointerDown={onPointerDown}>
        <DrillRows target={target()} source={serving(1)} />
      </div>,
    );
    await drawn("[data-drill-row]");
    fireEvent.pointerDown($("[data-drill-next]")!);
    expect(onPointerDown).not.toHaveBeenCalled();
  });
});

describe("the answer's count", () => {
  it("drawn as the total only while the page agrees", async () => {
    render(<DrillRows target={target({ rowCount: 4 })} source={serving(3)} />);
    await drawn("[data-drill-row]");
    expect(text("[data-drill-count-note]")).toBe("The answer counted 4 rows under this amount; the server now reads 3.");
    expect(text("[data-drill-range]")).toBe("rows 1–3");
  });

  it("a served 0 against rows is a disagreement", async () => {
    render(<DrillRows target={target({ rowCount: 0 })} source={serving(2)} />);
    await drawn("[data-drill-row]");
    expect(text("[data-drill-count-note]")).toBe("The answer counted 0 rows under this amount; the server now reads 2.");
  });
});

describe("the download", () => {
  it("offers only the formats the page serves", async () => {
    const page = async () => ({ ...drillPage(1, 0, 50), downloads: [] });
    render(<DrillRows target={target()} source={serving(1, { page })} />);
    await drawn("[data-drill-row]");
    expect($$("[data-drill-download]")).toEqual([]);
  });

  it("asks for that format with the served value, and saves under the server's name", async () => {
    const s = serving(1);
    render(<DrillRows target={target()} source={s} />);
    await drawn("[data-drill-download]");
    expect(text("[data-drill-download=csv]")).toBe("CSV");
    fireEvent.click($("[data-drill-download=csv]")!);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(s.download.mock.calls).toEqual([[{ drill: DRILL_EDGE, format: "csv" }]]);
    expect(saveBlob.mock.calls[0][1]).toBe("fin_b_flow_wbs_by_period-PRG-B-rows.csv");
  });

  it("names the file by its format when the server named none", async () => {
    render(<DrillRows target={target()} source={serving(1, { download: async () => file(null) })} />);
    await drawn("[data-drill-download]");
    fireEvent.click($("[data-drill-download=csv]")!);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(saveBlob.mock.calls[0][1]).toBe("rows.csv");
  });

  it("a refusal is drawn as served and leaves the rows", async () => {
    const tooLarge = REFUSALS.find((r) => r.name === "download_too_large")!;
    const download = async () => Promise.reject(refusal(tooLarge.status, tooLarge.detail));
    render(<DrillRows target={target()} source={serving(2, { download })} />);
    await drawn("[data-drill-download]");
    fireEvent.click($("[data-drill-download=csv]")!);
    await drawn("[data-drill-refusal='422']");
    expect($("[data-drill-refusal]")?.textContent).toBe(tooLarge.says);
    expect(packages()).toEqual(["WP-001", "WP-002"]);
    expect(saveBlob).not.toHaveBeenCalled();
    expect($("[data-drill-download=csv]")).toHaveProperty("disabled", false);
  });

  it("a network failure says so and leaves the rows", async () => {
    const download = async () => Promise.reject(new Error("Network Error"));
    render(<DrillRows target={target()} source={serving(1, { download })} />);
    await drawn("[data-drill-download]");
    fireEvent.click($("[data-drill-download=csv]")!);
    await drawn("[data-drill-download-failed]");
    expect(text("[data-drill-download-failed]")).toBe("Network Error");
    expect(packages()).toEqual(["WP-001"]);
  });

  it("another amount drops the first one's file and its refusal", async () => {
    const slow = deferred<DrillFile>();
    const s = serving(1, { download: vi.fn(() => slow.promise) });
    const { rerender } = render(<DrillRows target={target()} source={s} />);
    await drawn("[data-drill-download]");
    fireEvent.click($("[data-drill-download=csv]")!);
    rerender(<DrillRows target={target({ drill: "other" })} source={s} />);
    await drawn("[data-drill-download]");
    expect($("[data-drill-download=csv]")).toHaveProperty("disabled", false);
    await act(async () => slow.resolve(file("late.csv")));
    expect(saveBlob).not.toHaveBeenCalled();
  });
});

describe("a refused page", () => {
  it.each(REFUSALS)("$name is drawn as served, with no rows", async ({ status, detail, says }) => {
    render(<DrillRows target={target()} source={serving(1, { page: async () => Promise.reject(refusal(status, detail)) })} />);
    await drawn(`[data-drill-refusal='${status}']`);
    expect($("[data-drill-refusal] p")?.textContent).toBe(says);
    expect($("table")).toBeNull();
  });

  it("a moved as-of names both, and a data as-of of null is said", async () => {
    const moved = REFUSALS.find((r) => r.name === "as_of_moved")!;
    const refuse = (detail: unknown): DrillSource => serving(1, { page: async () => Promise.reject(refusal(409, detail)) });
    render(<DrillRows target={target()} source={refuse(moved.detail)} />);
    await drawn("[data-drill-data-as-of]");
    expect(text("[data-drill-answer-as-of]")).toBe("The answer's figures are as of 2026-11-01T00:00:00Z.");
    expect(text("[data-drill-data-as-of]")).toBe("The data is now as of 2026-11-02T00:00:00Z.");
    cleanup();
    render(<DrillRows target={target()} source={refuse({ ...(moved.detail as object), data_as_of: null })} />);
    await drawn("[data-drill-data-as-of]");
    expect(text("[data-drill-data-as-of]")).toBe("The data now states no as-of.");
  });

  it("on page 2 takes page 1's rows and its download away", async () => {
    const moved = REFUSALS.find((r) => r.name === "as_of_moved")!;
    const page = vi.fn(async (p: DrillPageParams) => (p.offset === 0 ? drillPage(4, 0, 2) : Promise.reject(refusal(409, moved.detail))));
    render(<DrillRows target={target()} source={serving(4, { page })} pageSize={2} />);
    await drawn("[data-drill-row]");
    fireEvent.click($("[data-drill-next]")!);
    await drawn("[data-drill-refusal='409']");
    expect($$("[data-drill-row]")).toEqual([]);
    expect($("[data-drill-download]")).toBeNull();
  });

  it("a policy refusal draws its own notice", async () => {
    render(<DrillRows target={target()} source={serving(1, { page: async () => Promise.reject(refusal(403, POLICY_DETAIL)) })} />);
    await waitFor(() => expect($("[data-drill-rows]")?.textContent).toContain("the program's owner"));
    expect($("[data-drill-refusal]")).toBeNull();
  });
});

describe("what did not arrive", () => {
  it("a malformed page is named, not drawn", async () => {
    render(<DrillRows target={target()} source={serving(1, { page: async () => ({ ...drillPage(1, 0, 50), columns: [] }) })} />);
    await drawn("[data-drill-malformed]");
    expect(text("[data-drill-malformed]")).toBe("the page cannot be drawn: columns is missing, not a list, or empty");
    expect($("table")).toBeNull();
  });

  it("a network failure can be tried again, at the page that failed", async () => {
    let fail = true;
    const page = vi.fn(async (p: DrillPageParams) => {
      if (p.offset === 2 && fail) throw new Error("Network Error");
      return drillPage(4, p.offset, 2);
    });
    render(<DrillRows target={target()} source={serving(4, { page })} pageSize={2} />);
    await drawn("[data-drill-row]");
    fireEvent.click($("[data-drill-next]")!);
    await drawn("[data-drill-failed]");
    expect($("[data-drill-failed]")?.textContent).toContain("Network Error");
    expect($("[data-drill-refusal]")).toBeNull();
    fail = false;
    fireEvent.click($("[data-drill-retry]")!);
    await waitFor(() => expect(text("[data-drill-range]")).toBe("rows 3–4 of 4"));
  });

  it("while a page is read, no rows are drawn", async () => {
    const slow = deferred<unknown>();
    const page = vi.fn(async (p: DrillPageParams) => (p.offset === 0 ? drillPage(4, 0, 2) : slow.promise));
    render(<DrillRows target={target()} source={serving(4, { page })} pageSize={2} />);
    await drawn("[data-drill-row]");
    fireEvent.click($("[data-drill-next]")!);
    await drawn("[data-drill-loading]");
    expect($$("[data-drill-row]")).toEqual([]);
    await act(async () => slow.resolve(drillPage(4, 2, 2)));
    expect(packages()).toEqual(["WP-003", "WP-004"]);
  });

  it("another amount starts at its first page, and the first one's late answer is not drawn", async () => {
    const late = deferred<unknown>();
    const page = vi.fn(async (p: DrillPageParams) => (p.drill === DRILL_EDGE ? late.promise : drillPage(1, p.offset, p.limit)));
    const s = serving(1, { page });
    const { rerender } = render(<DrillRows target={target()} source={s} />);
    rerender(<DrillRows target={target({ drill: "other", path: ["PRG-B", "1.2"] })} source={s} />);
    await drawn("[data-drill-row]");
    await act(async () => late.resolve(drillPage(40, 0, 50)));
    expect(text("[data-drill-range]")).toBe("rows 1–1 of 1");
    expect(page.mock.calls.map(([p]) => [p.drill === "other", p.offset])).toEqual([
      [false, 0],
      [true, 0],
    ]);
  });
});

describe("INERT", () => {
  const SRC = join(process.cwd(), "src");
  const OWN = ["lib/drillRows.ts", "components/drill/DrillRows.tsx"];
  const files: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.(test|fixtures)\.tsx?$/.test(name)) files.push(p);
    }
  })(SRC);
  const rel = (p: string) => p.slice(SRC.length + 1).replace(/\\/g, "/");
  const sourceOf = new Map(files.map((p) => [rel(p), readFileSync(p, "utf8")]));

  it("the census reaches the tree, the two files and the API client", () => {
    expect(sourceOf.size).toBeGreaterThan(200);
    for (const f of [...OWN, "api/client.ts"]) expect(sourceOf.has(f), f).toBe(true);
    expect(sourceOf.get("components/drill/DrillRows.tsx")).toMatch(/drillRows/i);
  });

  it("nothing else in src names the module, the component or the verb", () => {
    const naming = [...sourceOf].filter(([f, src]) => !OWN.includes(f) && /drillRows|fin_drill_rows|drill_rows|components\/drill/i.test(src)).map(([f]) => f);
    expect(naming).toEqual([]);
  });
});
