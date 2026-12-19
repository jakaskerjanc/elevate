# PZS-style map rubric

Narrow yes/no items for judging our PZS-style render against the reference sheet
(`data/ref/<id>-z<zoom>.png`, from `make ref-pzs`) with `data/compare/ours/<id>-z<zoom>.png`.
Colour accuracy is measured by `make compare` (block ΔE), never by the judge.

## Judge prompt

> You compare two map images. For each numbered item answer PASS or FAIL and one short reason. Judge only what the item asks. Do not judge colour accuracy beyond the item's wording. Images: ours `<path>`, reference `<path>`.

Run one judge per PZS view (`pzs-triglav`, `pzs-stol`, `pzs-storzic`, `pzs-ksa`, `pzs-notranjska`) with a cheaper model (`haiku`, or `sonnet` when haiku's answers contradict the images).

## Terrain

1. Forest and open ground are distinguishable as in the reference?
2. Above the treeline, rock reads as blue-grey/grey as in the reference?
3. Scree shows a dot texture?
4. Shading is lit from the upper left, shadows bluish?
5. Contours have similar density and weight?
6. Water lines and areas are blue as in the reference?
7. Any blank, black or garish area? (all views, including `pzs-pohorje` and `pzs-kras`, which have no reference)

## Trails and roads

(added in Task 9)

## Labels and names

(added in Task 10)

## Judge log

- Terrain, 2026-12-19, haiku on z13 of the five sheets. Its answers were noisy (the 1200 px images are shrunk, so it misjudged light direction and texture) but pointed at real gaps, fixed before the user's verdict: contours too pale and thin, scree dots too faint, ground in unmapped lowland too white. Block ΔE after the fixes: Stol E 12.7, Storžič 11.0, Triglav E 12.7, KSA W 19.3 (older edition, different colours), Notranjska 11.4.
