# cortex-ui 0.4.7

The Cortex frontend for **invincible-agent 0.4.96**. It replaces cortex-ui 0.4.6 as that release's pin, and carries
everything in it. **invincible-agent 0.4.95 stays on cortex-ui 0.4.6.**

> **Not checked against a real server, and not seen in a browser.** This is true of all three visible changes here: the
> failure card ([#68](https://github.com/edgy-solutions/cortex-ui/pull/68)), the warnings
> ([#69](https://github.com/edgy-solutions/cortex-ui/pull/69)) and the waiting line
> ([#70](https://github.com/edgy-solutions/cortex-ui/pull/70)). They were tested on composed data and contract fixtures
> only. Each is to be looked at on sandbox after the roll that carries it, before it is called done.

**Nothing was rebuilt for this release.** The tag names commit `0ce6b50`, which was built and pushed by its own master
build.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:bd4803316f821134609f7f3ce82f2a56d8e9149553b0375d6ae57eb9270a8f3d` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.7` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:d2df701e21f5401b0254c30bc3d4a85d1e22fc1cabbde3b72e38baab05ac9a4c` |
| linux/arm64 | `sha256:bf021ac775c642d6b443c3c673e109bb0c225d87b564c6e8efd14804fd4d3f2c` |
| Source commit | [`0ce6b50ea6a9…`](https://github.com/edgy-solutions/cortex-ui/commit/0ce6b50ea6a999c576510c9276773ff37124052e) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/47062298680 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/47138649840 |
| Carried by | invincible-agent 0.4.96, once cut (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.7
# Digest: sha256:bd4803316f821134609f7f3ce82f2a56d8e9149553b0375d6ae57eb9270a8f3d
```

The version tag points at the multi-arch index, so the same pull works on amd64 and arm64.

**Checked from the registry, anonymously:**
- `0.4.7` and the full-sha tag both resolve to `bd480331…`.
- These all return 404: the short sha `0ce6b50`, a zero sha, the truncated digest `sha256:bd480331`, a zero digest
  and the unused version `0.4.9`.
- The control `0.4.6` still resolves to `f5412de8…`.
- The index fetched by version and by digest is the same 1609 bytes, both hashing to `bd480331…`. No image was pulled.

**Checks on this commit in CI:** 6068 tests passed, 1 skipped, 9 todo. All 522 cross-repo arms ran.

## Changes since 0.4.6

The range is `f506977..0ce6b50`.

### The failure card (#68)
- **"The engine did not answer" is said only when the recorded cause names a call to an engine.** 0.4.6 says it of every
  recorded cause that has no status code, including causes about the server's own run. This was found by reading the code.
- **Any other recorded cause is drawn as recorded:** its message and name, then the step, the trace id and how long
  nothing moved, each only if recorded.
- invincible-agent #649 records more such causes, the stalled answer among them. **Roll #649 with this release or after
  it.** On 0.4.6 those causes would be shown as an engine that did not answer.

### Warnings on a decision (#69)
- **A warning names its module on the same line as its label:** "warning 1, ODMRAD-A-34-10-01-00A-520A-A". Two modules
  can each have a "warning 1", and the two read as one warning repeated.
- A warning with no label shows the module alone. One with no module says "source module not stated".

### The waiting line on a slow answer (#70)
- **It states how long nothing may move before the server ends the run,** when the server sends that limit
  (`answer_timing.stall_ms`, invincible-agent #650).

| `stall_ms` | What the line says |
|---|---|
| a number | "The server stops waiting at 15:00 at the latest, or sooner if nothing moves for 5:00." |
| a number, with no deadline | "The server stops waiting if nothing moves for 5:00." |
| null: no such limit | "The server stops waiting at 15:00 at the latest." |
| not sent: an older server | "The server stops waiting at 15:00 at the latest, and may stop sooner if nothing moves." |

### Tests only (#67)
- The seal that a missing trace is not said beside a missing cause, which was blind in 0.4.6, now works. Four more for
  decided tasks were added.

## Known
- **The stalled-answer cause and `stall_ms` were composed from invincible-agent #649 (head `eaa89b8e`) and #650 (head
  `643c855d`), both open when this was cut.** If either changes its fields, this release has to be checked again.
- **Without #650, or on the Dagster answer path, the line states no stall limit.**
- **A failed answer whose record holds no cause still says "The server recorded no cause for this failure."** A cause
  sent only on the stream is shown until the page is reloaded.
- **No drill opens on a deployment whose as-of reader is unset.** The panel shows the server's reason.
- **A decided task still leaves the list on refresh.** The server's queue route returns open tasks only.
- **The waterfall, drill, sentence, "other" row and timing fixtures are composed or contract fixtures, not captures.**
