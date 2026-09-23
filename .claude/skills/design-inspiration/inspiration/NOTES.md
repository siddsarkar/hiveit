# Notes on these references

Claude reads this file every time it designs something. What you write here outranks its own
reading of the images, so it is the right place for anything a screenshot cannot say on its
own.

Three references. `sample1.webp` and `sample2.webp` show the same product: a dark,
trading-style analytics dashboard with a flow (Sankey) chart on top and a heat-mapped data
table underneath, the second a tilted close-up of the first. `sidebar.jpg` is a light
product screenshot whose value is its navigation structure and its surfaces: a narrow icon
rail, a wide sidebar with the workspace name, a search box, grouped nav with uppercase
section labels, and content cards that are tones on a tinted page rather than outlined boxes.
Take the palette and density from the dark samples and the layout and surface treatment from
the sidebar.

## House style

Dark, dense, terminal-adjacent analytics. Near-black navy surfaces, quiet cool grays, small
geometric sans type, and one rule that carries the whole look: the chrome is monochrome and
the data is the only thing with color. Depth comes from stacking tones (page, surface, raised,
overlay), never from outlines. `sample1.webp` is canonical for palette and density,
`sample2.webp` for tables, toggles and icon states, `sidebar.jpg` for the shell: rail plus
sidebar, search, grouped nav, tinted active pill, icon tiles on stat cards.

## Always

- Dark mode. Page near-black navy (`#0b0d17`); panels one step lighter (`#10131f`); controls
  another step (`#171b2b`); floating menus a fourth (`#1d2234`). Never pure black, never
  neutral gray. The grays lean cool.
- Separate things with tone, spacing and radius only. A card is a lighter rectangle on the
  page. An input is a lighter rectangle on a card. A menu is a lighter rectangle again, with
  a soft, large-blur shadow so it reads as floating.
- Chrome stays monochrome: toolbar, sidebar, labels and icons are white, muted gray
  (`#a4a9bd`, `#6b7089`) or the one accent. Saturated color is reserved for data marks and
  table heat cells.
- One accent, violet (`#8b6cff`), used sparingly: the active nav pill (violet at ~14% behind
  the item, violet icon), the icon tile on a stat card, focus rings, links, the selected
  check in a menu. Never as a button fill, never on headings.
- Data palette, in this order: violet, green `#22f59a`, magenta `#ff3d8a`, cyan `#4dd8ff`,
  amber `#f5a623`. Inactive marks drop to mid gray rather than a dim version of their hue.
- Radius: 12px on cards, 8px on buttons, inputs, nav items and menus, 6px inside a segmented
  control, fully round on capsules and badges. Consistent everywhere.
- Type: Outfit, regular and medium only, 13px base. Page titles 18px, card titles 14px, stat
  values 28px medium with tight tracking, labels 10.5px uppercase with 0.08em tracking.
  Numbers are tabular. Hierarchy comes from weight and tone, not size jumps.
- Icons: Reicon outline weight, 1.5px stroke, 18px in navigation and 15–16px inside
  buttons. One icon per meaning across the app. Muted by default, ink on hover, accent when
  active, always inside a tinted tile when decorating a stat.
- Controls are dropdowns, not native selects: a button showing the current value with a
  chevron, a floating list with the selected row checked in the accent. Free-text fields
  with suggestions are comboboxes. Options that fit in one row (chart/table) are a
  segmented pill: a raised track with the active option lifted to the surface tone.
- Spacing: 4/8/12/16/20/24. Card padding 20px, card gaps 16px, page gutters 20px (28px on
  wide screens). Nav rows 36px tall. Toolbars are one compact row that wraps on narrow
  screens.
- Shell: 56px icon rail (spaces: home, settings) beside a 240px sidebar (workspace name with a
  chevron that switches project, a search box with a "/" hint, then grouped navigation under
  uppercase labels, with saved reports listed under their own group). Below the lg
  breakpoint both collapse into a drawer behind a menu button.
- Charts: dashed hairline guides with a solid baseline, 2px lines, capsule bars on a dim
  track, solid-filled heatmap cells on a single-hue violet ramp (dim to bright), area under a
  single series as a flat 28% tint. Every chart has a table view.
- Responsive: every grid stacks (2 columns from sm, 3 or 4 from xl), tables scroll
  horizontally inside their card, header actions wrap under the title.

## Never

- Light mode as the default or off-white backgrounds (light stays an explicit choice).
- Borders or outlines: no 1px hairline boxes around cards, inputs, buttons, menus, rows or
  table cells. Table headers are a tinted row, not a ruled one. The only lines allowed are
  chart guides and the baseline.
- Gradients anywhere: not on chrome, not on buttons, not on backgrounds, not inside data
  marks. Flat tints only.
- Glassmorphism, blur, translucency, glows, heavy or hard shadows.
- Native `<select>` or `<datalist>` menus. Text-only "✕" or "+" glyphs where an icon exists.
- Purple-to-blue SaaS hero styling, big 16px+ card radii, oversized display headings, emoji
  as icons, filled or two-tone icon sets, colored icons in the chrome.
- Decorative color: a colored sidebar, colored section headers, tinted panel backgrounds.
- The number formatting quirk in the reference (`50 , 201`). Use normal thousands separators.

## Per file

### sample1.webp
Take: the palette, the monochrome chrome with color only in the flows, the density, the
compact toolbar of pills, the capsule node bars with the value label beside each bar.
Leave: the monitor mockup and the studio backdrop, the crypto/trading content (Price/Mcap,
tick-based time ranges), the Sankey chart as a literal element, the hairline card outlines.

### sample2.webp
Take: the heatmap table treatment (solid-filled cells, white text, no cell borders), the
checkbox and row-leader styling, the active/inactive states of icon toggles and pill
options, the toolbar density. This is the model for retention grids and dense numeric tables.
Leave: the country flags and the USA rows, the tilted perspective, the crop.

### sidebar.jpg
Take: the two-tier navigation (icon rail + sidebar), the workspace heading with a chevron and
a one-line subtitle, the search box with a "/" keycap, uppercase group labels, icon + label
rows, the soft tinted active pill, the stat card with an icon tile and a small green delta,
dashed chart guides, cards as lighter tones on a tinted page with no outlines.
Leave: the light palette (translate every tone to the dark ramp above), the peach accent
(ours is violet), the product's own copy and section names, the photo background.

## Open points

- The rainbow flow gradients in the dark samples are gone by rule: gradients are out
  everywhere, including data marks. Series are flat single colors.
- The reference is dark-only. Light mode exists as an opt-in with the same layout and a
  cool-gray ramp; it has no reference of its own.
