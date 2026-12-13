# Victoria 3 Overseer

A read-only companion for Victoria 3. Open a save and see your country on one
dashboard: economy, states, politics and diplomacy, plus a "Copy brief" button
that makes a Markdown or JSON summary you can paste into an AI chat.

It is a single HTML file (`dist/index.html`) that runs entirely in your browser.

Inspired by [U-LF/Stellaris-Overseer](https://github.com/U-LF/Stellaris-Overseer),
the same idea for Stellaris.

This is an unofficial fan project. It is not affiliated with Paradox
Interactive. Victoria 3 is a trademark of Paradox Interactive AB. No game files
are shipped with this project.

**▶ Open it: https://pedrogasquez.github.io/victoria3overseer/**

![Overview of a Spain campaign in 1857](docs/img/3-overview.png)

## Step by step

**1. Turn on debug saves (once).** In Steam, right-click Victoria 3 › Properties ›
Launch options and add `-debug_mode`. Normal and Ironman saves are binary and
can't be read.

![Step 1: add -debug_mode to the launch options](docs/img/1-debug-mode.png)

**2. Open your save.** Drag a `.v3` file onto the page or click **Open save**. In
Chrome or Edge, **Follow save folder** reloads the newest save on every autosave.

![Step 2: open a save, follow the save folder, add the game folder](docs/img/2-open-your-save.png)

**3. Read the overview.** GDP, weekly balance, debt, population and the alerts
that need attention. Keys 1–6 switch pages.

**4. Add the game folder for real names.** Pick `…\steamapps\common\Victoria 3\game`.
If Chrome refuses a folder under Program Files, use **Choose folder (upload-free)**.

![Step 4: goods, countries and states with their in-game names](docs/img/4-game-folder-names.png)

**5. Dig into a state.** Click a state to see its buildings, levels and weekly
profit.

![Step 5: a state's buildings and profits](docs/img/5-states.png)

**6. Copy a brief for an AI chat.** Pick sections, copy, paste into any AI chat and
ask for advice.

![Step 6: the status brief](docs/img/6-copy-brief.png)

## How to use it

1. Open the page.
2. Drag a `.v3` save onto it, or click **Open save**.

That is enough. Two optional extras:

- **Follow save folder** (Chrome and Edge, page opened directly). Pick your save
  folder, usually `Documents\Paradox Interactive\Victoria 3\save games`. The page
  checks it every 5 seconds and shows the newest `.v3` whenever the game saves. If
  a new save cannot be read, the previous one stays on screen. The folder is
  remembered, and on a later visit you may need to click **Reconnect folder** to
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

Keys `1`–`6` switch views:

1. **Overview**: country name, date, GDP and prestige history, society, government, and a list of things that need attention.
2. **Economy**: where the state's money goes and comes from, market prices, private investment.
3. **States**: your states, with the buildings and employment of the one you select.
4. **Politics**: laws in force, interest groups by clout, and political movements.
5. **Diplomacy**: great powers, pacts, best and worst relations, and wars.
6. **Copy brief**: choose the sections and Markdown or JSON, then copy.

Anything the save does not contain is shown as "not in save" instead of a guess.

Weekly income and expenses are the sums of the save's weekly income and expense
entries. The save does not label those entries, and the same amount can appear in
both (likely money that passes through), so both totals may include pass-through
items. The balance (income minus expenses) is not affected by such an item.

## How to make a debug (text) save

Normal and Ironman saves are binary, and Paradox does not publish that format,
so the public page cannot read them (see the next section). Saves made in debug
mode are plain text.

1. In Steam, right-click Victoria 3 and open **Properties**.
2. Under **General**, find **Launch options** and add `-debug_mode`.
3. Start the game and save as usual.

Debug mode may affect achievements, so you may prefer to use it on a separate
playthrough. If you open a binary save, the page says so and explains this.

## Normal and Ironman saves

The public page (the one on GitHub Pages and in `dist/index.html`) reads text
saves only, so it needs `-debug_mode` as described above.

The code can also read binary saves (normal and Ironman), but only with a code
table that maps the binary format's numeric codes to key names. That table is
not distributed with this project. With a table at
`private/vic3-<version>-tokens.json` (or a path in `OVERSEER_TOKENS`),
`npm run build:private` writes `dist-private/index.html`, which reads binary
saves as well. That page contains the table, so keep it to yourself and do not
publish it. A table matches one game version; if a save comes from another
version, the page still tries to read it and says in the header that some
values may be missing.

In multiplayer saves the page shows a **Country:** list of the player countries
in the save. It starts with the country the save belongs to when it can tell
(from the save's name and flag), otherwise with the first player, and it
remembers the country you pick for the next save you open.

## Privacy

Saves and game files are read in your browser and nothing is uploaded. There is
no server. The only network requests are for the web fonts (loaded from
cdn.jsdelivr.net). The page never writes to your saves or game files.

## Limits

- The public page reads text saves only; binary and Ironman saves need a private
  build with a code table (see above).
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
npm run build   # bundles src/ into dist/index.html (public: no code table)
npm run build:private  # dist-private/index.html with private/vic3-*-tokens.json (never publish)
npm run e2e     # end-to-end check of dist/index.html in headless Chromium
```

The e2e test needs Python with Playwright and Chromium, and it needs two fixture
saves that are not in the repo: a text save at
`/mnt/user-data/uploads/debugmode.v3` and a binary save at
`/mnt/user-data/uploads/46b169cc-autosave_exit.v3` (edit the paths at the top of
`tests/e2e.py`). Without them it prints "skip" and does nothing. Run
`npm run build` first. It writes screenshots of the six views to `/tmp`. It also
loads the page in a cross-origin sandboxed `<iframe>` (with and without
`allow-same-origin`) to check the framed mode, the self-download, parsing in a
frame and the folder input. When `private/vic3-*-tokens.json` and the binary
multiplayer save `/mnt/user-data/uploads/b5a92cb3-autosave_exit.v3` exist, it
also builds the private page and checks binary saves and the **Country:** list.

### Architecture

A save goes through these steps: `src/envelope.js` reads the `SAV01` header and
decides whether it is text (plain, or zipped text) or binary. For text, the
bytes go to a Web Worker (`src/parse.worker.js`) that parses them with
[jomini](https://github.com/rakaly/jomini) compiled to WebAssembly. `src/extract.js`
pulls out only what the views need and builds a compact model. The views in
`src/views/` render that model together with a `Names` object from
`src/gamefiles.js`, which holds the localisation and goods list from the game
folder. `src/follow.js` holds the folder-following and game-folder logic
(the game folder comes from a directory handle or from an
`<input webkitdirectory>` file list), independent of the DOM so it can be
unit-tested. `src/env.js` decides whether folder pickers can be used (not inside a
frame). `build.mjs` uses esbuild to
inline the app, the worker and the WASM into one HTML file. See
`docs/design.md` for the design notes.

## Publishing on GitHub Pages

The workflow in `.github/workflows/pages.yml` runs the tests, builds `dist/index.html` and publishes it on every push to `main`. In the repository go to **Settings → Pages** and set **Source** to **GitHub Actions** once. The site is then at `https://<user>.github.io/<repository>/`.

## License

MIT, see `LICENSE`.
