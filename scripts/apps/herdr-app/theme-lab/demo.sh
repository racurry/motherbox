#!/bin/bash
# Sample terminal output for the theme lab's demo space: every terminal color
# and text style, then a prompt with the cursor on it.
case "${1:-}" in
    -h|--help)
        echo "Usage: demo.sh [palette|log]"
        echo "Print sample terminal output for the theme lab, then wait. Default: palette."
        exit 0 ;;
esac

e=$'\e'

palette() {
    printf '\n  %s\n\n' "${e}[1mTerminal colors${e}[0m"
    for row in 0 8; do
        printf '  '
        for i in 0 1 2 3 4 5 6 7; do printf '%s[48;5;%dm      %s[0m' "$e" $((row + i)) "$e"; done
        printf '\n  '
        for i in 0 1 2 3 4 5 6 7; do printf '%s[38;5;%dm%-6s%s[0m' "$e" $((row + i)) "Aa $((row + i))" "$e"; done
        printf '\n\n'
    done
    printf '  plain %s[1mbold%s[0m %s[2mfaint%s[0m %s[3mitalic%s[0m %s[4munderline%s[0m %s[7mreverse%s[0m\n\n' \
        "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e"
    printf '  %s[32m✔%s[0m 42 passed  %s[33m▲%s[0m 3 skipped  %s[31m✘%s[0m 1 failed\n  %s[36m●%s[0m running    %s[35m◆%s[0m queued\n\n' \
        "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e"
    printf '  %s[34mconst%s[0m %s[33mgreeting%s[0m = %s[32m"hello, herd"%s[0m; %s[90m// note%s[0m\n' "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e"
    printf '  %s[35mfunction%s[0m %s[36mhalf%s[0m(n) { %s[35mreturn%s[0m n / %s[31m2%s[0m; }\n\n' \
        "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e"
    printf '%s[1;34m~/herd%s[0m %s[90mmain%s[0m%s[35m*%s[0m\n%s[35m❯%s[0m ' "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e"
}

log() {
    printf '\n%s[33mcommit 4f1c9e2%s[0m %s[36m(HEAD -> main)%s[0m\nAuthor: Shepherd\nDate:   Mon Nov 30 09:12:44\n\n    Count the flock twice\n\n' "$e" "$e" "$e" "$e"
    printf '%s[1mdiff --git a/flock.ts b/flock.ts%s[0m\n%s[36m@@ -12,7 +12,8 @@%s[0m export function count(herd) {\n' "$e" "$e" "$e" "$e"
    printf '   const seen = new Set();\n%s[31m-  for (const sheep of herd) seen.add(sheep);%s[0m\n' "$e" "$e"
    printf '%s[32m+  for (const sheep of herd) {%s[0m\n%s[32m+    if (!sheep.lost) seen.add(sheep.id);%s[0m\n%s[32m+  }%s[0m\n   return seen.size;\n\n' "$e" "$e" "$e" "$e" "$e" "$e"
    printf '%s[33mcommit a07d3b8%s[0m\nAuthor: Shepherd\nDate:   Sun Nov 29 17:40:02\n\n    Mend the north fence\n\n' "$e" "$e"
    printf '%s[90m2 weeks%s[0m  %s[1;34mdocs%s[0m\n%s[90m3 days %s[0m  %s[1;34msrc%s[0m\n%s[90m1 hour %s[0m  %s[4mREADME.md%s[0m\n%s[90m5 mins %s[0m  %s[32mmother%s[0m\n\n' \
        "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e" "$e"
    printf '%s[1;34m~/herd%s[0m %s[90mmain%s[0m\n%s[35m❯%s[0m ' "$e" "$e" "$e" "$e" "$e" "$e"
}

clear
if [[ "${1:-palette}" == "log" ]]; then log; else palette; fi
# Stay open with the cursor on the prompt.
exec cat >/dev/null
