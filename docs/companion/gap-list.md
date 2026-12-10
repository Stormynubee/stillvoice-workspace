# Gap list

- Phase 1 companion, dock, memory, off switch → done
- Phase 2 brain, safety card, data limits → done
- Phase 3 stuck detector and ladder → done
- Phase 4 calm kit and safety gate → done; neural voices missing
- Phase 5 PC registry, confirm, hands off → done; SysBridge rebuild can't verify here
- Phase 6 phone page and chat commands → done; real handset and live bots can't verify here
- Damaged companion file is renamed `.damaged` and the app starts empty → fixed
- Delete every companion file, not only memories → missing
- Sleep or lock cancels a power countdown and stops energise breathing → fixed in the desktop listeners
- Missing SysBridge shows a plain sentence → done
- 200% scaling and full switch walkthrough → can't verify here
- Showcase hotkeys → can't verify here (demo account required)
- Companion hidden in the kiosk → done (existing sender gate)
- Secret scan, hostile payload run, banned-word pass, speed budget → can't verify here on this pass
- Companion design pass, phase 1 (tokens, illustrated pets, 3 new species, moods, fuller younger self, painted art, editor, dock, browser preview harness) → done; see "Design pass" in `HANDOFF.md`
- New Hindi and Odia strings from the design pass need a native reader: the three new species names in `NAME_SUGGESTIONS` (सरकंडा / ନଳ, कमल / ପଦ୍ମ, लहर / ଢେଉ) and every `copy.mjs` row below the "needs a native check" comment (species names and descriptions, moods, outfits, new hair styles, "Colours", "Mood preview", "Preview", the AI credit line) → needs native check
- Painted art is not shown on `/phone/companion` yet, so it is not in `companion-sw.js` or the USB allowlist; add both when phase 2 puts the scene on the phone → phase 2
