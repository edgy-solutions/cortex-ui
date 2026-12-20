/**
 * A TASK'S STATE IS THE WIRE'S `HumanTask.status`, DECLARED ONCE, AND ONLY `pending` IS BRANCHED ON.
 *
 * History. `task_state` was once declared twice (six values in `TaskRef`, four in `ApprovalTaskPayload`), and
 * this seal made it one union of fifteen, measured against the composed declaration. That union was still a
 * list cortex held of verbs the DECLARATIONS own ("config names the case"), and it missed two values the
 * producer really writes. The store kept a third, narrower union of six.
 *
 * The contract, from Lane 1 (2026-12-20, read from `human_tasks.py`): the producer writes `status` four ways
 * only. `pending` when a task opens; `superseded` and `timed_out`, which no person decides; or the decision
 * verb itself, which must be one the task's declaration `accepts`. `resolve_task` refuses the three fixed
 * values as decisions, so they never collide with a verb. So the type is the generated `string`, and the one
 * literal anything may compare against is `pending`.
 *
 * What this seal holds:
 *   1. every declaration of a task's state IS the wire type (compile time, under tsc: a re-narrowed union
 *      fails `Equal`, whatever its spelling). `TaskRef.task_state` is not imported here: importing a name from
 *      `./types` raises the hand-types count this PR lowers. It is held instead by `taskToArtifact`
 *      (`src/lib/taskArtifact.ts`), which assigns the store's `status` into it, so a narrowed `TaskRef` is a
 *      type error there; and by the inline-union guard below;
 *   2. no `task_state` field is typed with an inline literal union (the old drift, by text, with controls);
 *   3. every literal a `task_state` is compared against is `pending` (a census, with controls).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { HumanTask as WireHumanTask } from "./generated/bff";
import type { HumanTask as StoreHumanTask } from "@/store/useHumanTaskStore";
import type { ApprovalTaskPayload } from "@/components/ApprovalTask/ApprovalTaskCard";
import type { TriageTaskPayload } from "@/components/TriageTask/TriageTaskCard";

type Wire = WireHumanTask["status"];
/** Exact type equality: `string` vs a union of literals is NOT equal in either direction. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

// 1. Checked by tsc (`npm run build` and the gate run it over src, tests included). A union narrowed again in
//    any of these three makes the right side `false` and the line a type error.
const storeIsWire: Equal<StoreHumanTask["status"], Wire> = true;
const approvalIsWire: Equal<NonNullable<ApprovalTaskPayload["task_state"]>, Wire> = true;
const triageIsWire: Equal<NonNullable<TriageTaskPayload["task_state"]>, Wire> = true;
// The control: the old store union is NOT equal to the wire type, so `Equal` can say false here.
const oldStoreUnionIsNotWire: Equal<"pending" | "approved" | "rejected" | "acknowledged" | "redriven" | "expired", Wire> = false;

/** A `task_state` FIELD typed with an inline literal union: a `|` AFTER the first quoted literal, which
 *  separates a TYPE from a fixture's `task_state: "pending" as const`. */
const INLINE_UNION = /task_state\??:\s*"[^"]*"\s*\|/;

/** Every literal a `task_state` is compared against, `===`/`!==`/`==`/`!=`, either operand order. */
const COMPARED = /task_state\s*[!=]==?\s*"([^"]*)"|"([^"]*)"\s*[!=]==?\s*[\w.?]*task_state\b/g;
function comparedLiterals(text: string): string[] {
  return [...text.matchAll(COMPARED)].map((m) => m[1] ?? m[2]);
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const full = join(dir, e);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(e)) out.push(full);
  }
  return out;
}
const isTest = (f: string) => /\.test\.tsx?$/.test(f);

describe("a task's state is the wire's status, declared once", () => {
  it("every declaration is the generated type (the compile-time arms above held)", () => {
    // The real check is tsc's. This arm keeps the constants used and says what they are.
    expect([storeIsWire, approvalIsWire, triageIsWire, oldStoreUnionIsNotWire]).toEqual([true, true, true, false]);
  });

  it("no task_state field is typed with an inline union", () => {
    const offenders = sourceFiles("src")
      // THIS FILE ONLY: its controls below contain the pattern on purpose.
      .filter((f) => !f.endsWith("taskState.test.ts"))
      .filter((f) => INLINE_UNION.test(readFileSync(f, "utf8")));
    expect(offenders, "task_state typed as an inline union: use the wire's HumanTask[\"status\"]").toEqual([]);
  });

  it("the inline-union guard can fire, and does not fire on a fixture", () => {
    expect(INLINE_UNION.test('  task_state?: "pending" | "approved";')).toBe(true);
    expect(INLINE_UNION.test('  task_state: "pending" as const,')).toBe(false);
    expect(INLINE_UNION.test('  task_state: WireHumanTask["status"];')).toBe(false);
  });
});

describe("only `pending` is branched on", () => {
  it("every literal a task_state is compared against, outside tests, is `pending`", () => {
    const found: string[] = [];
    const wrong: string[] = [];
    for (const f of sourceFiles("src").filter((x) => !isTest(x))) {
      for (const lit of comparedLiterals(readFileSync(f, "utf8"))) {
        found.push(lit);
        if (lit !== "pending") wrong.push(`${f}: "${lit}"`);
      }
    }
    // A census that finds nothing proves nothing: at 2026-12-20 there were eleven comparisons.
    expect(found.length, "the census found no task_state comparison at all; is the pattern broken?").toBeGreaterThanOrEqual(11);
    expect(wrong, "a task_state compared against a verb: the verbs are the declaration's, branch on `pending` only").toEqual([]);
  });

  it("the census sees both operand orders and every operator, and reads a verb as wrong", () => {
    expect(comparedLiterals('if (task.task_state === "approved") x();')).toEqual(["approved"]);
    expect(comparedLiterals('const s = task?.task_state !== "pending";')).toEqual(["pending"]);
    expect(comparedLiterals('if ("withdrawn" == t.task_state) y();')).toEqual(["withdrawn"]);
    expect(comparedLiterals('if (task.task_state != "pending") z();')).toEqual(["pending"]);
    expect(comparedLiterals('const a = { task_state: "pending" };')).toEqual([]);
  });
});
