# EnvSwitch

> Language: **English** · [简体中文](README_CN.md)

**One-click switching for your project's environment settings.** EnvSwitch puts all of a project's `.env` settings files into one clean window, so you can switch between local, test, and live settings with a single click — no folders to dig through, no copy-pasting by hand.

---

## Is this for you?

**EnvSwitch is a good fit if:**
- Your project folder has files like `.env.development`, `.env.local`, `.env.staging`, or `.env.production` and you switch between them often.
- You are tired of opening files and copy-pasting settings, or typing copy commands in a terminal.
- You have ever worried about overwriting the wrong settings, or forgetting which version is currently in `.env`.
- You manage several projects and want all of their settings in one place on your Windows, Mac, or Linux computer (including projects inside WSL on Windows).

**You probably don't need it if:**
- Each project only has one settings file that never changes.
- You only edit settings once in a while and don't mind doing it by hand.

> **One thing to know before you start:** Switching replaces the contents of `.env` with the file you picked, **without making a backup of the old `.env` first**. Keep your own copy of important settings (or save them as another `.env.xxx` file in the same folder) so nothing important is ever lost.

## What you can do with it

| Feature | How it helps you |
|---------|-----------------|
| 📁 **Everything on one screen** | Add as many project folders as you want. Each project gets its own card showing the name and environment currently in use. |
| 🔍 **Peek & compare before switching** | Want to know what a config says or how it differs from what you have now? Click the small eye icon on any row to open a side-by-side comparison: **current `.env` on the left and that `.env.xxx` on the right** (you can switch the right-hand file from its dropdown). Differences line up row by row in red and green. Both sides can be edited directly right there, and nothing is written until you click that side's own **Save .env / 保存 .env.xxx** button (green lines are added, red lines get replaced). |
| ⚡ **Switch with one click** | Every config file in the folder is listed by name. Click the arrow button next to one and it becomes your project's active `.env` right away. |
| 🟢 **Always know what's in use** | A green highlight and an **Active** badge mark the file that matches your current `.env`. If you edited `.env` by hand so it no longer matches any file, no badge is shown — so what you see is always honest. |
| 🔁 **Re-apply any time** | Switch buttons stay available even on the active row. If that config file changed outside EnvSwitch, one click applies the latest version again. |
| 👀 **Keeps itself up to date** | Edit a settings file in another app and EnvSwitch refreshes the card for you. Want it right now? Click the refresh button on one card or the refresh-all button at the top — a small floating confirmation banner pops up to let you know the refresh finished (or if it failed). |
| 🐧 **Works with WSL on Windows** | You can add project folders stored inside WSL just like normal folders. EnvSwitch checks them for changes regularly (every 10 seconds by default, adjustable in **Settings**). |
| ↔️ **Arrange cards your way** | Drag the `⠿` handle on any card to put your most-used projects first. The order is remembered next time you open the app. |
| 🛡️ **Removing is safe** | Clicking **Remove** only takes a project off your EnvSwitch list. It **never deletes any files** in your project folder. |
| 🔄 **Updates built in** | New versions can be downloaded and installed from inside the app with two clicks — no need to hunt for the latest download page. |

## Download and install

