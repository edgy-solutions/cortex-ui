/**
 * The WATERFALL package, assembled. cortex-PROPOSED (see `row.ts`). It has no hand row: it is on the
 * capability menu when the server serves a block for its class (see `advertise.test.ts`).
 */
import { defineArchetype } from "@/archetypes/defineArchetype";
import { Waterfall } from "./Card";
import { WATERFALL_CONTRACT, WATERFALL_ENVELOPE_FIELDS } from "./contract";
import { WATERFALL_ABSENCES, WATERFALL_FIXTURES } from "./fixtures";
import { WATERFALL_ROW } from "./row";

export default defineArchetype({
  id: "WATERFALL",
  contract: WATERFALL_CONTRACT,
  Card: Waterfall,
  row: WATERFALL_ROW,
  reads: WATERFALL_ENVELOPE_FIELDS,
  absences: WATERFALL_ABSENCES,
  fixtures: WATERFALL_FIXTURES,
  servedClass: "mesh:Waterfall",
});
