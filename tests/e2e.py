"""End-to-end check of the built page (dist/index.html) in headless Chromium.

Run: npm run build && npm run e2e   (needs Python Playwright + chromium; skips without the test saves)
dist/index.html is the default build, with the code table from tables/.

A. Open the real debug save via #file, screenshot all seven views (/tmp/t6-view-N.png), no page errors.
B. Open the binary (normal) Spain save: it is read, Kingdom of Spain, no Country select.
C. Folder following with a stub showDirectoryPicker (fake directory handles served from the same saves):
   follow → newest loads; a newer broken save → message, previous save stays, not re-parsed on the
   next poll; game folder → names re-render without re-parsing (view, state and brief choices kept);
   permission lost → "Reconnect folders"; a cancelled/refused game picker → upload-free fallback hint.
D. No File System Access API: folder buttons hidden, note, upload-free game folder input offered.
E. Inside a cross-origin sandboxed <iframe> (like a Claude artifact), with and without
   allow-same-origin: Follow hidden, framed note + working "Download this page", a save still
   parses (WASM in the blob worker), and <input webkitdirectory> reads a temp game folder.
F. Binary saves on dist/index.html: the start hint names the table's game version; the binary UK
   multiplayer save → United Kingdom with a coloured flag, "Country:" select, switch to Prussia
   and back without re-parsing, choice remembered across a reload; Spain binary → no select; a save
   from another game version → header warning. Screenshots /tmp/bin-e2e-*.png.
G. A --no-table build (built here into a temp file): a binary save shows the -debug_mode message.
H. Map view (key 7): without the game folder → the add-folder card; the UK binary save + the real game
   folder fixture via #gamedir → map drawn in a worker (timed), metrics switched (legend changes),
   hover → tooltip with the state name, click → States view with that state selected, Fit/World and
   zoom buttons, re-render on country switch without re-decoding; Spain too. Screenshots /tmp/map-e2e-*.png.
"""
import io
import os
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PAGE = Path(os.environ.get("E2E_PAGE") or ROOT / "dist" / "index.html").resolve().as_uri()  # E2E_PAGE: run against another build
SAVE = "/mnt/user-data/uploads/debugmode.v3"
BINARY = "/mnt/user-data/uploads/46b169cc-autosave_exit.v3"
UK = "/mnt/user-data/uploads/b5a92cb3-autosave_exit.v3"
GAME = "/tmp/shots/game/game"  # the user's real game files (read-only fixture, not in the repository)
FAKE = "src:"
PARENT = "http://parent.test/"  # two different origins, both served by page.route (no server)
FRAMED = "http://overseer.test/index.html"  # stub files backed by File objects from a hidden <input type=file> (no network)

INIT = r"""
(() => {
  // Count saves sent to the parser worker (to prove names re-render without re-parsing).
  window.__parses = 0;
  const W = window.Worker;
  window.Worker = class extends W {
    postMessage(...a) { window.__parses++; return super.postMessage(...a); }
  };
  // Stub File System Access API: the picker returns whatever the test put in __pick[id].
  window.__pick = {};
  window.showDirectoryPicker = async (opts) => {
    const d = window.__pick[opts?.id];
    if (!d) throw new DOMException("cancelled", "AbortError");
    return d;
  };
  window.__src = {};
  window.__file = (name, src, lastModified) => {
    const h = { kind: "file", name, lastModified, reads: 0,
      async getFile() {
        h.reads++;
        const b = typeof src === "string" && src.startsWith("src:") ? __src[src.slice(4)] : new Blob([src]);
        return new File([b], name, { lastModified: h.lastModified });
      } };
    return h;
  };
  window.__dir = (name, children = []) => {
    const d = { kind: "directory", name, children, perm: "granted",
      async queryPermission() { return d.perm; },
      async requestPermission() { d.perm = "granted"; return d.perm; },
      async *values() { for (const c of d.children) yield c; },
      async getDirectoryHandle(n) {
        const c = d.children.find((x) => x.kind === "directory" && x.name === n);
        if (!c) throw new DOMException(n, "NotFoundError");
        return c;
      } };
    return d;
  };
})();
"""


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("ok -", msg)


def new_page(browser, errors):
    page = browser.new_page(viewport={"width": 1400, "height": 1000})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())  # fonts are blocked in this sandbox
    page.add_init_script(INIT)
    page.goto(PAGE)
    return page


def provide_sources(page):
    """Hand the real saves to the stub handles through a hidden file input."""
    page.evaluate("""() => { const i = document.createElement("input");
      i.type = "file"; i.multiple = true; i.id = "__srcin"; i.hidden = true; document.body.append(i); }""")
    page.set_input_files("#__srcin", [SAVE, BINARY])
    page.evaluate("""() => { const [a, b] = document.querySelector("#__srcin").files;
      __src["debug.v3"] = a; __src["binary.v3"] = b; }""")


def make_game_folder():
    """A temp 'Victoria 3' folder: game/localization/english (+ replace/) and game/common/goods."""
    root = Path(tempfile.mkdtemp(prefix="v3game-")) / "Victoria 3"
    eng = root / "game" / "localization" / "english"
    (eng / "replace").mkdir(parents=True)
    goods_dir = root / "game" / "common" / "goods"
    goods_dir.mkdir(parents=True)
    (root / "game" / "gfx").mkdir(parents=True)
    (goods_dir / "00_goods.txt").write_text("\n".join(f"g{i} = {{\n cost = {10 + i}\n}}" for i in range(80)))
    (eng / "test_l_english.yml").write_text("\ufeffl_english:\n" + "\n".join(f' g{i}:0 "Test Good {i}"' for i in range(80)), encoding="utf-8")
    (eng / "replace" / "r_l_english.yml").write_text('l_english:\n g0:0 "Test Good Replaced"\n')
    (root / "game" / "gfx" / "x.dds").write_bytes(b"\0" * 64)
    return root


