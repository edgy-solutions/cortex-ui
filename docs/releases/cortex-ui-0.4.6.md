# cortex-ui 0.4.6

The Cortex frontend for **invincible-agent 0.4.95**. It replaces cortex-ui 0.4.5 as that release's pin, and carries
everything in it.

**Nothing was rebuilt for this release.** The tag names commit `f506977`, which was built and pushed by its own master
build.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:f5412de8b2c66b9c3b3f6afe94d382c88ee998e95d091ec1d85fa690cdcc56b8` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.6` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:eb4496bf30fc03fdcf8a45f03e60604bad88e4f1ce5443cb7d07bf2b2fa53a70` |
| linux/arm64 | `sha256:04aa95b7cd86eee13927a85c948166a46544418b420b0c03223ece8ff8bbaff1` |
| Source commit | [`f506977043f9…`](https://github.com/edgy-solutions/cortex-ui/commit/f506977043f9329ddbdbc0ae1546923e224f2496) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/47039463909 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/47040287205 |
| Carried by | invincible-agent 0.4.95, once cut (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.6
# Digest: sha256:f5412de8b2c66b9c3b3f6afe94d382c88ee998e95d091ec1d85fa690cdcc56b8
```

The version tag points at the multi-arch index, so the same pull works on amd64 and arm64.

**Checked from the registry, anonymously:**
- `0.4.6` and the full-sha tag both resolve to `f5412de8…`.
- These all return 404: the short sha `f506977`, a zero sha, the truncated digest `sha256:f5412de8`, a zero digest
  and the unused version `0.4.9`.
- The control `0.4.5` still resolves to `fb41d2c2…`.
- The index fetched by version and by digest is the same 1609 bytes, both hashing to `f5412de8…`. There is no Docker
  daemon on the cutting box, so this stands in for the two pulls.

## Changes since 0.4.5

The range is `1566669..f506977`.

### Finance
- **The rows behind an amount open.** Under an answer whose amounts carry both `drill` and `row_count`, a panel lists
  them. Picking one asks the server for its rows, a page at a time, and offers the file. It asks nothing until picked.
  It states the server's download limit, and the server's reason where rows can't be opened.
- **The WATERFALL card is on the menu** when the server lists a menu block for `mesh:Waterfall`. There is no row for it
  in cortex.
- **The ranking draws the suggested sentences the engine filled**, as served, and the served reason for one it withheld.
- **A ranking's "other" row** (`node_kind: "other"`) is drawn last, unranked, and opens to its members. One whose
  members do not sum to it is refused by itself, with the reason.

### "What can I ask?"
- **A list that could not be read says so**, with Retry. It read "No list is configured on this deployment." The
  server's `composed: false` never means that.
- **The error's internal name is no longer shown.** A failed source reads "measure_verbs: could not be read".
- **One failed source and nothing else for the reader** now says part of the list could not be read. It read "Nothing
  is declared for your access."

### Decisions
- **A decided task offers no options**, wherever it is opened from, and names the decision made.

### Failed and slow answers
- **The failure card shows the cause the server sent**, with the failed step and the trace id. "NoCauseRecorded" is
  never shown: the card reads "The server recorded no cause for this failure."
- **The waiting warning says "at the latest"**, and that the server may stop sooner if nothing moves.
- **"Chain total" is now "total of this and N earlier cards".**

## Known
- **On invincible-agent 0.4.92 to 0.4.94 the list, and every served menu placement, cannot be read.** The BFF image lacks
  two libraries its finance import needs (seen on 0.4.94; read from the code for the other two). The fix is the server's,
  aimed at 0.4.95. Until it is deployed the list says it
  could not be read, and the WATERFALL card is not on the menu.
- **The server's stall limit is not in `answer_timing`**, so the warning cannot state it.
- **No drill opens on a deployment whose as-of reader is unset.** The panel then shows the server's reason.
- **No released server sends the "other" row yet** (invincible-agent #634). It was checked against that change by
  reading, not by a capture.
- **The waterfall, drill, sentence and timing fixtures are composed or contract fixtures, not captures.**
- **A cause sent only on the stream is kept for the life of the page.** After a reload the card shows what the answer
  itself recorded.
- **A decided task still leaves the list on refresh.** The server's queue route returns open tasks only.
