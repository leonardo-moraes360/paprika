# Paprika: visual style recipes

One recipe per named look, built only from fields that already exist. Values are starting points: take the palette and the type
scale from the document's tokens when it has them, and keep the six review criteria of the main guide (spacing, typography,
contrast, alignment, frame fit, repetition). The board packages/e2e/fixtures/styles.paprika.json draws one card per recipe.

General rules:
- Draw the backdrop first. Glass, neumorphism, clay and aurora depend on what is behind the card: a tile, page or frame with the
  right fill, gradient or blurred shapes.
- A shadow list paints in order: the first entry is on top. Up to 8 entries; `inner: true` draws inside the box.
- Decorative hairlines on a card that is not a control (a 1px stroke close to the background) trip non-text-contrast: set
  lintIgnore: ["non-text-contrast"] on that card, never on buttons or inputs, whose edges must reach 3:1.
- Shapes that bleed out of a clipping frame on purpose (blurred glows, a blob behind glass) take lintIgnore: ["overflow"].
- Put a repeated card or button in a component (create_component) so every copy keeps the same recipe.
- render_screenshot, export_code (HTML, React, Tailwind, SVG) and export_image (PNG, JPEG, WebP, AVIF, PDF) keep every effect
  below on frames, rectangles, ellipses and images; PDF places those nodes as images and keeps text as vectors. SVG skips inner
  shadows and spread on paths and diagram shapes: say so when the human asks for those.

## Flat
- Solid fills only: no shadow, no gradient. Separate surfaces by color, not depth.
- radius 0 to 8; strokes none or 1px in a darker shade of the fill.
- Hierarchy from weight and size (700 titles, 400 body), not from effects.
- Card: {fill: "#ffffff", radius: 6} on a saturated tile ({fill: "#2563eb"}); button {fill: "#2563eb", radius: 4}, white label.
- Caution: white text on mid-saturation hues (orange, green, cyan) often fails 4.5:1; lint_design reports it.

## Minimalism
- Neutral palette with one accent; generous space: padding 24 to 48, gap 16 to 32.
- Card: {fill: "#ffffff", radius: 12, stroke: {color: "#e5e7eb", width: 1}, lintIgnore: ["non-text-contrast"]} on {fill: "#fafafa"}.
- Type: 400 and 600, line height 1.4 to 1.6, body color #52525b or darker (lighter greys fail AA).

## Dark mode
- Put the colors in tokens and write the dark values with set_tokens {mode: "dark"}; set mode: "dark" on the frame, so the same
  screen can sit light and dark side by side.
- Background a near black, not #000 (#0f1115); surfaces get lighter as they rise (#171a21, #1b1f27, #232833).
- Text #e6e8ee, secondary #a1a7b3; desaturate accents (#8ab4f8 instead of #2563eb) and put dark text on light accents.
- Shadows barely show on dark: mark the edge with a stroke {color: "rgba(255,255,255,0.08)", width: 1} instead.

