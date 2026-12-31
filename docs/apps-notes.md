# App Helpers

## 1Password SSH agent

SSH uses the 1Password agent at `~/.1password/agent.sock`, a link to the
1Password socket. `~/.ssh/config` sets it with `IdentityAgent`. Tools that read
`SSH_AUTH_SOCK` instead get the same socket from `~/.zshenv` in shells and from
the `net.aaroncurry.motherbox.ssh-auth-sock` LaunchAgent in GUI apps. That job
runs `launchctl setenv` at login, so an app sees it after it is relaunched.
Check with:

```sh
launchctl getenv SSH_AUTH_SOCK
ssh-add -l
```

`~/.ssh/config` also includes `~/.ssh/1Password/config`, which 1Password
generates from its SSH bookmarks. It pins each bookmarked host to one key, so
SSH offers that key alone instead of trying every key in the agent.

## AgentsView

See [Using the AgentsView archive](agentsview.md) for search, agent integration, reporting and recovery.

Open [AgentsView](http://eradicator.local:28080) from Steel on the home network.
Away from home, use `http://the-eradicator:28080` over Tailscale. The server
answers only to the names in `public_url` and `public_origins`, set by the
chezmoi modifier, and to its IP addresses.
AgentsView listens on all addresses, including loopback for Chrome imports.
Anyone who can reach port 28080, including through Tailscale, can read and
modify the archive without signing in. HTTP traffic on the LAN is unencrypted.

Both personal Macs have the standalone CLI. Steel uses `[remote]` for
supported reads such as `agentsview session search`. For server diagnostics
from Steel, use `agentsview doctor memory --server http://eradicator.local:28080`.
Run collection and maintenance commands on Eradicator.

The personal mini’s `net.aaroncurry.motherbox.agentsview` LaunchAgent keeps
the standalone server running during the login session. Chezmoi installs
`~/.local/bin/agentsview` from the release URL and SHA-256 in
`home/.chezmoiexternal.toml.tmpl`. Keep both values together when upgrading.
Use `agentsview daemon status` on Eradicator to check the server.

### Agent sessions

Eradicator watches local sessions and pulls Steel’s supported session files
over SSH every 15 minutes. The archive keeps its last copy while Steel is
unreachable. Run `agentsview source sync --host steel` on Eradicator to pull
immediately. Check `~/.agentsview/debug.log` for scheduled runs and SSH errors.

AgentsView owns `~/.agentsview/config.toml`, including its private tokens.
The chezmoi modifier in `home/private_dot_agentsview/modify_private_config.toml`
on Eradicator enables local semantic search and Friction Log and
adds the following entry when there are no remote hosts. Keep the
host name stable because it prefixes imported IDs.

```toml
[[remote_hosts]]
host = "steel"
transport = "ssh"
destination = "steel.local"
interval = "15m"
```

### Web conversations

Import official ChatGPT and Claude.ai conversation ZIPs through **Import
conversations**. SSH collection excludes browser imports. Keep the original
exports for recovery.

For live imports, run `~/.local/bin/agentsview source chrome setup` on
Eradicator, then restart the server with
`launchctl kickstart -k gui/$(id -u)/net.aaroncurry.motherbox.agentsview`.
In one Chrome profile, enable Developer mode at `chrome://extensions`,
choose **Load unpacked**, and select
`/Users/aaron/.agentsview/chrome/extension`. Keep Chrome running and signed
in to Claude.ai, ChatGPT, Gemini and Grok. After CLI upgrades, repeat setup and reload the extension.

In **Import conversations → ChatGPT**, save each project URL and include it
alongside regular conversations in **Sync scope**. Claude.ai includes every
accessible organization by default. The browser imports can open tabs.

The `net.aaroncurry.motherbox.agentsview-web` LaunchAgent runs all four
imports in sequence every hour. AgentsView accepts one Chrome sync at a
time. Gemini and Grok use the CLI and have no manual sync button in the UI.
Run `agentsview source import --type gemini-apps --sync` or substitute
`grok-web` for Grok. To start a run and inspect the latest results on Eradicator:

```sh
launchctl kickstart gui/$(id -u)/net.aaroncurry.motherbox.agentsview-web
log show --last 2h --predicate 'eventMessage CONTAINS "motherbox: agentsview"'
```

AgentsView has no schedule of its own for these imports. A site that takes
longer than 10 minutes is stopped so the next hourly run can start.

## Airtable

Get an API token

1. Go to [Airtable Developer Hub](https://airtable.com/create/tokens)
2. Click **Create new token**
3. Name your token and select scopes:
   - `schema.bases:read` (required)
   - `data.records:read` (required)
   - `data.records:write` (optional, for write access)
4. Select which bases/workspaces the token can access
5. Copy the token (shown only once)

## Antigravity

The Antigravity CLI (`agy`) has no native environment-variable config, and its
terminal sandbox blocks `~/.config` by default. On `personal` machines, two
pieces wire up the agent Git and GitHub identity:

- `home/dot_config/zsh/exact_zshrc.d/99-profile.zsh.tmpl` defines an `agy`
  shell function that sets `GIT_CONFIG_GLOBAL` and `GH_CONFIG_DIR` for that
  invocation while leaving the surrounding shell untouched.
- `home/dot_gemini/antigravity-cli/modify_private_settings.json.tmpl` adds
  `read_file(~/.config/git/config_agent)` to `permissions.allow` in
  `~/.gemini/antigravity-cli/settings.json` so sandboxed `git` commands can
  read the agent config. All other settings and permission rules stay intact.
  On non-`personal` profiles, it removes that rule.

The status line script is `~/.gemini/antigravity-cli/statusline.sh`
(`home/dot_gemini/antigravity-cli/executable_statusline.sh`), stacked with the
built-in status line via `modify_private_settings.json.tmpl`. It shows the
model, context usage, git branch, and active git/GitHub identity for the
session.

## Codex

`chezmoi apply` configures Codex after installing the CLI. The managed values
live in `home/.chezmoiscripts/run_onchange_after_46-codex.sh.tmpl`:

- Desktop worktree root: `~/.worktrees/codex`.
- Git and GitHub CLI identity: the agent account on `personal` machines.

The hook calls `scripts/apps/codex/configure.py`, which
uses Codex's [configuration API](https://learn.chatgpt.com/docs/app-server#config-rpc-examples-for-app-settings)
to update individual keys; Codex retains control of the rest of
`~/.codex/config.toml`. The hook reruns when its values or the Python script
change. Start a new Codex session after applying settings.

## Grok Build

Homebrew installs the desktop app from the `grok-build-app` cask. Use
`grok-build` to open a project in the desktop app and `grok` to start a
terminal session. The [Grok Build installer](https://docs.grok.com/build/whats-new#how-to-update)
provides the unified terminal CLI. Check it with `grok --version` (2.x).

`chezmoi apply` writes terminal settings through
`home/.chezmoiscripts/run_onchange_after_47-grok.sh.tmpl`. The hook calls
`scripts/apps/grok/configure.py`, which updates those keys in
`~/.grok/config.toml` and leaves every other setting in place. The hook
reruns when its values or the Python script change. Start a new terminal
session after applying settings.

On `personal` machines the shell uses the agent Git and GitHub identity.
On any other profile the hook removes those two keys.

The status line script is `~/.grok/statusline.sh`
(`home/dot_grok/executable_statusline.sh`). It shows the model, the branch,
and the git user for the session. Ghost prompt text is off.

## Game Mode

Motherbox forces Game Mode off at login using
`xcrun gamepolicyctl game-mode set off`. The user LaunchAgent
`net.aaroncurry.motherbox.game-mode-off` also runs when loaded by the chezmoi
hook. It retries failed commands no more often than every 30 seconds and
exits after success. Nightly maintenance reloads the job if it is missing
from launchd.

This requires full Xcode to be installed and selected with `xcode-select`.
Check the effective state and policy with:

```sh
xcrun gamepolicyctl game-mode status
launchctl print "gui/$(id -u)/net.aaroncurry.motherbox.game-mode-off"
```

Expect Game Mode to be off with a forced-off policy. A successful login job
has a last exit code of `0`; it does not need to remain running. Output and
errors are saved in `~/Library/Logs/motherbox-game-mode-off.log` and
`~/Library/Logs/motherbox-game-mode-off.error.log`.

The override is reported to reset at logout, which is why it is reapplied at
each login. This job does not poll for policy changes after a successful run.
To restore automatic policy for the current session:

```sh
xcrun gamepolicyctl game-mode set auto
```

The next login or explicit reload of the job will force it off again.

## GitHub agent identity

On `personal`-profile machines, Antigravity CLI (`agy`), Claude Code, Codex,
and Grok shell commands act as a separate agent GitHub account: commits,
pushes, PRs, and comments belong to it. A normal terminal acts as `racurry`.
On the `firsthand` profile, agents act as the work account.

The agent account is `despairbots`. Its name and noreply email are defined in
`home/dot_config/git/config_agent`. This file only takes effect when selected
by `GIT_CONFIG_GLOBAL` or explicitly included by another Git config.

Two environment variables—in Claude's settings, in Codex and Grok's
`shell_environment_policy.set`, and in the `agy` shell wrapper—do this:

- `GIT_CONFIG_GLOBAL` loads `~/.config/git/config_agent`, which sets the
  agent's name and email, turns signing off, and sends GitHub traffic over
  HTTPS with `gh` as the credential helper.
- `GH_CONFIG_DIR` points `gh` at `~/.config/gh-agent`, where the agent account
  is the only login.

Each machine needs the agent account signed in once. Use a browser session
where that account is signed in to GitHub:

```sh
GH_CONFIG_DIR=~/.config/gh-agent gh auth login --hostname github.com --git-protocol https --web
```

The agent account can only reach repositories where it is a collaborator.
Check both identities with:

```sh
gh api user --jq .login                                    # racurry
GH_CONFIG_DIR=~/.config/gh-agent gh api user --jq .login   # the agent account
```

## Mail

Copy a `message://` deep link to the selected email. Logic: `scripts/utils/copy-mail-link.applescript` (also wired as a Raycast command).

Add a native right-click / Services entry via an Automator **Quick Action**:

1. Automator > New > **Quick Action**.
2. **Workflow receives** "no input" **in** Mail.app.
3. Add **Run Shell Script** (shell `/bin/zsh`):

   ```sh
   osascript "$HOME/.config/motherbox/scripts/utils/copy-mail-link.applescript"
   ```

4. Save as **Copy Mail Link** → shows in Mail's right-click menu and Mail ▸ Services.

Custom toolbar buttons aren't supported in Mail. For a hotkey, bind the Service via System Settings ▸ Keyboard ▸ Keyboard Shortcuts ▸ App Shortcuts.

## Mailmate

Quit Mailmate. Copy the custom keybindings file in.

```bash
cp mailmate/Motherbox.plist /Applications/MailMate.app/Contents/Resources/KeyBindings/
```

## Obsidian

`obsidian-headless` is installed through the managed mise config. On the
personal Mac mini, it is the only process that connects `~/Notes/Memex` to
Obsidian Sync. The first Motherbox apply installs the CLI and loads the
LaunchAgent; it will retry until you complete the one-time login and vault
setup:

```bash
ob login
ob sync-setup --vault Memex --path ~/Notes/Memex
```

Motherbox starts `ob sync --continuous` at login and launchd keeps it running.
Obsidian Desktop may open the same folder, but disconnect its remote vault and
keep its Sync core plugin disabled on the Mini so only Headless Sync talks to
the remote vault.

## OpenSCAD

Install with Homebrew. Libraries live in `~/OpenSCAD/Libraries`, which is on `$OPENSCADPATH` from zsh config. Install BOSL2 there when needed:

```bash
mkdir -p ~/OpenSCAD/Libraries
git clone https://github.com/BelfrySCAD/BOSL2.git ~/OpenSCAD/Libraries/BOSL2

git -C ~/OpenSCAD/Libraries/BOSL2 pull # update BOSL2
```

## OrbStack

On personal Macs the 2 AM maintenance job uses the local OrbStack socket.
It skips cleanup when the socket is absent. Running containers, volumes
and host folders are preserved. OrbStack manages build cache.

- Exited containers are removed 45 days after they stop. Keep durable data
  in a volume or host folder because removal discards the writable layer.
- Dangling images are pruned nightly. Other unreferenced images and unused
  networks qualify 30 days after creation, even if used recently.

Run `scripts/apps/orbstack/prune.py` to list eligible containers and preview
the Docker commands. Docker determines the exact image and network list
when you run with `--apply`. Adjust the day limits in that script.
Check results with `log show --last 1d --predicate 'eventMessage CONTAINS "motherbox: orbstack"'`.

## Orca

In **Settings → General → Workspace**:

- Set **Workspace Directory** to the absolute path of `~/.worktrees`
  (for example, `/Users/aaron/.worktrees`).
- Enable **Nest Workspaces**.

New worktrees use `~/.worktrees/<repo>/<workspace-name>`. Leave per-project
worktree location overrides empty to inherit the global directory.

The CLI's `orca project setup-update --worktree-base-path` sets a
per-project host setup override; it does not set the global default.

## Rayccast

Point the script command location to `scripts/apps/raycast/`

Custom extensions live in `scripts/apps/raycast-extensions/`, outside the script command folder so their `node_modules` stay out of Raycast's script scan. Install one once with `npm install && npm run dev` in its folder; Raycast keeps it after you stop the dev server. Re-run that after pulling changes to it.

- `celestial-caverns`: **Search Ores** lists every ore on the [Celestial Caverns wiki](https://celestialcaverns.miraheze.org) (`Category:Ores`) with its icon, filters as you type, and opens the page. The list is cached and refreshed in the background; ⌘R reloads it.

## Readwise

Unofficial "readwise-enhanced" API server adds more functionality than official one. Get API token from https://readwise.io/access_token

## Shottr

When Shottr is installed, the [macOS preferences script](../scripts/utils/macos_prefs.sh) selects **General → Area selector → Legacy** using [Shottr’s settings URL](https://shottr.cc/kb/customareacapture). This can launch Shottr in the background.

To set Legacy independently, run `open -g -b cc.ffitch.shottr shottr://settings/areaCustomGrabber/disable`.

Make sure all of the default keyboard shortcuts are set up/turned off in macOS. System Preferences > Keyboard > Shortcuts

![Keyboard Shortcuts](assets/macos_screenshot_settings.png)

1. Pull the license from 1Password and set it in Shottr.
2. Under **General → After screenshot**, enable **Save** and **Copy** and leave **Show** unchecked. Configure hotkeys as shown below.

![Shottr](assets/shottr_general.png)
![Shottr](assets/shottr_hotkeys.png)

## Stream deck

Configuration needs to be set up manually. Export from old, import to new.

## TextEdit

Make new documents plain text instead of rich text:

```sh
scripts/apps/textedit/plain-text.sh
```

TextEdit keeps its preferences inside its app container, which macOS only
lets a terminal modify once that terminal has Full Disk Access. Grant it in
**System Settings → Privacy & Security → Full Disk Access**, relaunch the
terminal, then run the script. `mother setup` does not run it.

## ttt

### Settings

[`home/dot_config/ttt/settings.json`](../home/dot_config/ttt/settings.json) is the whole file as ttt writes it: every option, in ttt's key order. ttt saves all of its settings, defaults included, whenever one is changed inside the app (Language Tools, the options menu, the settings view), so a shorter file would show as drift after the first in-app change. After changing a setting in ttt, run `chezmoi add ~/.config/ttt/settings.json`.

### Word wrap

Soft wrapping is off everywhere. ttt turns it on for Markdown by default through `editor.languageOverrides.markdown.wordWrap`, so `settings.json` sets both that and `editor.wordWrap` to `false`. `Toggle Word Wrap` in the command palette flips it for the session.

### Autosave

ttt has no autosave setting. The `autosave` plugin in [`home/dot_config/ttt/plugins/autosave/`](../home/dot_config/ttt/plugins/autosave/) saves the active file one second after typing stops; change `DELAY_MS` in `init.lua` to adjust.

- ttt's `file.save` command acts on the active tab only. A file left with unsaved edits by switching tabs is saved on returning to its tab.
- Untitled buffers are never saved, since saving one opens a Save As dialog.
- ttt asks to approve the plugin's permissions the first time it loads.

### Markdown

ttt has no mode that renders Markdown while you type. `Toggle Markdown Preview` (or the preview icon beside the tab bar's ⋮ menu) swaps the tab between source and a rendered view; the rendered view shows unsaved edits and is read-only. Source view styles headings, bold and italic through the theme.

### Markdown formatting

`formatters.md` in `settings.json` runs `mdformat -` on the buffer. Press Ctrl+L F, or run `Format Document (External Formatter)` from the command palette. It aligns table columns, normalizes list markers and spacing, and leaves line breaks in prose alone.

- `mdformat` comes from [`home/dot_config/mise/config.toml`](../home/dot_config/mise/config.toml), installed with `mdformat-gfm` (tables, task lists) and `mdformat-frontmatter`. ttt finds it on the `PATH` of the shell that launched it.
- `editor.formatOnSave` stays `false`. With the `autosave` plugin it would reformat a table a second after every pause in typing.
- To format another file type, add its extension to `formatters`. The command reads the buffer on stdin and writes the result to stdout; `{file}` expands to the file path.

### Integrated terminal

ttt has no setting that removes its integrated terminal. [`home/dot_config/ttt/keybindings.json`](../home/dot_config/ttt/keybindings.json) clears its shortcuts (toggle, fullscreen, new terminal tab) so it never opens by accident; an entry with an empty `key` unbinds a command. The bottom panel still carries a Terminal tab, and the terminal commands stay in the menus and command palette.

### Light and dark theme

ttt has no setting to follow the system appearance. `settings.json` selects the theme `system`, and the `system-theme` plugin in [`home/dot_config/ttt/plugins/system-theme/`](../home/dot_config/ttt/plugins/system-theme/) keeps `~/.config/ttt/themes/system.json` a copy of `system-light.json` or `system-dark.json`, checking the macOS appearance every few seconds and reloading settings when it changes. `system.json` is generated and not managed by chezmoi.

The plugin reads the appearance of the Mac ttt runs on. ttt in a space on another machine takes that machine's light or dark mode, not that of the screen showing it.

To use different themes, replace [`system-light.json` and `system-dark.json`](../home/dot_config/ttt/themes/) with any ttt theme file. They are ttt's Default Light and Default Dark.

### Right-clicks in Herdr

Herdr keeps right-clicks for its own terminal menu, even when the program in the terminal takes the mouse. The `herdr` plugin in [`home/dot_config/ttt/plugins/herdr/`](../home/dot_config/ttt/plugins/herdr/) runs `herdr-app do terminal.right_click --to program` for ttt's terminal at startup, so right-clicks open ttt's context menus. Shift+right-click opens Herdr's menu. The routing stays on that terminal after ttt exits and applies to any later program there that takes the mouse.

### Claude Code `/ide`

The `claude-code-ide` plugin in [`home/dot_config/ttt/plugins/claude-code-ide/`](../home/dot_config/ttt/plugins/claude-code-ide/) makes ttt an editor Claude Code can attach to. Open a folder in ttt, run `/ide` in a Claude Code session in that folder, and pick **ttt**. The status bar shows `✳ Claude` while a session is attached.

- **Selection:** Claude sees the active file and the selected lines.
- **Send Selection:** `Claude Code: Send Selection` in the command palette adds the file or selected lines to the prompt as an @-mention.
- **Open file:** files Claude opens appear as ttt tabs.
- **Diffs:** a proposed edit opens in a `Claude: <file>` tab. Answer it with `Claude Code: Accept Diff` or `Claude Code: Reject Diff` from the palette, or in Claude Code.

ttt asks to approve the plugin's permissions the first time it loads. The plugin needs `node` on ttt's `PATH`.

How it works:

- Claude Code discovers editors through lock files in `~/.claude/ide/` and talks to them over a local WebSocket. ttt plugins cannot listen on a socket, so `init.lua` spawns `sidecar.mjs`, which runs the server and writes the lock file. The two exchange JSON lines over the sidecar's stdio.
- `sidecar.mjs` is plain JavaScript with no dependencies so it runs under whatever `node` the current directory's mise config selects.
- ttt plugins cannot read LSP diagnostics, so Claude gets none from ttt.
- A plugin cannot close a diff tab unless it is the active tab. One diff tab is reused for every proposed edit, and it may stay open after an edit is answered in Claude Code.
- ttt kills the sidecar on quit before it can remove its lock file. The next sidecar to start removes lock files whose editor has exited.

Test changes headlessly with a throwaway config dir, as described in ttt's [plugin testing guide](https://tttedit.dev/guides/plugin-testing/). Load-time `ttt.log` calls are dropped; log from a timer or callback.

## VS Code

Complete these steps after installation:

1. **Enable Settings Sync** - Open Command Palette > "Settings Sync: Turn On" > Sign in with GitHub (not MS!)
2. **Wait for sync** - Extensions, settings, keybindings, and snippets will sync automatically
