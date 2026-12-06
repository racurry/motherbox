#!/bin/bash
# Antigravity CLI status line: model, context usage, git branch, and active
# git/GitHub identity. Reads session JSON from stdin.

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  cat <<'EOF'
Usage: statusline.sh < status.json

Antigravity CLI custom status line. Reads the session state JSON from stdin
and prints model/context, git branch, and the active git/GitHub identity.
EOF
  exit 0
fi

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

input=$(cat)

parsed=$(printf '%s' "$input" | jq -c '{
  model: (.model.display_name // ""),
  cwd: (.workspace.current_dir // .cwd // ""),
  tokens: ((.context_window.current_usage.input_tokens // 0)
         + (.context_window.current_usage.cache_creation_input_tokens // 0)
         + (.context_window.current_usage.cache_read_input_tokens // 0)),
  pct: (.context_window.used_percentage // 0)
}' 2>/dev/null) || {
  printf '%s\n' "status line: could not read session json"
  exit 0
}

model=$(printf '%s' "$parsed" | jq -r '.model')
cwd=$(printf '%s' "$parsed" | jq -r '.cwd')
tokens=$(printf '%s' "$parsed" | jq -r '.tokens')
pct=$(printf '%s' "$parsed" | jq -r '.pct')

format_tokens() {
  local n="$1"
  if (( n >= 1000000 )); then
    awk -v n="$n" 'BEGIN { printf "%.1fM", n / 1000000 }'
  elif (( n >= 1000 )); then
    printf '%dk' $(( n / 1000 ))
  else
    printf '%d' "$n"
  fi
}

RESET=$'\033[0m'
muted() { printf '\033[38;5;250m%s%s' "$1" "$RESET"; }
paint() { printf '\033[38;5;%sm%s%s' "$1" "$2" "$RESET"; }

branch=""
if [[ -n "$cwd" ]] && git -C "$cwd" rev-parse --git-dir >/dev/null 2>&1; then
  branch=$(git -C "$cwd" symbolic-ref --short -q HEAD 2>/dev/null || echo "detached")
fi

git_name=""
if [[ -n "$cwd" ]]; then
  git_name=$(git -C "$cwd" config --get user.name 2>/dev/null || true)
else
  git_name=$(git config --get user.name 2>/dev/null || true)
fi

gh_name=""
hosts="${GH_CONFIG_DIR:-$HOME/.config/gh}/hosts.yml"
if [[ -f "$hosts" ]]; then
  gh_name=$(awk '/^[[:space:]]+user:[[:space:]]+/ { gsub(/["'\'']/, "", $2); print $2; exit }' "$hosts")
fi

if [[ -n "$git_name" && -n "$gh_name" && "$git_name" != "$gh_name" ]]; then
  ident="$git_name · $gh_name"
elif [[ -n "$git_name" ]]; then
  ident="$git_name"
else
  ident="$gh_name"
fi

segments=()

if [[ -n "$model" || "$tokens" -gt 0 ]]; then
  model_seg=""
  [[ -n "$model" ]] && model_seg="$(muted "$model")"
  if [[ "$tokens" =~ ^[0-9]+$ && "$tokens" -gt 0 ]]; then
    pct_int=$(awk -v p="$pct" 'BEGIN { printf "%d", p + 0.5 }')
    if (( pct_int >= 85 )); then
      ctx_color=167
    elif (( pct_int >= 70 )); then
      ctx_color=255
    else
      ctx_color=250
    fi
    ctx_str="$(paint "$ctx_color" "$(format_tokens "$tokens") ${pct_int}%")"
    if [[ -n "$model_seg" ]]; then
      model_seg+=" $(muted '◦') $ctx_str"
    else
      model_seg="$ctx_str"
    fi
  fi
  segments+=("$(paint 39 '✦') $model_seg")
fi

if [[ -n "$branch" ]]; then
  segments+=("$(paint 34 '') $(muted "$branch")")
fi

if [[ -n "$ident" ]]; then
  segments+=("$(paint 33 '') $(muted "$ident")")
fi

[[ ${#segments[@]} -eq 0 ]] && exit 0

joined="${segments[0]}"
for segment in "${segments[@]:1}"; do
  joined+="  $segment"
done
printf '%s\n' "$joined"
