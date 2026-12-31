-- Saves the active file once typing pauses.
--
-- ttt's file.save command acts on the active tab only, so a file is saved
-- while its tab is active: after a pause in typing, or on returning to a tab
-- that was left with unsaved edits. Untitled buffers are never saved; saving
-- one would open a Save As dialog.

local ttt = require("ttt")
local editor = require("ttt.editor")
local events = require("ttt.events")

local DELAY_MS = 1000

local dirty = {}
local timer = nil

local function save()
  timer = nil
  local path = editor.file_path()
  if path and path ~= "" and dirty[path] then
    -- Clear first: a save that rewrites the buffer (final newline) reports a
    -- change of its own.
    dirty[path] = nil
    ttt.exec_command("file.save")
  end
end

local function schedule()
  if timer then
    ttt.clear_timeout(timer)
  end
  timer = ttt.set_timeout(DELAY_MS, save)
end

events.on("editor.change", function(path)
  if type(path) == "string" and path ~= "" then
    dirty[path] = true
    schedule()
  end
end)

events.on("file.save", function(path)
  dirty[path] = nil
end)

events.on("file.close", function(path)
  dirty[path] = nil
end)

events.on("tab.change", schedule)
