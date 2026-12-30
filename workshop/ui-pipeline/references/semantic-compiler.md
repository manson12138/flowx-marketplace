# Semantic compiler contract

Read only `canonical.ai.json` for this stage. Treat every supplied fact as immutable.

## Output goal

Write a small semantic overlay, not another layout dump. Use `semantic-ui.schema.json` exactly.

## Required procedure

1. Identify the root business component.
2. Use existing source containers as component boundaries when they correspond to a coherent visual or interaction unit.
3. Collapse generic Figma wrapper Frames only when their layout facts remain available through a referenced primary source node.
4. Assign one concise, stable `semanticId` in lower camel case.
5. Assign a role describing business or UI intent, such as `link-message`, `preview-card`, `avatar`, `action-label`, or `timestamp`.
6. Reference every semantic node through `sourceNodeIds`; choose `primarySourceId` as the source whose layout and appearance should materialize the semantic node.
7. Classify every semantic text node:
   - `localized`: static interface copy that should use a translation key.
   - `runtime`: user, server, date, URL, count, or model data.
   - `literal`: intentional nonlocalized symbol or fixed technical string.
   - `none`: non-text semantic node.
8. Cover every `coverageRequiredId`. If it should not become a semantic node, add it to `suppressed` or `unknowns`. Use `unknowns` only when the semantic role itself is unstable; incomplete visual implementation data does not make a known role semantically unknown.
9. Keep evidence to one or two short factual statements. Set confidence from 0 to 1.

## Boundary rules

- Create a component boundary for a reusable visual unit, interaction target, or independently configurable instance.
- Keep a container when its padding, gap, clipping, fill, border, or alignment is implementation-relevant.
- Do not create business components for slices, empty switch spacers, pure mask helpers, or individual vector paths inside one icon.
- Merge decoration into its owning semantic component, but preserve the decoration source ID in that component or in `suppressed` with `mergedInto`.
- Use `unknowns` when the available node evidence does not establish a stable role. Missing vector paths, unsupported effects, absent goldens, and platform rendering gaps belong to the adaptive implementation policy in `SKILL.md`; they must not erase an otherwise clear semantic role or terminate implementation by themselves.

## Prohibitions

- Do not read raw Figma JSON.
- Do not search the project in this stage.
- Do not select theme, font, localization, Swift, or AppKit/UIKit class names.
- Do not copy coordinates, colors, typography, component properties, or paths into the semantic overlay.
- Do not invent nodes with no source IDs.
- Do not use the same source ID in multiple semantic nodes.

## Minimal example

```json
{
  "schemaVersion": "semantic-ui-ast/v1",
  "source": {
    "fileKey": "file-key",
    "nodeId": "1:2",
    "figmaVersion": "version"
  },
  "root": {
    "semanticId": "receivedMessage",
    "role": "chat-message",
    "kind": "component",
    "componentBoundary": true,
    "primarySourceId": "1:2",
    "sourceNodeIds": ["1:2"],
    "contentKind": "none",
    "confidence": 1,
    "evidence": ["The source is a message component instance."],
    "children": []
  },
  "suppressed": [],
  "unknowns": []
}
```