def framed_run(browser, html, sandbox, gamedir):
    """The built page in a sandboxed iframe on another origin, as a Claude artifact runs it."""
    tag = "with allow-same-origin" if "allow-same-origin" in sandbox else "without allow-same-origin"
    ctx = browser.new_context(viewport={"width": 1400, "height": 1000}, accept_downloads=True)
    page = ctx.new_page()
    frame_errors = []
    page.on("pageerror", lambda e: frame_errors.append(str(e)))
    page.on("console", lambda m: frame_errors.append(m.text)
            if m.type == "error" and "jsdelivr" not in m.text and "ERR_FAILED" not in m.text else None)
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
    page.route(PARENT, lambda r: r.fulfill(content_type="text/html", body=(
        f'<!DOCTYPE html><title>parent</title><iframe id="f" sandbox="{sandbox}" src="{FRAMED}" '
        'style="width:1380px;height:960px;border:0"></iframe>')))
    page.route(FRAMED, lambda r: r.fulfill(content_type="text/html", body=html))
    page.goto(PARENT)
    frame = page.wait_for_selector("#f").content_frame()
    frame.wait_for_selector("#start .drop")
    origin = frame.evaluate("self.origin")  # "null" = opaque origin (sandbox without allow-same-origin)
    blob = frame.evaluate("URL.createObjectURL(new Blob(['x']))")
    print(f"   [{tag}] frame self.origin={origin!r}, blob URL={blob[:40]!r}")
    check(origin == ("http://overseer.test" if "allow-same-origin" in sandbox else "null"),
          f"[{tag}] sandbox applied (origin {origin!r})")
    check(frame.evaluate("window.top !== window"), f"[{tag}] page runs framed")
    check(frame.is_hidden('#start [data-act="follow"]') and frame.is_hidden('#start [data-act="game"]'),
          f"[{tag}] Follow save folder and the picker game button are hidden in a frame")
    note = frame.text_content(".framed")
    check(frame.is_visible(".framed") and "open that file in Chrome or Edge" in note,
          f"[{tag}] framed note shown: {note!r}")
    check(frame.is_hidden(".nofs") and frame.is_visible('#start [data-act="gameinput"]'),
          f"[{tag}] upload-free game input offered, no Firefox/Safari note")
    frame.click('#start [data-act="gamehelp"]')
    frame.wait_for_selector("#gamehelp:not([hidden])")
    check(frame.is_visible("#gh-input") and frame.is_hidden("#gamehelp [data-picker-only]")
          and frame.is_hidden('#start [data-act="game"]'),
          f"[{tag}] framed help card shows only option A (no option B, no Game folder button)")
    page.screenshot(path=f"/tmp/friction-framed-{'so' if 'same-origin' in sandbox else 'opaque'}.png")
    page.keyboard.press("Escape")
    frame.wait_for_selector("#gamehelp", state="hidden")
    page.screenshot(path=f"/tmp/t6-framed-start-{'so' if 'same-origin' in sandbox else 'opaque'}.png")
    with page.expect_download() as dl:
        frame.click('.framed [data-act="download"]')
    d = dl.value
    saved = Path(d.path()).read_text(encoding="utf-8")
    check(d.suggested_filename == "victoria3-overseer.html" and saved.startswith("<!DOCTYPE html>")
          and '<div id="app" hidden' in saved and '<div id="nav"></div>' in saved and len(saved) > 0.95 * len(html),
          f"[{tag}] Download this page → {d.suggested_filename} ({len(saved)} chars, untouched start screen)")

    t0 = time.time()
    frame.set_input_files("#file", SAVE)
    frame.wait_for_function("""() => !document.querySelector('#app').hidden ||
        /Could not read|binary/.test(document.querySelector('#busy').textContent)""", timeout=180000)
    busy = frame.text_content("#busy")
    title = frame.text_content("#cname") if frame.is_visible("#app") else ""
    print(f"   [{tag}] parse result after {time.time() - t0:.1f}s: title={title!r} busy={busy!r}")
    check("Spain" in title, f"[{tag}] save parsed by WASM in the blob worker inside the frame")
    check(frame.is_visible('#app [data-act="download"]') and frame.is_hidden('#app [data-act="follow"]'),
          f"[{tag}] header offers Download page, no Follow folder")

    frame.set_input_files("#gamedir", str(gamedir))
    frame.wait_for_function("document.querySelector('#live').innerText.includes('names from game files')", timeout=30000)
    frame.click('#nav a[data-i="2"]')
    v2 = frame.inner_html("#v2")
    check("Test Good" in v2 and "Good #" not in v2, f"[{tag}] <input webkitdirectory> game folder names the goods")
    check(frame.is_hidden("#err"), f"[{tag}] no game-folder warning (both parts found)")
    page.screenshot(path=f"/tmp/t6-framed-{'so' if 'same-origin' in sandbox else 'opaque'}.png")
    check(not frame_errors, f"[{tag}] no errors in the frame {frame_errors}")
    ctx.close()