## Neubrutalism
- Bright flat fills (#ffde59, #ff6b6b, #a3e635) on a cream page (#fff4e0); black text.
- Thick black stroke {color: "#000000", width: 3} and a hard shadow with no blur: shadow {x: 6, y: 6, blur: 0, spread: 0, color: "#000000"}
  (3/3 on small controls).
- radius 0 to 8; heavy type (700 to 900).
- Caution: the offset shadow needs room: keep x/y margin to the edge of a clip: true parent, or it is cut.

## Glassmorphism
- Needs a colorful backdrop: a gradient fill {type: "linear", angle: 135, stops: [...]} on the tile, plus a shape or two
  behind the card so the blur shows.
- Card: fill "rgba(255,255,255,0.18)" (0.12 to 0.25), backdropFilter {blur: 18, saturate: 1.6} (blur 12 to 24),
  stroke {color: "rgba(255,255,255,0.4)", width: 1}, radius 16 to 24, shadow {x: 0, y: 8, blur: 32, spread: 0, color: "rgba(0,0,0,0.18)"}.
- Text white, 600 or heavier for titles; a solid white button with a dark label reads best.
- Caution: contrast changes with whatever passes behind the card. Check the screenshot over the busiest spot, and raise the
  fill opacity or darken the backdrop when white text gets weak.

## Neumorphism
- Card and backdrop share one fill (#e0e5ec). Depth comes from a light and a dark shadow pair:
  shadow [{x: -8, y: -8, blur: 16, spread: 0, color: "#ffffff"}, {x: 8, y: 8, blur: 16, spread: 0, color: "#a3b1c6"}].
- Pressed or inset controls: the same pair with inner: true and smaller values (3/6).
- Keep both pairs as shadow tokens ("neu.raised": "-8px -8px 16px #ffffff, 8px 8px 16px #a3b1c6", "neu.pressed" with inset) so every card and button repeats them by name.
- radius 16 to 24, no stroke on surfaces.
- Caution: the look has almost no contrast by design. Body text needs #4b5563 or darker, and every control needs a visible edge
  (a 1px stroke at 3:1, such as #4b5563) or an accent fill; lint_design's non-text-contrast checks it.

## Claymorphism
- Saturated pastel fills (#a5b4fc, #f9a8d4) on a soft page (#fde7f1); radius 24 to 40, no stroke.
- Three shadows: a colored outer drop {x: 0, y: 14, blur: 28, spread: 0, color: "rgba(79,70,229,0.35)"} (the fill's hue),
  an inner highlight {x: -6, y: -6, blur: 12, spread: 0, color: "rgba(255,255,255,0.6)", inner: true}
  and an inner shade {x: 6, y: 6, blur: 12, spread: 0, color: "rgba(30,27,75,0.18)", inner: true}.
- Dark text in the same hue family (#1e1b4b on lilac) keeps AA on pastels.

## Material
- White surfaces on #f5f5f5, radius 12 (cards) and 20 (pill buttons), an 8px spacing grid, one primary color (#6750a4).
- Elevation is a shadow pair per level. Keep each level in a shadow token and give nodes shadow: "$elev.1":
  set_tokens {type: "shadow", collection: "effects", tokens: {"elev.1": "0 1px 2px rgba(0,0,0,0.3), 0 1px 3px 1px rgba(0,0,0,0.15)",
  "elev.2": "0 1px 3px rgba(0,0,0,0.3), 0 4px 8px 3px rgba(0,0,0,0.15)"}}. A dark mode can swap the same token.
- Text #1d1b20, secondary #49454f.

## Aurora
- A dark base (#0b1026) in a frame with clip: true, then 2 to 4 large ellipses in saturated colors behind the content:
  filter {blur: 60} to {blur: 120}, opacity 0.6 to 0.9, partly outside the frame (lintIgnore: ["overflow"]).
- Content on top: a translucent dark card {fill: "rgba(11,16,38,0.55)"} or a glass card, light text.
- Caution: the glow is brightest where the ellipses overlap; check text contrast there on the screenshot.

## Bento grid
- One frame with layout {mode: "grid", columns: ["1fr", "1fr", "1fr", "1fr"], gap: 12 to 16, padding: 12 to 16} on a warm or
  neutral backdrop. Give rows fixed tracks ({rows: [92, 92]}) for even tiles, or leave rows out so each row hugs its tallest tile.
- Every tile is a frame with width and height "fill", radius 16 to 24 and one fill; mix sizes with gridColumn {span: 2} and
  gridRow {span: 2}: one 2×2 hero, a few 1×1 tiles, a 2×1 strip. Keep the spans of each row adding up to the column count so the
  outer edges stay flush.
- Inside a tile: layout {mode: "column", padding: 16, justify: "end"}, a 600 to 700 title and one short line; images take
  width/height "fill" and fit "cover".
- Use at most two accent tiles; the rest share the neutral surface color.
- Caution: with rows left out, an empty tile with height "fill" collapses to 0; lint_design warns grid-span-overflow when a
  start + span passes the declared columns or rows (the grid then adds "hug" tracks).

## Skeuomorphism and spatial UI (approximations)
- Skeuomorphism: linear gradients for materials (a lighter top stop), an inner highlight shadow and a soft outer shadow. Several
  stacked fills, textures and blend modes are not there yet (PAP-A-102, PAP-A-103).
- Spatial UI: glass panels (see Glassmorphism) with larger, softer shadows ({y: 24, blur: 64}) to suggest depth; rotation is 2D
  only (PAP-A-104).
