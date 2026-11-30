import { View, div } from "gpui-kit";
import { theme, themes, fonts, checking, props } from "herdr";

// Reports what Herdr is showing to the theme lab's page: every color by name
// (including the ones Herdr derives), the themes it knows and the installed
// fonts. The lab's layout holds it in a one-pixel block. The page changes the
// block's `nonce` to learn when a layout it wrote is the one on screen.
export default class Probe extends View {
  render(cx) {
    const url = props()?.report;
    const text = JSON.stringify({ theme: theme(), themes: themes(), fonts: fonts(), nonce: props()?.nonce });
    if (url && !checking() && text !== this.last) {
      this.last = text;
      cx.spawn(async () => {
        try {
          await fetch(url, { method: "POST", body: text });
        } catch {
          this.last = null;
        }
      });
    }
    return div();
  }
}
