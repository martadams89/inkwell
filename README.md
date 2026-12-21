<p align="center">
  <img src="web/logo.svg" width="128" height="128" alt="Inkwell logo">
</p>

<h1 align="center">Inkwell</h1>

<p align="center">
  A fast, offline whiteboard with an infinite canvas.<br>
  No account. No cloud. No installer. Open it in a browser or download one file, and draw.
</p>

<p align="center">
  <a href="https://github.com/martadams89/inkwell/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/martadams89/inkwell?color=52796f&label=release"></a>
  <a href="https://github.com/martadams89/inkwell/actions/workflows/build.yml"><img alt="Build" src="https://github.com/martadams89/inkwell/actions/workflows/build.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-52796f"></a>
</p>

<p align="center">
  <img src="docs/board.png" alt="A planning board in Inkwell with shapes, sticky notes and gradient ink" width="900">
</p>

## Use it in your browser

**[martadams89.github.io/inkwell](https://martadams89.github.io/inkwell/)** is the whole app, with nothing to download.

- Boards are kept in your browser's own storage on your device. Nothing is uploaded, and there is no account.
- It works offline after the first visit.
- **Install it** to get its own window and an icon on your taskbar, dock or home screen: use the *Install app* button on the board gallery, the install icon in the address bar (Chrome, Edge), or *Share → Add to Dock / Add to Home Screen* (Safari).
- *Download* on a board saves it as an `.inkwell` file, and *Import board* loads one, so boards move freely between the browser and the desktop apps.

Clearing the site's data in your browser removes its boards, so download the ones you care about.

## Download

| Platform | File | Notes |
| --- | --- | --- |
| **Windows 10 / 11** | [Inkwell-Windows.exe](https://github.com/martadams89/inkwell/releases/latest/download/Inkwell-Windows.exe) | About 1 MB. One file for x64, ARM64 and 32-bit x86. Double-click to run. |
| **macOS, Apple silicon** | [Inkwell-macOS-arm64.zip](https://github.com/martadams89/inkwell/releases/latest/download/Inkwell-macOS-arm64.zip) | Unzip and open `Inkwell.app`. |
| **macOS, Intel** | [Inkwell-macOS-x64.zip](https://github.com/martadams89/inkwell/releases/latest/download/Inkwell-macOS-x64.zip) | Unzip and open `Inkwell.app`. |
| **Linux, any distro** | [Inkwell-Linux-x86_64.AppImage](https://github.com/martadams89/inkwell/releases/latest/download/Inkwell-Linux-x86_64.AppImage) | `chmod +x` and run. An ARM64 AppImage is on the [release page](https://github.com/martadams89/inkwell/releases/latest). |
| **Debian, Ubuntu, Mint, Raspberry Pi OS** | [`.deb`](https://github.com/martadams89/inkwell/releases/latest) for amd64 and arm64 | `sudo apt install ./Inkwell-linux-*.deb` |
| **Fedora, RHEL, openSUSE** | [`.rpm`](https://github.com/martadams89/inkwell/releases/latest) for x86_64 and aarch64 | `sudo dnf install ./Inkwell-linux-*.rpm` or `sudo zypper install` |
| **Arch, Manjaro** | [`.pacman`](https://github.com/martadams89/inkwell/releases/latest) for x86_64 and aarch64 | `sudo pacman -U Inkwell-linux-*.pacman` |
| **Other Linux** | [`.tar.gz`](https://github.com/martadams89/inkwell/releases/latest) | Unpack anywhere and run `inkwell`. |
| **Everything else** | [The browser version](https://martadams89.github.io/inkwell/) | Phones, tablets, Chromebooks, BSD, RISC-V, PowerPC and anything else with a modern browser. |

The exe, the macOS app and the AppImage install nothing: delete the file and it is gone. The Linux packages install and uninstall through your package manager.

Desktop builds cover the CPUs their engines support: x86-64 and ARM64 on every platform, and 32-bit x86 on Windows. There is no Chromium for SPARC, PowerPC, RISC-V or 32-bit ARM Linux to build a desktop app on, so those use the browser version.

<details>
<summary>First launch on macOS and Linux</summary>

**macOS.** The app is not signed with an Apple developer certificate, so Gatekeeper blocks it the first time. Either open *System Settings → Privacy & Security* and choose *Open Anyway*, or clear the quarantine flag yourself:

```sh
xattr -dr com.apple.quarantine /path/to/Inkwell.app
```

**Linux.** AppImages need FUSE. On Ubuntu 22.04 and later that is `sudo apt install libfuse2` (`libfuse2t64` on 24.04). The AppImage runs Chromium without its setuid sandbox, because an AppImage cannot ship one; Inkwell only ever loads its own bundled files.

**Windows.** Uses the WebView2 runtime that ships with Windows 11 and current Windows 10. SmartScreen may warn about an unsigned download; choose *More info → Run anyway*.
</details>

## What it does

- **Infinite canvas.** Scroll to zoom, drag to pan, pinch on touch screens.
- **Ink that feels right.** Pressure-sensitive with a stylus, speed-sensitive with a mouse, smoothed either way.
- **An eraser that rubs out.** It removes only the ink you pass over, at whatever size you set.
- **Hold to snap.** Pause at the end of a stroke and it becomes a clean line, ellipse or rectangle.
- **Shapes, text and sticky notes.** Eight shapes, four typefaces, seven note colours.
- **Special inks.** Gold, silver, rose gold and copper, six gradients that flow along the stroke, and four neon inks that glow.
- **Images.** Paste from the clipboard, drop a file, or pick one.
- **Laser pointer.** A fading trail for presenting. Nothing is saved.
- **Boards that save themselves.** Every change is written to a plain `.inkwell` file in `Documents/Inkwell`, and the gallery shows them all.
- **Export.** PNG with or without the background, or straight to the clipboard.

<p align="center">
  <img src="docs/board-dark.png" alt="A dark board with neon and gradient inks" width="900">
</p>

<p align="center">
  <img src="docs/gallery.png" alt="The board gallery" width="900">
</p>

## Shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `V` | Select | `P` | Pen |
| `H` or hold `Space` | Pan | `M` | Highlighter |
| `E` | Eraser | `S` | Shapes |
| `T` | Text | `N` | Sticky note |
| `I` | Insert image | `L` | Laser pointer |
| `G` | Cycle background: none, dots, grid, lines | `1`–`9` | Quick colours |
| `[` `]` | Thinner / thicker | `Shift` | Square shapes, 15° lines |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo | `Ctrl+C` `V` `D` | Copy, paste, duplicate |
| `Ctrl+0` | Zoom to fit | `Del` | Delete selection |
| `Tab` | Hide the interface | `F11` | Fullscreen |

On macOS use `Cmd` in place of `Ctrl`.

## Your data

Boards live in `Documents/Inkwell` as JSON files with an `.inkwell` extension. Back them up, sync them or put them in git however you like. Deleting a board from the gallery sends it to the Recycle Bin or Trash.

Inkwell makes no network requests. There is no telemetry, no update check and no sign-in. Set the `INKWELL_DIR` environment variable to keep boards somewhere else.

## Importing from Microsoft Whiteboard

If your Microsoft Whiteboard boards sync to OneDrive (work and school accounts keep them in a `Whiteboards` folder as `.whiteboard` files), you can convert them to Inkwell boards. You need [Node.js](https://nodejs.org) and a copy of this repository:

```
node tools/import-whiteboard.js "C:/Users/you/OneDrive - Your Org/Whiteboards"
```

Pass one file or a folder. Boards are written to `Documents/Inkwell` (or `INKWELL_DIR`, or `--out <dir>`) under the same names, and existing boards are left alone unless you add `--overwrite`. The converter works offline and only reads the source files, though OneDrive may download them the first time they are read.

Ink comes across with its colour, width, pressure, highlighter strokes and the rainbow and galaxy effects, and plain text boxes come across as text. Sticky notes, shapes and images are not converted yet; the summary line for each board says how many items were skipped. The file format is undocumented and was worked out from real boards, so a newer Whiteboard version may need changes here.

## How it is built

The whiteboard itself is about 1,300 lines of dependency-free JavaScript in [`web/`](web), drawing to a 2D canvas. Two thin shells wrap it:

| Shell | Used on | Why |
| --- | --- | --- |
| [`host/`](host) — C# and WebView2 | Windows | Windows already ships both the browser engine and a C# compiler, so the result is a single exe of about 1 MB. |
| [`electron/`](electron) — Electron | macOS, Linux | One self-contained app with no system dependencies to chase. |
| none — [`web/`](web) served as static files | Browsers, installed PWA | GitHub Pages hosts it for free; boards go to IndexedDB instead of files. |

Both expose the same handful of file operations to the page and nothing else.

### Build it yourself

**Windows** needs nothing installed. The script uses the C# compiler inside Windows and downloads one pinned, hash-checked Microsoft package (the WebView2 SDK):

```powershell
./build.ps1          # produces dist\Inkwell.exe
```

**macOS and Linux** need Node.js 22 or later:

```sh
npm ci
npm start            # run from source
npm run dist:mac     # or dist:linux
```

To work on the canvas alone, `npm run preview` serves `web/` at `http://127.0.0.1:4173` with boards kept in the browser's local storage. `npm run screenshots` regenerates the images in this README.

Releases are cut by [release-please](https://github.com/googleapis/release-please): merge its release PR and the tag it creates builds all three platforms and attaches them to the release. Commits follow [Conventional Commits](https://www.conventionalcommits.org). Renovate keeps dependencies current.

### Automation

Nothing here needs a person to keep it going:

- **Releases:** [release-please](https://github.com/googleapis/release-please) opens a release PR from Conventional Commits and it merges itself once the builds pass; that tags the version, and the release becomes public only once the build workflow has attached every binary and package.
- **Self-repair:** if a release build fails for a reason outside the code (no runner free, a network blip), it is retried automatically, and a daily sweep rebuilds any release left without downloads.
- **Website:** every change to `web/` on `main` redeploys the browser version to GitHub Pages.
- **Dependencies:** Renovate updates npm packages and GitHub Actions nightly and merges them once all builds pass.

## Contributing

Issues and pull requests are welcome. The canvas code has no build step and no dependencies, and it would be good to keep it that way.

## Licence

[MIT](LICENSE)
