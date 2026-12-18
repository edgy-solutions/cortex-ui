/**
 * The panel is drawn only where the server served a drill target, for every archetype alike, and asks
 * the server nothing until an amount is picked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { DRILL_EDGE, DRILL_SINK, FLOW_ROWS, FLOW_ROWS_NO_AS_OF, REFUSALS, drillPage, refusal } from "@/lib/drillRows.fixtures";
import { rawFieldsOf } from "@/lib/rawFields";
import { ARCHETYPE_PACKAGES } from "@/archetypes/registry";

const { mockPost, saveBlob } = vi.hoisted(() => ({ mockPost: vi.fn(), saveBlob: vi.fn() }));
vi.mock("axios", () => {
  const instance = Object.assign(mockPost, {
    get: vi.fn(),
    post: mockPost,
    request: mockPost,
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  });
  return { default: { get: vi.fn(), create: vi.fn(() => instance) } };
});
vi.mock("@/lib/saveBlob", () => ({ saveBlob }));

import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { DrillPanel } from "./DrillPanel";

beforeEach(() => {
  mockPost.mockReset();
  saveBlob.mockReset();
});
afterEach(cleanup);

const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const options = () => [...document.querySelectorAll("[data-drill-choose] option")].map((o) => o.textContent);
const choose = (value: string) => fireEvent.change($("[data-drill-choose]")!, { target: { value } });
const answer = { archetype: "NOT_A_SHAPE", rows: FLOW_ROWS };
const draw = (component: unknown) => render(<SemanticInterpreter payload={{ components: [component as never] } as never} />);
/** What one sent request carried: axios is called with a config, or with (path, body, config). */
const sent = (i = 0) => {
  const [a, b] = mockPost.mock.calls[i] as [unknown, unknown];
  return typeof a === "string" ? { url: a, data: b } : { url: (a as { url: string }).url, data: (a as { data: unknown }).data };
};

