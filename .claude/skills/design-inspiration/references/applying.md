# Turning a brief into a build

## Contents

- [Order of operations](#order-of-operations)
- [Plain CSS and HTML](#plain-css-and-html)
- [Tailwind](#tailwind)
- [React components](#react-components)
- [Slides, documents, and diagrams](#slides-documents-and-diagrams)
- [Failure modes](#failure-modes)
- [The final check](#the-final-check)

## Order of operations

Palette, then type, then spacing scale, then components. Those first three carry most of the
resemblance, and fixing them after the components exist means touching every file.

Define tokens once at the top rather than sprinkling literal values through the markup.
Tokens make the reference match auditable: someone can read twelve lines and see whether the
design was followed.

## Plain CSS and HTML

```css
:root {
  --bg: #faf8f3;
  --surface: #ffffff;
  --ink: #1a1a1a;
  --ink-muted: #6b6b6b;
  --border: #e5e0d5;
  --accent: #7c2128;

  --font-display: "Fraunces", Georgia, serif;
  --font-body: "Spectral", Georgia, serif;
  --font-mono: "IBM Plex Mono", monospace;

  --space-1: 0.5rem;
  --space-2: 1rem;
  --space-3: 1.75rem;
  --space-4: 3rem;

  --radius: 4px;
  --border-width: 1px;
}
```

Those values are an example, not a default. Replace every one with numbers read off the
actual references.

Load webfonts from a CDN when the environment allows it, and always give a real fallback
stack. A serif reference rendered in the browser's default sans loses most of its character.

## Tailwind

Where a config file exists, extend the theme with the extracted tokens so class names stay
semantic:

```js
theme: {
  extend: {
    colors: { bg: "#faf8f3", ink: "#1a1a1a", accent: "#7c2128" },
    fontFamily: { display: ["Fraunces", "serif"] },
    borderRadius: { card: "4px" },
  },
}
```

In environments with no build step, where only core utilities work, pick the nearest core
class deliberately and use arbitrary values for the handful of things that carry the design:
the background, the accent, and the display font size. Getting `bg-[#faf8f3]` right matters
more than avoiding one arbitrary value.

Watch the default scale. Tailwind's defaults pull toward a specific look: `rounded-lg`,
`shadow-md`, `gray-500`, `text-base`. Every one of those is a place where the build drifts
back to generic unless you chose it on purpose.

## React components

Keep tokens in one module or one CSS file and import them. Build the primitives first -
button, card, input, heading - so the reference's decisions get made once and inherited
rather than re-litigated per component.

When a component library is already in use, restyle it toward the reference rather than
replacing it. Overriding a library's tokens is usually a dozen lines; swapping libraries is
a rewrite.

## Slides, documents, and diagrams

The same brief applies with fewer surfaces to work on. Palette and type do nearly all the
work. For slides, set the master background and the two or three type styles first. For
diagrams, the palette, the stroke weight, and the corner radius are what read at a glance.
Charts inherit the palette: pull series colors from the reference's accent and its neighbors
rather than reaching for a default categorical scheme.

## Failure modes

**Copying layout but not typography.** The structure matches, the fonts are system defaults,
and the result looks nothing like the reference. Type is doing more work than layout in most
designs.

**Ignoring density.** The most common miss. A reference with generous padding rebuilt at
default spacing reads as a cheaper version of itself, and the user usually cannot name why.

**Reverting to pure white and pure black.** If the reference uses an off-white page and near
black ink, using `#fff` and `#000` throws away the warmth immediately.

**Averaging conflicting references.** Produces mush. Pick a primary.

**Copying the reference's content.** Their logo, their photos, their headline copy, their
brand mark. Take the language, not the artifact.

**Mismatched mode.** A light reference applied to a dark requirement needs translating, not
inverting. Inverted grays go muddy and inverted accents usually fail contrast. Rebuild the
palette in the target mode while keeping the temperature, the contrast ratios, and the
accent's relative loudness.

**Framework defaults leaking through.** Bootstrap blue, Tailwind's shadow scale, Material's
elevation, the default `border-radius` on a UI kit. Each one is a small vote for generic.

**Over-applying the accent.** If the reference uses its accent on one button and a rule,
using it on every heading changes the design's whole character.

## The final check

Put the build and the references side by side and answer three questions:

1. Same studio? If someone saw both, would they believe one team made them.
2. Which axis is furthest off? Name it, then fix that one thing.
3. Is anything here a default I never chose? Track it down and make it deliberate.
