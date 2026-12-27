# Visual Pinball X in the browser, with PPUC

**Play it: <https://ppuc.github.io/vpinball-web/>**

[Visual Pinball X](https://github.com/vpinball/vpinball) runs in a web browser: the vpinball
project builds a WebAssembly version of it and publishes it on GitHub Pages. This repository
does the same, with the plugin of [PPUC](https://github.com/PPUC/ppuc) (Pinball Power-Up
Controller) built in, so tables with a PPUC game play in the browser.

VPX's web version loads no plugins at run time: every plugin is linked into it when it is
built. A PPUC table therefore needs this build; VPX's own web page plays it without its PPUC
game.

This repository holds no source code of either project, only a small script added to the page. Its CI fetches vpinball and ppuc with
git at the revisions in [`pins.env`](pins.env) and builds them, as vpinball's own CI builds its
web version.

## Playing

### Browsers

- **Chrome and Edge** play and save into the table folder.
- **Firefox** (version 134 or newer; played with Firefox 162) plays the same tables, with
  scoreboard, PUP videos and sound, but saves as downloads (see *Saving*).
- **Safari** is not tested.

The page needs a 64-bit WebAssembly build and threads, so older browsers do not start it.

### The first start

Open <https://ppuc.github.io/vpinball-web/>.

- **Download:** about 70 MB the first time. Later starts come from the browser's cache.
- **One automatic reload:** the page reloads itself once on the first visit. That reload
  switches on what the page needs for threads (cross-origin isolation, added by its service
  worker). This is expected.

### After an update: reload by hand

The service worker keeps the page's files in the browser's cache. When a new version has been
deployed, a normal reload can still start the old one.

- **Reload past the cache:** **Shift+Cmd+R** on macOS, **Shift+Ctrl+R** on Windows and Linux.
- **Still the old version:** remove the site's data (the padlock in the address bar → *Clear
  cookies and site data* in Firefox, *Site settings → Delete data* in Chrome), then open the
  page again. VPX's settings are reset with it.

`build.json` beside the page names the vpinball and ppuc revisions it was built from:
<https://ppuc.github.io/vpinball-web/build.json>.

### Opening a table

No table is included. Tables and their media belong to their authors.

- **Open table folder:** pick the folder of the table. That is the `.vpx` with everything the
  author publishes beside it:
  - for a PPUC table its `ppuc` folder, `<table>.ppuc.yaml` and `<table>.ini`;
  - its `.directb2s`;
  - its `pupvideos`, `altsound` or `pinmame` folders, if it has them.
- **Open table file:** a `.vpx`, or a `.vpxz` or `.zip` of the whole table folder.
- **Drag and drop:** a folder or a file onto the page does the same.

Nothing is uploaded: the browser reads the files on your computer. It holds them in memory
while the table runs, PUP videos included, so a table with many videos needs a lot of free
memory.

### Rules from a config tool project

