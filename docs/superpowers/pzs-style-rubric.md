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

8. Marked trails red?
9. Difficult trails dashed and very difficult dotted, like the reference?
10. Unmarked paths black dashed?
11. Road hierarchy readable (main roads stand out)?
12. Trails stay readable over rock and forest?

## Labels and names

13. Peak names serif with italic elevation?
14. Hut names red with elevation?
15. Field and ridge names letter-spaced?
16. Water names blue italic?
17. Label density similar to the reference?
18. Labels overlapping each other or trails badly?

## Judge log

- Terrain, 2026-12-19, haiku on z13 of the five sheets. Its answers were noisy (the 1200 px images are shrunk, so it misjudged light direction and texture) but pointed at real gaps, fixed before the user's verdict: contours too pale and thin, scree dots too faint, ground in unmapped lowland too white. Block ΔE after the fixes: Stol E 12.7, Storžič 11.0, Triglav E 12.7, KSA W 19.3 (older edition, different colours), Notranjska 11.4.
- Trails and roads, 2026-12-19, haiku on 700×450 z14 crops (full resolution, unlike the terrain round). Mostly PASS: marked trails red and readable over rock and forest, unmarked paths black dashed. FAILs: no dotted (T5/T6) trail in the crops (OSM has very few; the dashed grade 3–4 style is there), roads not visible in some crops, Notranjska's trails thin. Fixed after the round: tracks were pale dashes and invisible, now thin white lines with a grey casing like the sheets' forest roads; marked trails widened. Block ΔE after: Stol E 13.1, Storžič 11.4, Triglav E 13.0, KSA W 18.7, Notranjska 11.2 (terrain stage: 12.7, 11.0, 12.7, 19.3, 11.4).
- Labels, 2026-12-19, haiku on 700×450 z14 crops. Peak-name font: haiku said "sans" on three views but the renders plainly show serif bold names (checked by eye), so that FAIL is the judge's. Real gaps it found: our maps carry fewer labels than the sheets (PZS also prints unnamed spot heights and many more minor names; ours is limited to named OSM peaks/huts plus the REZI names left after the 1 km OSM dedupe), and a few REZI kinds (e.g. "plaz") may sit in the wrong kind bucket. Not fixed in this round. Block ΔE with labels: Stol E 13.3, Storžič 11.6, Triglav E 13.1, KSA W 19.1, Notranjska 11.1 (trails stage: 13.1, 11.4, 13.0, 18.7, 11.2).
- Fonts, 2026-12-19: the user judged Liberation Serif/Sans a poor match; haiku had also misread the peak font. An opus judge on 2× crops identified the sheets' lettering as a Minion + Myriad pairing (about 75 % / 70 % sure, from letterforms only): peak names and elevations both bold italic serif, huts bold condensed sans, field/area names tracked upright sans, water names sans italic. Switched to Crimson Text (serif) and PT Sans / PT Sans Narrow (sans), all SIL OFL, with label sizes raised about 1.4× to the sheets'. Block ΔE unchanged within 0.1.
