# Phase 1 — Pet and design foundation

Version: phase-1. See ../overview.md for product, rules, constraints.

Goal: the companion pet, younger self, chooser and dock look like finished illustrated design, with visible moods and more pet types, and can be previewed in a browser.

## Functional requirements
- REQ-1 [always] The system shall style every phase-1 companion surface from one shared set of companion design tokens in a single CSS file.
- REQ-2 [always] The system shall draw each of lamp-moth, pebble-otter, paper-heron and monsoon-frog as a detailed illustrated SVG with shading, eyes and recognisable anatomy.
- REQ-3 [always] The system shall offer at least 3 new lakeshore pet species in the chooser (interpreted).
- REQ-4 [always] The system shall give each new species a suggested name in en, hi and or.
- REQ-5 [unwanted] If a saved companion uses an old species or field, then the system shall render it without error.
- REQ-6 [unwanted] If a saved companion uses an unknown species, then the system shall reject it with the existing validation path.
- REQ-7 [always] The system shall show a visible facial expression for each mood: calm, curious, glad, listening, sleepy.
- REQ-8 [state] While the companion is asleep or quiet, the system shall show the sleepy expression.
- REQ-9 [always] The system shall never show a sad, angry or sulking expression.
- REQ-10 [always] The system shall animate the pet with a soft blink and breathing motion.
- REQ-11 [state] While prefers-reduced-motion is set, the system shall show a static pose with no animation.
- REQ-12 [always] The system shall draw the younger self with arms and legs.
- REQ-13 [always] The system shall offer at least 6 hair styles for the younger self.
- REQ-14 [always] The system shall offer at least 3 outfit shapes for the younger self, in addition to clothing colours.
- REQ-15 [always] The system shall keep all 8 skin tones, glasses and the book, kite and pencil items.
- REQ-16 [always] The system shall show a painted lakeshore scene behind the pet in the dock and editor preview.
- REQ-17 [always] The system shall show a painted card image for every species in the chooser.
- REQ-18 [always] The system shall label painted art as AI-made illustration in a credit line in the editor.
- REQ-19 [always] The system shall show each species' description under its chooser card.
- REQ-20 [event] When the student changes species, palette, mood preview or body option in the editor, the system shall update the live preview within 100 ms.
- REQ-21 [unwanted] If saving the companion fails, then the system shall show "The companion could not be saved." and keep the editor open.
- REQ-22 [always] The system shall keep the editor's switch-scan mode able to reach every option.
- REQ-23 [always] The system shall redraw growth marks lamp, pebble, boat, reed and firefly as illustrated items in the scene.
- REQ-24 [always] The system shall show the redesigned dock open card with figure, bubble line and actions.
- REQ-25 [event] When the dock is folded, the system shall show a small round portrait of the companion.
- REQ-26 [state] While running in the browser preview harness, the system shall use an in-memory fake companion bridge with invented demo data.
- REQ-27 [unwanted] If the production build runs, then the system shall not include the preview harness or fake bridge in dist (interpreted).

## Quality requirements
```
Q-1  Tag: Pet.VisualQuality
     Scale: reviewer rating 1-5 of "looks like a finished illustrated pet"
     Meter: human (Hansraj) + tester screenshots of all 7 species x 3 palettes
     Must: 4   Plan: 5
Q-2  Tag: Art.Fidelity
     Scale: painted images stretched, blurred, or > 200 KB each
     Meter: tester inspects rendered size vs natural size; file sizes via ls
     Must: 0 stretched, each <= 250 KB   Plan: 0, <= 150 KB
Q-3  Tag: Motion.Comfort
     Scale: animations running while reduced-motion is on
     Meter: tester emulates prefers-reduced-motion
     Must: 0   Plan: 0
Q-4  Tag: Access.Contrast
     Scale: text/background pairs below WCAG AA 4.5:1 on companion surfaces
     Meter: axe or manual contrast check in browser
     Must: 0   Plan: 0
Q-5  Tag: Regression.Boot
     Scale: renderer imports of Node Buffer / node: modules
     Meter: grep src + vite build succeeds
     Must: 0   Plan: 0
Q-6  Tag: Regression.Tests
     Scale: failing tests in npm test (node --test tests/*.test.mjs) that passed before
     Meter: npm test
     Must: 0   Plan: 0
Q-7  Tag: Perf.Render
     Scale: dock render time with animated pet (ms, idle CPU in preview)
     Meter: browser performance panel, 3 trials
     Must: < 16 ms/frame   Plan: CSS-only transforms
```