def main():
    if not (os.path.exists(SAVE) and os.path.exists(BINARY)):
        print("skip: test saves not found")
        return 0
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ---------- A. open the real save, seven views ----------
        page = new_page(browser, errors)
        check(page.is_visible('#start [data-act="follow"]'), "Follow save folder shown when showDirectoryPicker exists")
        check(not page.is_visible(".nofs"), "Firefox/Safari note hidden in Chromium")
        page.set_input_files("#file", SAVE)
        page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
        title = page.text_content("#cname")
        check("Spain" in title, f"overview shows Spain ({title!r})")
        kick = page.text_content("#app .kick")
        check(" · v1." in kick and "not in save" not in kick, f"kicker shows the version: {kick!r}")
        live = page.inner_text("#live")
        check("LOADED SAVE" in live and "debugmode.v3" in live, f"live box: {live!r}")
        check(page.eval_on_selector_all("#nav a", "as => as.length") == 7, "seven views in the nav")
        for i in range(1, 8):
            page.keyboard.press(str(i))
            page.wait_for_selector(f"#v{i}.on")
            page.screenshot(path=f"/tmp/t6-view-{i}.png", full_page=True)
        check(len(page.inner_html("#v6")) > 100, "brief view rendered")
        page.keyboard.press("1")

        # ---------- B. binary (normal) save: read with the code table ----------
        page.evaluate("document.querySelector('#cname').textContent = ''")
        page.set_input_files("#file", BINARY)
        page.wait_for_function("document.querySelector('#cname').textContent === 'Kingdom of Spain'", timeout=120000)
        check(page.is_hidden("#err") and page.is_hidden("#cpick"), "binary Spain save read: no error, no Country select")
        check("46b169cc-autosave_exit.v3" in page.inner_text("#live"), "live box names the binary save")
        page.screenshot(path="/tmp/t6-binary.png")
        page.close()

        # ---------- C. folder following (stub handles) ----------
        page = new_page(browser, errors)
        provide_sources(page)
        page.evaluate(f"""() => {{
          window.__saves = __dir("save games", [
            __file("old.v3", "{FAKE}binary.v3", 1000),
            __file("debugmode.v3", "{FAKE}debug.v3", 2000),
            __file("notes.txt", "x", 9999),
          ]);
          __pick.v3saves = __saves;
        }}""")
        page.click('#start [data-act="follow"]')
        page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
        page.wait_for_function("document.querySelector('#live').innerText.includes('FOLLOWING THE NEWEST SAVE')")
        live = page.inner_text("#live")
        check("debugmode.v3" in live, f"following loads the newest .v3: {live!r}")
        check(page.evaluate("__parses") == 1, "older save in the folder was not parsed")

        # a newer save that cannot be read (broken zip): message, previous save stays, no retry loop
        page.evaluate("""() => __saves.children.push(__file("autosave.v3", "SAV0103ffff\\nnot a zip", 3000))""")
        page.wait_for_selector("#err:not([hidden])", timeout=20000)
        err = page.text_content("#err")
        check("Could not read autosave.v3" in err and "last good save stays" in err, f"followed broken save → message: {err!r}")
        check(page.text_content("#cname") == title and "debugmode.v3" in page.inner_text("#live"),
              "followed failure keeps the last good save on screen")
        n = page.evaluate("__parses")
        check(n == 2, f"broken save parsed once ({n})")
        time.sleep(6.5)  # one more poll
        check(page.evaluate("__parses") == n, "the same broken (name, lastModified) is not parsed again")

        # game folder: a wrong folder → clear error, no names claim, no last-good-save sentence
        before = page.inner_html("#v2")
        page.evaluate("""() => { __pick.v3game = __dir("Documents", [__dir("game", [__dir("gfx")]), __file("a.txt", "x", 1)]); }""")
        page.click('#app [data-act="game"]')
        page.wait_for_function("document.querySelector('#err').textContent.includes(\"doesn't look like the Victoria 3 folder\")")
        err = page.text_content("#err")
        check("steamapps/common/Victoria 3" in err and "last good save" not in err, f"wrong game folder: {err!r}")
        check("names from game files" not in page.inner_text("#live"), "no names claim after a wrong folder")

        # partial folder (goods only) → loads, says localisation is missing, still no names claim
        goods = "\n".join(f"g{i} = {{\n cost = {10 + i}\n}}" for i in range(80))
        page.evaluate("""(goods) => { __pick.v3game = __dir("game", [
            __dir("common", [__dir("goods", [__file("00_goods.txt", goods, 1)])])]); }""", goods)
        page.click('#app [data-act="game"]')
        page.wait_for_function("document.querySelector('#err').textContent.includes('localization/english was not found')")
        check("names from game files" not in page.inner_text("#live"), "goods-only folder: no names claim")
        check("last good save" not in page.text_content("#err"), "game-file warning has no last-good-save sentence")

        # a cancelled / refused game-folder picker (AbortError) → hint + upload-free fallback offered
        page.evaluate("() => { delete __pick.v3game; }")
        check(page.is_hidden('#app [data-act="gameinput"]'), "upload-free game input hidden while the picker works")
        page.click('#app [data-act="game"]')
        page.wait_for_selector("#gamehelp:not([hidden])")
        check(page.is_hidden("#err") or "Program Files" not in page.text_content("#err"),
              "AbortError from the game picker → help card, not the red banner")
        check(page.is_visible('#app [data-act="gameinput"]'), "AbortError from the game picker → upload-free fallback offered")
        page.keyboard.press("Escape")
        page.wait_for_selector("#gamehelp", state="hidden")
        title_attr = page.get_attribute('#app [data-act="gameinput"]', "title")
        check("Nothing is uploaded" in title_attr, "fallback tooltip says nothing is uploaded")

        # UI choices that must survive a re-render: selected state, brief sections and format
        page.keyboard.press("3")
        second = page.eval_on_selector_all("#v3 tr.click", "rs => rs[2].dataset.id")
        page.click(f'#v3 tr.click[data-id="{second}"]')
        page.keyboard.press("6")
        page.uncheck('#v6 [data-s="economy"]')
        page.check('#v6 input[name="bfmt"][value="json"]')
        page.keyboard.press("2")

        # full game folder (many files): visible progress with a count, names re-render without re-parsing
        loc = "l_english:\n" + "\n".join(f' g{i}:0 "Test Good {i}"' for i in range(80))
        page.evaluate("""([goods, loc]) => {
          const english = [__file("test_l_english.yml", loc, 1)];
          for (let i = 0; i < 60; i++) english.push(__file(`x${i}_l_english.yml`, `l_english:\\n x${i}:0 "X"\\n`, 1));
          __pick.v3game = __dir("Victoria 3", [__dir("game", [
            __dir("localization", [__dir("english", english)]),
            __dir("common", [__dir("goods", [__file("00_goods.txt", goods, 1)])]),
          ])]);
          window.__notes = [];
          new MutationObserver(() => __notes.push(document.querySelector("#hnote").textContent))
            .observe(document.querySelector("#hnote"), { childList: true, characterData: true, subtree: true });
        }""", [goods, loc])
        page.click('#app [data-act="game"]')
        page.wait_for_function("document.querySelector('#live').innerText.includes('names from game files')")
        notes = page.evaluate("__notes")
        check(page.is_visible("#hnote") and any("Reading game files… 62/62" == t for t in notes)
              and any(t.startswith("Reading game files… ") and t != "Reading game files… 62/62" for t in notes),
              f"visible progress with a count in the header: {notes}")
        check(page.is_hidden("#err"), "full game folder clears the earlier game-folder warning")
        after = page.inner_html("#v2")
        check("Good #" in before and "Test Good" in after, "goods named from the game folder")
        check(page.evaluate("__parses") == n, "names re-rendered without re-parsing")
        check(page.is_visible("#v2.on"), "current view kept across the re-render")
        check(page.get_attribute("#v3 tr.sel", "data-id") == second, "selected state kept across the re-render")
        check(not page.is_checked('#v6 [data-s="economy"]') and page.is_checked('#v6 [data-s="overview"]')
              and page.is_checked('#v6 input[name="bfmt"][value="json"]'), "brief sections and format kept")
        brief = page.input_value("#v6 [data-brief]")
        check(brief.lstrip().startswith("{") and '"economy"' not in brief and '"overview"' in brief,
              "brief text follows the kept choices")
        page.keyboard.press("2")
        page.screenshot(path="/tmp/t6-follow-names.png")
        page.keyboard.press("1")

        # permission lost → polling stops, "Reconnect folders"; the click resumes following
        page.evaluate("() => { __saves.perm = 'prompt'; }")
        page.wait_for_selector('#app [data-act="reconnect"]:not([hidden])', timeout=15000)
        check("Lost access" in page.text_content("#err"), "permission loss message")
        live = page.inner_text("#live")
        check("LOADED SAVE" in live and "FOLLOWING" not in live, f"live box after loss: {live!r}")
        page.screenshot(path="/tmp/t6-reconnect.png")
        page.click('#app [data-act="reconnect"]')
        page.wait_for_function("document.querySelector('#live').innerText.includes('FOLLOWING THE NEWEST SAVE')")
        check(page.is_hidden('#app [data-act="reconnect"]'), "reconnect resumes following")
        check(page.text_content("#cname") == title, "still Spain after reconnect")
        page.close()

        # ---------- D. no File System Access API (Firefox/Safari) ----------
        page = browser.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
        page.add_init_script("delete window.showDirectoryPicker; delete Window.prototype.showDirectoryPicker;")
        page.goto(PAGE)
        check(page.is_hidden('#start [data-act="follow"]') and page.is_hidden('#start [data-act="game"]'),
              "folder buttons hidden without showDirectoryPicker")
        note = page.text_content(".nofs")
        check(page.is_visible(".nofs") and "Firefox/Safari: drag a save in instead" in note, f"note: {note!r}")
        check(page.is_visible('#start [data-act="gameinput"]') and page.is_visible(".gnote"),
              "upload-free game folder input offered without the picker")
        check(page.is_hidden(".framed"), "framed note hidden at top level")
        page.close()

        # ---------- D2. the picker throws SecurityError → treated as "not allowed here" ----------
        page = new_page(browser, errors)
        page.evaluate("""() => { window.showDirectoryPicker = async () => {
          throw new DOMException("Cross origin sub frames aren't allowed to show a file picker.", "SecurityError"); }; }""")
        page.click('#start [data-act="follow"]')
        page.wait_for_selector(".framed:not([hidden])")
        check(page.is_hidden('#start [data-act="follow"]') and page.is_visible('.framed [data-act="download"]')
              and page.is_visible('#start [data-act="gameinput"]'),
              "SecurityError from the picker → Follow hidden, framed note + download, upload-free input")
        page.close()

        # ---------- E. inside a cross-origin sandboxed iframe ----------
        html = (ROOT / "dist" / "index.html").read_bytes()
        gamedir = make_game_folder()
        for sandbox in ["allow-scripts allow-downloads allow-same-origin", "allow-scripts allow-downloads"]:
            framed_run(browser, html, sandbox, gamedir)

        # ---------- F. binary saves, multiplayer select ----------
        binary_run(browser, errors)

        # ---------- G. --no-table build: binary save → -debug_mode message ----------
        no_table_run(browser, errors)

        # ---------- H. map view ----------
        map_run(browser, errors)

        # ---------- I. game-folder help card; J. hash routing and remembered view ----------
        help_run(browser, errors)
        route_run(browser, errors)
        restore_run(browser, errors)
        browser.close()

    check(not errors, f"no page errors {errors}")
    return 0


