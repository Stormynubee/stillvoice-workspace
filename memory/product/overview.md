# Requirements: StillVoice Workspace — Companion design pass

Repo /app, branch `companion` (HEAD 626a81b). Electron 45 + Vite 7 + React 19 Windows study desktop. Founder: Hansraj Tiwari.
Source of truth for existing behaviour: docs/companion/HANDOFF.md, docs/companion.md, phase1–6 findings, gap-list.md. If doc and code disagree, trust code and ask.

## Core Value
The study companion (pet or younger self) and its phone page must look like a finished, calm, well-designed product, not placeholder shapes and bare buttons — while every existing behaviour and hard rule stays identical.

## Personas & Roles
- Student (desktop, Windows): chooses and customises the companion, uses the dock, calm kit, stuck helper, memory jar.
- Student (phone): opens /phone/companion after pairing with the same pairing as /phone.
- Hansraj (founder/reviewer): judges the design; runs Windows-only checks.

## Features
| id | feature | persona | phase |
|---|---|---|---|
| F-1 | Companion design system: shared tokens (colour, type, radius, shadow, spacing) used by all companion surfaces | all | 1 |
| F-2 | Re-drawn, illustrated vector pets for the 4 existing species, softly animated (blink, breathe, idle), reduced-motion respected | student | 1 |
| F-3 | More pet types (3 new lakeshore species), each with name suggestions | student | 1 |
| F-4 | Visible moods / expressions (calm, curious, glad, listening, sleepy) mapped to existing states; never sad, sulky or guilting | student | 1 |
| F-5 | Fuller younger self: arms, legs, more hair styles, outfits, keeps skin tones / glasses / held items | student | 1 |
| F-6 | Painted (AI-generated) illustration: a lakeshore scene behind the pet + one painted card per species in the chooser | student | 1 |
| F-7 | Redesigned companion editor: visual species cards with descriptions, live preview, palette before/with name | student | 1 |
| F-8 | Redesigned dock (open + folded) and growth marks (lamp, pebble, boat, reed, firefly) | student | 1 |
| F-9 | Browser preview harness (dev only, never in the shipped Electron build) so design can be seen and tested on Linux | reviewer | 1 |
| F-10 | Phone /phone/companion redesigned as one calm scrolling page | phone student | 2 |
| F-11 | Animated breathing pacer (phone + desktop calm kit) driven by existing calm pattern timings | student | 2 |
| F-12 | Phone pairing error / offline / empty states shown in plain words | phone student | 2 |
| F-13 | Desktop companion panels restyled: memory jar, calm kit, stuck helper, PC help, Brain panel, companion settings | student | 3 |
| F-14 | Hardcoded English strings in companion UI routed through the existing `say()` localisation | student | 3 |
| F-15 | Full regression: npm test + companion unit/phone tests green, no hard rule broken | reviewer | 3 |

## Phases
- Phase 1 → pet + design foundation → F-1..F-9. [requirement](phase1/requirement.md) · [journeys](phase1/journeys.md)
- Phase 2 → phone page + breathing pacer → F-10..F-12.
- Phase 3 → remaining desktop companion panels, strings, regression → F-13..F-15.

## UI/UX Rules
- Calm lakeshore aesthetic: warm paper, deep forest ink, soft glow. Generous spacing, rounded soft cards, no harsh shadows, no neon, no gamified badges.
- Accessible study desk: WCAG AA contrast, visible focus ring, keyboard and existing switch-scan mode must keep working, targets ≥ 44px, honours prefers-reduced-motion (no animation, static pose).
- Companion never sulks, guilts or nags. No sad/angry moods.
- Banned in companion UI (except inside an existing disclaimer): therapy, treatment, diagnose, clinical, symptom, stress level, "proven to".
- No invented poems or "human" lines. Humans write the meaningful lines; existing line banks stay as they are.
- Must respect app CSP (`script-src 'self'; style-src 'self'`): no inline styles via <style> injection from CDN, no remote fonts/images. All assets bundled locally.
- Node `Buffer` must never be imported in renderer code.

## Integrations
- Painted art: generated once at design time (image generation tool), saved as local optimised WebP/PNG in `public/companion/`. No runtime AI. Credited as AI-made illustration (never presented as human art).
- No other new integrations.

## Edge Cases
- Existing companion.json with old species / poses / younger-self fields must load and render unchanged (no migration breakage; damaged file still renamed .damaged).
- New species must pass schema validation everywhere species is validated (desktop, phone state view, chat commands).
- Phone service worker must cache new art, not schoolwork or memories.
- Companion stays hidden in Focus Lock and kiosk; attendance untouched.

## Seed Data
- Browser preview harness only: an in-memory fake companion bridge with invented demo state (a named pet, 3 growth marks, 2 invented memories like "likes the lamp on"). Never shipped, never written to disk.

## Hard constraints (from handoff, unchanged)
Version stays 0.8.0. No merge/rebase/force-push of master/history. No push unless approved (companion branch only). Do not touch attendance stores, "This is ${name}.", v0.7.0 showcase, SysBridge/Telemetry.cs, protocol, parser, pairing, chat command behaviour, safety logic, energise gating.
