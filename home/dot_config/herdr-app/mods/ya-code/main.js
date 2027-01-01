// Opens the shown space's folder in VS Code.
//
// props: { button: true } draws a button that opens it. With no props, as
// `mod.open` starts it, the copy opens the folder and closes itself.
//
// The folder is the repo the space's first terminal is in, else that
// terminal's folder. A space on another machine opens over VS Code's Remote SSH.
//
// For keys.json and the palette (mod.json): "mod.open:ya-code".

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, exec, home, notify, panes, props, spaces, theme } from "herdr";

async function open() {
  const space = spaces().find((s) => s.active);
  if (!space) return;
  const on = space.machine ?? null;
  const tabs = new Set((space.tabs ?? []).map((t) => t.id));
  const cwd = panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder || (on ? "" : home());
  if (!cwd) throw new Error(`${space.name} has no folder`);
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
  const folder = (top?.code === 0 && top.stdout.trim()) || cwd;
  const r = await exec("code", on ? ["--remote", `ssh-remote+${on}`, folder] : [folder]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `code exited ${r.code}`);
}

const fail = (e) => notify({ title: "Couldn't open VS Code", body: String(e?.message ?? e), level: "error" });

export default class Code extends View {
  init(_props, cx) {
    if (checking() || props()?.button) return;
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    cx.spawn(() => open().catch(fail));
  }

  render() {
    if (!props()?.button) return div();
    const t = theme();
    return h_flex().id("root").size_full().items_center().justify_center().child(
      div().id("code-open").size(26).flex_none().flex().items_center().justify_center().rounded(6)
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Open space in VS Code")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => cx.spawn(() => open().catch(fail)))
        .child(svg("mods/ya-code/vscode.svg").size(15)));
  }
}