def patched_version_save(src, old=b"1.15.3", new=b"1.15.9"):
    """Copy of a zipped binary save whose meta version string is changed (same length) → temp file."""
    data = Path(src).read_bytes()
    pk = data.index(b"PK\x03\x04")
    zin = zipfile.ZipFile(io.BytesIO(data[pk:]))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            body = zin.read(info.filename)
            if info.filename == "gamestate":
                i = body.index(old)
                assert i < 4096, "version string not in meta_data"
                body = body[:i] + new + body[i + len(old):]
            zout.writestr(info.filename, body)
    path = Path(tempfile.mkdtemp(prefix="v3ver-")) / "other-version.v3"
    path.write_bytes(data[:pk] + out.getvalue())
    return str(path)


def no_table_run(browser, errors):
    out = Path(tempfile.mkdtemp(prefix="v3notable-")) / "index.html"
    subprocess.run(["node", "build.mjs", "--no-table", "--out", str(out)], cwd=ROOT, check=True)
    page = browser.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
    page.goto(out.as_uri())
    hint = page.text_content("#savehint")
    check("-debug_mode" in hint and "Ironman" not in hint, f"--no-table build: text-saves hint: {hint!r}")
    page.set_input_files("#file", BINARY)
    page.wait_for_function("/binary save/.test(document.querySelector('#busy').textContent)", timeout=60000)
    busy = page.text_content("#busy")
    check("-debug_mode" in busy and page.is_hidden("#app"), f"--no-table build: binary save → debug message: {busy!r}")
    page.screenshot(path="/tmp/bin-e2e-no-table.png")
    page.close()


