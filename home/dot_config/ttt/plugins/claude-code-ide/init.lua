-- Claude Code IDE integration for ttt.
--
-- Spawns sidecar.mjs, which serves Claude Code's IDE protocol, and relays
-- between it and the editor as newline-delimited JSON over the child's stdio.

local ttt = require("ttt")
local json = require("ttt.json")
local editor = require("ttt.editor")
local events = require("ttt.events")
local sys = require("ttt.system")
local automation = require("ttt.automation")

local DIFF_TAB = "claude-diff"
local CLOSE_TAB_COMMAND = "tab.close"

local proc = nil
local stdout_buf = ""
local active_tab = ""
local diff_tab = nil
local last_sent = ""
local selection_timer = nil

local function send(msg)
  if proc then
    proc:write(json.encode(msg) .. "\n")
  end
end

-- The active file's selection in Claude Code's terms: 0-based positions, end
-- exclusive. Returns nil when the active tab is not a file on disk.
local function snapshot()
  local path = editor.file_path()
  if type(path) ~= "string" or path:sub(1, 1) ~= "/" then
    return nil
  end
  local cur = editor.cursor()
  local sel = editor.selection()
  local text = sel.active and editor.selection_text() or ""
  local s = { line = cur.line - 1, character = cur.col - 1 }
  local e = { line = cur.line - 1, character = cur.col - 1 }
  if text ~= "" then
    s = { line = sel.start_line - 1, character = sel.start_col - 1 }
    e = { line = sel.end_line - 1, character = sel.end_col - 1 }
    if e.line < s.line or (e.line == s.line and e.character < s.character) then
      s, e = e, s
    end
  end
  return { filePath = path, text = text, start = s, ["end"] = e, isEmpty = text == "" }
end

local function send_selection()
  selection_timer = nil
  local snap = snapshot()
  if not snap then
    return
  end
  snap.type = "selection"
  local encoded = json.encode(snap)
  if encoded ~= last_sent then
    last_sent = encoded
    send(snap)
  end
end

local function schedule_selection()
  if selection_timer then
    ttt.clear_timeout(selection_timer)
  end
  selection_timer = ttt.set_timeout(100, send_selection)
end

local function close_diff()
  -- Plugins cannot close a changes tab directly, so close it only while it is
  -- the active tab. Otherwise it stays and the next diff reuses it.
  if diff_tab and active_tab == diff_tab then
    ttt.exec_command(CLOSE_TAB_COMMAND)
  end
  diff_tab = nil
end

local function on_sidecar_message(msg)
  if msg.type == "open_file" then
    ttt.open_file(msg.path, msg.line)
  elseif msg.type == "open_diff" then
    local id, err = ttt.open_changes({
      id = DIFF_TAB,
      title = msg.title,
      description = "Run **Claude Code: Accept Diff** or **Claude Code: Reject Diff** from the command palette, or answer in Claude Code.",
      diff = msg.diff,
    })
    if id then
      diff_tab = id
    else
      ttt.notify("Could not show Claude's diff: " .. tostring(err), "error")
    end
  elseif msg.type == "close_diff" then
    close_diff()
  elseif msg.type == "clients" then
    if msg.count > 0 then
      ttt.set_status_item("right", "claude", "✳ Claude", { priority = 900 })
    else
      ttt.remove_status_item("claude")
    end
  elseif msg.type == "notify" then
    ttt.notify(msg.message, "warn")
  end
end

local function on_stdout(chunk)
  stdout_buf = stdout_buf .. chunk
  while true do
    local newline = stdout_buf:find("\n", 1, true)
    if not newline then
      break
    end
    local line = stdout_buf:sub(1, newline - 1)
    stdout_buf = stdout_buf:sub(newline + 1)
    if line ~= "" then
      local msg, err = json.decode(line)
      if msg then
        local ok, call_err = pcall(on_sidecar_message, msg)
        if not ok then
          ttt.log("error", tostring(call_err))
        end
      else
        ttt.log("error", "bad message from sidecar: " .. tostring(err))
      end
    end
  end
end

local function start()
  local spawned, err = sys.spawn("node", {
    args = { ttt.plugin_dir() .. "/sidecar.mjs" },
    on_stdout = on_stdout,
    on_stderr = function(chunk)
      ttt.log("info", (chunk:gsub("%s+$", "")))
    end,
    on_exit = function(code)
      proc = nil
      ttt.remove_status_item("claude")
      ttt.log("warn", "sidecar exited with code " .. tostring(code))
    end,
  })
  if not spawned then
    ttt.notify("Claude Code integration could not start: " .. tostring(err), "error")
    return
  end
  proc = spawned
  automation.run("session", "", function(session)
    send({ type = "hello", workspaces = session and session.workspaces or {} })
    schedule_selection()
  end)
end

events.on("cursor.change", schedule_selection)
events.on("tab.change", function(value)
  active_tab = value or ""
  schedule_selection()
end)

ttt.register({
  commands = {
    {
      id = "claude.sendSelection",
      title = "Claude Code: Send Selection",
      handler = function()
        local snap = snapshot()
        if not snap then
          ttt.notify("No file is active", "warn")
          return
        end
        local mention = { type = "mention", filePath = snap.filePath }
        if not snap.isEmpty then
          mention.lineStart = snap.start.line
          mention.lineEnd = snap["end"].line
        end
        send(mention)
      end,
    },
    {
      id = "claude.acceptDiff",
      title = "Claude Code: Accept Diff",
      handler = function()
        send({ type = "diff_decision", accept = true })
      end,
    },
    {
      id = "claude.rejectDiff",
      title = "Claude Code: Reject Diff",
      handler = function()
        send({ type = "diff_decision", accept = false })
      end,
    },
  },
})

-- Session details are not available until the editor has finished starting.
ttt.set_timeout(100, start)
