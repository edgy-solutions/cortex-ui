# cortex-ui 0.4.8

The Cortex frontend for the next invincible-agent release that moves the cortex pin (0.4.97 at the earliest). It carries
everything in cortex-ui 0.4.7. **invincible-agent 0.4.96 stays on cortex-ui 0.4.7; 0.4.95 stays on cortex-ui 0.4.6.**

> **Not checked against a real server, and not seen in a browser.** The one visible change here was tested on composed
> data only. It is to be looked at on sandbox after the roll that carries it, before it is called done.

**Nothing was rebuilt for this release.** The tag names commit `b67a513`, which was built and pushed by its own master
build.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:d2510f0089b1228ec24e98a74b1f676b672d32f1b44d1db2fc96e1bb1392c18f` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.8` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:54420e023d4373e26503ac6e4dff8aab7f210909d5489482155ff683bd4f5af1` |
| linux/arm64 | `sha256:a4ce1273b8b8f2b4fc3d302ab27d919ec24196157cd5b1373baf4521dfe7f4ed` |
| Source commit | [`b67a51302fe8…`](https://github.com/edgy-solutions/cortex-ui/commit/b67a51302fe83813c753d99fd4ef5bdd4be8b483) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/47259801996 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/47261852644 |
| Carried by | the invincible-agent release that pins it (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.8
# Digest: sha256:d2510f0089b1228ec24e98a74b1f676b672d32f1b44d1db2fc96e1bb1392c18f
```

The version tag points at the multi-arch index, so the same pull works on amd64 and arm64.

**Checked from the registry, anonymously:**
- `0.4.8` and the full-sha tag both resolve to `d2510f00…`.
- These all return 404: the short sha `b67a513`, the truncated digest `sha256:d2510f00` and the unused version
  `0.4.9`.
- The control `0.4.7` still resolves to `bd480331…`.
- The index fetched by version is 1609 bytes and hashes to `d2510f00…`. No image was pulled.

**Checks on this commit in CI:** 6071 tests passed, 1 skipped, 9 todo. All 522 cross-repo arms ran.

## Changes since 0.4.7

The range is `0ce6b50..b67a513`.

### The failure card says its step and trace id on every kind
- **0.4.7 drew the step and trace id only for a cause the server recorded about its own run.** A cause that named a
  call with no response, or an engine's status code, lost them. invincible-agent #659's "the question could not be read"
  card would have said "the engine did not answer" with no trace id to look up. Found by gov, by reading.
- They are now drawn on every kind of recorded cause, each only if recorded.

## Looking at it on sandbox
- **No action on screen makes this card appear.** It shows only when the server's question-reading step
  (`route_intent`) gets no response, an error, or a reply that is not JSON. Provoking that on sandbox would take a
  live change, which is Chris's decision and is not proposed for a display check. The check waits for the first
  stored failure: Lane 1 sends that record when one is captured, and the card is read from it.
- What to see: the red card says "the engine did not answer — route_intent_failed · /route_intent", then a line
  "step … · trace …", then the server's sentence.

## Known
- **The #659 cause was composed from Lane 1's packet of 2026-12-03, not captured.** If its fields change, this release
  has to be checked again.
- Everything under "Known" in 0.4.7 still holds.
