# Offline spellcheck

Bilingual, offline spellchecking for the message composer and the Settings live demo.

## Architecture

- `engine.ts` — lazy loader around **`hunspell-wasm`** (real Hunspell in WASM). The engine chunk,
  the Emscripten glue, the `.wasm` binary (via Vite `?url` + `locateFile`) and the raw dictionaries
  (`dictionaries.ts`, per-language Vite `?raw` dynamic imports) are all lazy, so only the chunks for
  the needed language(s) load and nothing loads until the user enters non-empty text in a
  spellchecked field. With the performance setting `spellcheckUiLanguageOnly`, only the dictionary
  matching the current UI language is loaded/used (until the setting is turned off).
  - One cached Hunspell instance per dictionary; a word is valid if **any** active dictionary accepts
    it (original, lowercase, Capitalized and UPPERCASE variants are tried).
  - `matchCase` preserves ALL-CAPS / Capitalized style on replacement.
- `ranking.ts` — pure suggestion ranking (`rankSuggestions`, `scoreSuggestion`, `editDistance`; no
  runtime imports, runnable directly in Node for checks). Hunspell's list is only a candidate pool:
  - dedupe, drop the typed word itself, split into **clean** single-word and **segmented**
    (hyphen/multi-word) candidates;
  - drop candidates farther than the best match + 1 and penalise candidates from the dictionary that
    fits the typo less well; ties keep the primary suggestion's language first;
  - score = Optimal String Alignment distance (adjacent transposition = 1) with hints: accent-only
    fixes `−0.6` (`voce→você`, `nao→não`, `relatorio→relatório`), same letters/anagram `−0.5`
    (`recieve→receive`, `wrold→world`, `becuase→because`), internal-letter completions that keep the
    ending `−0.35` (`adress→address`, `helo→hello`, `computadr→computador`), changed first letter
    `+0.15` (`helo→help` over `gelo`), hyphenated `+2.5`, multi-word `+3.5`;
  - clean suggestions win; segmented ones are only a fallback when fewer than two clean suggestions
    survive (so `relato-rio`, `obriga-doo`, `a dress`, `Obriga-doo` never crowd `relatório` /
    `obrigado`), and **segmentation noise** (typed letters with a different hyphen/space split) is
    dropped whenever any non-noise candidate is at least as close — kept only as a last resort
    (`bemvindo→bem-vindo`). The fallback stays in the primary's language and close to the best score;
  - capped at 5, primary first.
- `tokenize.ts` — UTF-16 offset tokenizer. Letters/marks with internal `'`/`’`/`-`; skips
  URLs, emails, `@mentions`, `#hashtags`, tokens with digits/`_`, single letters. `finalized` is true
  only when a delimiter follows the token (the word still being typed at the end is never flagged).
- `store.ts` — Zustand + persist (`strawberry-spellcheck-v1`): `enabled` (default true),
  `dictionaries` (`pt`, `en`, both true by default; the last active one cannot be turned off),
  `personalWords` (persisted, case-insensitive). `ignoredWords` is session-only (excluded from
  `partialize`).
- `useSpellcheck.ts` — reactive settings + flagged-token memo (recomputes on text, blur,
  dictionaries, personal/ignored words, engine-ready tick).
