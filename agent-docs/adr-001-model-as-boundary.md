# ADR 001 — The JSON model is the boundary between the plan set and the renderer

**Date:** 2026-09-05
**Status:** Accepted

## Problem

The only source for this house is a 37-page approved permit PDF. There is no Revit file, no IFC, no
DWG — the architect has a Revit model (the A902 renderings came out of it) but we don't have it and
may never.

So geometry has to be reconstructed from drawings. The naive shape is to parse the PDF and render
what comes out. That fails for three reasons:

1. **Extraction is lossy and needs human judgment.** Wall linework has to be separated from
   dimension strings, hatch fill, grid bubbles, and the title block. No filter gets this perfect.
   Somebody has to look at the result and correct it.
2. **Nothing would be auditable.** If a wall renders in the wrong place, is the bug in the PDF
   parser, the scale calibration, the wall-pairing heuristic, or the mesh builder? With extraction
   wired to rendering there's no place to stand and check.
3. **It welds us to the PDF forever.** If an IFC ever arrives, everything downstream is rewritten.

## Decision

**Extraction produces a file. The app renders that file. They never talk directly.**

```
PDF ──(tools/, offline, by hand)──► draft ──(hand-correct)──► src/model/house.model.json ──► src/geometry/
```

`house.model.json` is the contract:

- **Units are feet**, matching the drawings, so a number in the file can be compared to a number on
  a sheet without arithmetic.
- **Openings are keyed by the architect's own A501 schedule marks** (`D110`, `D217A`, window `B`),
  referenced from walls as `{ref, offset}`. Sizes exist in exactly one place and map one-to-one to a
  row on sheet A501. A typo is visible rather than buried in a wall definition.
- **Walls carry a `frame`.** The building is two rectilinear blocks rotated ~14° from each other, so
  each is authored in its own axis-aligned coordinates. Hand-correcting axis-aligned numbers is
  tractable; hand-correcting rotated ones is not.
- **Unknown values are `null`, never a guess.** The schema rejects a model that still has them where
  geometry needs them.

## Consequences

**Positive**

- Accuracy is checkable by a person against A501 with no tooling.
- A test can assert the extracted areas against the sheets' stated 1,755 / 1,245 SF. A
  mis-calibrated scale physically cannot pass. That's a real correctness gate, not a smoke test.
  (This ADR originally named a dedicated `areas.test.ts`. It was never created — the assertions
  live in `src/model/schema.test.ts`.)
- The extraction heuristics can be as ugly as they need to be — their output is reviewed, not shipped.
- **The IFC escape hatch is free.** A new tool writing the same JSON replaces the PDF route entirely
  and `src/` doesn't change.
- If automated extraction fails outright, manual tracing produces the identical artifact. The
  fallback costs time, not architecture.

**Negative**

- The hand-correction pass is real work and can't be skipped.
- The model can drift from the PDF if a sheet is revised (there's already an Addendum #1). Mitigated
  by recording the source sheet + revision in the README sheet index.
- Two representations of the same building exist. Accepted: the JSON is the one the app trusts, the
  PDF is the one reality trusts, and the area test is what keeps them honest.

## Alternatives considered

1. **Parse the PDF at runtime.** Rejected — 83 MB of input for a viewer, no human checkpoint, and
   every render depends on heuristics landing perfectly.
2. **Model it in Blender/SketchUp, export glTF.** Would look better and is a legitimate option. But
   it turns a coding project into a modeling project, edits require the modeling tool, and the
   result isn't diffable or testable. The area test wouldn't exist.
3. **Wait for an IFC from the architect.** Rejected as a *dependency* — it may never come. Kept as an
   *upgrade*, which is exactly what this boundary buys.
4. **Store the model as TypeScript instead of JSON.** Tempting for type safety, but it invites
   computed values and helper functions to creep into what should be inert data. JSON + zod keeps
   the data dumb and the validation explicit.

## Related

- `agent-docs/extraction.md` — what the extraction actually found and how scale was calibrated
- `src/model/schema.ts` — the zod schema; the enforceable half of this decision
- `~/.claude/plans/i-want-to-create-calm-quasar.md` — the originating plan