Go to the **[Releases page](https://github.com/bynow2code/envswitch/releases)** and download the file for your computer:

- **Windows 10 / 11**
  - Download the `.exe` installer and double-click it.
  - If a blue Windows SmartScreen warning appears, click **More info → Run anyway** (this happens because the app isn't bought a commercial signing certificate).
- **Mac (macOS)**
  - Choose `arm64` if you have an M-series chip (M1/M2/M3/M4…), or `x64` if you have an Intel chip. (Not sure? Click the Apple menu at the top-left → **About This Mac**.)
  - Download the `.dmg` file, open it, and drag **EnvSwitch** into your **Applications** folder.
  - On the very first launch, **right-click EnvSwitch in Finder and choose Open**, then confirm. This one-time step is needed because the app is not signed by an Apple Developer account.
- **Linux**
  - Pick **AppImage** if you want to run it straight away without installing (if double-clicking doesn't open it, right-click the file → **Properties → Permissions** and allow running it as a program).
  - Pick **.deb** if you're on Debian or Ubuntu and prefer installing it normally (double-click and open with your software installer).

## How to use

The app follows your system language automatically (Chinese or English). To pick manually, open **Settings** (gear icon) and set **Language** to **English**, **中文**, or **Auto (system)**. The labels below show the English interface.

### 1. Add your projects

1. Click the **`+`** button at the top-right (**Add project**).
2. In the **Add Project** window, click **Browse…** and select your project's folder — no need to type a path by hand. (Or paste the path if you prefer, including a WSL path like `\\wsl.localhost\Ubuntu\home\you\my-app`.)
3. Click **Add**.

Good to know:
- Pick the main project folder — the one that directly holds the `.env` files.
- Each folder can only be added once. If the folder can't be found or is already in your list, the window tells you right there.
- All `.env.xxx` files in the folder are listed (except `.env` itself). By default `.env.example` is hidden, and you can change this: set the global exclusion list in **Settings → Global excluded env files** (supports exact names or `*` / `?` wildcards, comma-separated), or set per-card extra exclusions via the small filter icon on a card. Rules support exact filenames and wildcards.

### 2. Switch your settings

- On each card, the **Current** section shows what's in `.env` right now: `APP_NAME` (project/app name) and `APP_ENV` (environment name). **Not set** means that item isn't written in `.env`.
- Look through the rows below it — each row is one of your config files (for example `.env.local`, `.env.prod`).
- Click the **arrow button →** on the row you want. EnvSwitch copies that file's settings into `.env`, and the card updates immediately.
- **About the green Active badge:**
  - It appears only when `.env` and that config file have **exactly the same content**. Even a tiny manual edit to `.env` makes them different, so the badge disappears — a reminder that your current `.env` has custom changes.
  - If two files have identical content, the one you switched to last is shown as **Active**.

### 3. Everyday card actions

- **Copy folder location:** Click **Path** on a card header (it turns into **Copied** for a moment).
- **Refresh:** Click the small circular-arrow icon on a card to refresh just that project, or the refresh icon at the top (**Refresh projects**) for all projects.
- **Reorder cards:** Hold and drag the **`⠿`** symbol to move a card up or down in priority.
- **Remove from list:** Click **Remove**, then confirm in **Remove Project**. Your real files stay safe on your computer.

### 4. Settings (gear icon)

Click the **gear icon** (**Settings**) at the top-right. In Settings you can switch the **Language** (Auto / English / 中文) and the **Appearance** theme (Auto / Light / Dark, following your system appearance by default). Changes preview right away; **Cancel** keeps your previous choice and **Save** remembers them. You can also change how often EnvSwitch checks WSL folders for changes (**WSL auto-check interval (ms)**). The default `10000` (10 seconds) works well for most people — lower means checking more often, higher means checking less often. Click **Save** when done.

### 5. Update to a newer version

1. Click the **gear icon** (**Settings**) at the top-right and find **Software Update** near the bottom (when an update is available or downloaded, a small red **!** badge appears on the gear icon to remind you).
2. Click **Check for updates** inside Settings. If a new version is available, click **Download & Update** and wait for the progress bar.
3. Click **Restart & Update**. EnvSwitch closes, installs the update, and opens again.

By default EnvSwitch also quietly checks for updates once when it starts (turn this off with **Check for updates on launch** in Settings). When a new version is found in the background, only the **!** badge on the gear icon lights up — no pop-ups interrupt your work.

Notes for different systems:
- On **Linux `.deb`** installs, your computer may ask for your password to allow the update.
- On **macOS**, keep EnvSwitch in your **Applications** folder. If it's somewhere else, the app will open the download page so you can drag the new version in yourself.

### 6. Where is my information saved?

Your added projects and their order are saved automatically when you close the app. If you ever want to back them up or send logs to the author for help, click the **info icon** (**App info**) at the top-right — you'll find your version number and **Data File** / **Log File** locations with **Copy** buttons next to them.

## Supported computers

- **Windows 10 / 11** (64-bit)
- **macOS** (Apple Silicon M-series and Intel Macs)
- **Linux** (64-bit, AppImage or Debian/Ubuntu `.deb`)

## Common questions

**Will switching lose the settings I have in `.env` right now?**
Yes — it overwrites `.env`. Before you start, keep a spare copy of your current `.env`, or rename a copy to something like `.env.my-backup` in the same folder so it shows up in EnvSwitch as a row you can switch back to at any time.

**Why did the green Active badge disappear?**
Because `.env` was changed by hand so its content no longer matches that file exactly. That's normal — it simply means `.env` currently has your custom edits. Click the arrow on any config row whenever you want to go back to a clean version.

**Does Remove delete my project from my computer?**
Never. It only removes the card from EnvSwitch. Your folder and all its files stay exactly where they are.

**Why is WSL taking a few seconds to notice my changes?**
Changes inside WSL folders are checked on a timer rather than instantly (every 10 seconds by default). Click **Refresh project** on that card if you want to check immediately.

## License

Free and open source under the [MIT License](LICENSE).
