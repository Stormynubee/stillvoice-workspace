# Phase 1 journeys

All run in the browser preview harness (fake bridge, invented demo data) unless noted.

- JRN-1 steps: open the preview, look at the dock. expected: an open card with an illustrated pet (eyes, shading, recognisable animal), a painted lakeshore scene behind it, a bubble line and action buttons; no bare circles/rectangles as the creature.
- JRN-2 steps: open the companion chooser, pick Pet. expected: at least 7 species cards, each with a painted image, name and its description text.
- JRN-3 steps: pick each species in turn. expected: the live preview changes to that animal within a moment; each new species shows a suggested name.
- JRN-4 steps: switch palettes dusk, mist, leaf with a species selected. expected: the pet colours change in the preview; painted images are not stretched or blurry.
- JRN-5 steps: in the preview, step through moods calm, curious, glad, listening, sleepy. expected: the face visibly differs for each; none looks sad, angry or sulking.
- JRN-6 steps: set the companion asleep/quiet in demo state. expected: sleepy expression is shown.
- JRN-7 steps: watch the pet for 10 seconds. expected: it blinks and gently breathes.
- JRN-8 steps: turn on reduced motion (OS/browser emulation), reload. expected: pet is still, no blinking or bobbing.
- JRN-9 steps: choose Younger self, change hair through all styles, outfits, skin tones, glasses, held item. expected: figure has arms and legs; ≥ 6 hair styles, ≥ 3 outfits, 8 skin tones, glasses and book/kite/pencil all render in the preview.
- JRN-10 steps: finish the editor and save. expected: dock shows the chosen companion and name.
- JRN-11 steps: make the fake bridge fail on save, then save. expected: "The companion could not be saved." and editor stays open.
- JRN-12 steps: use the editor's switch-scan mode with only the scan key. expected: every option, including new species, can be reached and chosen.
- JRN-13 steps: use Tab/Enter only through the editor and dock. expected: visible focus ring on every control; all reachable.
- JRN-14 steps: look at a demo companion with 5 growth marks. expected: lamp, pebble, boat, reed, firefly drawn as illustrated items in the scene.
- JRN-15 steps: fold the dock. expected: a small round portrait of the companion; unfolding restores the card.
- JRN-16 steps: load demo state with an old saved companion (pebble-otter, dusk, old younger-self fields). expected: renders without errors.
- JRN-17 steps: open the editor credits line. expected: painted art is labelled as AI-made illustration.
- JRN-18 steps (code/CLI): run `npm run build`, inspect dist; grep renderer for Buffer. expected: build succeeds; no preview harness or fake bridge in dist; no Buffer import in src renderer code.
- JRN-19 steps (CLI): run `npm test`. expected: no test that passed before now fails; schema accepts the new species and rejects unknown ones.
- JRN-20 steps: scan all companion text on screen. expected: none of: therapy, treatment, diagnose, clinical, symptom, stress level, "proven to" (outside existing disclaimers).
