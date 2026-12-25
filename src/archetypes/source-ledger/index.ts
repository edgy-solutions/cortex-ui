/**
 * ADR-0055 §2 — the package, assembled. This default export is the whole of what the registry
 * (`src/archetypes/registry.ts`) sees; `defineArchetype` validates it at module-load time.
 *
 * `reads` is `SOURCE_LEDGER_ENVELOPE_FIELDS` (all of `row.passthrough`). The card has absences
 * (`LEDGER_ABSENCES`), so there is no `noAbsence` claim.
 */
import { defineArchetype } from "@/archetypes/defineArchetype";
import { SourceLedger } from "./Card";
import { SOURCE_LEDGER_CONTRACT, SOURCE_LEDGER_ENVELOPE_FIELDS } from "./contract";
import { LEDGER_ABSENCES, LEDGER_FIXTURES } from "./fixtures";
import { SOURCE_LEDGER_ROW } from "./row";

export default defineArchetype({
  id: "SOURCE_LEDGER",
  contract: SOURCE_LEDGER_CONTRACT,
  Card: SourceLedger,
  row: SOURCE_LEDGER_ROW,
  reads: SOURCE_LEDGER_ENVELOPE_FIELDS,
  absences: LEDGER_ABSENCES,
  fixtures: LEDGER_FIXTURES,
});
