# cortex-ui 0.4.11

The Cortex frontend cut from `233b4e06` on the architect's word (via Chris, 2026-12-12). Lane 1 pins it for the next
roll. It carries everything in cortex-ui 0.4.10.

> **Not yet seen against a live answer.** The account sentence (below) is proven by tests only, against the producer's
> code as read on its master (`fb6c9f26`).

**Nothing was rebuilt for this release.** The tag names commit `233b4e06`, which its own master build built and pushed.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:c5ce635e2c2262e21182f960a410ff6f7a46099ef932028ed6c9c03e67a281e6` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.11` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:d1af3d913b6f13731cbc3682db6efaabab01016b0e6f7356b4155586ccb46d70` |
| linux/arm64 | `sha256:a0ce2f3133adbda3d11d4c68c072a6736987140c1cbdef31e442ef01d26f2baa` |
| Source commit | [`233b4e06e9cb…`](https://github.com/edgy-solutions/cortex-ui/commit/233b4e06e9cb635a708ee31293cf2806da7522ba) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/48998384622 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/48999020840 |
| Carried by | the invincible-agent release that pins this digest (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.11
# Digest: sha256:c5ce635e2c2262e21182f960a410ff6f7a46099ef932028ed6c9c03e67a281e6
```

**Checked from the registry, anonymously:**
- `0.4.11` and the full-sha tag both resolve to `c5ce635e…`.
- These all return 404: the short sha `233b4e0`, a zero sha, the truncated digest `sha256:c5ce635e`, a zero digest
  and the unused version `0.4.12`.
- The control `0.4.10` still resolves to `465f25dd…`.
- The index fetched by full sha is 1609 bytes and hashes to `c5ce635e…`. No image was pulled.

**Checks on this commit in CI:**
- 415 test files: 6517 tests passed, 1 skipped, 9 todo.
- All 557 cross-repo arms ran, and none were missing.
- All 12 redproof checks passed.

## Flags: what you see with none switched on

The image is the same in this respect as 0.4.10. It switches nothing on by itself: flags come only from
`VITE_FEATURES` at container start, and Chris sets that through Lane 1's diffs. These stay hidden until their flag is
named: `answerControls`, `canvasSettings`, `livePhases`, `caseFailures`.

## Changes since 0.4.10

Shown by default.

- **The answer's account sentence is drawn under any card kind** (`233b4e06`). When the engine states a condition it did
  not apply, a part it did not answer, or something that matched nothing, cortex shows those words in plain text below
  the card. Until now they were visible only on document cards.
  - The text is the engine's own (`account_text`, declared at the answer level), shown as sent.
  - On a document card the engine also appends it to the document. Cortex takes that copy off, so it is read once.
  - When part of a generalist answer is withheld, the sentence is withheld with it.
- **The model-explanation contract is marked `proposed: true`** (`b89e9dd`), for the producer's own test. Nothing on
  screen changes.

## Known
- **An answer with no card at all does not show the sentence.** It still says "No components produced."
- **On a tall pinned card the sentence is below the fold** until the card is expanded.
- **`subject_concept` and `source_persona` are still read from card payloads, and now stay that way** (ruled
  2026-12-12, replacing the 2026-12-11 ruling quoted in the 0.4.10 notes). `subject_concept` is the title on five card
  kinds. `source_persona` is drawn by the frame around every kind.
- Everything else under "Known" in 0.4.10 still holds.
