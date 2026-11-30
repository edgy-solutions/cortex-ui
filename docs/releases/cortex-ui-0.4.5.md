# cortex-ui 0.4.5

The Cortex frontend for **invincible-agent 0.4.94**. It replaces cortex-ui 0.4.4 as that release's pin, and carries
everything in it. invincible-agent #601 and #610 must not deploy with an older cortex: on 0.4.4 their `drill` token
prints on screen.

**Nothing was rebuilt for this release.** The tag names commit `1566669`, which was built and pushed by its own master
build.

## Image

| | |
|---|---|
| Image | `ghcr.io/edgy-solutions/cortex-ui/frontend` |
| Index digest | `sha256:fb41d2c282155e4f05dd8d293e61abbcccc7041cce372f337cfc6d0f50246aa9` |
| Version tag | `ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.5` (same digest; added to the existing index, not rebuilt) |
| linux/amd64 | `sha256:a8a42c21f38cc8c4c0b93899498cd22d230ebca61304ed03947a40779d8d82de` |
| linux/arm64 | `sha256:9383e2bc8e28a4fb1c46b50d7086c11c4b7e7021fc89239cb5bb577711cdf7fe` |
| Source commit | [`15666695c2ed…`](https://github.com/edgy-solutions/cortex-ui/commit/15666695c2ed3fd459b71e7bb58f72fe615fb0e4) |
| Build run | https://github.com/edgy-solutions/cortex-ui/actions/runs/46457645503 |
| Retag run | https://github.com/edgy-solutions/cortex-ui/actions/runs/46458973741 |
| Carried by | invincible-agent 0.4.94, once cut (`global.imageDigests`) |

```
docker pull ghcr.io/edgy-solutions/cortex-ui/frontend:0.4.5
# Digest: sha256:fb41d2c282155e4f05dd8d293e61abbcccc7041cce372f337cfc6d0f50246aa9
```

The version tag points at the multi-arch index, so the same pull works on amd64 and arm64.

**Checked from the registry, anonymously:**
- `0.4.5` and the full-sha tag both resolve to `fb41d2c2…`.
- These all return 404: the short sha `1566669`, a zero sha, the truncated digest `sha256:fb41d2c2`, a zero digest
  and the unused version `0.4.9`.
- The control `0.4.4` still resolves to `cb3d8509…`.
- The index fetched by version and by digest is the same 1609 bytes, both hashing to `fb41d2c2…`. There is no Docker
  daemon on the cutting box, so this stands in for the two pulls.

## Changes since 0.4.4

The range is `08ac484..1566669`.

### Warnings
- **An option that carries `warnings` draws them above every option and every button**, on the case card and on the
  approval card: a red alert block with its own heading, every text whole, and the data module each came from. It is
  never collapsed and never cut short.
- **Two modules with the same words are two warnings.** The same one on every option is drawn once. One on only some
  options names them.
- **Three answers are kept apart.** `null` reads "Warnings were not asked for." An empty list reads "Warnings: the
  source that was read lists none. That does not say none apply." No key draws nothing.
- **An entry that cannot be read is said**, and its raw value stays in the option's fields.
- Any workflow's options can carry the key. The fault walk (invincible-agent #605) is the first source.

### Figures
- **The `drill` token is drawn nowhere, at any depth**, and is left out of the saved payload and out of charts. The
  rule is the key's name, so any other field named exactly `drill` is hidden too.
- **`row_count` is drawn as "Row count: n"**, 0 included: a flow edge's hover, a ranked row, a walk's two totals and
  its steps, and a series point's tooltip. Elsewhere the key carries the same label.

### Not on the menu
- **The drill view** (the rows under an amount, paged and downloadable) is in the bundle and mounted nowhere. It waits
  for its routes to be in a pinned release.

## Known
- **No server sends warnings to the screen yet.** The walk returns them, but the propose workflow's options do not cite
  `walk.warnings`. Until they do, the card has nothing to draw.
- **The warning, drill and row-count fixtures are contract fixtures or cortex's own, not captures.**
- **The WATERFALL card is still not advertised.** It goes on the menu once invincible-agent #589 is in a deployed
  release.
- **The variance selection answer draws as the generic table.** Its `selection` key is in the card's raw section.
- **The timing fixture is still composed, not captured.**
