# EnvSwitch

> Language: **English** · [简体中文](README_CN.md)

**One-click switching for your project's environment settings.** EnvSwitch puts all of a project's `.env` settings files into one clean window, so you can switch between local, dev, and test settings with a single click — no folders to dig through, no copy-pasting by hand.

---

![EnvSwitch main window — cards showing which environment profile is in use](docs/screenshot.jpg)

## Is this for you?

**EnvSwitch is a good fit if:**
- Your project folder has files like `.env.development`, `.env.local`, `.env.dev`, or `.env.test` and you switch between them often during local development.
- You are tired of opening files and copy-pasting settings, or typing copy commands in a terminal.
- You want to compare two settings files side by side and copy over just the lines you need before switching.
- You manage several projects and want all of their settings in one place on your Windows, Mac, or Linux computer (including projects inside WSL on Windows).

**You probably don't need it if:**
- Each project only has one settings file that never changes.
- You only edit settings once in a while and don't mind doing it by hand.

> **One thing to know before you start:** Switching replaces the contents of `.env` with the file you picked, **without making a backup of the old `.env` first**. Keep your own copy of important settings (or save them as another `.env.xxx` file in the same folder) so nothing important is ever lost.

## What you can do with it

| Feature | How it helps you |
|---------|-----------------|
| 📁 **Everything on one screen** | Add as many project folders as you want. Each project gets its own card showing its name and what's currently inside `.env`. |
| 🔍 **Compare and edit side by side** | Like comparing files in PhpStorm: **current `.env` on the left, a chosen `.env.xxx` on the right**, with code coloring and differences lined up in red and green. Edit either side directly and click **Save** on that side to write it to disk. Arrows between the two panes copy a single difference block left or right; **Copy all to left / Copy all to right** at the top overwrite a whole side (still only after you click Save). |
| ⚡ **Switch with one click** | Click the arrow button next to any config file and its contents become your project's `.env` right away. |
| 🟢 **Always know which profile you picked** | The environment file you last switched to is highlighted green with an **In use** badge while its parsed config entries (key/value pairs) still match `.env` exactly. If you edit `.env` or that profile by hand and the entries differ, the badge disappears — click the eye icon to compare. |
| 🔁 **Re-apply any time** | Switch buttons stay clickable on the row marked **In use**, too. If that config file changed outside EnvSwitch, one click applies it again. |
| 🏷️ **Rename cards without touching folders** | Click a project's name to give its card a friendlier label (up to 20 characters, no duplicates). The real folder name on disk stays unchanged. |
| 🙈 **Hide files you don't want to see** | By default `.env.example` is hidden. You can change the global exclusion list in **Settings**, or click the small funnel icon on a card to add extra rules just for that project. |
| 👀 **Keeps itself up to date** | Edit a settings file in another app and EnvSwitch refreshes the card for you. Manual refreshes, copying a path, and removing a card all show a small pop-up banner at the top telling you whether it succeeded or failed. |
| 🐧 **Works with WSL on Windows** | You can add project folders stored inside WSL just like normal folders. EnvSwitch checks them for changes regularly (every 10 seconds by default, adjustable in **Settings**). |
| ↔️ **Arrange cards your way** | Drag the `⠿` handle on any card to put your most-used projects first. The order is remembered next time you open the app. |
| 🛡️ **Removing is safe** | Clicking the trash icon only takes a project off your EnvSwitch list. It **never deletes any files** in your project folder. |
| 🔄 **Updates built in** | New versions can be downloaded and installed from inside the app — no need to hunt for the latest download page. |

## Download and install

