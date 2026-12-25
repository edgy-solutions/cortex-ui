# Adding an archetype package (the cortex half)

> **Written 2026-12-22 from building one:** ADR-0055 §8 step 5, written from step 4. Step 4 moved `SOURCE_LEDGER` into
> `src/archetypes/source-ledger/` (cortex-ui #86). Everything below names a file in that package, so you can open
> the worked example next to the instruction.

## Read this first

There are two halves to adding an archetype.
- **The backend half** has six sites: admission vocabulary, projector row, mesh class, binding row, producer case,
  and exemption. It lives in the platform repository, in `docs/runbooks/adding-an-archetype.md`. Do that half's
  site 1 (`KNOWN_ARCHETYPES`) **before** cortex advertises the card, or the door refuses it, correctly.
- **This page is the frontend half**: one directory under `src/archetypes/<id>/`, plus the edits outside it that
  step 5 lists. Its form is set by ADR-0055 (`docs/adr/ADR-0055-…` in the platform repository), which also holds
  the rulings quoted here.

**Is your card a package at all?** Only if it is a pure function of its payload (ADR-0055 §4). The interpreter
hands a package's card `{[row.payload_key]: …, ...pick(component, reads)}` and nothing else. These sit **outside**
the library on purpose:

| surface | why it is not a package |
|---|---|
| `AttemptFailed` | no payload: it reads the artifact's status and routing |
| `UnreadFields` | an artifact-level instrument |
| `ELICITATION` | a question card: it needs the host's artifact id and sends through the interview transport (ruled 2026-12-22) |

If your card needs host state, stop and ask. Don't smuggle the state in through a payload field the producer never sends.

**Augment or replace?** A new id is an augment and needs nothing extra. A second card for an existing contract is
a replace (`replaces: <id>`, ADR-0055 §5). The existing archetype's fixtures must already exist, because the parity
seal runs them through your card.

## The package

| file | what it holds | in `source-ledger/` |
|---|---|---|
| `contract.ts` | The typed payload, and a validator that returns `ok` or `refused` with a reason. Also an `*_ENVELOPE_FIELDS` const: the envelope keys the card reads. | `SOURCE_LEDGER_CONTRACT`, `validateSourceLedger`, `SOURCE_LEDGER_ENVELOPE_FIELDS = ["summary"]` |
| `row.ts` | Cortex's copy of the producer's `_PROJECTED_ARCHETYPES` tuple, copied verbatim and in order. Cite the producer sha in the comment. | `{archetype: "SOURCE_LEDGER", payload_key: "rows", passthrough: ["summary"]}` |
| `Card.tsx` | The component. Props are the payload key plus the `reads` fields, **never the whole component**. | `SourceLedger({ rows, summary })` |
| `fixtures/index.ts` | The card's absence vocabulary, and fixtures that each name what they flip | `LEDGER_ABSENCES` (5), `LEDGER_FIXTURES` (6) |
| `index.ts` | `export default defineArchetype({...})`, the only door into the registry | see below |
| `Card.test.tsx` | Each fixture declares exactly the absences it names: present where declared, absent everywhere else | the `"declares exactly what it names"` arm |
| `parity.test.tsx`, `parity.baseline.json`, `parityPopulation.testkit.ts` | The render seal and its population | floor 6, arrival arm |
| `noAbsence.test.tsx` | Only if you declare `noAbsence` | `delta-set/` |

The registry (`src/archetypes/registry.ts`) is **derived** by `import.meta.glob("./*/index.ts")`. Don't list your
package anywhere; its own test refuses an id literal in that file.

## Steps, in the order that keeps each red pointing at one thing

### 1. `contract.ts` and `row.ts`

Copy the tuple from `agent_fleet/presentation_agent/main.py` at the producer sha cortex is pinned to. That is the
`PRODUCER_REF` in `.github/workflows/build.yml`, **not** your local checkout's HEAD.

`reads` must be a subset of `row.passthrough`. `defineArchetype` throws on a field the card reads that no row
declares (ADR-0055 §3).

**Then add your row to the mirror list in `src/components/registry/projectedTupleParity.test.ts`** (the
`describe.each` near the end). That seal reads the producer's own source and compares. ⚠ **Nothing forces you to
add it.** On 2026-12-22, 6 of the 13 packages were not in the list. A row that is not mirrored can drift from the
producer with every test green.

If the producer's tuple has fewer passthrough fields than the extraction control expects, adjust that control for
your id only, and say why in the PR. Step 4 did this: `SOURCE_LEDGER`'s tuple has one field, and the control
expects at least 3.

### 2. `Card.tsx`

Take `{ [payload_key], ...reads }` and validate them through the contract. A refused payload draws its refusal,
never a blank.

**An absence is a declared `data-*` attribute, scoped to the card's own subtree** (`readDeclaredAbsences`), never to
the document. Two cards can choose the same word, and a document-wide query would accept somebody else's absence.

**Decide which values the card BRANCHES on** (the 2026-10-08 amendment):
- A value printed as it arrived is the producer's claim.
- A value the card colours, sorts, hides, groups, or answers with a different element or message is the card's
  claim, and needs an attribute.

Check for class flips, not just attributes. A card with no `data-*` attribute can still branch on colour.

### 3. `fixtures/index.ts`

- Declare `absences`: the card's own words, for example `data-ledger-hole`. The library supplies the mechanism,
  never the vocabulary.
- Give each fixture `{ name, declares, component }`. A quiet fixture declares `[]`. Together, the fixtures must flip
  every absence.
- If the card truly has none, declare `noAbsence: { reason }` with a measured reason, and add `noAbsence.test.tsx`
  (copy `delta-set/`'s). It renders the whole population and goes red the day any `data-*` attribute varies.
  `absences: []` on its own is a forgotten field, and `defineArchetype` throws on it.
- Compose fixtures from the producer's own values where you can (its tests, its captures). A fixture you invent
  carries your idea of an ordinary payload. On 2026-11-27 the producer's real `elapsed: 0` killed two mutants that
  a composed `1800` let through.

### 4. `index.ts`

```ts
export default defineArchetype({
  id: "SOURCE_LEDGER",
  contract: SOURCE_LEDGER_CONTRACT,
  Card: SourceLedger,
  row: SOURCE_LEDGER_ROW,
  reads: SOURCE_LEDGER_ENVELOPE_FIELDS,
  absences: LEDGER_ABSENCES,
  fixtures: LEDGER_FIXTURES,
});
```

`defineArchetype` throws at module load, naming the id and the rule, when:
- the id is not `UPPER_SNAKE`;
- `contract.archetype` or `row.archetype` is not the id;
- `payload_key` is empty;
- a `reads` field is not in `passthrough`;
- `absences` is empty without `noAbsence`, or `noAbsence` is set alongside non-empty `absences`, or `noAbsence`
  has a blank reason;
- a fixture declares something outside `absences`.

A throw at module load turns every test that imports the registry red. That is the intended loudness, so read
the first error, not the count.

`servedClass` is optional. Set it, for example `mesh:FlowDecomposition`, when the card should be offered because
the server serves a menu block for that class. **Never add a menu constant or a hand row for the menu** (config
names the case; see `waterfall/advertise.test.ts`). That test pins the exact list of packages that set `servedClass`,
so setting it also means adding your pair there (step 5's table).

### 5. The dispatch case

Add one case to `src/components/registry/SemanticInterpreter.tsx`:

```tsx
case "SOURCE_LEDGER": {
  const pkg = archetypePackage("SOURCE_LEDGER");
  if (!pkg) break;
  const SourceLedger = pkg.Card;
  return <SourceLedger {...{ [pkg.row.payload_key]: comp[pkg.row.payload_key], ...pick(comp, pkg.reads) }} />;
}
```

The case is data-driven, but **dispatch is not derived**.

**The edits outside the package.** These were counted on master `3d03944b`, where every one of the 13 packages is
named in each of the first four files:

| site | what you add | forced? |
|---|---|---|
| `src/components/registry/SemanticInterpreter.tsx` | the dispatch case above; the id in `isFullWidth` if the card wants the full row | no: a missing case falls to `default`, which draws the generic `StructuredFields` field list |
| `src/lib/answerDisplay.ts` | the id in the `AnswerArchetype` union, in the `DISPLAY_ARCHETYPES` list, and its label | **`ArchetypeGlyph.test.ts`**, not tsc: `satisfies` checks each member, not that the list is complete, and the label switch has a `default` |
| `src/lib/fallbackDisclosure.ts` | the id in `CLAIMS_AN_ANSWER` (`Record<AnswerArchetype, boolean>`): `true` for an answer, `false` for a request | **tsc** |
| `src/components/NeuralStream/ArchetypeGlyph.tsx` | a glyph case, distinct from every other | **`ArchetypeGlyph.test.ts`**, once the id is in the union (the code's `default` would otherwise draw the unknown question mark) |
| `src/components/registry/projectedTupleParity.test.ts` | the row mirror (step 1) | no |
| `src/lib/rawFields.test.ts`, `src/archetypes/subjectConceptOmitted.test.tsx` | remove the id from the undeclared lists, if it was there (step 7) | the tests go red |
| `src/archetypes/waterfall/advertise.test.ts` | your `[id, servedClass]` pair, if you set `servedClass` (step 4): the test pins the exact list of packages that set it | the test goes red |

That makes **four edits in source and up to four in tests** (three rows; one row names two files). The edits force each other in a chain, starting
from the dispatch case:
- A dispatch case forces the union entry. `ArchetypeGlyph.test.ts` goes red: "NOTHING the interpreter dispatches
  falls through to a question mark".
- The union entry forces the `CLAIMS_AN_ANSWER` entry (by `tsc`) and the `DISPLAY_ARCHETYPES` entry (by the same
  test: "covers the union").
- The list entry forces a label and a glyph of its own (by the same test).
- **Only the dispatch case is unforced.** Leave it out and the live card draws as a generic field list, and the
  full suite stays green.
- WATERFALL's own commit (`7ec7b47`) lists the dispatch, label, glyph and fallback disclosure landing together.
  Treat that as the minimum.

**Do not add a `DERIVED_BINDINGS` row** in `src/registry/assembleCapabilities.ts`. 9 of the 13 packages have one,
but those rows are a scheduled migration, and no new one is added. A package reaches the menu through
`servedClass` (step 4).

ADR-0055 lists "a contributed package needs a maintainer edit outside its own directory" among its indicators of a
mistake. **Today that indicator reads four source edits, not zero.**

`valid_as_of` and `state_version` travel on every component, never in a tuple. If your card shows them, pass them
explicitly beside `pick(reads)`, as `MULTI_SERIES` does.

### 6. The parity seal

`parity.test.tsx` renders every member of the population **through `SemanticInterpreter`**, never the bare card,
because the wiring is under test too. It then compares the HTML against `parity.baseline.json`.

- **When moving an existing card, render the baseline ONCE, at the pre-move commit, with a throwaway script.**
  Never let the test regenerate it, because a baseline the test writes always agrees with today's code.
- **For a new card,** the baseline is the first render, committed with the card. The seal guards everything after.

It has three arms: every baseline key renders byte-identical HTML; the key set matches the fresh render; and a
floor on the count.

**The arrival arm.** `parityPopulation.testkit.ts` names the captures it reads (`CAPTURE_FILES`). A named list
cannot see a capture that lands later. So the arm reads every `fixtures/captures/*.json`, and fails when one
carries a `projected[]` entry for your archetype that the list does not name. It also asserts that the directory
was actually read, by counting files against a floor.

**No capture is needed before you start** (architect, 2026-12-22): the gate is a card that draws. With an empty
`CAPTURE_FILES`, the arrival arm is what makes the first real payload count.

### 7. The raw section — packaging changes what a live card draws

A package is a declaration. Under the 2026-10-07 raw-section ruling, `rawFieldsOf` (`src/lib/rawFields.ts`) draws
every key on a live component that the card does not declare in one collapsed `<RawFields>` section, except
structural keys and keys the interpreter reads itself.

The projector puts `archetype`, `source_persona` and `subject_concept` on every component, plus `state_ref` and
`state_version` when present. So:
- **If the archetype had no declaration before** (no package, and no `CONTRACTS` row in
  `src/lib/archetypeContracts.ts`), it had no raw section. Packaging it **adds** one. That is a behaviour change:
  flag it in the PR; it needs the owner's explicit word to merge, not only review and green CI. Step 4 was such a
  change.
- Two lists name undeclared archetypes, and your id leaves both:
  - `src/lib/rawFields.test.ts` seal 6;
  - `src/archetypes/subjectConceptOmitted.test.tsx`'s `undeclared` list.

  Step 4's targeted test run missed seal 6. Only the full suite found it.
- Write a `rawSection.test.tsx` (copy `source-ledger/`'s), with arms for:
  - a component shaped like the producer's output draws **exactly** the undeclared keys;
  - the payload key, the `reads` fields and `source_persona` are never raw;
  - a falsy value (`state_version: 0`) is still drawn;
  - the fixture shape draws no section.

## The gate

```
npx tsc --noEmit
npm run check:transport
npm run test            # the FULL suite, not just your directory: step 4's one miss was outside it
```

On Windows, run vitest from an uppercase drive (`C:\`). From `c:\`, every file fails while reading the config.

**Fire a mutant against each rule you added, and score it on the failure MESSAGE, not just on a red.** Step 4's
set is a template:

| mutant | must fail with |
|---|---|
| change one class in `Card.tsx` | parity: "HTML diverged" |
| `reads: []` | parity, `rawSection`, `subjectConceptOmitted` |
| add a field to `row.passthrough` | the tuple mirror: the arrays differ |
| excuse the envelope keys in `INTERPRETER_READS` | `rawSection` arms |
| filter one absence out of `absences` | a module-load throw naming the fixture that declares it |
| key an absence on the wrong condition | "declares exactly what it names" |

A mutant that goes red for a different reason, or dies before asserting, has not tested the rule.

## Checklist for the PR

- [ ] The backend half's `KNOWN_ARCHETYPES` row exists, or is landing first.
- [ ] `row.ts` cites the producer sha, and the row is in the `projectedTupleParity` mirror list.
- [ ] Dispatch case added. No menu constant and no `DERIVED_BINDINGS` row; `servedClass` if the server serves a
  block.
- [ ] The id is in `AnswerArchetype` (`answerDisplay.ts`), with its label, its `CLAIMS_AN_ANSWER` entry
  (`fallbackDisclosure.ts`) and its own glyph (`ArchetypeGlyph.tsx`).
- [ ] Parity baseline rendered at the pre-move commit (for a move), or the first render (for a new card). Arrival
  arm present.
- [ ] Removed from seal 6 and from `subjectConceptOmitted`'s list. `rawSection.test.tsx` written.
- [ ] Behaviour change stated, or "none", in the PR body.
- [ ] Full suite, `tsc` and `check:transport` pass. Mutants listed with their messages.