For working on a PPUC game's rules: the table comes from its folder, the rules from the project (a
git checkout made with the [config tool](https://github.com/PPUC/PPUC-Config-Tool)).

1. **PPUC rules from a project…**: pick the project's folder, or the folder it is in.
2. Open the table as above. The rules of the variant whose game is in the table's `ppuc` folder
   replace the table's.

- **Both folders stay as they are**: the rules are replaced in the browser's memory. Nothing is
  uploaded.
- **Only the rules** come from the project. Wiring, scoreboard and media are the table's, so
  export the table again after changing those.
- **Chrome and Edge** look for changed rules every two seconds while the page is open; the next
  start of the table plays them. Firefox reads the project once, when you pick it.
- **After leaving a table** the page loads again: **PPUC rules again** takes the same folder
  without choosing it (Chrome and Edge).
- The console says which rules are in use (`PPUC rules: ...`).

### Playing a game

When the folder holds one table or more, VPX may show them for you to pick from: **Left and
Right Shift** go through them, **Enter** starts one.

The table starts in attract mode. Keys as in VPX:

- **5** inserts a coin, **1** starts a game.
- **Left and Right Shift** are the flippers, **Enter** launches the ball.
- **F12** opens VPX's in-game menu, **Esc** leaves the table.

PPUC is on, like VPX's own B2S, PUP and AltSound. To switch it off, put `Enable = 0` under
`[Plugin.PPUC]` in the table's `<table>.ini` or in **Edit settings (VPinballX.ini)**, which is
there after a table has started once.

### Saving

- **Chrome and Edge** write high scores, NVRAM and table settings back into the table folder
  you opened.
- **Firefox** and Safari cannot write to a folder. They offer each changed file as a download
  instead; save it into the table folder yourself to keep it.
- **A table opened as a file** keeps its changes only until the page is closed.

VPX's own settings are kept in every browser.

### When something goes wrong

VPX and PPUC write their log to the browser's console. The page takes the keyboard while a
table runs, so open it from the menu:

- **Firefox:** *Tools → Browser Tools → Web Developer Tools*, tab *Console*.
- **Chrome and Edge:** *View → Developer → JavaScript Console*.

Open it before loading the table, then load it: the start's messages are the useful ones.
`Game name not found` for a PPUC table means PPUC was not on: reload past the cache (see
*After an update*). Warnings about textures that are "not compressed" or "Corrupted file", and
missing `ledcontrol.vbs` or `GlobalPlugIn.vbs`, are harmless.

## How it is built

[`tools/build.sh`](tools/build.sh):

1. `fetch` clones vpinball (`VPINBALL_REPO` at `VPINBALL_SHA`, with its history, which VPX's
   version number counts) and ppuc (`PPUC_REPO` at `PPUC_SHA`) into `work/`.
2. `build` runs ppuc's `platforms/wasm/wasm64/build-vpinball.sh` with `VPINBALL_SOURCE_DIR`
   pointing at that vpinball checkout. ppuc builds its plugin with Emscripten, copies VPX's
   sources and configures VPX with its
   `vpinball-ppuc.cmake`, which lists PPUC in `VPX_EXTRA_STATIC_PLUGINS`. VPX's own
   `platforms/wasm-wasm64/external.sh` builds VPX's web dependencies.
3. `stage` copies the web folder into `site/` as vpinball's CI stages its own, with
   `index.html`, the licences and `build.json` (the revisions built). It adds two scripts to
   VPX's page:
   - [`web/ppuc-enable.js`](web/ppuc-enable.js) switches PPUC on. VPX leaves plugins from outside
     its tree off by default. A value already set in `VPinballX.ini` stays.
   - [`web/ppuc-rules.js`](web/ppuc-rules.js) takes a PPUC game's rules from a project folder.

   They use functions of VPX's page (`startPlayer()` and `importFiles()` among them); when a new
   vpinball no longer has them they do nothing and say so in the console.

`VPX_EXTRA_STATIC_PLUGINS` is VPX's generic way to link plugins from outside its tree into its
web build (vpinball/vpinball#4721).

Emscripten is the version vpinball's CI installs (`tools/build.sh emscripten`); the fetch warns
when ppuc's plugin pins another.

To build locally, with emsdk at that version:

```sh
source <emsdk>/emsdk_env.sh
tools/build.sh
cd site && python3 -m http.server 8000   # http://localhost:8000/
```

The page needs `localhost` or `https://` for its service worker (`sw.js`), which adds the
cross-origin isolation headers threads need; opening `index.html` as a file does not work.

## CI and Pages

[`.github/workflows/vpinball-web.yml`](.github/workflows/vpinball-web.yml) mirrors vpinball's
`build-wasm` and `deploy-wasm`:

- Emscripten is cached by version, VPX's web dependencies under vpinball's own key (a hash of
  its `platforms/config.sh` and `platforms/wasm-wasm64/external.sh`), saved after a successful
  build and not from pull requests.
- Build errors become annotations, readable on the run's page without a sign-in.
- The web folder is uploaded as the artifact `vpinball-web-ppuc` on every run.
- A push to `main` deploys it to this repository's Pages when Pages is set up: **Settings →
  Pages → Source: GitHub Actions**, and the repository variable `DEPLOY_WASM_PAGES` set to
  `true` (**Settings → Secrets and variables → Actions → Variables**), as vpinball does it.

## Setting up the repository on GitHub

The repository is meant to be `PPUC/vpinball-web`; the page is then
`https://ppuc.github.io/vpinball-web/`.

1. The pins must exist on GitHub: push ppuc first, so `PPUC_SHA` can be fetched.
2. Create `PPUC/vpinball-web` (with a licence file at most, which `main` is then rebased on),
   and push `main` to it. The first run builds VPX's web dependencies without a cache,
   which takes long; it deploys nothing yet.
3. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
4. **Settings → Secrets and variables → Actions → Variables:** `DEPLOY_WASM_PAGES` = `true`.
5. **Actions → vpinball-web → Run workflow** on `main` (or push again): this run deploys.

## Moving the pins

The pins move by hand, with a canary that says when they can:

- Every Monday (and on **Run workflow** with *latest*), CI builds vpinball `master` and ppuc
  `main` instead of the pins and deploys nothing. If it builds, a notice on the run gives the
  command for that pair; if not, the annotations say what broke.
- `tools/bump-pins.sh` (newest `master` and `main`) or `tools/bump-pins.sh <vpinball sha>
  <ppuc sha>` writes the pins. Build, try a PPUC table, commit `pins.env` and push: that
  deploys.

A build only tells that it links. Whether a table still plays is checked by playing one, so
the deployed page does not follow vpinball and ppuc automatically.