Go to the **[Releases page](https://github.com/bynow2code/envswitch/releases)** and download the file for your computer:

- **Windows 10 / 11**: download `EnvSwitch-x.x.x-Setup.exe` and double-click it to install.
- **Mac (macOS)**:
  - Choose `arm64` if you have an Apple M-series chip (M1/M2/M3/M4…), or `x64` if you have an Intel chip. (Not sure? Click the Apple menu at the top-left → **About This Mac**.)
  - Download the `.dmg` file, open it, and drag **EnvSwitch** into your **Applications** folder.
- **Linux**:
  - Pick **AppImage** if you want to run it straight away without installing (if double-clicking doesn't open it, right-click the file → **Properties → Permissions** and allow running it as a program).
  - Pick **.deb** if you're on Debian / Ubuntu / Deepin and prefer installing it normally (double-click and open with your software installer).
  - Pick **.rpm** if you're on Fedora / RHEL / CentOS / openSUSE (install with your software installer, or run `sudo dnf install ./EnvSwitch-x.x.x-x86_64.rpm` in Terminal).
  - Pick **Flatpak** (`.flatpak` single-file bundle) if you prefer sandboxed apps (requires [Flatpak](https://flatpak.org/setup/) and a [Flathub](https://flathub.org/setup) remote so it can pull the Freedesktop runtime on first install).
    - Install with: `flatpak install --user ./EnvSwitch-x.x.x-x86_64.flatpak`, then find EnvSwitch in your app launcher or run `flatpak run com.envswitch.app`.
    - Flatpak notes:
      - Flatpak runs in a sandbox and keeps its own settings/data in `~/.var/app/com.envswitch.app/` — it does **not** share project cards with `.deb`/`.rpm` versions of EnvSwitch on the same machine.
      - Because the app folder is read-only inside the sandbox, in-app auto-update is turned off. To upgrade, download the new `.flatpak` from Releases and run `flatpak install --user` again (your settings stay intact). The app can only read/write project folders inside your **home directory**.

## First launch: "Unknown developer" or "cannot be opened"?

EnvSwitch is published directly on GitHub Releases rather than through an app store, and hasn't bought a paid Apple or Microsoft developer signing certificate. Because of that, your computer adds one extra safety confirmation the first time you open it.

**You only need to allow it once.** After that, opening EnvSwitch normally and installing updates through its built-in updater won't be blocked again.

### macOS: go to Privacy & Security and click "Open Anyway"

If double-clicking shows a message like *"EnvSwitch cannot be opened because the developer cannot be verified"* or *"Apple could not verify…"*:

1. Click **Done** (or **Cancel**) on the warning — **do not** click "Move to Bin / Trash".
2. Open **System Settings** from the Apple menu () at the top-left of your screen, then click **Privacy & Security** in the sidebar.
3. Scroll down to the **Security** section near the bottom. You will see a message saying EnvSwitch was blocked from opening — click **Open Anyway** next to it.
4. Click **Open** in the dialog that pops up (your Mac may ask for your password or Touch ID).

> **Important for macOS 15 (Sequoia) and newer:** right-clicking EnvSwitch and choosing **Open** **no longer bypasses this warning**. You must go through **System Settings → Privacy & Security → Open Anyway** above.
>
> (On macOS 14 Sonoma or earlier, right-click → **Open** and confirming once still works.)

### Windows: click "More info → Run anyway" on the blue SmartScreen screen

If a blue screen saying **"Windows protected your PC"** pops up while installing:

1. Click **More info**.
2. Click the **Run anyway** button that appears. Windows will then continue installing normally.

### Optional macOS Terminal command (most people don't need this)

If you'd rather clear macOS's "downloaded from the internet" quarantine flag from the command line (the steps above are usually easier), open the **Terminal** app, paste this line, and press **Enter** (assuming you put EnvSwitch in the Applications folder as described above):

```bash
xattr -dr com.apple.quarantine /Applications/EnvSwitch.app
```

After it finishes, double-click EnvSwitch in Applications as usual. If the folder path isn't `/Applications`, drag the **EnvSwitch** icon from Finder directly into the Terminal window right after `xattr -dr com.apple.quarantine ` — it fills in the full path for you.

## How to use

The app follows your system language automatically (Chinese or English). To pick manually, open **Settings** (gear icon) and set **Language** to **English**, **中文**, or **Auto (system)**. The labels below show the English interface.

### 1. Add your projects

1. Click the **`+`** button at the top-left of the window (**Add project**).
2. In the **Add Project** window, click **Browse…** and select your project's folder — no need to type a path by hand. (Or paste the path if you prefer, including a WSL path like `\\wsl.localhost\Ubuntu\home\you\my-app`.)
3. Click **Add**.

Good to know:
- Pick the main project folder — the one that directly holds the `.env` files.
- Each folder can only be added once. If the folder can't be found or is already in your list, the window tells you right there.
- All `.env.xxx` files in the folder are listed (except `.env` itself). By default `.env.example` is hidden:
  - **Global rules**: in **Settings → Global excluded env files**, write one rule per line (or separate them with commas). Leave the box completely empty to exclude nothing.
  - **Rules for one card only**: click the small funnel icon on the card header and add extra rules on top of the global ones. The funnel icon turns blue when a card has its own rules.
  - Both boxes support exact filenames (like `.env.example`) and simple wildcards: `*` matches any text (e.g. `.env.*.local`) and `?` matches one character (e.g. `.env.test?`).

### 2. Switch your settings

- On each card, the **`.env`** panel at the top shows `APP_NAME` (application name) and `APP_ENV` (environment name) read from your current `.env`. **Not set** means that item isn't written in `.env`.
- Below it, each row is one of your config files (for example `.env.local`, `.env.dev`, `.env.test`).
- Click the **arrow button →** on the row you want. EnvSwitch copies that file's settings into `.env`, marks that row green with **In use**, and shows a brief confirmation at the top of the window.
- **In use** means that profile was the last one selected and its parsed config entries (key/value pairs) still match the current `.env` (the selection survives restarting the app; comments, whitespace and key order are ignored). If you later edit `.env` by hand, click the eye icon on a config row to see the real line-by-line difference.

### 3. Compare and edit side by side

Click the **eye icon** on the `.env.xxx` row you want to compare to open the **Compare & Edit** window (left is current `.env`, right is that row's file).

Want to edit `.env` by itself — especially when a project has no `.env.xxx` files at all (or doesn't even have a `.env` yet)? Click the small **pencil icon** on the card's `.env` panel header to open a single-pane `.env` editor. Nothing is written until you click **Save** (and if `.env` didn't exist, saving creates it).

Inside the comparison window:
- **Left side** is always your current `.env`. **Right side** is the selected `.env.xxx` — switch it any time using the dropdown in the right pane's header.
- Lines are colored like in a code editor (keys, values, comments), and added/removed/changed lines are highlighted in green and red.
- **Change one difference block:** click the small **`→`** or **`←`** arrow in the narrow middle column next to a difference to copy just that block into the other side.
- **Overwrite a whole side:** click **Copy all to left** or **Copy all to right** at the top. This only replaces what's shown on screen — nothing touches your files yet.
- **Save to disk:** each side has its own **Save** button. Clicking **Save** on the left writes `.env`; clicking **Save** on the right writes that `.env.xxx` file. Edits you haven't saved are marked **Unsaved changes**, and EnvSwitch asks before letting you close or switch away and lose them.

### 4. Everyday card actions

Hover over the small icons on a card to see what each one does:

- **Rename:** click the project's name itself to rename the card (up to 20 characters, can't duplicate an existing card name — only the display name changes, not your folder on disk).
- **Reorder cards:** hold and drag the **`⠿`** handle on the far right of the card header.
- **Refresh:** click the circular-arrow icon on a card to refresh just that project, or the refresh icon at the top-left (**Refresh projects**) to refresh all projects.
- **Copy folder location:** click the **folder icon** on the card header. It briefly turns into a checkmark and a banner at the top confirms the path was copied.
- **Extra exclusions for this card:** click the **funnel icon** to hide specific config files on this card only.
- **Remove from list:** click the **trash icon**, then confirm in **Remove Project**. Your real files stay safe on your computer.

### 5. Settings (gear icon)

Click the **gear icon** (**Settings**) at the top-left. Everything is in one scrolling panel with a **`×`** close button at the top-right (or press **Esc**). **There is no Save button — changes are saved and take effect automatically** (language, theme and the auto-update switch apply the moment you pick them; text boxes such as WSL interval and global exclusions apply when you click outside them or press Enter):

- **App info (top of Settings):** version number, plus the locations of your **Data File** and **Log File** with one-click **Copy** buttons — handy if you ever want to back up your settings or send logs to the author for help.
- **Language:** Auto (follow system) / English / 中文.
- **Appearance:** Auto (follow system light/dark) / Light / Dark. Selecting one switches and remembers the theme right away.
- **WSL auto-check interval (ms):** how often WSL folders are checked for changes. Default `10000` (10 seconds) works well for most people.
- **Global excluded env files:** which `.env.xxx` filenames are hidden from all cards (default `.env.example`).
- **Software update:** check, download, and restart to install updates, plus the **Check for updates on launch** switch (on by default).

### 6. Update to a newer version

1. Click the **gear icon** (**Settings**) and scroll to **Software Update** (when an update is available or downloaded, a small red **!** badge appears on the gear icon to remind you).
2. Click **Check for updates**. If a new version is found, click **Download & Update** and wait for the progress bar.
3. Click **Restart & Update** (or follow the on-screen install prompt). EnvSwitch closes, installs the update, and opens again.

By default EnvSwitch also quietly checks for updates once when it starts (turn this off with **Check for updates on launch**). Background checks never interrupt you with pop-ups — only the **!** badge on the gear icon lights up.

Notes for different systems:
- On **Linux `.deb` / `.rpm`** installs, your computer will ask for your password (or show an authorization prompt) to install the package. The app window stays responsive while it installs, and closes and reopens automatically once done.
- On **macOS**, keep EnvSwitch in your **Applications** folder. Auto-update downloads the new version, verifies its checksum, replaces the app, and clears the quarantine flag so macOS doesn't block the updated app again. If it can't replace the app in place (for example it's running from Downloads), it will offer the manual download page instead.

## Supported computers

- **Windows 10 / 11** (64-bit)
- **macOS** (Apple Silicon M-series and Intel Macs)
- **Linux** (64-bit, AppImage, Debian/Ubuntu/Deepin `.deb`, Fedora/RHEL/openSUSE `.rpm`, or Flatpak)

## Common questions

**Will switching lose the settings I have in `.env` right now?**
Yes — it overwrites `.env`. Before you start, keep a spare copy of your current `.env`, or copy it in the same project folder and rename the copy to something like `.env.my-backup` (any `.env.` name shows up in the list) so you can switch back to it at any time.

**Why is no file marked "In use" on a card?**
You haven't switched profiles on that card yet (for example right after first adding the folder). Click the arrow on whichever config you want to use and the badge will appear. If you rename or exclude that file later, the badge may also not be shown on the list.

**Why does a file no longer say "In use" after I edited `.env` by hand?**
**In use** means the selected profile's parsed config entries (key/value pairs) match the current `.env` exactly (comments, whitespace and key order are ignored). Editing either side so the entries differ removes the badge; click the **eye icon** to see the differences, or click the arrow to re-apply a clean copy.

**Does Remove delete my project from my computer?**
Never. It only removes the card from EnvSwitch. Your folder and all its files stay exactly where they are.

**Why is WSL taking a few seconds to notice my changes?**
Changes inside WSL folders are checked on a timer rather than instantly (every 10 seconds by default). Click the **refresh icon** on that card if you want to check immediately.

## License

Free and open source under the [MIT License](LICENSE).