def binary_run(browser, errors):
    if not os.path.exists(UK):
        print("skip F: UK binary save not found")
        return
    ctx = browser.new_context(viewport={"width": 1400, "height": 1000})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
    page.add_init_script(INIT)
    page.goto(PAGE)
    hint = page.text_content("#savehint")
    check("Normal, Ironman and debug saves all work" in hint and "1.15.3" in hint, f"start hint: {hint!r}")
    check("read from your save" in page.text_content("#start .dateline"), "subtitle: read from your save")

    t0 = time.time()
    page.set_input_files("#file", UK)
    page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
    print(f"   UK binary save shown after {time.time() - t0:.1f}s")
    check(page.text_content("#cname") == "United Kingdom", f"overview shows United Kingdom ({page.text_content('#cname')!r})")
    check(page.is_visible("#cpick") and page.input_value("#country") == "1", "Country select shown, United Kingdom (1) selected")
    opts = page.eval_on_selector_all("#country option", "os => os.map(o => [o.value, o.textContent])")
    check(len(opts) >= 10 and any(v == "6" for v, _ in opts), f"select lists the player countries ({len(opts)}): {opts[:3]}…")
    check(page.is_hidden("#hwarn"), "no version warning (table matches the save)")
    f = page.evaluate("""() => { const s = document.querySelector('#flag').style;
        return [s.getPropertyValue('--f1'), s.getPropertyValue('--f2'), s.getPropertyValue('--f3')]; }""")
    check(all(c.startswith("#") for c in f) and len(set(f)) == 3, f"UK flag has three colours, not ink: {f}")
    gdp_uk = page.inner_text("#v1")
    page.screenshot(path="/tmp/bin-e2e-uk.png")
    n = page.evaluate("__parses")

    page.select_option("#country", "6")
    page.wait_for_function("document.querySelector('#cname').textContent !== 'United Kingdom'")
    title = page.text_content("#cname")
    check(title in ("PRU", "Prussia"), f"switched to Prussia: {title!r}")
    check(page.inner_text("#v1") != gdp_uk, "overview re-rendered with Prussia's data")
    check(page.evaluate("__parses") == n, "switching countries does not re-parse")
    page.keyboard.press("3")
    page.screenshot(path="/tmp/bin-e2e-prussia-states.png")
    page.keyboard.press("1")
    page.screenshot(path="/tmp/bin-e2e-prussia.png")

    # reload: the remembered choice (localStorage) is preferred on the next load
    page.reload()
    page.set_input_files("#file", UK)
    page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
    check(page.input_value("#country") == "6" and page.text_content("#cname") in ("PRU", "Prussia"),
          "after a reload the remembered country (Prussia) is shown")
    page.select_option("#country", "1")
    page.wait_for_function("document.querySelector('#cname').textContent === 'United Kingdom'")
    check(page.input_value("#country") == "1", "switched back to United Kingdom")
    page.screenshot(path="/tmp/bin-e2e-uk-back.png")

    # Spain binary save: single player, no select
    page.set_input_files("#file", BINARY)
    page.wait_for_function("document.querySelector('#cname').textContent === 'Kingdom of Spain'", timeout=120000)
    check(page.is_hidden("#cpick"), "single-player binary save: no Country select")
    check(page.is_hidden("#err"), "Spain binary save read without error")
    page.screenshot(path="/tmp/bin-e2e-spain.png")

    # a save from another game version → header warning
    other = patched_version_save(UK)
    page.set_input_files("#file", other)
    page.wait_for_selector("#hwarn:not([hidden])", timeout=120000)
    warn = page.text_content("#hwarn")
    check("1.15.9" in warn and "1.15.3" in warn and "some values may be missing" in warn, f"version warning: {warn!r}")
    page.screenshot(path="/tmp/bin-e2e-warning.png")
    ctx.close()


