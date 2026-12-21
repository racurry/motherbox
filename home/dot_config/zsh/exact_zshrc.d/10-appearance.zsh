# Use the pure prompt.
prompt_pure_precustom() {
  # Pure already shows user@host when psvar[13] is set (SSH, container, root).
  (( psvar[13] )) || psvar[22]="${(%):-%m}"
}
autoload -U promptinit
promptinit
prompt pure
