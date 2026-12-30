# Same-page families and layout inference

Use this workflow when more than one source Frame is supplied for joint analysis. A batch is a set of observations, not a declaration that all roots are one page. Single-frame requests keep Stages 1–5 unchanged.

## Local input and preparation

Chrome users may multi-select complete Frames, copy once, then Send once. The viewer transfers the full multi-root raw JSON and the native host writes `design-batch.json`. It does not merge child trees or infer page relationships. One optional PNG in the viewer is only for a single root; never apply it to every root.

```bash
node "$SKILL_DIR/scripts/pipeline.mjs" batch-prepare \
  --raw "<multi-root.json>" --project-root "<project>"
# Or mix saved Chrome/REST JSON and plugin snapshots without fetching:
node "$SKILL_DIR/scripts/pipeline.mjs" batch-prepare \
  --batch "<design-batch.json>" --project-root "<project>"
```

`references/design-batch.schema.json` defines the manifest. Paths resolve relative to that manifest. Each entry has a unique `id` and either `raw` with an explicit `nodeId` when needed, or `snapshot`. Raw entries may provide `fileKey` and a root-specific `golden`; snapshots own their source and bundled golden. Example:

```json
{"schemaVersion":"figma-design-batch/v1","frames":[
  {"id":"compact","raw":"source.json","nodeId":"1:2"},
  {"id":"expanded","raw":"source.json","nodeId":"1:3"},
  {"id":"error","snapshot":"error.figma-ui.json"}
]}
```

Capture the returned `batchDir` and per-frame `runDir` values. Run Stages 2–5 for **each** frame in order. Existing semantic coverage, geometry checks, missing-golden handling, project mapping and confirmation rules still apply independently. Never combine roots inside a single Canonical IR or copy one frame's semantic tree without validating its source references. Read each `canonical.ai.json`, never raw JSON during AI stages.

All child runs live beneath the batch directory. Keep them until cross-frame validation and requested implementation finish, then delete the exact batch directory under the existing cleanup rule. Preserve user input and persistent resource bindings. Resume is source-hash checked; changed inputs require a new batch. Reusing stored semantic/visual results still requires the existing source/version rules.

## Build compact cross-frame evidence

After every frame finishes Stages 1–5:

```bash
node "$SKILL_DIR/scripts/pipeline.mjs" batch-context --batch-dir "<batchDir>"
```

Read only `page-context.ai.json` initially. It contains scoped frame identities, viewport sizes, semantic component facts, root-relative bounds, explicit layout/constraints/component/interaction evidence when available, source review counts and per-frame golden status. Matching semantic IDs across separate runs do not establish identity. Component structure hashes are candidate evidence, never an automatic page grouping. If the compact context is insufficient, inspect targeted portions of that frame's `canonical.ai.json`; do not infer absence of source variants/interactions merely because a clipboard capture omitted them.

For large batches, compare component boundaries first, then inspect relevant subtrees. Do not load all source files together or produce every pairwise node comparison. Keep evidence concise and reference frame IDs plus semantic IDs. A reference is scoped through the batch manifest to file, root, version and input hash.

## Write one architecture document

Create `page-architecture.json` using `references/page-architecture.schema.json` and the generated template. Preserve `batchHash` and `contextHash` exactly.

1. Group observations by business purpose and primary actions. Separate viewport/orientation changes from business state, theme, locale and content/data changes. Use source instance/master relationships and component properties when present, then semantic structure and stable content roles. Names and visual resemblance alone do not establish a family. Different pages sharing controls remain separate families with an optional relationship. Naming conflicts are evidence to assess, not a reason to blindly split or merge.
2. Assign each frame to exactly one family. A family frame carries a `state` label with evidence and confidence; dimensions come from deterministic context. Optional `variants.theme`, `variants.locale` and `variants.content` keep presentation/data axes separate from business `state`. Do not invent transitions or backend behavior from static screens. Use `relation: uncertain` and `unknowns` when grouping remains unstable. Ask only if the ambiguity materially changes architecture/interaction; preserve independent progress otherwise.
3. Define a shared component tree. Each logical component has `members` pointing to at most one semantic node per frame. Map repeated rows at the list/container boundary, or give distinct roles separate IDs. Account for every source component boundary and root through a correspondence or a reasoned `exceptions` entry. The one logical root maps every member frame root. Exceptions disclose omitted/state-only components; they are not permission to discard functionality during implementation.
4. Explain invariant and variable responsibilities in `decisions`: fixed controls/artwork, intrinsic text/content, bounded fill, anchors, elastic gaps, conditional reflow, state visibility, scrolling under insufficient space. Preserve source Auto Layout/Hug/Fill/min/max/constraints before inference. Do not introduce device-name branches or interpolate arbitrary coordinates merely to fit samples. Keep state and environment conditions separate.
5. Express material geometric hypotheses as the rules below. Prefer the simplest source-supported policy explaining all observations. If several rules fit, record the ambiguity and selected conservative assumption in `unknowns`/`decisions`; a numeric fit does not prove unique intent. Safe-area bounds are not established by the root canvas size alone. Without explicit safe-area evidence, describe those runtime anchors as inferred and validate them in the implementation.

## Numeric rules and their limits