def help_run(browser, errors):
    page = new_page(browser, errors)
    page.evaluate("""() => { window.__clip = null;
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__clip = t; } }, configurable: true }); }""")
    check(page.is_hidden("#gamehelp"), "help card hidden at first")
    page.click('#start [data-act="game"]')  # stub picker: AbortError
    page.wait_for_selector("#gamehelp:not([hidden])")
    title = page.text_content("#gh-title")
    check(title == "Chrome won't open folders inside Program Files", f"help card title: {title!r}")
    check(page.is_visible("#gh-input") and page.is_visible("#gamehelp [data-picker-only]"), "both options shown after AbortError")
    body = page.inner_text("#gamehelp")
    check("map_data" in body and "common\\goods" in body and "localization\\english" in body and "Vic3Overseer" in body
          and "nothing leaves your computer" in body, "option B names the three folders; option A says nothing leaves")
    check(page.evaluate("document.activeElement.id") == "gh-input", "focus moved to the card's first button")
    check(page.get_attribute("#gamehelp .card", "role") == "dialog", "role=dialog")
    small = page.evaluate("""() => [...document.querySelectorAll('#gamehelp button')].filter(b => b.offsetHeight < 40).map(b => b.id)""")
    check(not small, f"all card buttons at least 40px high {small}")
    check(page.is_hidden("#err") or "Program Files" not in page.text_content("#err"), "not the red error banner")
    page.screenshot(path="/tmp/friction-help-start.png")
    page.click("#gh-copy")
    page.wait_for_function("document.querySelector('#gh-copied').textContent === 'Copied'")
    check(page.evaluate("__clip") == "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Victoria 3\\game", "Copy path writes the default Steam path")
    page.evaluate("""() => { navigator.clipboard.writeText = async () => { throw new Error("denied"); }; }""")
    page.click("#gh-copy")
    page.wait_for_function("document.querySelector('#gh-copied').textContent.startsWith('Could not copy')")
    check(True, "clipboard failure is reported, not thrown")
    # modal: Tab from body stays inside, keys 1-7 do nothing behind it, the page behind is inert
    page.evaluate("document.activeElement.blur()")
    for _ in range(8):
        page.keyboard.press("Tab")
        check(page.evaluate("!!document.activeElement.closest('#gamehelp')"), "Tab stays inside the card") if _ in (0, 7) else None
    page.evaluate("document.activeElement.blur()")
    page.keyboard.press("Shift+Tab")
    check(page.evaluate("!!document.activeElement.closest('#gamehelp')"), "Shift+Tab from body stays inside the card")
    check(page.evaluate("document.querySelector('#start').inert && document.querySelector('#app').inert"), "page behind the card is inert")
    page.keyboard.press("Escape")
    page.wait_for_selector("#gamehelp", state="hidden")
    check(page.evaluate("document.activeElement.dataset.act") == "game", "Escape closes the card; focus returns to the opener")
    # a plain Cancel (picker closes after > 1.5 s): inline hint and fallback only; the second one in a row opens the card
    page.evaluate("""() => { window.showDirectoryPicker = () => new Promise((_, rej) =>
      setTimeout(() => rej(new DOMException("cancelled", "AbortError")), 1700)); }""")
    page.click('#start [data-act="game"]')
    page.wait_for_selector("#start .ghint:not([hidden])", timeout=5000)
    check(page.is_hidden("#gamehelp") and page.is_visible('#start [data-act="gameinput"]'),
          "slow Cancel: no card, upload-free button and inline hint shown")
    page.click('#start [data-act="game"]')
    page.wait_for_selector("#gamehelp:not([hidden])", timeout=5000)
    check(True, "second consecutive Cancel opens the card")
    page.keyboard.press("Escape")
    page.evaluate("""() => { window.showDirectoryPicker = async () => { throw new DOMException("c", "AbortError"); }; }""")
    # keys 1-7 are ignored while the card is open (checked with a save on screen below)
    # reachable from the link; option A opens the webkitdirectory input
    page.click('#start [data-act="gamehelp"]')
    page.wait_for_selector("#gamehelp:not([hidden])")
    with page.expect_file_chooser() as fc:
        page.click("#gh-input")
    check(fc.value.is_multiple(), "Choose folder (upload-free) opens the directory input's chooser")
    check(page.is_hidden("#gamehelp"), "the card closes after option A")
    page.click('#start [data-act="gamehelp"]')
    page.click("#gh-close")
    check(page.is_hidden("#gamehelp"), "Close button closes the card")
    page.close()

    # with a save on screen: the header link, and an AbortError, show the card; the map card has the link too
    page = new_page(browser, errors)
    page.set_input_files("#file", SAVE)
    page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
    page.click('#app [data-act="game"]')
    page.wait_for_selector("#gamehelp:not([hidden])")
    check(page.is_hidden("#err"), "with a save shown, the AbortError card does not use the error banner")
    page.keyboard.press("5")
    check(page.is_visible("#v1.on"), "keys 1-7 are ignored while the card is open")
    page.screenshot(path="/tmp/friction-help-app.png")
    page.keyboard.press("Escape")
    page.click('#app .lnks [data-act="gamehelp"]')
    check(page.is_visible("#gamehelp"), "header link 'Where is my game folder?' opens the card")
    page.keyboard.press("Escape")
    page.keyboard.press("7")
    page.click('#v7 [data-act="gamehelp"]')
    check(page.is_visible("#gamehelp"), "the Map view's add-folder card has the link too")
    page.close()


FAKE_IDB = r"""
(() => {
  // In-memory IndexedDB: __stored = {saves, game} (set by the test, then __ready resolves) holds the "remembered" handles.
  let go; window.__ready = new Promise((r) => { go = r; }); window.__go = go; window.__stored = {};
  indexedDB.open = () => {
    const req = {};
    setTimeout(() => {
      req.result = { createObjectStore() {}, close() {}, transaction() {
        const tx = {}; const r = {};
        tx.objectStore = () => ({
          get(k) { __ready.then(() => { r.result = __stored[k]; tx.oncomplete(); }); return r; },
          put(v, k) { __stored[k] = v; setTimeout(() => tx.oncomplete()); return r; } });
        return tx; } };
      req.onsuccess();
    });
    return req;
  };
})();
"""


def restore_run(browser, errors):
    """Remembered folders on a new visit: granted → newest save loads by itself; 'prompt' → Reconnect folders."""
    for perm in ["granted", "prompt"]:
        page = browser.new_page(viewport={"width": 1400, "height": 1000})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
        page.add_init_script(INIT)
        page.add_init_script(FAKE_IDB)
        page.goto(PAGE)
        provide_sources(page)
        page.evaluate("""(perm) => {
          const saves = __dir("save games", [__file("old.v3", "src:binary.v3", 1000), __file("debugmode.v3", "src:debug.v3", 2000)]);
          saves.perm = perm;
          __stored.saves = saves; __stored.game = null; __go();
        }""", perm)
        if perm == "granted":
            page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
            check("debugmode.v3" in page.inner_text("#live") and "FOLLOWING THE NEWEST SAVE" in page.inner_text("#live"),
                  "restore: granted folder → the newest save loads automatically")
            check(page.is_hidden('#app [data-act="reconnect"]'), "restore: no Reconnect button when granted")
        else:
            page.wait_for_selector('#start [data-act="reconnect"]:not([hidden])', timeout=10000)
            check(page.is_hidden("#app") and "reconnect folders" in page.inner_text("#start").lower(),
                  "restore: permission 'prompt' → Reconnect folders shown, nothing loaded")
            page.click('#start [data-act="reconnect"]')
            page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
            check(page.is_hidden('#app [data-act="reconnect"]'), "restore: Reconnect click loads the newest save")
        page.close()