- `src/components/spellcheck/SpellcheckedTextarea.tsx` — reusable controlled textarea + overlay
  mirror. The mirror shares the textarea's `className` (minus background/shadow; borders kept
  transparent) so wrapping stays pixel-identical; flagged spans are the only `pointer-events: auto`
  elements and render the `.spell-word` ring (see `src/index.css`). Because the mirror sits above
  the real text, `.spell-word` **never paints a background**: base is a 1.5px ring, hover/active
  only widen the ring and add a soft outer halo (`box-shadow` layers from `--semantic-error` /
  `color-mix`), so the glyphs stay full-contrast ink in both themes. The suggestion popover is a
  slim 230px Radix `Popover` (no header, no key legend) with a virtual anchor (the span), portaled
  to `document.body` at `z-[95]`, `pointer-events-auto` (needed inside the modal Settings dialog),
  opening above the word and flipping below only when there is no room. The panel anatomy is
  side-aware via Radix's `data-side` (`[data-spell-popover]` rules in `src/index.css`): the
  suggestions are always the block glued to the arrow/word and the actions are always at the far
  end, with a hairline separator between them. Above the word (`data-side="top"`): actions,
  separator, suggestions with the primary row at the **bottom** (nearest the arrow; list is
  `flex-col-reverse`). Below the word (`data-side="bottom"`): suggestions with the primary row at
  the **top** (nearest the arrow; normal `flex-col`), separator, actions. DOM order stays
  primary-first, the active row shows a small `Tab` keycap, and actions sit in two tight rows.

## Interaction contract

- **Auto-open while typing**: a real typing input (`insertText` / `insertLineBreak` /
  `insertParagraph`, never paste, programmatic draft changes, dictionary toggles or blur) that
  inserts a delimiter (`[\s\p{P}]`) right after a word opens the popover for that word if it is now
  flagged. Typing any further text, Esc, Tab, scrolling or clicking outside closes it. Spellcheck
  off → never auto-opens.
- Hover (mouse) opens after 110 ms; leaving the word closes after 190 ms unless the pointer enters
  the popover. Only hover-opened menus follow the pointer this way — click / tap / keyboard /
  auto-opened menus stay until an explicit dismissal (Esc, Tab, outside click, typing, scroll), so
  a stationary pointer that happens to sit over a flipped popover cannot close it. Click / tap
  opens immediately; right-click on a boxed word opens it instead of the native context menu.
  Mouse interactions never blur the textarea.
- Keyboard: `Alt+ArrowDown` or `Ctrl+.` opens the flagged word nearest before the caret; `↑`/`↓`
  always follow the visual direction of the list (above the word: `↑` = index + 1 toward
  lower-ranked rows, `↓` = toward the primary; below the word: mirrored), wrapping at the ends;
  `Tab` accepts the active suggestion (`preventDefault`, focus stays in the textarea); `Shift+Tab`
  dismisses and resumes focus traversal; `Enter` never accepts — it dismisses and lets the
  composer's Enter run (send); `Esc` closes silently; `ArrowLeft/Right/Home/End/PageUp/PageDown`
  dismiss. Applying a suggestion rewrites the exact token range; the caret stays at the same
  relative offset when it was already after the trailing delimiter (e.g. after auto-open on
  `gousto `), otherwise it lands right after the replacement.
- Settings → **Funcionalidades** → Escrita holds the master switch, dictionary cards and the live
  demo (same component). Settings search entries `setting-spellcheck*` target that block.
  Spellcheck surfaces use `text-ink-secondary` for informative small copy (helper text, card codes,
  section labels, empty state) so they meet 4.5:1 in light theme without touching the shared
  `--ink-muted` token; the dictionary cards show a short title below `sm` (one title line on both
  cards at 390px) and the last-dictionary hint renders only while active (announced by a persistent
  `sr-only` live region with no reserved space).

## Dictionaries

Bundled raw files live in `src/assets/dictionaries/` with licences and `NOTICE.md`.

- `pt-PT.aff` / `pt-PT.dic` — Portuguese (Portugal), © 2006–2009 Almeida, Vilela, Simões
  (GPL-2.0 OR LGPL-2.1 OR MPL-1.1).
- `en.aff` / `en.dic` — en_US Hunspell Dictionary v2020.12.07 / SCOWL (MIT AND BSD).

Note: `hunspell-wasm`'s `wasm/hunspell.js` resolves `hunspell.wasm` relative to `import.meta.url`;
the engine passes `locateFile` pointing at Vite's emitted asset, and `vite.config.ts` excludes
`hunspell-wasm` from `optimizeDeps` so the glue is served untouched in dev.
