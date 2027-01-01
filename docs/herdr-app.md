# Herdr app: layouts and mods

![Ya' Heard? With Perd](_assets/Ya_Heard_With_Perd.webp)

Motherbox's own [herdr-app](https://herdr.dev/) layout and mods. Herdr's guide for everything else is `~/.config/herdr-app/AGENTS.md`.

The app itself comes from the `herdr-app` Homebrew cask in the [global Brewfile](../home/.chezmoitemplates/brew/global.Brewfile), so every machine gets it. The cask links the `herdr-app` CLI onto PATH, and the app updates itself.

## What's here

All of it lives in [`home/dot_config/herdr-app/`](../home/dot_config/herdr-app/) and reaches `~/.config/herdr-app/` through `chezmoi apply`.

| Path | What it is |
|---|---|
| `layouts/ya-tabs.json` | The `ya-tabs` layout: Herdr's `main` with a tabbed sidebar, a right sidebar and the mods below |
| `mods/ya-spaces/` | Spaces sidebar: every machine's spaces in one list, groups, per-repo icons and colors, a space menu, and the machines |
| `mods/ya-worktree/` | Worktrunk branch prompt and removal confirmation for the Spaces sidebar |
| `mods/ya-sidebar/` | The sidebar's tab strip, with a "needs you" pill while an agent is blocked, and the sidebar's commands |
| `mods/ya-rightbar/` | The button that hides and shows the right sidebar |
| `mods/ya-prs/` | The repo's open pull requests, in the right sidebar |
| `mods/ya-todo/` | The plan in the repo's `tasks/todo.md`, in the right sidebar |
| `mods/ya-status/` | Powerline status bar: agent, machine, folder, GitHub, git status, branch, git user |
| `mods/ya-code/` | Opens the shown space's folder in VS Code |
| `mods/t3-inbox/` | Agents inbox, from [JinJieBeWater/herdr-t3-inbox](https://github.com/JinJieBeWater/herdr-t3-inbox) |
| `keys.json`, `settings.json`, `themes/` | Keys, personal settings, and themes |

Herdr writes the rest of its home itself: its shipped layouts and mods, `layouts/.state/`, `shared.json`, `ya-spaces.json`, and the `jsconfig.json` and `gpui-kit.d.ts` in each mod folder. Chezmoi leaves those alone.

## Changing a mod or the layout

1. Edit the files under `home/dot_config/herdr-app/`.
2. Check the mods: `scripts/apps/herdr-app/check-mods.sh [mod...]`. It checks the source folders, so it works before applying.
3. `chezmoi apply ~/.config/herdr-app`. Herdr reloads mods and layouts as the files land.
4. `herdr-app status` shows load errors, and `herdr-app shot <file>` takes a picture of the window.

Things to know:

- Chezmoi copies mod folders. Herdr doesn't hot-reload a symlinked mod folder, so they must stay real files.
- Chezmoi doesn't delete a file from `~/.config/herdr-app/mods/<name>/` when it leaves the source. Delete it there by hand too.
- Clicks in the window (sizes, shown and hidden blocks, the stack's shown child) are saved in `layouts/.state/`, not in the layout file. A field set in the layout file beats a click on it.
- Keep `layouts/ya-tabs.json` in the key order Herdr writes. `herdr-app do layout.set` rewrites the installed file in that order, and matching it keeps `chezmoi diff` quiet.
- `t3-inbox` is an unmodified copy of its upstream `mods/t3-inbox/` folder, apart from `"place": "none"` in its `mod.json` (so Herdr doesn't dock a second copy) and its test files being left out. Update it by copying the upstream folder over it.

## A second window

`scripts/apps/herdr-app/window.sh <layout>` opens a second Herdr window showing that layout, leaving the main window's layout alone. Both windows show the same spaces and agents.

A layout belongs to a Herdr home, so the window is a second Herdr process whose home is `~/.config/herdr-app-windows/layout-<layout>/`: a copy of the main home's mods, layouts, themes, keys and settings, made each time the window opens. Reach that window with `HERDR_APP_HOME=<its home> herdr-app …`.

## Theme lab

`scripts/apps/herdr-app/theme-lab/theme-lab.mjs` opens a Herdr window to restyle and a browser page of controls for it. Every change on the page repaints the window, and the page shows a picture of the window, so either one works as the preview. Ctrl-C closes both.

The page's sections:

| Section | What it sets |
|---|---|
| Terminal | The theme file's own colors: background, text, cursor, selection and the 16 terminal colors |
| Panels | The colors Herdr derives from those (sidebar, borders, text, accent, agent status). A dimmed value is Herdr's; changing it pins it, and × gives it back |
| Type | Terminal font, size, weights, line height and letter spacing, and the interface font |
| Panes | The pane frame: gap, corners, border, the focused pane's border, fading of other panes, the header, terminal padding and opacity |
| Layout blocks | Any block of the layout: background (color or gradient), corners, padding, shadow, border, dividers; and window blur |

**Start from** loads any theme Herdr knows, grouped into light and dark: Herdr's presets and the ones in this repo, applied or not. **Ghostty** searches the terminal themes Ghostty ships (several hundred published palettes, read from the installed Ghostty app) and starts from the one picked; Herdr derives the panel colors from it. The buttons above the picture switch the layout's stacks and hidden blocks, such as the sidebar's Spaces and Agents tabs.

**Save as** writes `home/dot_config/herdr-app/themes/<name>.json`. With the box ticked it also writes the Type, Panes and Layout blocks settings into the layout's file under `home/dot_config/herdr-app/layouts/` and makes the new theme that layout's theme. Review the diff, then `chezmoi apply ~/.config/herdr-app`.

How it works:

- The lab window is a second Herdr process with its own home, `~/.config/herdr-app-windows/theme-lab/`, set up like [a second window](#a-second-window). The main window's look never changes. The work in progress stays in that home between runs; `--fresh` discards it.
- The window shows a space named `theme-lab` holding sample terminal output (`demo.sh`). The space exists while the lab runs. A space the main window also shows would have its terminals resized to the lab window; `--my-spaces` accepts that and skips the sample space.
- The page edits two files in the lab's home, `themes/theme-lab.json` and `layouts/theme-lab.json` (a copy of the layout being restyled), and Herdr reloads them.
- `probe/` is a mod the lab adds to its copy of the layout, in a one-pixel block. It sends the page the colors Herdr is showing, the themes it knows and the installed fonts.
- The lab's mods are the installed ones with this checkout's `mods/` copied over them, so a mod change shows in the lab before it's applied.
- The motherbox mods draw only theme colors. The status bar's segments and the space and group avatars take the 16 terminal colors, so restyle them in the Terminal section.
- A mod paints its own background, so a block's background shows only where no mod covers it: behind the panes (`sheet` and `main`) and around them (the root), not under the sidebar's mods. Restyle those through the Panels colors.

## The `ya-tabs` layout

The work area is Herdr's own: the `sheet-tabs` tab bar, whose active tab joins the rounded `sheet` holding the panes, and `sheet-pane` pane headers. `sheet-tabs` finds the `sidebar` and `sheet-left-margin` nodes by id, so those ids stay. `ya-status` sits under the sheet.

The Files and Changes panel is off: the layout has no `panel` node, and `ya-sidebar` keeps Herdr's shared `workspace.panels` list empty, which is what `sheet-tabs` reads to draw the two buttons. That list is shared by every layout on the computer, so Herdr's `main` has no Files and Changes buttons either.

The layout uses the `godspeed` theme in light mode and `godspeed-dark` in dark mode. Each has two panel colors. `canvas` is the window background: it shows behind the tab bar, around the sheet and under `ya-status`, which paints no background of its own. `chrome` is the sidebar's color. The sidebar's blocks sit in `sidebar-card`, a rounded column inset 8px in the `sidebar` node, so the window background frames it.

The sidebar is tabbed: a `stack` under a block showing `ya-sidebar`, which draws one tab per stack child, named in its props.

| Tab | Shows |
|---|---|
| Spaces | `ya-spaces` as a carousel |
| Agents | `t3-inbox` |
| Both | `ya-spaces` as a carousel with each space's agents under it |

 While any agent is blocked `ya-sidebar` also shows a "needs you" pill, which switches to the agents tab and focuses the most recently blocked agent.

| Key | Does |
|---|---|
| `cmd-alt-1` | Switch to Herdr's `main` layout |
| `cmd-alt-2` | Switch to `ya-tabs` |
| `cmd-shift-l` | Cycle through the layouts |
| `cmd-shift-b` | Show the sidebar's next tab |
| `cmd-g` | Go to a group: type to narrow the groups, Enter to show one |
| `cmd-shift-g` | Show all groups |
| `cmd-ctrl-]`, `cmd-ctrl-[` | Next and previous stop of the group filter |
| `cmd-alt-left` | Hide or show the sidebar |
| `cmd-alt-right` | Hide or show the right sidebar |
| `cmd-shift-f` | Search the spaces |
| `cmd-shift-e` | Open the shown space's folder in VS Code |

### Right sidebar

The `rightbar` node is a second sidebar on the window's right edge: `rightbar-card`, a rounded column like `sidebar-card`, holding the `rightbar-head` row and the `rightbar-blocks` column. Drag its left edge to resize it.

`ya-rightbar` draws the button that hides and shows it, and takes the `ya-rightbar.toggle` command (`cmd-alt-right`, and "Show or hide the right sidebar" in the palette). One copy is in `rightbar-head`. A second is in `rightbar-restore`, a row at the right end of the tab bar that shows only while the sidebar is hidden. Beside it there, a `ya-prs` badge counts the repo's open pull requests; it shows nothing with none, and a click opens the sidebar. The command hides one and shows the other, so use it rather than `layout.toggle` on `rightbar`.

To add something, add a block to `rightbar-blocks`'s `children` in `layouts/ya-tabs.json`:

```json
{ "id": "notes", "type": "block", "content": { "mod": "<mod folder>" } }
```

Blocks stack top to bottom with a line between them and share the height evenly; drag the line to resize them, or give a block a `size` (`{ "px": 200 }` or `{ "weight": 2 }`). A mod there paints the `chrome` color as its background, square to the edges, so the card's corners cut it.

| Block | Shows |
|---|---|
| `prs` | `ya-prs`: the open pull requests of the repo the focused pane is in |
| `todo` | `ya-todo`: the plan in `tasks/todo.md` of the repo the focused pane is in |

### Pull requests (`ya-prs`)

Lists the open pull requests of the repo the focused pane is in, and follows focus from pane to pane. Click one to open it in the browser.

Each row shows the number, the title, the author and the branch. The dot is the PR's checks: red failed, yellow running, green passed, grey none. A draft, an approval or requested changes shows at the row's right.

The list comes from `gh pr list` run in the pane's folder, on the pane's machine, so it needs `gh` installed and signed in there. On another machine it runs Homebrew's `/opt/homebrew/bin/gh`, since programs there start without a shell's `PATH`. It reloads when focus moves to another folder and once a minute while the window is active.

Props: `within` names the layout node the copy sits in, and it loads only while that node shows. `badge: true` draws the count pill instead of the list, and a click on it shows the `opens` node and hides `within`.

### Plan (`ya-todo`)

Shows the plan an agent keeps in `tasks/todo.md` of the repo the focused pane is in, the file the `agent-skills` planning skills write. Each section lists its tasks and checkpoints: filled in when done, ringed when started or next, with a count of ticked steps on a started one. The row being worked on and any unfinished checkpoint list their open steps under them, a checkpoint's in the "needs you" color. The header counts finished tasks over a progress bar. Click a row to open the file.

How the file is read:

- The `#` heading is the plan's name.
- A heading starting "Task" or "Checkpoint" is a row, and the checkboxes under it are its steps. The row is done when every step is ticked.
- A checkbox straight under any other heading is a row itself, done when ticked, and the checkboxes indented under it are its steps.
- Every other heading starts a section.

It finds the repo with `git rev-parse --show-toplevel` in the pane's folder, on the pane's machine, and reads the file again every 3 seconds while the sidebar shows.

Props: `within` names the layout node the copy sits in, and it reads only while that node shows. `file` is the path inside the repo, `tasks/todo.md` unless set.

### Sidebar commands (`ya-sidebar`)

Bind these in `keys.json`. The palette (`cmd-k`) lists them under "Sidebar", from the `palette` entries in each mod's `mod.json`.

| Command | Does |
|---|---|
| `ya-sidebar.swap` | Show the sidebar's next tab |
| `ya-sidebar.find` | Show a spaces list and put the cursor in its search field |
| `ya-sidebar.group-next`, `ya-sidebar.group-prev` | Show a spaces list and move the group filter one stop: all groups, then each group |
| `ya-sidebar.group-all` | Show a spaces list with all groups |
| `ya-sidebar.group-1` to `ya-sidebar.group-9` | Show a spaces list with only that group, counted from the first |
| `mod.open:ya-spaces` | Open the group filter in the middle of the window |

A key reaches a mod only while it is on screen, and `ya-spaces` is off screen while the agents tab shows. `ya-sidebar` is always on screen, so it takes the command and passes it to `ya-spaces` through the shared value `ya-spaces.do`. A command for a spaces list stays on the Spaces or Both tab when one of them shows, and shows the Spaces tab otherwise. Add a sidebar command that `ya-spaces` should handle by adding it to `command()` in `ya-spaces/main.js`. `ya-sidebar` passes on any name it doesn't know.

The palette can't list one entry per group: `mod.json` is a fixed file and a mod command takes no arguments. "Go to group…" opens the group filter instead.

## Spaces sidebar (`ya-spaces`)

Forked from [jankeesvw/herdr-space-folders](https://github.com/jankeesvw/herdr-space-folders), itself Herdr's `spaces` mod.

**One list for every machine.** Spaces from this computer and from other machines sit in the same list, in any order. A space on another machine shows that machine's name after its own.

**Same repo, together.** A worktree sits under its checkout. A repo that is open on another machine too sits under this computer's space for it, showing just the machine's name. Rows under a space move with it and share its group.

**Worktrees on this Mac.** Use `wt go <branch>` or right-click a repo in the Spaces sidebar and choose **New worktree**. Worktrunk runs the user and project hooks, and an open Herdr App window opens or focuses the checkout under its main space. **Open worktree** shows a checkout that already exists.

Use `wt remove <branch>` or right-click a linked checkout and choose **Remove worktree**. Worktrunk runs its removal hooks and applies its branch deletion settings. Herdr closes the checkout's space when the checkout is gone. Worktrunk runs post-remove hooks in the background. Cleanup that needs the checkout or its terminals belongs in `pre-remove`.

The sidebar runs Worktrunk in a terminal tab so it can show approval prompts and errors. Worktree paths and user hooks live in [Worktrunk config](../home/dot_config/worktrunk/config.toml), and project hooks live in the project's `.config/wt.toml`. The user hooks call [`herdr-spaces.py`](../scripts/apps/worktrunk/herdr-spaces.py) to update the app.

**Order.** Drag a space onto another to put it next to it. The list keeps its own order.

**Groups.**

- To put a space in a group, drag it onto the group or onto a space in it, or right-click the space and pick the group.
- Click a group to fold or unfold it. Drag a group onto another to reorder them.
- Right-click a group to change its color or icon, edit it, or delete it.
- **Edit group…** sets "Start new spaces in", the folder the group's new spaces open in. `~` is the home folder of whichever machine the space is on.

**Carousel.** With props `{"carousel": true}`, as in `ya-tabs`, the header holds a search field, the group filter, a new-group button and a machines button.

- **Group filter.** The filter button opens a list of "All groups" and each group; type to narrow it, then click or press Enter. "All groups" shows every group with its spaces under it. A group shows that group alone, and the button shows its icon. While one group shows, every space is in a group: a space in none joins the group showing, and going to a space in another group shows that group.
- **Search.** Typing in the search field lists the matching spaces from every group, best match first. A space matches on its name, branch, repo or machine, and the letters only need to appear in order (`mbx` finds `motherbox`). Up and Down move through the results, Enter goes to the space, Escape clears the field.

**Machines.** The header's monitor button opens a popup listing this computer and the machines from `hc machine ls`. A connected machine's **+** opens a space there, a remote machine's gear opens Herdr's Settings → Machines, and **New machine** opens Herdr's `machine-add` dialog. Machines are added, renamed and removed in Herdr's own screens, never in the mod.

**Icons and colors.** Right-click a space and pick a color or **Set icon…**. The six colors offered are the theme's terminal colors (red, green, yellow, blue, magenta, cyan), so they change with the theme; a `#rrggbb` color in `ya-spaces.json` stays as written. Letters on a colored tile are drawn in the theme's text or background color, whichever reads better on it. The icon dialog has three tabs. **Icon** offers Nerd Font glyphs and **Emoji** offers emoji: each shows a starter selection, and its search field finds any other by name (`docker`, `folder open`); click one, or press Enter, to use it. Typing an emoji into the Emoji search and pressing Enter uses that emoji. **Custom** takes one or two letters or an image path. The dialog opens on the tab of the icon in use, or on Icon. A glyph is drawn in the space's color, or in the muted text color when it has none, so glyph icons with no color all match. A space or group with no color has a tile in the theme's solid color: black with a white letter in a light theme. The names come from `glyphs.txt` and `emoji.txt` in `mods/ya-spaces/`; `scripts/apps/herdr-app/icon-names.mjs` rewrites both from the Nerd Fonts and gemoji lists. Every space in the same repo, worktrees included, shares the look, on any machine. A chosen color also shows in the tabs and agents list.

**Agents.** With props `{"agents": true}`, as on the Both tab of `ya-tabs`, each space's agents are listed under it: status, program and name. An agent is called by its pane's name, else its tab's name when it has the tab to itself, else its terminal title, else its program. Click one to go to it. While this list is on screen, `agent.next` and `agent.prev` follow its order.

**Two copies in one layout.** Every copy of the mod in a layout stays running behind its tab. Only one runs key commands and does the list's upkeep (placing new spaces, git checks): the copy on screen, else the first in the layout.

**State.** Everything is saved in one file on each computer, `~/.config/herdr-app/ya-spaces.json`. It holds space ids, so it stays out of chezmoi.

- `groups`: the groups, in order
- `of`: which space is in which group
- `order`: the list's order
- `page`: the group the carousel shows, or `"*"` for all groups
- `icons`: looks keyed by repo name, or by space name outside a repo, e.g. `{ "sadly.online": { "icon": "🌐", "color": "#22a99a" } }`. Image paths are absolute, from home (`~/logo.png`), or relative to `~/.config/herdr-app` (`icons/python.svg` uses Herdr's own program icons).

**Commands.** Bind these in `keys.json`. Herdr's own next and previous space keys follow Herdr's order, not the list's.

| Command | Does |
|---|---|
| `ya-spaces.next`, `ya-spaces.prev` | Step through the list as it's drawn |
| `ya-spaces.menu` | Open the shown space's menu |
| `ya-spaces.group-next`, `ya-spaces.group-prev`, `ya-spaces.group-all`, `ya-spaces.group-1` to `ya-spaces.group-9`, `ya-spaces.find` | The same as the `ya-sidebar` commands of those names, but only while a spaces list shows |

The mod's overlays (group filter, group menu, machine menu, machines popup, group dialog, space menu, icon dialog) are modes of the same mod, picked by `props()`. Opened with no mode, as `mod.open` does, it is the group filter.

## VS Code (`ya-code`)

The VS Code button at the right end of the tab bar, `cmd-shift-e`, or "Open space in VS Code" in the palette opens the shown space's folder in VS Code: the repo its first terminal is in, else that terminal's folder. A space on another machine opens over VS Code's Remote SSH, which needs the machine's name to be an ssh host.

The button is the `code` block in `tab-row`, a copy with props `{"button": true}`. The key and the palette entry run `mod.open:ya-code`, which starts a copy with no props that runs `code` and closes itself.

## Status bar (`ya-status`)

It follows the focused pane:

- **Agent:** what it is, its status, and how long it has been working.
- **Machine:** the computer the pane runs on.
- **Folder:** the repo name and the path inside it.
- **GitHub or git:** click the GitHub logo to open the repo.
- **Git status:** `↑`/`↓` ahead/behind, `●` staged, `○` unstaged or untracked, `⚠` no upstream.
- **Branch and git user:** the branch, then the `user.name` commits there are made as.

The right end counts agents that need you, are done or are working, then shows the palette key.

Icons are drawn with an installed Nerd Font (FiraCode Nerd Font here), falling back to Herdr's own icons.

The colored segments take the theme's terminal colors: magenta for the machine, blue for the folder, green for GitHub or git, yellow for git status. The agent's segment is its program's `tile` color from Herdr's program table (`programs.json` overrides it), or the accent color. Icons and marks on a segment are drawn in the theme's text or background color, whichever reads better on it.