Each rule targets a logical component's `x`, `y`, `width`, `height` or `visible` (1/0). `mode` describes responsibility: `fixed`, `fill`, `capped-fill`, `anchor`, `flexible`, `intrinsic`, `state`, or `reflow`. Values are layout policy parameters in this separate architecture overlay; do not copy coordinates back into the single-frame Semantic AST.

Expressions accept finite constants, `{ "metric": "viewport.width" }` or `{ "metric": "brand.bottom" }`, and arithmetic `{ "op": "min", "args": [...] }`. Supported operations are `add`, `sub`, `mul`, `div`, `min`, `max`; sub/mul/div take two arguments. Metrics use a logical component ID or `viewport`, followed by `x`, `y`, `width`, `height`, `right`, `bottom`, `centerX`, `centerY`, `visible`. Coordinates are root-relative, not Figma canvas positions. There is no JavaScript evaluation.

For example, a centered capped content column may use:

```json
{"id":"contentWidth","target":"content","property":"width","mode":"capped-fill","expression":{"op":"min","args":[{"op":"sub","args":[{"metric":"viewport.width"},40]},360]},"evidence":["Example only: replace parameters with source-supported measurements."],"confidence":0.8}
```

Those example numbers are not defaults. Centering can use `(viewport.width - content.width) / 2`; anchoring a following group can use `brand.bottom + gap`. Flexible whitespace should derive from available space and stable group sizes, with documented minimum gaps and small-height overflow behavior. `intrinsic` carries no numeric expression: it explicitly requires runtime content validation and remains a review item. Rules may have `when.state`, `when.orientation`, `when.theme`/`when.locale`/`when.content`, and min/max viewport width/height. Bounds are inclusive at min and exclusive at max. Do not condition a rule on frame IDs or give every observed size its own branch.

```bash
node "$SKILL_DIR/scripts/pipeline.mjs" batch-validate --batch-dir "<batchDir>"
```

The validator checks schema, current source/context hashes, grouping/correspondence coverage, parent cycles, references, overlapping and unexercised branches, arithmetic consistency per sample and direct/indirect self-fulfilling rules. Default tolerance is 1 design unit, at most 2; never inflate it to hide a bad model. Missing properties and intrinsic sizes remain review disclosures. A result of `validated` means supplied numeric constraints fit observed geometry; it is **not** a full layout solver, proof of semantic correctness or visual approval. No missing golden is promoted to a visual pass. Repair the architecture at most twice; leave unresolved rules explicit if evidence cannot support a fit.

## Assets and implementation

For implementation, use `batch-assets --batch-dir "<batchDir>"` after per-frame enrichment instead of dispatching every frame in parallel. It plans a frame, dispatches unmatched assets, and returns `pending`. Keep the Chrome viewer open; call it again after automatic return. It imports the result before planning the next frame, so verified project bindings and the durable content cache eliminate repeated exports across frames. Source review/failure stays explicit. Existing resource keys ignore node names/positions but preserve rendering content/settings. Do not replace native assets with preview images.

Every request records its owning `sourceRootId`. The automatic exporter locates all requested nodes in the batch, copies each relevant full Frame before/after, and verifies only the assets belonging to that root. It watches the submitted source version for subsequent requests; it does not stop after the first frame. Changing live source is a mismatch, never permission to silently refresh Canonical IR. Manual diagnostics must use the same explicit root association.

When automatic export cannot provide an asset, use the default image placeholder and continue the remaining family implementation under `native-assets.md`. Do not redraw that asset from any frame's vectors. Retain one pending-export entry per verified unique descriptor with all consumer Frame/node IDs; incomplete descriptors remain separate review entries. Include this list in the final response and retained implementation notes before batch cleanup. Reused resources stay reused; placeholders never become confirmed resource bindings.

After asset collection rerun finalization for affected frames, rebuild `batch-context` and reconcile the architecture's context hash before final validation. Project enrichment and source checks remain prerequisites for implementation; a source `needs_review` is carried into the architecture report rather than cleared by a good fit.

Implement the shared architecture using project conventions. Family grouping does not force a controller count: same-page states usually share a view/state model, genuinely different pages remain separate, and reflow branches follow supported conditions. Preserve native Liquid Glass interaction and the existing vector-corner review rules. Validate all supplied viewport/state combinations and suitable intermediate sizes, localized/long text, safe areas, keyboard and content overflow. Numeric sample checks do not replace building and inspecting the real UI. Summarize families, layout choices, material inferred rules, residual ambiguity and per-frame validation limits.

## Collected nodes and separate source captures

Chrome 0.11.0 collects actual selected nodes through its native context menu and received Copy output. No Figma plugin is allowed. The host verifies each capture digest and writes independent raw files plus a manifest. Never merge their raw bodies or substitute one capture version for another. User-controlled `purpose` marks page observations (`design`) or local component/reference inputs (`reference`). All entries still run Stages 1–5.

`page-context.ai.json.frames` contains only page observations; `references` contains scoped local nodes. In `page-architecture.json.referenceUsage`, account for every reference once with its frameId, related family IDs (possibly empty for node-only input), purpose, evidence and confidence. Do not invent a page family for a logo or assume that a clipboard parent is the live owning Frame. Missing ancestry remains unknown. Node-only batches may have no families; provide component analysis and disclose missing page context. Resource planning still covers all entries and keeps each request tied to its own capture/root/version.
