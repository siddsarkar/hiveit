# Reading a screenshot into design decisions

A reference image is useful only once it has been turned into things you can type. This file
walks each axis of the brief and says what to look for.

## Contents

- [Palette](#palette)
- [Type](#type)
- [Density and spacing](#density-and-spacing)
- [Shape](#shape)
- [Depth](#depth)
- [Composition](#composition)
- [Ornament](#ornament)
- [Mood](#mood)
- [What not to copy](#what-not-to-copy)
- [Working with several references at once](#working-with-several-references-at-once)

## Palette

Name six roles rather than listing every color you can see:

| Role | What to look for |
|---|---|
| Page background | Pure white, off-white, tinted (cream, cool gray), or dark |
| Surface | Do cards sit lighter, darker, or level with the page |
| Ink | The darkest body text, rarely pure black in good design |
| Muted ink | Captions and labels, usually 40 to 60 percent of the ink's contrast |
| Border | Often a very low contrast gray, sometimes absent entirely |
| Accent | Usually one, sometimes two, applied sparingly |

Estimate hex values directly from the image and write them down. Approximate is fine;
committing to a number is what matters, because "warm off-white" turns into `#ffffff` the
moment you start writing CSS.

Note the temperature. Grays lean warm or cool and mixing the two reads as sloppy. Note also
how much of the page the accent covers - a strong accent used on two percent of the surface
is a completely different design from the same accent used on twenty percent.

## Type

You will rarely identify the exact family, and you do not need to. Capture character
instead:

- Serif, sans, mono, or a mix, and which role each plays
- Whether headings are high contrast display faces or the same family as body text
- Weight spread: does the design jump from 400 straight to 700, or work in 500 and 600
- Size jump from h1 to body. A 4x jump is editorial, 1.6x is utilitarian
- Tracking: display type is often set tight and negative, small caps and labels wide
- Case: any all caps, any small caps
- Line length and line height in body copy. Long measure with open leading reads editorial

If the reference clearly uses a well known face, name a close free alternative rather than
guessing at the paid original.

## Density and spacing

The single most common way a build misses its reference. Measure relatively, since the
screenshot's pixel dimensions are meaningless on their own:

- Padding inside a card, expressed in multiples of the body text size
- Gap between sibling cards versus padding inside them
- Space above a heading versus below it. Good design binds a heading to what follows
- Margin around the whole content column, and the column's maximum width

Then say whether the spacing scale is tight, normal, or generous, and keep that judgment in
front of you while you build.

## Shape

Corner radius has a huge effect and is cheap to get right: sharp corners, 2 to 4px, 8 to
12px, or fully rounded. Check whether the radius stays consistent across buttons, cards, and
inputs, or whether one element breaks the pattern deliberately.

Borders: present or absent, hairline or heavy, full outlines or single rules on one side.
Many refined designs use one hairline and no shadow at all.

## Depth

Rank the design on a flat to layered scale:

1. Fully flat, separation by whitespace alone
2. Hairline rules and borders
3. Soft diffuse shadows, low opacity, large blur
4. Hard offset shadows, often with a matching border
5. Heavy layering, overlapping panels, blur and translucency

Pick one and stay there. Mixing soft ambient shadows with hard offset ones is a tell.

## Composition

- Grid: how many columns, and does content align to it strictly
- Symmetry: centered, left aligned, deliberately asymmetric
- Focal point: what the eye hits first, and what makes it do that - size, color, isolation
- Whitespace distribution: even, or pooled in a few large gaps
- Rhythm: repeating module sizes, or varied block heights

## Ornament

The small stuff that gives a design its signature: dividers and rules, numbered sections,
tiny uppercase labels, icon style (line weight, filled versus outline, corner treatment),
illustration or photography treatment, texture and grain, background patterns, badges and
pills.

Ornament is usually where a design stops being generic, so record it even when it seems
incidental.

## Mood

Write one plain sentence. "Quiet editorial, print inspired, no chrome." "Loud, dense,
terminal adjacent." "Soft consumer app, friendly, lots of round." This sentence is the thing
you re-read when you are three hundred lines into the CSS and starting to drift.

## What not to copy

Separate the visual language from the reference's own content. The logo, the product name,
the photographs, the copywriting, the specific illustrations, and any recognizable brand
mark all stay behind. What travels is the palette, the type treatment, the spacing, the
shapes, and the structure.

## Working with several references at once

Do not average them. Averaging produces exactly the generic result the folder exists to
prevent.

Pick one reference as primary based on how close it sits to the artifact being built, and
take its palette, type, and density wholesale. Then borrow specific, nameable elements from
the others: a navigation pattern from one, a card treatment from another. Say in your brief
which reference is primary and what each secondary contributes.

When two references genuinely conflict on the same axis, check NOTES.md, and if it is silent
go with the one whose artifact type matches the task.
