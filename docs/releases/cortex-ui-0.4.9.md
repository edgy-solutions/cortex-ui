# cortex-ui 0.4.9

The Cortex frontend for invincible-agent 0.4.99. It carries everything in cortex-ui 0.4.8. **Every invincible-agent
release up to and including the current master stays on cortex-ui 0.4.8** (`sha256:d2510f00…`).

> **Seen only against stored and built data, not a live server, and not in a browser.**
> - The "How this was read" panel was tested against perf's stored 0.4.96 and 0.4.98 answers.
> - The example questions were tested against a body built from the producer's `finance_agent/examples.yaml` at
>   `dae054f7`, not one captured from a server.
>
> Both are to be looked at on sandbox after the roll that carries them, before they are called done.

**Nothing was rebuilt for this release.** The tag names commit `2490ea5`, which its own master build built and pushed.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:056d75835f042b64016509de704f1dd83aa6c7a8415147d42a6335812d16aa63` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.9` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:0d781f3326872b5dd56c2275f3187a435979e0d107513fa61577eb14d1c17e7c` |
| linux/arm64 | `sha256:ccfb0f905cf459b70025ae409cced62ee4a1ee22796203f9f7e8bf40bc80862c` |
| Source commit | [`2490ea589a5c…`](https://github.com/edgy-solutions/cortex-ui/commit/2490ea589a5c695d79c54610a93387f0676e377a) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/48688343320 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/48815628063 |
| Carried by | invincible-agent 0.4.99, once it pins this digest (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.9
# Digest: sha256:056d75835f042b64016509de704f1dd83aa6c7a8415147d42a6335812d16aa63
```

**Checked from the registry, anonymously:**
- `0.4.9` and the full-sha tag both resolve to `056d7583…`.
- These all return 404: the short sha `2490ea5`, a zero sha, the truncated digest `sha256:056d7583`, a zero digest
  and the unused version `0.4.10`.
- The control `0.4.8` still resolves to `d2510f00…`.
- The index fetched by version is 1609 bytes and hashes to `056d7583…`. `imagetools inspect` under an empty
  `DOCKER_CONFIG` reads the same digest. No image was pulled.

**Checks on this commit in CI:**
- 410 test files: 6478 tests passed, 1 skipped, 9 todo.
- All 557 cross-repo arms ran, and none were missing.
- All 12 redproof checks passed.

## Flags: what you see with none switched on

This image switches nothing on by itself. Flags come only from `VITE_FEATURES` at container start, and Chris sets
that through Lane 1's diffs. **With no flag named, the roll shows:**
- the "How this was read" panel;
- the example questions section;
- the fixes listed below.

**These stay hidden until their flag is named:**

| Flag | What it shows |
|---|---|
| `answerControls` | a card's settings as live controls, and re-run with no model call (#666) |
| `canvasSettings` | the canvas bar, including one case per set setting (`cases[]`) |
| `livePhases` | live phase reports |
| `caseFailures` | a failed case keeps its card |

## Changes since 0.4.8

The range is `76d5b58..2490ea5`.

### Shown by default
- **"How this was read"** (`d70d127`, sealed on 0.4.98 in `0838076`). It replaces the routing card and the concepts
  list on a finished answer. It has three rows:
  - Subject;
  - Action: "none fitted" plus the server's reason, verbatim, and only when that reason is a non-empty string;
  - Settings: each setting's source word, and an unknown source drawn verbatim.

  Confidence is shown in details mode only.
- **Example questions** (`2490ea5`). The ask panel gains its own "Example questions" heading, above "Measures you can
  ask".
  - It is filled from `GET /example_questions` (invincible-agent #754) for the caller's persona and domains. The
    server does the filtering.
  - Ask sends the question as typed text. The verb is never shown.
  - A refused, unreadable or left-out example file says so; it is never drawn as "none".
- **Fixes:**
  - The review pane keeps a pending task's options flush at the bottom and in view under its warnings (`90b7c31`,
    `1bfa1ab`).
  - The task queue read is bounded, and a stalled read says so on the card (`a2eabd1`).
  - A task decided here leaves the canvas once its case closes (`73fcd45`).
  - Re-run refusals read `detail.cause`, as the producer sends them (`6bab2fe`).
  - A unit is shown exactly as declared, so `PERIOD_SERIES` stops printing "$" (`9bc22a7`).

### Behind flags (off)
- `answerControls`: settings as live controls (`d90902b`).
- `canvasSettings`:
  - one admission per change (`cc46d3e`);
  - matched by class (`7c882d5`);
  - from step 5, the server matches and cortex draws what is served (`70132c5`);
  - one case per set setting (`583fcc0`);
  - a card shows the canvas's value read-only on every path, and its own controls stay hidden while it re-runs
    (`3fef30f`).
- `livePhases`: phase reports from the events already served (`3f42fe1`).
- `caseFailures`: a failed case keeps its card and says so (`0ccfae4`).

## Known
- **`GET /example_questions` is not yet in cortex's pinned OpenAPI snapshot** (`f7c3f5e6`). Until the next pin move,
  the request is sealed by its own test, not by the snapshot.
- **Against a server older than invincible-agent #754, the example section shows that server's 404 as a refusal,
  in its own words (FastAPI's "Not Found").** It does not read as "none declared". The measures below it are
  unaffected. invincible-agent 0.4.99 serves the route, so this arises only if 0.4.9 is run against an older backend.
- Everything under "Known" in 0.4.8 still holds.