def route_run(browser, errors):
    ctx = browser.new_context(viewport={"width": 1400, "height": 1000})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
    page.goto(PAGE + "#map")
    page.evaluate("localStorage.clear()")
    page.set_input_files("#file", SAVE)
    page.wait_for_selector("#app:not([hidden]) #v7.on", timeout=120000)
    check("Add your game folder" in page.inner_text("#v7"), "#map opens the Map view (add-folder card without game files)")
    hist = page.evaluate("history.length")
    page.keyboard.press("2")
    page.wait_for_selector("#v2.on")
    check(page.evaluate("location.hash") == "#economy", "switching to Economy sets #economy")
    page.click('#nav a[data-i="4"]')
    check(page.evaluate("location.hash") == "#politics" and page.evaluate("history.length") == hist
          and page.evaluate("scrollY") == 0, "nav click sets #politics (no history entry, no scroll)")
    page.evaluate("location.hash = '#brief'")
    page.wait_for_selector("#v6.on")
    check(page.evaluate("location.hash") == "#brief", "hashchange shows the named view")
    page.keyboard.press("2")
    page.reload()
    page.set_input_files("#file", SAVE)
    page.wait_for_selector("#app:not([hidden]) #v2.on", timeout=120000)
    check(page.evaluate("location.hash") == "#economy", "reload keeps #economy")
    page.keyboard.press("3")
    page.goto(PAGE)  # no hash: the remembered view (States) opens
    page.set_input_files("#file", SAVE)
    page.wait_for_selector("#app:not([hidden]) #v3.on", timeout=120000)
    check(page.evaluate("location.hash") == "#states", "no hash: the remembered view opens and is written to the address")
    page.goto(PAGE + "#diplomacy")
    page.set_input_files("#file", SAVE)
    page.wait_for_selector("#app:not([hidden]) #v5.on", timeout=120000)
    check(True, "hash wins over the remembered view")
    page.goto(PAGE + "#nonsense")
    page.set_input_files("#file", SAVE)
    page.wait_for_selector("#app:not([hidden]) #v5.on", timeout=120000)
    check(True, "unknown hash falls back to the remembered view")
    page.screenshot(path="/tmp/friction-route.png")
    ctx.close()


def map_hover_state(page):
    """Move over the canvas on a grid until the tooltip names a state with a value; → (x, y, text)."""
    box = page.locator("#mcanvas").bounding_box()
    for fy in [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7]:
        for fx in [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7]:
            x, y = box["x"] + box["width"] * fx, box["y"] + box["height"] * fy
            page.mouse.move(x, y)
            if page.is_visible("#mtip"):
                t = page.text_content("#mtip")
                if " · " in t and ("pops" in t or "%" in t or "levels" in t or "not in save" in t):
                    return x, y, t
    return None


