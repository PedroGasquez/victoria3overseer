# Victoria 3 Overseer

A read-only companion for Victoria 3. Open a save and see your country on one
dashboard: economy, states, politics and diplomacy, plus what
changed since your last save and a "Copy brief" button that makes a Markdown or JSON
summary you can paste into an AI chat. In English and Portuguese.

It is a single HTML file (`dist/index.html`) that runs entirely in your browser.

Inspired by [U-LF/Stellaris-Overseer](https://github.com/U-LF/Stellaris-Overseer),
the same idea for Stellaris.

This is an unofficial fan project. It is not affiliated with Paradox
Interactive. Victoria 3 is a trademark of Paradox Interactive AB. No game files
are shipped with this project.

**▶ Open it: https://pedrogasquez.github.io/victoria3overseer/**

**💬 Community: [join us on Discord](https://discord.gg/ku4tU3R4yk)**

![Overview of a Spain campaign in 1857](docs/img/3-overview.png)

## Step by step

**1. Find your save.** Normal, Ironman and debug saves all work. Saves are in
`Documents\Paradox Interactive\Victoria 3\save games`.

**2. Open your save.** Drag a `.v3` file onto the page or click **Open save**. In
Chrome or Edge, **Follow save folder** reloads the newest save on every autosave.

![Step 2: open a save, follow the save folder, add the game folder](docs/img/2-open-your-save.png)

**3. Read the overview.** GDP, weekly balance, debt, population and the alerts
that need attention. Keys 1–7 switch pages.

**4. Add the game folder for real names.** Pick `…\steamapps\common\Victoria 3\game`.
If Chrome refuses a folder under Program Files, use **Choose folder (upload-free)**.

![Step 4: goods, countries and states with their in-game names](docs/img/4-game-folder-names.png)

**5. Dig into a state.** Click a state to see its buildings, levels and weekly
profit.

![Step 5: a state's buildings and profits](docs/img/5-states.png)

**6. Copy a brief for an AI chat.** Pick a question and the sections, copy, and paste
into any AI chat.

![Step 6: the status brief](docs/img/6-copy-brief.png)

## How to use it

1. Open the page.
2. Drag a `.v3` save onto it, or click **Open save**.

That is enough. Two optional extras:

- **Follow save folder** (Chrome and Edge, page opened directly). Pick your save
  folder, usually `Documents\Paradox Interactive\Victoria 3\save games`. The page
  checks it every 5 seconds and shows the newest `.v3` whenever the game saves. If
  a new save cannot be read, the previous one stays on screen. The folder is
  remembered, and on a later visit you may need to click **Reconnect folders** to
  grant access again.
- **Game folder.** Pick `…\steamapps\common\Victoria 3` (or its `game` folder) to
  get real names (goods, countries and other keys) from the English
  localisation files.

### When the page is embedded (for example as a Claude artifact)

Chrome does not let a page inside a frame from another site open a folder picker.
When the Overseer runs inside a frame, **Follow save folder** is hidden and the
page shows "Folder following needs the page opened directly: download this page
and open it in Chrome or Edge.", with a **Download this page** link. That saves
the page as `victoria3-overseer.html`; open that file in Chrome or Edge to follow
your save folder. Opening and dropping saves work in a frame as well, and so does
the game folder through **Choose folder (upload-free)** (below).

### The game folder under Program Files

Steam installs games under `C:\Program Files (x86)\Steam\steamapps\common` by
default. Chrome's folder picker refuses everything under Program Files: it shows
its own "can't open this folder because it contains system files" message, and
the page cannot tell that apart from a cancel. So after the game-folder picker
closes without a folder, the page says "If Chrome said it can't open this folder
(Steam in Program Files), use 'Choose folder (upload-free)' instead." and shows
that button.

**Choose folder (upload-free)** uses the browser's ordinary folder input. It is
also the only game-folder option in Firefox, Safari and inside a frame. The
browser calls this an "upload" and may ask you to confirm, but the files are read
in the page and nothing leaves your computer. It is a one-time read: only the
English localisation and goods files are read, and the folder is not remembered,
so choose it again on your next visit. Picking the `game` folder instead of
`Victoria 3` makes the browser list fewer files.

### What changed since the last save

Each save you open or follow leaves a small summary in your browser (figures, laws, wars,
building profits; never the save itself). When a later save of the same campaign and
country opens, the Overview shows **Since last save**: the change in each figure, laws and
wars that began or ended, and buildings that started or stopped losing money. **Compare
with** picks an older save, and **Clear history** forgets them. Up to 200 are kept per
campaign. If the save does not name its campaign, the page says that two campaigns with
the same country could be mixed up.

### Organize a multiplayer match

**Organize a match**, in the side bar, works without a save. Fill in the day, the game version, the
rules and who plays each country; the page warns when a country is repeated. Then:

- **Copy invitation** gives a text for Discord, where each person sees the start in their own time zone.
- **Copy match link** gives an address that opens the match read-only. The match itself is inside the
  address, after the `#`, which browsers do not send to the server. The link is a copy: after a
  change, send a new one. **Copy to edit** lets someone else carry on from it.

Only the organizer edits, and the match is kept only in their browser.

Keys `1`–`7` switch views:

1. **Overview**: country name, date, GDP and prestige history, society, government, and a list of things that need attention,
   gravest first. **Front page image** makes a picture of the campaign to share. Each alert says when it fires (the limits are this page's own, not the game's) and links to
   the page to look at.
2. **Economy**: where the state's money goes and comes from, every market price
   (sort, search, and filter the ones 25% or more above or below base), private investment.
3. **States**: your states, with the buildings and employment of the one you select.
4. **Politics**: laws in force, interest groups by clout, and political movements.
5. **Diplomacy**: great powers, pacts, best and worst relations, and wars.
6. **Copy brief**: choose a question (or write your own), the sections, and Markdown or JSON, then copy.
7. **Map**: your states coloured by population, radicals, loyalists, unemployment,
   infrastructure use, building levels or owner. Needs the game folder: the map is
   drawn from its `map_data` (nothing is uploaded). Colours are per state region, so a
   region split between several countries is shaded whole and hatched. Hover a state
   for its value; click it to open it in **States**. **Fit my states** fits your main
   group of states (for a worldwide empire, the home cluster); **World** shows everything.

The page opens in Portuguese when your browser is in Portuguese; **Language** changes it. With
the game folder, names come from `localization/braz_por` too, where the game has them.

Anything the save does not contain is shown as "not in save" instead of a guess.

Weekly income and expenses are the sums of the save's weekly income and expense
entries. The save does not label those entries, and the same amount can appear in
both (likely money that passes through), so both totals may include pass-through
items. The balance (income minus expenses) is not affected by such an item.

### Live matches

**Create live match** stores the match in a small database so that players can pick their own country. The organizer gets two links: one for the players, and a secret one that edits the match and cannot be recovered. A player opens the link, writes a nickname and picks a free country; the first click wins. Open pages check for changes every 5 seconds. A map paints each country in the colour of the player who picked it, striped for Maybe; its 1836 borders are approximate and cover the 25 suggested countries (made with `tools/make-worldmap.mjs` from [Natural Earth](https://www.naturalearthdata.com), public domain, no game files). A match erases itself 30 days after its start. Only the match is stored (name, start, version, mods, rules, nicknames, countries): saves never leave the browser.

The button appears only when the build has a database. To set one up:

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of [`live/schema.sql`](live/schema.sql) and press **Run**.
3. Put the project's URL and its **publishable** (or legacy `anon`) key in `live.json`: `{ "url": "https://<project>.supabase.co", "key": "sb_publishable_…" }`. Both are public. Never use the secret or `service_role` key; the build refuses it.

A free project pauses after about a week without use and is restored from the Supabase panel; meanwhile the rest of the site keeps working. `live/db.test.mjs` tests the database rules against a real PostgreSQL (its first lines say how).

## Normal and Ironman saves

Normal and Ironman saves are binary. Paradox does not publish that format: the
file stores numeric codes in place of key names. The page reads these saves
with a code table (`tables/vic3-1.15.3-tokens.json`) that maps the codes to
names. The table was rebuilt from the author's own pair of saves for game
version 1.15.3: a normal save and a `-debug_mode` (text) save of the same
moment, compared value by value.

A game patch can add or renumber codes, so a new patch may need a new table. The page
carries the tables of the three newest game versions in `tables/` and uses the one that
matches the save. If none does, it reads the save with the nearest one and says in the
header that some values may be missing.

In multiplayer saves the page shows a **Country:** list of the player countries
in the save. It starts with the country the save belongs to when it can tell
(from the save's name and flag), otherwise with the first player, and it
remembers the country you pick for the next save you open.

### Contributing a table for a new game version

Open an issue with two saves of the same moment from that game version: a
normal save, and a save made with `-debug_mode` in the launch options (In Steam,
right-click Victoria 3 › **Properties** › **General** › **Launch options**). The
easiest way is to save, quit, add `-debug_mode`, load that save and, without unpausing, save it again
under another name. Debug mode may affect achievements, so you may prefer to do
this on a separate playthrough.

To make the table yourself, run this with the two saves:

```
node --max-old-space-size=8192 tools/learn-tokens.mjs normal.v3 debug.v3
```

It writes `tables/vic3-<version>-tokens.json`. This tool is new and has been tested only on
small made-up saves, so compare the figures of both saves in the page before trusting it.

### Debug (text) saves

Saves made with `-debug_mode` are plain text and work without a table. They are
the fallback when a save is too new for the table. `npm run build -- --no-table`
builds a page without the table that reads text saves only.

## Privacy

Saves and game files are read in your browser and never uploaded. A live match,
if you create or join one, is stored in the project's database (see [Live
matches](#live-matches)). The only other network requests are for the web fonts (loaded from
cdn.jsdelivr.net). The page never writes to your saves or game files. It keeps
the summaries for **Since last save**, your folders and your choices in this browser only.

## Limits

- Binary (normal and Ironman) saves need a code table for their game version; the
  repository has one for 1.15.3 (see above).
- Mods are not supported. Names come from the base game folder, so modded
  goods, buildings or countries may show up under their raw keys or be wrong.
- Folder following needs a Chromium browser such as Chrome or Edge, with the page
  opened directly (not inside a frame). In Firefox and Safari, drag a save in
  instead. The game folder works everywhere through **Choose folder (upload-free)**.
- Wars show the sides and war support only.
- Without the game folder, goods show as "Good #N" and countries as their tags.
- A large save (the 136 MB test save) needs a lot of memory; the design notes estimate about 1 GB.

## Development

```
npm install
npm test        # unit tests (node --test tests/*.test.mjs)
npm run build   # bundles src/ and the code table into dist/index.html
npm run build:text  # same as npm run build -- --no-table: text (debug) saves only
npm run e2e     # end-to-end check of dist/index.html in headless Chromium
```

The e2e test needs Python with Playwright and Chromium, and it needs two fixture
saves that are not in the repo: a text save at
`/mnt/user-data/uploads/debugmode.v3` and a binary save at
`/mnt/user-data/uploads/46b169cc-autosave_exit.v3` (edit the paths at the top of
`tests/e2e.py`). Without them it prints "skip" and does nothing. Run
`npm run build` first. It writes screenshots of the seven views and the map to `/tmp`.
The code tables come from `$OVERSEER_TOKENS` (one file) if set, else the three newest
`tables/vic3-*-tokens.json`. It also
loads the page in a cross-origin sandboxed `<iframe>` (with and without
`allow-same-origin`) to check the framed mode, the self-download, parsing in a
frame and the folder input. With the binary multiplayer save
`/mnt/user-data/uploads/b5a92cb3-autosave_exit.v3` it also checks binary saves
and the **Country:** list, and it builds a `--no-table` page to check the
`-debug_mode` message for binary saves.

### The example campaign

The **See an example** button appears once the repository has `demo/demo.json.gz`. Make it
from a save you are happy to publish (player names are removed), then build:

```
node tools/make-demo.mjs save.v3 --game "C:\Program Files (x86)\Steam\steamapps\common\Victoria 3\game"
```

### Texts and translation

Every text on the page is written in English in `src/` inside `t("…")`, `tn("…", "…", n)` or
`msg("…")`, or in an element with `data-i18n`. Portuguese is in `src/i18n/pt.js`, and a test
fails when a text has no translation.

### Architecture

A save goes through these steps: `src/envelope.js` reads the `SAV01` header and
decides whether it is text (plain, or zipped text) or binary. The bytes go to a
Web Worker (`src/parse.worker.js`); for binary saves `src/binary.js` first turns
the gamestate into text with the code table. The worker parses the text with
[jomini](https://github.com/rakaly/jomini) compiled to WebAssembly. `src/extract.js`
pulls out only what the views need and builds a compact model. The views in
`src/views/` render that model together with a `Names` object from
`src/gamefiles.js`, which holds the localisation and goods list from the game
folder. `src/follow.js` holds the folder-following and game-folder logic
(the game folder comes from a directory handle or from an
`<input webkitdirectory>` file list), independent of the DOM so it can be
unit-tested. `src/map/` turns `map_data/state_regions` and `provinces.png` into a
region raster (decoded once in a second worker, `src/map.worker.js`) and colours it
per metric; `src/views/map.js` draws it. `src/env.js` decides whether folder pickers can be used (not inside a
frame). `build.mjs` uses esbuild to
inline the app, the worker and the WASM into one HTML file. See
`docs/design.md` for the design notes.

## Publishing on GitHub Pages

The workflow in `.github/workflows/pages.yml` runs the tests, builds `dist/index.html` and publishes it on every push to `main`. In the repository go to **Settings → Pages** and set **Source** to **GitHub Actions** once. The site is then at `https://<user>.github.io/<repository>/`.

## License

MIT, see `LICENSE`.
