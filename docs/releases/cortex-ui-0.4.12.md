# cortex-ui 0.4.12

The Cortex frontend cut from `f28add2e` on the architect's word (via Chris, 2026-12-14). It carries everything in
cortex-ui 0.4.11. It connects the answer's re-run controls to the producer's re-run route. Until now nothing
connected them, so with `answerControls` on, the controls drew read-only.

> **Which release carries it.** The architect's order said 0.4.102. Lane 1's packet from later the same day, on Chris's
> choice with the architect, says otherwise: 0.4.101 does not roll, 0.4.102 turns `answerControls` and the BFF re-run
> OFF, and both come back on together with this cortex release in 0.4.103 or later. The pin moves when Lane 1 cuts
> that release, not before.

> **Not yet seen against a live re-run.** The connection is proven by tests against the producer's own schema and
> handler as read at `24ed5d2c` (0.4.101). The wire shapes in those tests were BUILT from that source, not captured
> from a running server.

**Nothing was rebuilt for this release.** The tag names commit `f28add2e`, which its own master build built and pushed.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:eecfe00ccc18fdc462b0174c619649e68bf3caa17dbc49fa7979e282a2d1337b` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.12` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:188a085f952429b5a223de45f914c0e174cf6fa68e28de8f27822ceb4dcfce5e` |
| linux/arm64 | `sha256:ad22ee28140db6220ef169514ad4b58146a1c27935ba6e2e987d6a84451227da` |
| Source commit | [`f28add2e7eb4…`](https://github.com/edgy-solutions/cortex-ui/commit/f28add2e7eb480f3bc1355a8cb8ef432083c226c) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/49385585221 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/49387184580 |
| Carried by | the invincible-agent release that pins this digest (`global.imageDigests`): 0.4.103 or later |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.12
# Digest: sha256:eecfe00ccc18fdc462b0174c619649e68bf3caa17dbc49fa7979e282a2d1337b
```

**Checked from the registry, anonymously:**
- `0.4.12` and the full-sha tag both resolve to `eecfe00c…`.
- These all return 404: the short sha `f28add2`, a zero sha, the truncated digest `sha256:eecfe00c`, a zero digest
  and the unused version `0.4.13`.
- The control `0.4.11` still resolves to `c5ce635e…`.
- The index fetched by full sha is 1609 bytes and hashes to `eecfe00c…`. No image was pulled.

**Checks on this commit in CI:**
- 416 test files: 6525 tests passed, 1 skipped, 9 todo.
- All 557 cross-repo arms ran, and none were missing.
- All 12 redproof checks passed.

## Flags: what you see with none switched on

The image is the same in this respect as 0.4.11. It switches nothing on by itself: flags come only from
`VITE_FEATURES` at container start, and Chris sets that through Lane 1's diffs. These stay hidden until their flag is
named: `answerControls`, `canvasSettings`, `livePhases`, `caseFailures`.

With `answerControls` on, the change below needs the BFF's re-run switched on too (`IAGENT_RERUN_ENABLED`). If it is
off, a change is refused by the server with its own sentence (`rerun_off`) and the answer stays as it was.

## Changes since 0.4.11

Shown only with `answerControls` on.

- **The answer's settings can be changed and the answer re-run** (`f28add2e`). Picking another value from a setting's
  menu sends one `POST /interview/stream` with `{message: "", session_id, rerun: {of, bindings}}`, the body the
  producer's `InterviewRequest` declares. When the re-run ends with `applied`, the card moves to the new answer, read
  from `GET /answers/{id}/body`.
  - **Menu settings only.** A setting the server marks as a search is shown with its value and the note "only the menu
    settings can be changed here for now". The producer serves no search kind in this release, so the note is not
    expected on screen yet.
  - A refusal shows the server's own sentence. "Not the newest" (409) and "not yours" (404) make the controls read-only;
    a refused value keeps the answer and says why.
  - A failed re-run keeps the original answer and shows the error's sentence with the trace id the call sent.
- **A test that uses the real route.** `src/lib/rerunTransport.live.test.tsx` never installs a stand-in connection. It
  checks the request body against the producer's schema at `24ed5d2c` (`fixtures/captures/2026-12-14-rerun-wire-built-from-producer-24ed5d2c.json`).
  With the old default (no connection), all seven of its checks fail.

## Known
- **A setting with no value yet, or with options that are not text, is shown as text only,** not as a menu.
- **The canvas settings have the same gap the answer settings had:** `canvasSettings` has no connection in production.
  It stays off.
- Everything under "Known" in 0.4.11 still holds.