def map_run(browser, errors):
    if not (os.path.exists(UK) and os.path.exists(GAME)):
        print("skip H: UK save or game folder fixture not found")
        return
    ctx = browser.new_context(viewport={"width": 1400, "height": 1000})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
    page.add_init_script(INIT)
    page.goto(PAGE)
    page.evaluate("localStorage.clear()")
    page.set_input_files("#file", UK)
    page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
    page.keyboard.press("7")
    page.wait_for_selector("#v7.on")
    v7 = page.inner_text("#v7")
    check("Add your game folder" in v7 and "nothing is uploaded" in v7, f"map without game files → add-folder card: {v7[:90]!r}")
    check(page.is_visible('#v7 [data-act="game"]'), "the card offers the Add game folder button")
    page.screenshot(path="/tmp/map-e2e-nofolder.png")

    t0 = time.time()
    page.set_input_files("#gamedir", GAME)
    page.wait_for_selector("#v7 #mcanvas", timeout=60000)
    wall = time.time() - t0
    ms = int(page.get_attribute("#v7", "data-map-ms"))
    print(f"   map: game folder read + map drawn after {wall:.1f}s; worker decode+raster {ms} ms")
    check(ms < 2500, f"provinces.png → full-resolution raster in the worker in < 2.5 s ({ms} ms)")
    check("names from game files" in page.inner_text("#live"), "names loaded from the same folder")
    page.wait_for_timeout(300)
    note = page.text_content("#mnote")
    check("main group" in note, f"UK: Fit my states fits the main group: {note!r}")
    leg = page.inner_text("#mlegend")
    check("pops" in leg and leg.count("–") >= 3, f"population legend: unit and class ranges: {leg!r}")
    swatches = page.eval_on_selector_all("#mlegend .sw:not(.hatch):not(.dots)", "s => s.map(x => x.style.background)")
    check(len(swatches) >= 5 and len(set(swatches)) == len(swatches), f"population: {len(swatches)} distinct class swatches")
    check(int(page.get_attribute("#mwrap", "data-labels")) >= 5, f"state names drawn at Fit ({page.get_attribute('#mwrap', 'data-labels')})")
    wrap = page.locator("#mwrap").bounding_box()
    card = page.locator("#v7 .mapcard").bounding_box()
    check(wrap["width"] > card["width"] - 40 and 0.55 * 1000 <= wrap["height"] <= 0.65 * 1000,
          f"canvas fills the card width at ~60% of the viewport height ({wrap['width']:.0f}×{wrap['height']:.0f})")
    page.mouse.move(10, 10)
    page.screenshot(path="/tmp/map-e2e-uk-pop.png")

    hit = map_hover_state(page)
    check(hit is not None, f"hover over the British Isles shows a state tooltip: {hit and hit[2]!r}")
    x, y, tip = hit
    name = tip.split(" · ")[0]
    page.select_option("#mmetric", "radicals")
    leg2 = page.inner_text("#mlegend")
    check("% of population" in leg2 and leg2 != leg, f"radicals legend: {leg2!r}")
    page.mouse.move(10, 10)
    page.wait_for_timeout(100)
    page.screenshot(path="/tmp/map-e2e-uk-radicals.png")
    page.mouse.move(x + 1, y)
    tip2 = page.text_content("#mtip")
    check(tip2.startswith(name) and "Radicals" in tip2, f"tooltip follows the metric: {tip2!r}")
    page.wait_for_timeout(100)
    page.screenshot(path="/tmp/map-e2e-uk-hover.png")
    hover_ms = float(page.get_attribute("#mwrap", "data-hover-ms"))
    check(hover_ms < 10, f"hover redraws only the outline overlay ({hover_ms} ms)")
    paints = []
    for m in ["pop", "radicals", "pop", "radicals"]:
        page.select_option("#mmetric", m)
        page.wait_for_timeout(80)
        paints.append(int(page.get_attribute("#mwrap", "data-paint-ms")))
    print(f"   map: full frame at {wrap['width']:.0f}×{wrap['height']:.0f}, dpr 1: {paints} ms")
    check(max(paints[1:]) < 60, f"full frame at dpr 1 in {paints} ms")
    page.keyboard.press("1")
    check(page.is_visible("#v1.on"), "keys switch views right after a metric change (select blurred)")
    page.keyboard.press("7")
    page.wait_for_selector("#v7.on")
    page.mouse.click(x, y, button="right")
    page.wait_for_timeout(100)
    check(page.is_visible("#v7.on"), "a right click does not select a state")
    for m in ["unemployed", "loyalists", "infra", "levels", "owner"]:
        page.select_option("#mmetric", m)
        check(len(page.inner_text("#mlegend")) > 5, f"metric {m}: legend {page.inner_text('#mlegend')[:70]!r}")
    page.mouse.move(10, 10)
    page.wait_for_timeout(100)
    page.screenshot(path="/tmp/map-e2e-uk-owner.png")
    page.select_option("#mmetric", "unemployed")
    leg_u = page.inner_text("#mlegend")
    import re
    nums = [float(v) for v in re.findall(r"([0-9.]+)%", leg_u)]
    check(nums and max(nums) <= 100, f"unemployment ≤ 100%: {leg_u!r}")
    check("salaried workforce" in page.text_content("#mnote") + page.inner_text("#mlegend"), "unemployment says its basis")
    page.screenshot(path="/tmp/map-e2e-uk-unemployed.png")

    n = page.evaluate("__parses")
    page.select_option("#mmetric", "radicals")
    page.click('#v7 [data-fit="world"]')
    page.wait_for_timeout(150)
    page.screenshot(path="/tmp/map-e2e-uk-world.png")
    page.click('#v7 [data-z="in"]')
    page.click('#v7 [data-z="out"]')
    box = page.locator("#mcanvas").bounding_box()
    page.click('#v7 [data-fit="mine"]')
    page.wait_for_timeout(100)
    page.mouse.move(x, y)
    page.mouse.wheel(0, -300)
    page.wait_for_timeout(700)
    check(page.is_visible("#mtip") and page.text_content("#mtip").split(" · ")[0] != "",
          f"tooltip refreshed after a wheel zoom: {page.text_content('#mtip')!r}")
    page.click('#v7 [data-fit="world"]')
    page.wait_for_timeout(100)
    page.mouse.move(box["x"] + 300, box["y"] + 200)
    page.mouse.down()
    page.mouse.move(box["x"] + 360, box["y"] + 240, steps=4)
    motion_ms = float(page.get_attribute("#mwrap", "data-motion-ms"))
    page.mouse.up()
    print(f"   map: frame while dragging (last frame transformed): {motion_ms} ms")
    check(motion_ms < 10, f"dragging redraws the last frame with a transform ({motion_ms} ms)")
    check(page.is_visible("#v7.on"), "a drag does not leave the map")
    page.click('#v7 [data-fit="mine"]')
    page.wait_for_timeout(100)

    # click the hovered state → States view with it selected
    page.mouse.move(x, y)
    page.mouse.click(x, y)
    page.wait_for_selector("#v3.on", timeout=5000)
    sel = page.inner_text("#v3 tr.sel")
    det = page.inner_text("#sdet h3")
    check(sel.lower().startswith(name.lower()) and det.lower().startswith(name.lower()), f"click → States view with {name!r} selected ({sel[:40]!r})")
    page.screenshot(path="/tmp/map-e2e-uk-click-states.png")

    # another player country: map re-rendered from the kept raster, no re-parse, no re-decode
    page.select_option("#country", "6")
    page.wait_for_function("document.querySelector('#cname').textContent !== 'United Kingdom'")
    page.keyboard.press("7")
    page.wait_for_selector("#v7.on #mcanvas")
    check(page.evaluate("__parses") == n, "switching country does not re-parse")
    check(page.get_attribute("#v7", "data-map-ms") == str(ms), "switching country keeps the raster (no new decode)")
    page.click('#v7 [data-fit="mine"]')
    page.screenshot(path="/tmp/map-e2e-prussia.png")

    # Spain binary save
    page.set_input_files("#file", BINARY)
    page.wait_for_function("document.querySelector('#cname').textContent === 'Kingdom of Spain'", timeout=120000)
    page.keyboard.press("7")
    page.wait_for_selector("#v7.on #mcanvas")
    page.click('#v7 [data-fit="mine"]')
    page.select_option("#mmetric", "radicals")
    hit = map_hover_state(page)
    check(hit is not None, f"Spain: hover shows a state tooltip: {hit and hit[2]!r}")
    page.mouse.move(10, 10)
    page.wait_for_timeout(100)
    page.screenshot(path="/tmp/map-e2e-spain-radicals.png")
    check(page.is_hidden("#err"), "no error banner")
    ctx.close()

    # dpr 2: the same map, full frames at device resolution
    ctx = browser.new_context(viewport={"width": 1400, "height": 1000}, device_scale_factor=2)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.abort())
    page.goto(PAGE)
    page.set_input_files("#file", BINARY)
    page.wait_for_selector("#app:not([hidden]) #v1.on .card", timeout=120000)
    page.set_input_files("#gamedir", GAME)
    page.keyboard.press("7")
    page.wait_for_selector("#v7.on #mcanvas", timeout=60000)
    page.wait_for_timeout(300)
    paints = []
    for m in ["pop", "radicals", "pop", "radicals"]:
        page.select_option("#mmetric", m)
        page.wait_for_timeout(120)
        paints.append(int(page.get_attribute("#mwrap", "data-paint-ms")))
    w = page.locator("#mwrap").bounding_box()
    print(f"   map: full frame at {w['width']:.0f}×{w['height']:.0f}, dpr 2: {paints} ms")
    cw = page.evaluate("[document.querySelector('#mcanvas').width, document.querySelector('#mwrap').clientWidth]")
    check(cw[0] == cw[1] * 2, f"dpr 2: canvas at device resolution {cw}")
    check(max(paints[1:]) < 150, f"full frame at dpr 2 in {paints} ms")
    page.screenshot(path="/tmp/map-e2e-spain-dpr2.png")
    ctx.close()


if __name__ == "__main__":
    sys.exit(main())
