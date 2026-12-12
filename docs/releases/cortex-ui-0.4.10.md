# cortex-ui 0.4.10

The Cortex frontend cut from `367fbb4` on the architect's word (via Chris, 2026-12-11). It is cut ahead of the
invincible-agent release that will pin it: Lane 1 folds this pin into the re-run switch-on diff (#765). It carries
everything in cortex-ui 0.4.9.

> **Not yet seen against a live server.** The checks after a decision (below) are proven by tests only. The
> sandbox proof the architect asked for comes after the combined roll: someone decides a task in cortex and leaves
> the page alone for at least 10 seconds, and cortex reads the BFF log for `GET /cases/<id>`.

**Nothing was rebuilt for this release.** The tag names commit `367fbb4`, which its own master build built and pushed.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:465f25dd6760310b6b0d144bc3fe966b2d8783e583d3cbd92aefbc3c32ec2f34` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.10` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:52de9d8ecff91c1b8635fa3876370c3adaca311e65faf00bea614e5261da3701` |
| linux/arm64 | `sha256:b82be3d2ff1b929add2026e5c51a38db53a9c3a483a0ab0cb767d6adf08587b8` |
| Source commit | [`367fbb4e8654…`](https://github.com/edgy-solutions/cortex-ui/commit/367fbb4e865412d36ccba3aa18313e3d3c18c70e) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/48921097699 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/48927675182 |
| Carried by | the invincible-agent release that pins this digest (`global.imageDigests`), via Lane 1's #765 diff |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.10
# Digest: sha256:465f25dd6760310b6b0d144bc3fe966b2d8783e583d3cbd92aefbc3c32ec2f34
```

**Checked from the registry, anonymously:**
- `0.4.10` and the full-sha tag both resolve to `465f25dd…`.
- These all return 404: the short sha `367fbb4`, a zero sha, the truncated digest `sha256:465f25dd`, a zero digest
  and the unused version `0.4.11`.
- The control `0.4.9` still resolves to `056d7583…`.
- The index fetched by full sha is 1609 bytes and hashes to `465f25dd…`. No image was pulled.

**Checks on this commit in CI:**
- 412 test files: 6499 tests passed, 1 skipped, 9 todo.
- All 557 cross-repo arms ran, and none were missing.
- All 12 redproof checks passed.

## Flags: what you see with none switched on

The image is the same in this respect as 0.4.9. It switches nothing on by itself: flags come only from
`VITE_FEATURES` at container start, and Chris sets that through Lane 1's diffs.

These stay hidden until their flag is named: `answerControls`, `canvasSettings`, `livePhases`, `caseFailures`.
(Lane 1's #765 diff proposes `answerControls` on; that is the diff's change, not this image's.)

## Changes since 0.4.9

The range is `2490ea5..367fbb4`. Everything below is shown by default.

- **A decided card leaves sooner** (`367fbb4`). After the viewer's own decision, cortex checks the case at 2, 5 and 10
  seconds, each measured from the decision, then on the 20-second timer as before. A case that closes in that
  window takes its card off the canvas without a refresh.
- **HUD text wraps between words** (`b807407`). It used to break mid-word. A long URL now breaks only after a `/` or
  a `.`.
- **The competing-measures range reads only `lowest_value` / `highest_value`** (`ec414e8`, field ruling of
  2026-12-11). The fallback to `lowest_eac` / `highest_eac` is gone. A payload sending only the old names shows
  "no range"; the card does not go blank. The producer already sends the structural names.
- **The HUD's "unread fields" list** (`ec414e8`) now uses the same selector as the card's raw section. It stops
  listing fields the card does draw (`data_provenance`, `source_persona`).

## Known
- **A decided card can still stay up to one 20-second tick:**
  - when its case closes after the 10-second check;
  - when it was decided by someone else, or in another tab.

  Nothing pushes a closed case, so it is seen at the next tick.
- **`lowest_eac`, `highest_eac` and `verdict` are still in cortex's mirror of the producer's row tuple.** That
  mirror is sealed equal to the pinned producer, so they leave with the pin move past fin's change. Nothing reads
  them.
- **`source_persona` and `subject_concept` are still read from card payloads** in places outside "How this was
  read" (the persona tag, tabs and chip; a title on five card kinds). The architect ruled on 2026-12-11 that they
  come from the routing record only. That change is not in this release.
- Everything under "Known" in 0.4.9 still holds.
