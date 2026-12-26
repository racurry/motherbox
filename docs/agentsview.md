# Using the AgentsView archive

[Setup, web access and collection schedules](apps-notes.md#agentsview) · [CLI reference](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/commands.md) · [Browser guide](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/usage.md)

Eradicator is the place to search, including for sessions started on Steel.
Steel's CLI uses Eradicator for session searches and lists by default.
Run local-only commands in an SSH shell on Eradicator with `~/.local/bin` on PATH.
For a remote readiness check from Steel use
`agentsview doctor memory --server http://eradicator.local:28080`.
For a single command from Steel, use
`ssh eradicator.local /Users/aaron/.local/bin/agentsview daemon status`.

## Which feature answers which question?

| Question | Start here | Check before trusting the answer |
|---|---|---|
| Why did we make this decision? | Search content for a phrase from the discussion, then read adjacent turns | Find the user's decision and the subsequent verification. An assistant proposal may have been rejected. |
| Where did an agent make this change? | Recent Edits, then the preceding prompt and next test result | An edit attempt and a commit are different events. Check Git. |
| Can I pick this up on the other Mac? | Read the latest messages, compaction summary and child sessions. Consider materialization for a finished native session. | Check the last sync and the actual checkout. Uncommitted files do not travel with a transcript. |
| Why does the same task keep going wrong? | Quality, Friction Log and failed tool search | Review examples across separate sessions before changing agent instructions. |
| Is an automation consuming a lot of time or money? | Activity, session usage, tool calls and pricing coverage | Compare like workloads. Missing telemetry is not zero usage. |
| Can I recover this if a provider deletes its history? | Local archive, retained source files, assets and tested snapshots | A search hit alone does not guarantee a resumable thread. |

## Find an old decision across agents

Try these on Eradicator. The first two queries answer different questions. One
looks for a specific project discussion. The second searches across project
labels, including old worktrees and conversations without a repository.

```sh
agentsview session search 'worktrunk' --project motherbox --exclude-system --limit 10
agentsview session search 'MicBleedFilter' --context 2 --limit 8
agentsview session search 'permission denied' --failed --tool Bash --since 28d
agentsview session list --project motherbox --include-one-shot --include-automated --include-children
```

The default search covers messages and tool content. Use `--in messages` to
avoid matching code dumps, `--in tool_result` for a specific diagnostic,
`--regex` for variations and `--fts` for word queries. Full-text and semantic
modes search messages only. Excluding system messages helps when the same
instructions appear in every conversation.

Open the hit in the browser or use its full ID and ordinal. Preserve the
`steel~` prefix. In JSON results, check the next cursor and transcript
revision before continuing a long read.

```sh
agentsview session get "$id"
agentsview session messages "$id" --around "$ordinal" --before 6 --after 12
agentsview session compactions "$id"
agentsview session tool-calls "$id"
agentsview session commits "$id"
```

In the browser, use the command palette to search across providers. Follow
the subagent tree for delegated work. Focused transcript mode and block
filters help separate user requests from tool output. Pin the deciding
message, label the session and save a direct link. Put durable decisions
in the owning project's documentation. Keep the link as supporting evidence.
For an active job, use follow mode or `agentsview session watch "$id"`.
These reflect what the collector has ingested, including the SSH polling lag.

## Optional project integration

Use the CLI for occasional lookups. For agents that need repeated access,
consider the following project-specific configuration.

The [MCP server](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/mcp.md) runs over standard
input and output. A project on Steel can launch it on Eradicator through SSH.
This uses the existing SSH identity and runs independently of the web interface. No HTTP MCP process or token in the repository is needed.

Example project `.mcp.json` entry, merged with any existing servers:

```json
{
  "mcpServers": {
    "agentsview": {
      "command": "ssh",
      "args": ["-T", "-o", "BatchMode=yes", "eradicator.local", "/Users/aaron/.local/bin/agentsview", "mcp", "--profile", "memory"]
    }
  }
}
```

Equivalent project `.codex/config.toml` entry:

```toml
[mcp_servers.agentsview]
command = "ssh"
args = ["-T", "-o", "BatchMode=yes", "eradicator.local", "/Users/aaron/.local/bin/agentsview", "mcp", "--profile", "memory"]
```

On Eradicator itself, launch the absolute CLI path with arguments
`mcp --profile memory`. A shared project that runs on both Macs needs a
host-appropriate command. These snippets are examples, not installed settings.

The memory profile offers five tools for guidance, readiness, content search,
messages and compaction summaries. The full profile adds session and child
discovery, recent edits, detailed tool activity, cost, trends, quality,
Friction Log, Recall and documentation. Use the smaller profile when the
task is only to recover prior decisions. Either profile can retrieve history
outside the current project. The project filter narrows a query and provides
no access control.

A useful first test is to ask an agent to find the last explicit decision
about Worktrunk cleanup, cite the prompt and verification, and list anything
the current checkout contradicts. Check whether it finds the same evidence
in Claude and Codex. The bundled history skill gives agents retrieval
instructions. The optional session-start hook adds automatic context. Try
explicit searches first to measure how often automatic context would help.

## Keep worktrees and commits connected

[Data rules](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/data.md) map source folders to
projects. A machine-specific rule can group disposable worktrees under a
stable repository label. Check paths from both machines. Avoid a single rule
for the whole worktrees directory, which contains unrelated repositories.
The richer folder-suggestion workspace requires a special frontend build.

```sh
agentsview db repair-projects --json | jq '.changes[] | {from,to,sessions,reason}'
agentsview db repair-projects --project environment_contract
```

Both commands preview the evidence. Check that each rename describes the
same repository. Historical names may have meaning. Applying corrections
requires exclusive access. For ongoing Steel rules, use the archive's Data
page and select Steel as the machine. The mini's `[[worktree_mappings]]`
in config.toml affect only local sessions. A broad worktree prefix would
merge unrelated repositories.

[Recent Edits](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/recent-edits.md) groups recorded
write and edit calls by project and path. Start here when a worktree was
removed or the branch name is unknown. Shell writes can escape this view.
For an existing checkout, `agentsview why path/to/file:20-40` connects Git
blame to recorded commit sessions. `agentsview why --commit "$sha"` works
outside the checkout. Commit associations identify who ran the commit and
the nearby prompt, not individual authorship of every changed line.

Run `agentsview git-hook install` in a selected checkout on each Mac
that commits there. Check existing `prepare-commit-msg`, `commit-msg` and
`core.hooksPath` first. The CLI must be available on the committing Mac.
Worktrees sharing the hooks directory share the installation. A supported
agent making a non-editor commit can add a trailer like
`Agent-Session: codex:<thread-id>`. It travels with the commit. It contains
the session identifier and omits the conversation. A missing session ID
leaves a manual commit alone. Check the link against the combined archive
after the next sync. Use `agentsview file history` for reads and edits by
Claude and Codex, including files outside Git.

## Continue work on the mini

[Materialization](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/commands.md#agentsview-session)
runs on demand without setup. It installs supported native session files from a local source or mirror and
prints the provider's resume command. It supports Claude Code, Codex and Pi.
Check that the original session has ended, its last turns have arrived, the
matching repository and branch exist on Eradicator, and the combined source
files fit the 512 MiB limit. Then run on Eradicator:

```sh
agentsview session materialize "$id" --cwd /Users/aaron/dev/apps/motherbox
```

Inspect the printed command before resuming. This writes local provider
history. For a live process, connect to the machine running it. For search
or a handoff, read the transcript directly. Browser imports and pushed
snapshots do not supply original coding-agent files.

## Search by meaning and reuse lessons

[Semantic search](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/semantic-search.md) embeds
message chunks. Hybrid search combines lexical and semantic matches. For a
test, compare an exact term such as `MicBleedFilter` with a question like
“how did we stop the far end of a meeting appearing twice?” Try the same
test for worktree cleanup and iCloud placeholders. Check the first five hits
against decisions you already know. A hybrid result can fall back to keywords.
Check the warning and active generation before judging the model.

```sh
agentsview doctor memory
agentsview index embeddings list
agentsview session search 'meeting speaker audio captured twice' --hybrid --limit 5
```

Chezmoi enables `[vector]`. After a fresh installation run
`agentsview index embeddings build` on Eradicator and accept the local
runtime and model downloads. This uses Kit and Granite 30M English.
Check readiness with `agentsview doctor memory` and test a query with
`--semantic` to rule out a keyword fallback.

[Recall](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/recall.md) stores extracted lessons
with evidence and trust metadata. It supports reviewed imports, automatic
model extraction, supersession, ranked queries and task briefs. Automatic
extraction needs a separate OpenAI-compatible model in `[recall.extract]`.
Limit a pilot to `projects = ["motherbox"]`. The CLI command
`agentsview recall extract preview --session "$id"` previews the input.
Inspect learned entries and their evidence in **Recall → Corpus** after
extraction. Keep automatic entries unreviewed and leave agent hooks and
MCP disconnected during review.

## Find recurring work worth fixing in Motherbox

[Quality](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/quality.md) reports rule-based
recommendations. [Session Intelligence](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/session-intelligence.md)
shows health, tool sequences, outcomes, edit churn and context pressure.
Use the grade to find examples. A failing test in a test-first loop can be
deliberate, and a successful shell exit does not prove a deployment worked.

```sh
agentsview session list --since 28d --min-tool-failures 3
agentsview session health "$id"
agentsview session diagnose "$id"
agentsview session retries "$id"
```

The retries command concerns recorded Codex retries. For collection failures,
inspect the sync log on Eradicator. Compare repeated CLI failures in different
repositories before deciding whether the fix belongs in a project or in
Motherbox. A good example is a missing PATH entry in noninteractive shells.

Chezmoi enables **[Friction Log](http://eradicator.local:28080/friction)** for
completed local dates. It links user corrections, interruptions, deferrals,
workarounds and tool failures to messages. Use `agentsview friction run`
to build digests and `agentsview friction patterns` to find repetitions.

Kata issue filing requires a separate connection. Downloading Markdown and
choosing a single real task is enough for a Todoist workflow.

[Recall → Generated insights](http://eradicator.local:28080/recall?tab=generated)
creates reports on demand. Select Motherbox, a short date range and an
analysis agent. Try an agent analysis focused on “Which repeated corrections
could one Motherbox change prevent? Cite the sessions.” Check the evidence
against the Friction Log. A hosted agent receives selected context. Tool
effectiveness reports can include sensitive tool inputs and results.
`[insights]` can specify a default agent or a dedicated model endpoint.
Quality and ordinary Friction Log digests use rules.

## Measure time, cost and agent behavior

```sh
agentsview report activity --preset week --no-sync
agentsview report stats --since 28d
agentsview report usage daily --since 28d --breakdown
agentsview session usage "$id"
```

- [Activity](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/activity.md) separates elapsed
  active time, summed agent-minutes and peak concurrency. Split by machine,
  project, model or branch. Use active time to understand overlap. A session
  left open overnight can make wall-clock duration misleading.
- [Stats](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/stats.md) covers response latency,
  turn cycle, tool mix, skills, cache reuse, session shape and code
  attribution. Check the human, automation and subagent scopes. Stats
  excludes one-shot sessions by default. Activity includes them.
- [Token usage](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/token-usage.md) exposes daily
  breakdowns, per-session costs, status-line reporting, pricing overrides,
  model aliases and provider-specific billing inputs. Check partial coverage,
  plans, model attribution, timezone and pricing before comparing agents.
  API-equivalent cost does not establish a subscription charge.
- The dashboard adds heatmaps, Git and PR totals, top sessions, comparisons
  and CSV export. Compare two agents on the same repository and type of
  work. Inspect outliers before using aggregate speed to choose a model.
- [One-shot capture](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/one-shot-capture.md)
  measures supported noninteractive Claude and Codex commands directly.
  Use it for a reproducible agent-skills comparison in CI. It does not
  require running the server inside the job.

## Protect and recover the archive

1. Check `agentsview secrets list` on Eradicator. Findings are redacted by
   default. Identify the issuing account and determine whether the match
   represents a real, active credential. Keep raw matches out of reports.
   The optional full scan includes less certain candidates and writes results.
2. Review [remote transport](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/remote-access.md)
   separately from transcript scanning. File mirrors can contain provider
   metadata. Version 0.53 narrows the login files transferred for Gemini CLI,
   Antigravity and OpenCode. Verify the mirror after an upgrade. Do not
   remove provider login files from the source machine.
3. Keep the original web ZIPs. Check the four sites' results in the system log, active
   conversation IDs, failed items and Trash after a browser sync. Updated
   branches can replace active copies. ChatGPT Projects require explicit
   selection. Web sync has image and branch limitations. A scheduled run
   alone does not establish that every account or project was covered.
4. Eradicator's 2 AM Motherbox maintenance runs `scripts/apps/agentsview/backup.sh`.
   It copies the database, images, `config.toml` and installation ID to
   `/Volumes/Backups/AgentsView`, replacing the previous copy, and skips the
   run when the Backups drive is not mounted. The database copy uses SQLite's
   online backup and passes a quick check before it replaces the last one, so
   a failed run leaves the previous copy intact. Older versions come from
   Time Machine, which covers `~/.agentsview` on Eradicator, and from the
   Backups drive's own cloud backup. The copy excludes SSH mirrors and
   rebuildable indexes. It is unencrypted and contains private chats and the
   server's token. Check the result with
   `log show --last 1d --predicate 'eventMessage CONTAINS "motherbox: agentsview"'`. The native
   [archive backup](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/commands.md#agentsview-archive)
   refuses an archive that collects sessions, so it cannot back up this one.

5. A retained raw source permits reparsing. A normalized session can remain
   readable when its source is gone. `archive copy` makes an archive-only
   preview with a separate token and reduced machine settings. It is useful
   for rehearsing changes. It omits raw vaults and still contains private
   text. Do not operate two live writers with the same archive identity.

### Test a backup on Eradicator

Use a disposable copy for testing and stop the test server with Control-C.

```sh
~/dev/apps/motherbox/scripts/apps/agentsview/backup.sh
trial=$(mktemp -d)
cp -R /Volumes/Backups/AgentsView/. "$trial/" &&
  AGENTSVIEW_DATA_DIR="$trial" agentsview serve --no-sync --no-browser --port 18087
```

Visit http://127.0.0.1:18087 on Eradicator. Check an imported chat, a pushed
session, search and an image. Keep this copy isolated from live sync.

## Integration and storage choices

| Capability | Useful application | Boundary |
|---|---|---|
| [Session API](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/session-api.md) and event streams | Show recent work in a local tool or follow a job | Detect reconnects and changed revisions. Check the source machine and freshness. |
| [Conversation export](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/conversation-export.md) | Export selected verified decisions to Memex | Read change metadata first. Fetch only selected text and update by ID and revision. Copying every conversation makes stale copies and duplicates web auto-saves. |
| [Reporting export](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/reporting-export.md) | Feed a weekly cross-project review | Closed-hour reports have a different clock from live conversation changes. Handle cursor resets. |
| Session export, upload and Gist | Share a deliberately selected example | Review redaction, images and tool output. An external publication is a separate decision. |
| [Session push](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/remote-access.md#push-one-archived-session) | Recover a finished session absent from SSH sources | A pushed transcript is immutable. Its sender identity and receipt persist. It does not follow children or install resumable source files. |
| [Filesystem roots](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/filesystem-sync.md) | Import a machine without continuous SSH access | Preserve original layouts and identity metadata. Avoid feeding a second copy of the same source. |
| [Artifact exchange](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/artifact-sync.md) | Controlled exchange of normalized records | Manual and experimental. No shared pins, notes or native source recovery. |
| [PostgreSQL](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/pg-sync.md) and [ClickHouse](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/clickhouse-sync.md) | Central reporting for many producers or a separate read endpoint | Additional services and replica policy. Neither supplies two editable synchronized SQLite archives. |
| [Hosted raw collection](https://github.com/kenn-io/agentsview/blob/v0.53.0/docs/hosted-raw-sync.md) | Independent machines uploading originals to managed infrastructure | Extra retention, access and operator responsibilities. SSH is simpler for two Macs. |
| Image text and Docbank | Find an error visible only in a screenshot | `[image_text]` calls a GLM-OCR server at `http://127.0.0.1:30004/glmocr/parse`. The [reference deployment](https://github.com/kenn-io/docbank/tree/v0.17.0/deploy/glmocr) targets NVIDIA hardware. The mini needs a compatible service to use this feature. |
| Diagnostics, sync health and MCP calls | Distinguish collection failures from agent failures | Use `agentsview doctor memory`, `agentsview doctor sync --help`, `agentsview mcp calls` and the web import results in the system log. A healthy HTTP endpoint alone proves little about coverage. |
