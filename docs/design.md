# Victoria 3 Overseer: design

Date: 2026-12-13

## What it is and why

João wants a Victoria 3 counterpart to the Stellaris Overseer (github.com/U-LF/Stellaris-Overseer): a read-only companion that reads your save and shows your whole country on one dashboard, plus a "copy brief" that you can paste into an AI chat. He plays Victoria 3 (a Spain campaign, patch 1.15.3) and wants something he can use himself and could publish (Reddit, short videos), so easy sharing matters.

## Goals

- A web page (no install) that opens a Victoria 3 save and shows the player's country across a few dashboard views.
- It follows the newest save: in Chrome/Edge the user grants the `save games` folder once and the page re-reads it whenever a newer `.v3` appears (polled every few seconds).
- It is fast enough on real saves: the 136 MB test save should load in a few seconds.
- A "Copy brief" button that produces Markdown (and JSON) of the country's state.
- Nothing leaves the user's computer. The save is read in the browser.

## Non-goals (v1)

- Binary saves (normal or Ironman). v1 reads only saves made with `-debug_mode` (plain text). A binary save gets a clear message that explains how to make a debug save. Reading binary saves needs a token table that Paradox does not publish; this may come later, by learning tokens from a matching binary and debug save pair (João already has one pair).
- Mods, multiplayer-specific views, a galaxy-style map, history across many saves.
- Firefox/Safari folder following (there the user drags a file in instead).
- Writing to saves or game files, ever.

## Anti-goals

- Made-up numbers. Every figure comes from the save; anything missing shows as "not in save". Derived figures (e.g. net income) say how they are computed.
- Uploading the save anywhere.

## Constraints

- Save format: `SAV01…` header, then a `meta_data` block and the gamestate (text in debug saves; zipped binary otherwise). The test save is 136 MB of text; pops (36 MB), journal entries (18 MB), AI (12 MB), interest groups (12 MB), countries (11 MB), buildings (11 MB) and states (9 MB) are the big sections.
- The player is found through `player_manager` (user "Stal", country 38 = SPA).
- Some arrays are unlabeled (e.g. `budget.weekly_income` / `weekly_expenses` are positional). Labels must come from knowledge of the game, not guessed; unlabeled values are shown raw or omitted until confirmed.
- Single self-contained HTML file, published as a Claude artifact (shareable link). The WASM parser is inlined.

## Approaches considered

1. **Rust `.exe` with a local web UI** (like the original). Follows saves natively and can read the game folder freely; but users must download an unsigned exe, which is friction for sharing.
2. **Python local server.** Easy to modify, but parsing 136 MB of text in Python takes tens of seconds per save.
3. **Web page with the parser in WebAssembly** (chosen by João). No install, shareable by link, same parser speed (Rust `jomini` compiled to WASM, run in a Web Worker), folder following via the File System Access API in Chrome/Edge. Trade-offs: Chromium-only for folder following, folder permission may be re-asked on a new visit, about 1 GB of memory for a large save, no command line.

## The design

**Loading.** Three ways in: drag a `.v3` file; "Open save" file picker; "Follow save folder" (Chromium) which stores the folder handle in IndexedDB and polls for the newest `.v3` every 5 s. Optional "Game folder" grant to read English localisation (`game/localization/english/*.yml`) for display names; without it, keys are prettified (`building_university` → "University").

**Parsing.** A Rust crate compiled to WASM runs in a Web Worker: it checks the header (text vs binary), parses with `jomini`, extracts only what the views need (player country, its states, buildings, pops aggregates, markets, interest groups, laws, movements, diplomacy, wars, technology) and returns a compact JSON model. Pops are aggregated inside WASM (by state, strata, culture, religion, profession), never shipped raw to the page.

**Views (v1)**, keyboard 1–6:
1. **Overview**: flag colours and country name, date, GDP (with history chart from the save's GDP samples), treasury/debt, weekly balance, prestige, literacy, alerts (deficit, unemployment, buildings short of workers, radicals rising, goods in shortage).
2. **Economy**: budget income and spending by source (where labelled), building-level spending (from `country_building_budget`), market goods with price vs base, shortages and surpluses, taxed goods.
3. **States & buildings**: each state's population, GDP share, buildings with levels and productivity, employment.
4. **Politics**: interest groups (clout, approval, in government), laws in force and being enacted, political movements, parties, election.
5. **Diplomacy & war**: relations, pacts, power bloc, rivals, current wars and diplomatic plays with participants.
6. **Copy brief**: section picker, Markdown or JSON, copy to clipboard.

**Look.** A newspaper or ledger style of the period, coloured from the country's flag colours in `meta_data`, in the spirit of the Stellaris Overseer but not a copy of it. UI text in English (the likely audience for publishing); Portuguese can be added later.

## Left to the builder

- Exact field paths for each figure, confirmed against the test save; anything that cannot be confirmed is left out rather than guessed.
- Alert thresholds: use the game's own where known, otherwise state the rule used on screen.
- Detailed layout of each view.