describe("drawn only where a target is served", () => {
  it("no target, no panel: not for a read with no as-of, nor for a field only named drill", () => {
    for (const c of [{ ...answer, rows: FLOW_ROWS_NO_AS_OF, drill_unavailable: "as_of_unavailable" }, { archetype: "NOT_A_SHAPE", rows: [{ drill: "3/8 in" }] }]) {
      draw(c);
      expect($("[data-drill-panel]")).toBeNull();
      cleanup();
    }
  });

  it("rows that can't be opened say so with the served reason, and the raw section does not repeat it", () => {
    const c = { ...answer, archetype: "CONTRIBUTION_RANKING", rows: FLOW_ROWS_NO_AS_OF, drill_unavailable: "as_of_unavailable", limits: { max_rows: 10000 } };
    draw(c);
    expect(document.querySelectorAll("[data-drill-unavailable]")).toHaveLength(1);
    expect($("[data-drill-unavailable]")?.textContent).toBe("The server says rows can't be opened here: as_of_unavailable");
    expect($("[data-drill-panel]")).toBeNull();
    // No target, so no download to limit: the panel does not draw `limits`, and the raw section keeps it.
    const raw = rawFieldsOf(c);
    expect(raw.status === "raw" && Object.keys(raw.fields)).toEqual(expect.arrayContaining(["limits"]));
    expect(raw.status === "raw" && raw.fields).not.toHaveProperty("drill_unavailable");
  });

  it("states the served download limit beside the choice, and leaves an unreadable one raw", () => {
    const c = { ...answer, archetype: "CONTRIBUTION_RANKING", limits: { max_rows: 10000 } };
    draw(c);
    expect($("[data-drill-download-limit]")?.textContent).toBe("A download holds at most 10,000 rows.");
    const raw = rawFieldsOf(c);
    expect(raw.status === "raw" && raw.fields).not.toHaveProperty("limits");
    for (const limits of [{ max_rows: "10000" }, { max_rows: 0 }, { max_rows: 5, per_page: 2 }, 5, undefined]) {
      cleanup();
      draw({ ...c, limits });
      expect($("[data-drill-panel]"), JSON.stringify(limits)).not.toBeNull();
      expect($("[data-drill-download-limit]"), JSON.stringify(limits)).toBeNull();
      const r = rawFieldsOf({ ...c, limits });
      if (limits !== undefined) expect(r.status === "raw" && r.fields, JSON.stringify(limits)).toHaveProperty("limits");
    }
  });

  it("a refused answer draws no reason line either", () => {
    draw({ ...answer, rows: FLOW_ROWS_NO_AS_OF, drill_unavailable: "as_of_unavailable", refusal: { outcome: "refused", reason: "no" } });
    expect($("[data-drill-unavailable]")).toBeNull();
  });

  it("a refused answer offers no rows, whatever else it carries", () => {
    draw({ ...answer, refusal: { outcome: "refused", reason: "no" } });
    expect($("[data-drill-panel]")).toBeNull();
  });

  it("lists every served amount with its count, and asks the server nothing", () => {
    draw(answer);
    expect($("[data-drill-panel]")?.getAttribute("data-drill-panel")).toBe("4");
    expect(options()).toEqual([
      "an amount",
      "PRG-B / 1.1 · Row count: 3",
      "PRG-B / other · Row count: 2",
      "PRG-B / 1.2 · Row count: 2",
      "PRG-B / 1.3 · Row count: 0",
    ]);
    expect($("[data-drill-rows]")).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("an amount whose count is unreadable is offered with none", () => {
    render(<DrillPanel component={{ rows: [{ label: "a", drill: "d", row_count: "3" }] }} />);
    expect(options()).toEqual(["an amount", "a"]);
  });

  it("each answer of a payload offers its own", () => {
    const one = { archetype: "NOT_A_SHAPE", rows: [{ label: "only", drill: "d", row_count: 1 }] };
    render(<SemanticInterpreter payload={{ components: [answer, { archetype: "NOT_A_SHAPE", rows: [] }, one] } as never} />);
    expect([...document.querySelectorAll("[data-drill-panel]")].map((p) => p.getAttribute("data-drill-panel"))).toEqual(["4", "1"]);
  });

  describe("every packaged archetype, its own fixtures with a target in every object", () => {
    const TOKEN = "fd1.OPAQUE-TOKEN";
    const inject = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(inject);
      if (typeof v !== "object" || v === null) return v;
      return { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inject(x)])), drill: TOKEN, row_count: 7 };
    };
    const CASES = [...ARCHETYPE_PACKAGES].flatMap(([id, pkg]) =>
      (pkg.fixtures as unknown as Record<string, unknown>[]).map((f, i) => ({ id, pkg, f, name: `${id} ${String(f.name ?? i)}` })),
    );
    it.each(CASES)("$name", ({ id, pkg, f }) => {
      const body = (f.payload ?? f) as Record<string, unknown>;
      const key = (pkg.row as { payload_key?: string }).payload_key;
      const component: Record<string, unknown> = { archetype: id, ...body, ...(key && !Object.hasOwn(body, key) ? { [key]: body } : {}) };
      const bare = draw(component);
      expect($("[data-drill-panel]"), "a panel with no target served").toBeNull();
      bare.unmount();
      const { container } = draw(inject(component));
      if (component.refusal == null) expect(Number($("[data-drill-panel]")?.getAttribute("data-drill-panel"))).toBeGreaterThan(0);
      expect(container.innerHTML).not.toContain(TOKEN);
    });
  });
});

