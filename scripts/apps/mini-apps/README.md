# mini-apps

Open or quit allow-listed apps on the Mac mini from anywhere, by sending a
message to a private [ntfy](https://ntfy.sh) topic.

The mini subscribes to the topic on the public ntfy.sh server. The connection
is outbound only, so there is no open port, tunnel or web server.

```text
phone / curl ──POST "open claude"──▶ ntfy.sh/<secret topic>
                                          │ (mini holds a subscription open)
                                          ▼
  LaunchAgent ─ listen.sh ─ ntfy subscribe ─ mini-apps.sh ─ open -a / osascript quit
```

| File | Role |
|---|---|
| `mini-apps.sh` | Parses one message, checks the allow list, opens or quits the app. Rejects and logs anything else. |
| `listen.sh` | Reads the secret topic and runs `ntfy subscribe <topic> mini-apps.sh`. |
| `home/Library/LaunchAgents/net.aaroncurry.motherbox.mini-apps.plist.tmpl` | Keeps `listen.sh` running. Mini only. |
| `home/.chezmoitemplates/brew/personal.mini.Brewfile` | Installs `ntfy`. Mini only. |

## Commands

Send exactly two words, case-insensitive:

```text
open claude
quit claude
```

The allowed names are in `app_for()` at the top of `mini-apps.sh`
(`./mini-apps.sh list` prints them). To allow another app, add a line there and
add the word to `ALLOWED`. The value is the name `open -a` takes, as shown in
`/Applications` without `.app`.

`quit` asks the app to quit through AppleScript, the same as ⌘Q, so it can
still show a save prompt. It does nothing if the app isn't running.

Messages more than 5 minutes old are ignored, so nothing replays after the mini
reconnects.

## One-time setup on the mini

1. Make a long random topic name and save it in the machine-local secret file.
   It is not in the repo and chezmoi doesn't manage it.

   ```bash
   mkdir -p ~/.config/mini-apps
   printf 'MINI_APPS_TOPIC=mini-%s\n' "$(openssl rand -hex 24)" > ~/.config/mini-apps/secret.env
   chmod 600 ~/.config/mini-apps/secret.env
   cat ~/.config/mini-apps/secret.env   # copy the topic into 1Password
   ```

2. `chezmoi apply` installs `ntfy` and loads the LaunchAgent. If the agent was
   already loaded before the secret existed, start it:

   ```bash
   launchctl kickstart -k gui/$(id -u)/net.aaroncurry.motherbox.mini-apps
   ```

3. Check it:

   ```bash
   tail -f ~/Library/Logs/motherbox-mini-apps.log ~/Library/Logs/motherbox-mini-apps.error.log
   ```

## Triggering it

From any shell:

```bash
curl -d "open claude" https://ntfy.sh/<topic>
```

From the phone: install the ntfy app, subscribe to the same topic, and publish
`open claude` from it. The phone also shows every command sent, which doubles
as an audit trail. An iOS Shortcut with "Get Contents of URL" (method POST,
body text `open claude`) gives you one-tap buttons or a Siri phrase.

## Security

On ntfy.sh, anyone who knows a topic name can read and publish to it. The
long random name is the password. Even with the topic, a sender can only
open or quit the apps on the allow list: message text never reaches a shell.

For more than that, use an ntfy account with a reserved topic and an access
token. Reserve the topic in the ntfy web app so nobody else can use it (check
the ntfy.sh pricing page for which plans include reserved topics), create a
token, and add it to the secret file:

```bash
NTFY_TOKEN=tk_...
```

`ntfy subscribe` reads `NTFY_TOKEN` from the environment. Senders then need
the token too: `curl -H "Authorization: Bearer tk_..." -d "open claude" https://ntfy.sh/<topic>`.

A self-hosted server works the same way: set `MINI_APPS_SERVER=https://...` in
the secret file.

## Rotating the topic

1. Write a new topic into `~/.config/mini-apps/secret.env` (step 1 above).
2. `launchctl kickstart -k gui/$(id -u)/net.aaroncurry.motherbox.mini-apps`
3. Update the phone subscription, Shortcuts and 1Password with the new topic.

The old topic stops doing anything as soon as the agent restarts.
