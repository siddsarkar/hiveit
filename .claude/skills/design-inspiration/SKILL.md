---
name: design-inspiration
description: Look at the user's own saved visual references before creating or changing any design, and match their look and feel instead of defaulting to generic styling. Use this whenever visual output is involved - building or restyling a web page, component, dashboard, landing page, slide deck, chart, diagram, poster, or app screen; choosing colors, typefaces, spacing, or layout; or when the user says something looks generic, off, or asks to make it look better. Trigger it even when the user never says the words "inspiration", "reference", or "design system", and even for small changes like restyling one button or one heading.
---

# Design Inspiration

The `inspiration/` folder in this skill holds screenshots and images of designs the user
wants their own work to resemble. The point of the skill is simple: look at those images
before you design anything, pull the actual visual decisions out of them, and build to
those decisions. Skipping the looking step and guessing from filenames defeats the whole
thing, because the taste lives in the pixels.

## Workflow

### 1. Take inventory

Run the helper script. It finds its own directory, so it works wherever the skill is
installed:

```bash
python3 /path/to/design-inspiration/scripts/inspo.py
```

If you do not know the install path, find it first:

```bash
find /mnt/skills /home /root -name "inspo.py" -path "*design-inspiration*" 2>/dev/null | head -1
```

The script prints every reference image with its size and dimensions, lists any
subfolders, and dumps the contents of `inspiration/NOTES.md`.

### 2. Actually look at the images

Open each relevant image with the `view` tool. This is the step that matters and it is the
step that is easiest to skip. A filename like `dark-saas-dashboard.png` tells you almost
nothing about the letterspacing, the border weight, or how much air sits around a card.

Budget sensibly. If there are more than about eight images, view the five to eight that
match what you are building - `inspiration/dashboards/` for a dashboard, the landing pages
for a landing page. If the folder has no subfolders and the images are mixed, view them all
when there are few, or view the ones whose thumbnails match the artifact type when there
are many.

### 3. Read the user's notes

`inspiration/NOTES.md` is where the user records what they like about a given reference and
what they do not. Their notes beat your own reading of the image every time. If a note says
"love the type, hate the gradients", the gradients are out even if they dominate the
screenshot.

### 4. Write a short design brief

Before writing any code, extract the references into a brief. Keep it to roughly ten lines -
it is a working note, not a deliverable. Use these axes:

```
Palette:     backgrounds, surfaces, text, muted text, borders, accent(s) - with hex values
Type:        families or family character, weights, size jump from heading to body, tracking, case
Density:     generous or tight; padding relative to text size; how much empty space
Shape:       corner radius, border weights, whether borders exist at all
Depth:       flat, hairline rules, soft shadows, hard shadows, layered surfaces
Composition: grid, alignment, symmetry, where the eye lands first
Ornament:    dividers, icons, illustration, texture, numbering, small labels
Mood:        one sentence
Do not copy: content, logos, and photography that belong to the reference's own subject
```

`references/extraction.md` explains how to read each axis off a screenshot and what to look
for. Read it when a reference is hard to pin down or when the brief comes out vague.

### 5. Build against the brief

Set the palette and typography first, then the spacing scale, then everything else. Getting
those three right carries most of the resemblance. `references/applying.md` covers how to
translate a brief into CSS, Tailwind, React, or slides, plus the failure modes that make
output drift back toward generic.

### 6. Check your work before presenting

Look at what you built next to the references and ask whether the two would plausibly come
from the same studio. Then check the three loudest signals specifically:

- Background color. A near-white cream against a pure white build is an instant mismatch.
- Typeface pairing and weight contrast.
- Spacing rhythm. Density is the tell people notice without being able to name it.

If the answer is no, fix it before showing the user. A build that ignores the references is
worse than useless here, because the user set up the folder precisely so they would not have
to keep correcting the same drift.

## Precedence when sources conflict

1. Instructions the user gives in the current conversation
2. An existing design system in the project being edited - do not restyle a codebase that
   already has committed tokens just because a reference looks different
3. `inspiration/NOTES.md`
4. The images themselves
5. Your own defaults, last

## Modifying an existing design

When the task is a change rather than a fresh build, pull only the axes the change touches.
Adding a card to a page that already has a look means matching that page. Consult the
references for the parts the page does not answer - a component type it has never had, or a
state it never defines - and leave everything else alone.

## When the folder is empty

Say so once, in a sentence, then design with your best judgment and tell the user where to
drop images:

> The inspiration folder is empty, so I went with my own read. Drop screenshots into the
> skill's `inspiration/` folder and I will match them next time.

Do not stall, do not ask permission to proceed, and do not repeat the notice on every
subsequent message in the same conversation.

## Adding new references

When the user shares an image and says they want that look, offer to save it into
`inspiration/` with a descriptive filename and a NOTES.md entry. Name files by what they
show, not by source: `editorial-serif-longform.png` beats `Screenshot 2026-03-04.png`.
Use subfolders once the collection passes roughly a dozen images.

## Files in this skill

- `inspiration/` - the user's reference images, plus `NOTES.md` and a README
- `references/extraction.md` - reading a screenshot into concrete design decisions
- `references/applying.md` - turning a brief into code, and the usual failure modes
- `scripts/inspo.py` - inventory of the reference collection
