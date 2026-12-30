# Semantic visual Critic

Use the Figma official `figma.golden@2x.png` only as a semantic visibility reference. Use Canonical IR facts, not pixels, for exact geometry.

## Inspect

- Every visible content region in the golden has a semantic owner.
- No hidden, overridden, or nonrendering node appears as visible UI in the semantic tree.
- Component boundaries match coherent visual and interaction groups.
- Text, image, icon, avatar, control, metadata, decoration, and spacer roles are not confused.
- Collapsed wrappers do not erase meaningful padding, clipping, border, or alignment ownership.
- Semantic hierarchy explains the visual reading order.

## Do not inspect

- Exact pixel distance, font metrics, RGBA, or Auto Layout values; deterministic validators own them.
- Theme, font, localization, or implementation class mappings; project enrichment owns them.
- Visual similarity to an ImageGen result.

## Verdict

- `pass`: no semantic error remains.
- `revise`: one or more semantic nodes must change; list precise source IDs and actions.
- `skipped`: allowed only when the official golden is unavailable, with reason `golden-unavailable`.

Keep issues concise. Use `error` only when the Semantic AST would generate materially wrong UI; use `warning` for uncertain but nonblocking grouping.