describe("opening an amount", () => {
  it("asks the declared verb for the first page of the amount picked, and draws it", async () => {
    mockPost.mockResolvedValue({ data: drillPage(2, 0, 50) });
    draw(answer);
    choose("1");
    await waitFor(() => expect($("[data-drill-row]")).not.toBeNull());
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(sent().url).toBe("/finance/measure/fin_drill_rows");
    expect(sent().data).toEqual({ params: { drill: DRILL_SINK, offset: 0, limit: 50 } });
    expect($("[data-drill-rows]")?.textContent).toContain("PRG-B / other");
    expect(document.body.innerHTML).not.toContain(DRILL_SINK);
  });

  it("another amount replaces it; no amount closes it", async () => {
    mockPost.mockResolvedValue({ data: drillPage(1, 0, 50) });
    draw(answer);
    choose("1");
    await waitFor(() => expect($("[data-drill-row]")).not.toBeNull());
    choose("0");
    await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(2));
    expect((sent(1).data as { params: { drill: string } }).params.drill).toBe(DRILL_EDGE);
    expect($("[data-drill-rows]")?.textContent).toContain("PRG-B / 1.1");
    choose("");
    expect($("[data-drill-rows]")).toBeNull();
  });

  it("an answer that no longer serves the amount closes it, and a list in a new order keeps it", async () => {
    mockPost.mockResolvedValue({ data: drillPage(1, 0, 50) });
    const { rerender } = render(<DrillPanel component={answer} />);
    choose("1");
    await waitFor(() => expect($("[data-drill-row]")).not.toBeNull());
    rerender(<DrillPanel component={{ ...answer, rows: [...FLOW_ROWS].reverse() }} />);
    expect($("[data-drill-rows]")?.textContent).toContain("PRG-B / other");
    rerender(<DrillPanel component={{ ...answer, rows: FLOW_ROWS.slice(0, 1) }} />);
    expect($("[data-drill-panel]")).not.toBeNull();
    expect($("[data-drill-rows]")).toBeNull();
  });

  it("does not start a canvas drag", () => {
    const down = vi.fn();
    render(<div onPointerDown={down}><DrillPanel component={answer} /></div>);
    fireEvent.pointerDown($("[data-drill-choose]")!);
    expect(down).not.toHaveBeenCalled();
  });

  it("a refusal from the server is drawn as served", async () => {
    const moved = REFUSALS.find((r) => r.name === "as_of_moved")!;
    mockPost.mockRejectedValue(refusal(moved.status, moved.detail));
    draw(answer);
    choose("0");
    await waitFor(() => expect($("[data-drill-refusal]")).not.toBeNull());
    expect($("[data-drill-refusal]")!.textContent).toContain(moved.says);
  });

  it("the file is asked of its own route and saved under the server's name", async () => {
    mockPost.mockResolvedValueOnce({ data: drillPage(1, 0, 50) });
    draw(answer);
    choose("0");
    await waitFor(() => expect($("[data-drill-download]")).not.toBeNull());
    const blob = new Blob(["a"]);
    mockPost.mockResolvedValueOnce({ data: blob, headers: { "content-disposition": 'attachment; filename="rows-of-it.csv"' } });
    fireEvent.click($("[data-drill-download]")!);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, "rows-of-it.csv"));
    expect(mockPost.mock.calls[1]).toEqual(["/finance/drill_rows/download", { params: { drill: DRILL_EDGE, format: "csv" } }, { responseType: "blob" }]);
  });

  it("a refused file keeps the rows and says the server's words, read out of the Blob", async () => {
    const large = REFUSALS.find((r) => r.name === "download_too_large")!;
    mockPost.mockResolvedValueOnce({ data: drillPage(1, 0, 50) });
    draw(answer);
    choose("0");
    await waitFor(() => expect($("[data-drill-download]")).not.toBeNull());
    mockPost.mockRejectedValueOnce({ response: { status: 422, data: new Blob([JSON.stringify({ detail: large.detail })]) } });
    fireEvent.click($("[data-drill-download]")!);
    await waitFor(() => expect($("[data-drill-refusal]")?.textContent).toContain(large.says));
    expect($("[data-drill-row]")).not.toBeNull();
  });
});

describe("one mount, one transport", () => {
  const SRC = join(process.cwd(), "src");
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

  it("only these files name the module, the component or the verb", () => {
    expect(sourceOf.size).toBeGreaterThan(200);
    const naming = [...sourceOf].filter(([, src]) => /drillRows|fin_drill_rows|drill_rows|components\/drill/i.test(src)).map(([f]) => f);
    expect(naming.sort()).toEqual([
      "api/client.ts",
      // Generated from the BFF snapshot (npm run gen:api): types only, it declares the drill route and calls nothing.
      "api/generated/bff.ts",
      "components/drill/DrillPanel.tsx",
      "components/drill/DrillRows.tsx",
      "components/registry/SemanticInterpreter.tsx",
      "lib/drillRows.ts",
      // Reads `drillKeysDrawn` only: which keys the panel draws. It neither mounts nor fetches.
      "lib/rawFields.ts",
    ]);
  });

  it("the panel is mounted once, and the table only by the panel", () => {
    const mounts = (tag: string) => [...sourceOf].flatMap(([f, src]) => [...src.matchAll(new RegExp(`<${tag}\\b`, "g"))].map(() => f));
    expect(mounts("DrillPanel")).toEqual(["components/registry/SemanticInterpreter.tsx"]);
    expect(mounts("DrillRows")).toEqual(["components/drill/DrillPanel.tsx"]);
  });
});
