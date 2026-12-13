-- Herdr keeps right-clicks for its own terminal menu, even when the program in
-- the terminal takes the mouse. This tells Herdr to pass them to ttt instead,
-- for the terminal ttt is running in. Shift+right-click still opens Herdr's menu.

local ttt = require("ttt")
local sys = require("ttt.system")

ttt.set_timeout(100, function()
  local terminal = sys.env("HC_TERMINAL_ID")
  if terminal == "" then
    return -- not running in Herdr
  end
  sys.exec_async(
    "herdr-app",
    { "do", "terminal.right_click", "--to", "program", "--terminal", terminal },
    function(result)
      if result.exit_code ~= 0 then
        ttt.log("warn", "could not route right-clicks to ttt: " .. result.stderr)
      end
    end
  )
end)
