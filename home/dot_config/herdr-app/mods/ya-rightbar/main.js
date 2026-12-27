// The button that hides and shows the right sidebar. One copy sits at the top
// of the sidebar; a second, with props { restore: true }, sits at the right end
// of the tab bar in a block that shows only while the sidebar is hidden.
//
// props: { restore?: true, bar: "<sidebar id>", slot: "<restore block id>" }
//
// Command, for keys.json and the palette (mod.json): "ya-rightbar.toggle".
// Whichever copy is on screen takes it.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, props, run, theme, nextCommand } from "herdr";

function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function ids() {
  const { bar = "rightbar", slot = "rightbar-restore" } = props() ?? {};
  return { bar, slot };
}

// Both changes go out together: one resize for the terminals, not two.
function toggle() {
  const { bar, slot } = ids();
  const hidden = Boolean(find(layout(), bar)?.hidden);
  run(hidden ? "layout.show" : "layout.hide", { id: bar });
  run(hidden ? "layout.hide" : "layout.show", { id: slot });
}

export default class Rightbar extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        await nextCommand();
        toggle();
      }
    });
  }

  render() {
    const t = theme();
    const restore = Boolean(props()?.restore);
    const button = div().id("rightbar-toggle").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(toggle)
      .child(svg("mods/ya-rightbar/sidebar-right.svg").size(15));
    const row = h_flex().id("root").size_full().items_center();
    return restore ? row.justify_end().pr(10).child(button) : row.bg(t.chrome).pl(10).child(button);
  }
}
