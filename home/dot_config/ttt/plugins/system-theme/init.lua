-- Follows the macOS appearance.
--
-- settings.json selects the theme "system". This plugin keeps
-- themes/system.json a copy of themes/system-light.json or
-- themes/system-dark.json, whichever matches the system, and reloads settings
-- when it changes. Copying a theme file leaves settings.json untouched.

local ttt = require("ttt")
local fs = require("ttt.fs")
local sys = require("ttt.system")

local THEMES = "{config}/themes/"
local POLL_MS = 3000

local current = nil

local function apply(mode)
  if mode == current then
    return
  end
  local wanted, err = fs.read(THEMES .. "system-" .. mode .. ".json")
  if not wanted then
    ttt.log("error", "cannot read the " .. mode .. " theme: " .. tostring(err))
    return
  end
  local stale = fs.read(THEMES .. "system.json") ~= wanted
  if stale then
    local ok, write_err = fs.write(THEMES .. "system.json", wanted)
    if not ok then
      ttt.log("error", "cannot write themes/system.json: " .. tostring(write_err))
      return
    end
  end
  -- At startup ttt has already loaded system.json, so reload only if it was
  -- stale. Later, another ttt may have rewritten the file first; this one
  -- still has to reload.
  if stale or current ~= nil then
    ttt.exec_command("settings.reload")
  end
  current = mode
end

local function check()
  -- The key reads "Dark" in dark mode and is absent in light mode.
  sys.exec_async("defaults", { "read", "-g", "AppleInterfaceStyle" }, function(result)
    apply(result.stdout:find("Dark", 1, true) and "dark" or "light")
  end)
end

ttt.set_timeout(100, check)
ttt.set_interval(POLL_MS, check)
