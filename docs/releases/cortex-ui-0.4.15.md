# cortex-ui 0.4.15

The Cortex frontend cut from `25728b8f`, on the architect's word via Chris (2027-01-01). This is the commit that
invincible-agent 0.4.107 pins. It carries everything in cortex-ui 0.4.12, and the changes below.

> **0.4.13 and 0.4.14 are not issued.** Between 0.4.12 and this release, two invincible-agent cuts moved the cortex
> pin, and no cortex release was cut for either:
>
> | invincible-agent | pins cortex-ui | index digest | would have been |
> |---|---|---|---|
> | 0.4.103 | `f28add2e` | `sha256:eecfe00c…` | cortex-ui 0.4.12 (issued) |
> | 0.4.104 | `0b348076` (#83) | `sha256:48ba7cd8…` | cortex-ui 0.4.13 (missed) |
> | 0.4.105, 0.4.106 | `e8d9aed1` (#85) | `sha256:3e8533e0…` | cortex-ui 0.4.14 (missed) |
> | 0.4.107 | `25728b8f` (#92) | `sha256:05528f43…` | **cortex-ui 0.4.15 (this release)** |
>
> Each pin was read from `helm/invincible-agent/values.yaml` at the release tag. Each digest was matched to its commit
> through the registry's full-sha tags, with `f28add2e` → `eecfe00c` as the control. The two numbers are held for those
> commits. Whether to backfill them is a separate decision.

**Nothing was rebuilt for this release.** The tag names commit `25728b8f`, which its own master build built and pushed.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:05528f4399fac60a21f07f7afa2914d4c00e095296150f459c915707f5d3828b` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.15` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:1ca3fc8df62cee743e7fcf93825c6ebb3c61fe89779e95f5d36d997c56e46ab3` |
| linux/arm64 | `sha256:6a1e31bf9e5b2d838fee8f8712a6aecd8245a21ad1a7173e586b1433ed5030b9` |
| Source commit | [`25728b8f772b…`](https://github.com/edgy-solutions/cortex-ui/commit/25728b8f772b47bf6d24e42ba46f50d7cf5fabf5) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/53037200313 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/53183743153 |
| Carried by | invincible-agent 0.4.107 (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.15
# Digest: sha256:05528f4399fac60a21f07f7afa2914d4c00e095296150f459c915707f5d3828b
```

**Checked from the registry, anonymously:**
- `0.4.15` and the full-sha tag both resolve to `05528f43…`.
- These all return 404: the short sha `25728b8`, a zero sha, the truncated digest `sha256:05528f43`, a zero digest,
  and the unissued versions `0.4.13` and `0.4.14`.
- The control `0.4.12` still resolves to `eecfe00c…`.
- The index fetched by version is 1609 bytes, hashes to `05528f43…`, and is byte-identical to the index fetched by full
  sha. No image was pulled.

**Checks on this commit in CI:**
- 426 test files: 6679 tests passed, 1 skipped, 9 todo.
- All 570 cross-repo arms ran, and none were missing.
- All 12 redproof checks passed.

## Flags: what you see with none switched on

The image switches nothing on by itself. Flags come only from `VITE_FEATURES` at container start, and Chris sets that
through Lane 1's diffs. These stay hidden until their flag is named: `answerControls`, `canvasSettings`, `livePhases`,
`caseFailures`, and `debugTrace`, which is new in this release (#76).

## Changes since 0.4.12

**First carried by 0.4.104 (`0b348076`):**
- **Figures** (#83): a 503 reads "authorization unavailable", and an empty list has its own wording.
- **Node inspector** (#82): a 404 and a 503 on the node read are put in words.
- The unused `@aws-sdk/*` packages are removed (#77).
- Hand-written wire types give way to generated ones (#79, #81). A count of the hand-written ones can only go down.

**First carried by 0.4.105 (`e8d9aed1`):**
- **Tasks** (#85): a settled task stores the verb that settled it, as the producer does.
- A task's state is the wire's `HumanTask.status` (#84).

**First carried by 0.4.107 (`25728b8f`):**
- **Lineage** (#92): when `/canvas/lineage_edges` answers with an `error` such as `lineage_unavailable`, the canvas draws
  no lineage lines. It shows a notice instead: "Lineage could not be read, so no lineage lines are drawn. This does not
  mean these answers are unrelated." The old `{edges: []}` reply still reads as "no lineage".
- **Thinking** (#89): a running step keeps counting when its stage event carries `elapsed_ms`.
- **Answers** (#76): an engine's diagnostic fields (`execution_trace`, `reasoning` and the others the producer lists)
  are hidden unless the new `debugTrace` flag is on. It is off by default. One browser can turn it on with
  `localStorage["cortex.debugTrace"]="1"`.
- **Source ledger** (#86) is now an archetype package (ADR-0055 step 4). A behaviour change: a live ledger now draws a
  collapsed raw section holding `subject_concept`, and `state_ref`/`state_version` when present.
- The client is regenerated from invincible-agent 0.4.106 (#80). The mesh-SDK parity snapshot is re-extracted at
  v0.9.35 (#78).
- More hand-written types leave: `RouteDecision` (#90) and `InterviewRequest` (#91).
- Tests and runbooks only: #73, #74, #75 (no test walks the whole tree), #87, #88.

## Known
- **Lineage failure has not been seen against a live failing read.** It is proven by tests whose replies are the
  literals from invincible-agent #1028's Engine D handler. #1028 merges separately.
- Everything under "Known" in 0.4.12 still holds.

