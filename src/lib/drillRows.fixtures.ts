/**
 * ORIGIN: COMPOSED from invincible-agent #590 at 1168d216 (a draft): key names, types and every refusal
 * text are read off `agent_fleet/finance_agent/drill.py` and `main.py`; the figures are invented, and
 * NOT observed on any wire. Replace with a capture when 74's routes serve one.
 */
const AS_OF = "2026-11-01T00:00:00Z";
const MODULE = "ab".repeat(32);

/** `drill.encode`'s value. Only this fixture builds one; the client never does. */
function value(path: string[], members: string[][] | null): string {
  const doc = {
    as_of: AS_OF,
    measure: "fin_b_flow_wbs_by_period",
    members,
    module_sha256: MODULE,
    params: { period: "P03", program_id: "PRG-B" },
    path,
  };
  return `fd1.${btoa(JSON.stringify(doc)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export const DRILL_EDGE = value(["1.1"], null);
export const DRILL_SINK = value([], [["1.2"], ["1.3"]]);
export const DRILL_MEMBER_A = value(["1.2"], null);
export const DRILL_MEMBER_B = value(["1.3"], null);

/** A named edge, then the parent's sink edge with its two members. */
export const FLOW_ROWS = [
  { source: ["PRG-B"], target: ["PRG-B", "1.1"], sign: 1, value: 30.1, value_exact: "30.10", row_count: 3, drill: DRILL_EDGE },
  {
    source: ["PRG-B"],
    target: ["PRG-B", "other"],
    sign: 1,
    value: 4.0,
    value_exact: "4.00",
    members: [
      { target: ["PRG-B", "1.2"], sign: 1, value_exact: "4.00", row_count: 2, drill: DRILL_MEMBER_A },
      { target: ["PRG-B", "1.3"], sign: 1, value_exact: "0.00", row_count: 0, drill: DRILL_MEMBER_B },
    ],
    row_count: 2,
    drill: DRILL_SINK,
  },
];

/** The same rows from a read with no as-of: counted, and no amount offers its rows. */
export const FLOW_ROWS_NO_AS_OF = FLOW_ROWS.map(({ drill: _d, members, ...edge }) => ({
  ...edge,
  ...(members === undefined ? {} : { members: members.map(({ drill: _m, ...m }) => m) }),
}));

export const DRILL_PROVENANCE =
  "Synthetic dataset. (as of 2026-11-01T00:00:00Z, ticket: t-1) Read: P03. Source: urn:li:dataset:(urn:li:dataPlatform:s3,program_b,PROD)";

/** One contract row as `rows_of` emits it: a cent-quantized float and its exact string twin. */
export function drillRow(n: number): Record<string, unknown> {
  return { program_id: "PRG-B", wbs_1: "1.1", work_package: `WP-${String(n).padStart(3, "0")}`, period: "P03", acwp: n, acwp_exact: `${n}.00` };
}

export function drillPage(total: number, offset: number, limit: number): Record<string, unknown> {
  const rows = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => drillRow(offset + i + 1));
  return {
    measure: "fin_drill_rows",
    output_uri: "http://invincible-agent/fin#DrillRowPage",
    artifact_id: "fin-drill-1",
    data_provenance: DRILL_PROVENANCE,
    data_source: { kind: "asset", urn: "urn:li:dataset:(urn:li:dataPlatform:s3,program_b,PROD)" },
    sources: [],
    columns: ["program_id", "wbs_1", "work_package", "period", "acwp"].map((name) => ({ name, label: name })),
    rows,
    total_count: total,
    offset,
    limit,
    limits: { max_rows: 100000 },
    downloads: [{ label: "CSV", format: "csv" }],
  };
}

/** An axios-style rejection carrying FastAPI's `{detail}`. */
export const refusal = (status: number, detail: unknown, statusText = "") => ({ response: { status, statusText, data: { detail } } });

/** Every refusal #590 raises on these two paths, and the words the reader must draw. */
export const REFUSALS: { name: string; status: number; detail: unknown; says: string }[] = [
  {
    name: "drill_invalid",
    status: 400,
    detail: { error: "drill_invalid", message: "The drill value is not one this engine served." },
    says: "The drill value is not one this engine served.",
  },
  {
    name: "drill_stale",
    status: 409,
    detail: { error: "drill_stale", message: "The measure changed after this answer. Ask again for current figures." },
    says: "The measure changed after this answer. Ask again for current figures.",
  },
  {
    name: "as_of_moved",
    status: 409,
    detail: {
      error: "as_of_moved",
      answer_as_of: AS_OF,
      data_as_of: "2026-11-02T00:00:00Z",
      message: "The data was reloaded after this answer. Ask again for current figures.",
    },
    says: "The data was reloaded after this answer. Ask again for current figures.",
  },
  {
    name: "bad_page offset",
    status: 400,
    detail: { error: "bad_page", message: "offset must be an integer from 0" },
    says: "offset must be an integer from 0",
  },
  {
    name: "bad_page limit",
    status: 400,
    detail: { error: "bad_page", message: "limit must be an integer from 1 to 500" },
    says: "limit must be an integer from 1 to 500",
  },
  { name: "unknown param", status: 400, detail: "bad params for fin_drill_rows: ['program_id']", says: "bad params for fin_drill_rows: ['program_id']" },
  {
    name: "needs_slots",
    status: 422,
    detail: { needs_slots: ["drill"], question: "Which amount's rows? Open the amount to get its drill value." },
    says: "Which amount's rows? Open the amount to get its drill value.",
  },
  { name: "not_in_model", status: 422, detail: { not_in_model: "program PRG-B has no period P99" }, says: "program PRG-B has no period P99" },
  {
    name: "format_not_declared",
    status: 400,
    detail: { error: "format_not_declared", message: "the formats this download declares are ['csv']" },
    says: "the formats this download declares are ['csv']",
  },
  {
    name: "download_too_large",
    status: 422,
    detail: { error: "download_too_large", row_count: 120000, max_rows: 100000, message: "These rows number 120000; a download holds at most 100000." },
    says: "These rows number 120000; a download holds at most 100000.",
  },
];

/** The policy envelope a 403 carries. */
export const POLICY_DETAIL = {
  error: "policy_refused",
  message: "You may not read this program.",
  refusal: {
    policy_id: "fin.program.read",
    missing_binding: "program:PRG-B#viewer",
    grantable_by: "the program's owner; ask in the access page",
    candidates: ["alice@example.com"],
  },
};
