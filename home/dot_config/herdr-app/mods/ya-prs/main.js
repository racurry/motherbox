// The open pull requests of the repo the focused pane is in, from `gh pr list`
// run in that pane's folder (on its machine). Click one to open it in the browser.
//
// props: { within?: "<node id>", badge?: true, opens?: "<node id>" }
// `within` names the layout node this copy sits in: it looks only while that
// node shows. With `badge` it draws a count of the open pull requests instead
// of the list, and nothing with none; a click shows `opens` and hides `within`.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, focused, layout, props, run, theme, window, exec, checking } from "herdr";

const POLL_MS = 60000;
const FIELDS = "number,title,url,author,isDraft,headRefName,reviewDecision,statusCheckRollup";
const NO_REPO = /not a git repository|no git remotes|known GitHub host/i;
const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);
const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

// A PR's checks as one word: "failed", "running", "passed", or null with none.
function checks(rollup) {
  if (!rollup?.length) return null;
  const states = rollup.map((c) => c.conclusion || c.state || c.status);
  if (states.some((s) => FAILED.has(s))) return "failed";
  return states.every((s) => PASSED.has(s)) ? "passed" : "running";
}

function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class YaPrs extends View {
  init(_props, cx) {
    this.prs = {}; // JSON([machine, cwd]) -> { list } | { error }
    this.looking = null;
    this.last = null;
    if (checking()) return;
    // Focus moved to another pane or folder: look there at once.
    cx.timer.every(1000, (cx) => {
      // Back on screen: look again.
      if (!this.shown()) { this.last = null; return; }
      const key = this.key();
      if (key === this.last) return;
      this.last = key;
      this.refresh(cx);
    });
    cx.timer.every(POLL_MS, (cx) => { if (window()?.active && this.shown()) this.refresh(cx); });
  }

  shown() {
    const within = props()?.within;
    return !within || !find(layout(), within)?.hidden;
  }

  // Where the focused pane is now, and on which machine.
  target() {
    const f = focused();
    if (!f) return null;
    const space = spaces().find((s) => s.id === f.space) ?? spaces().find((s) => s.active);
    const pane = panes().find((p) => p.pane === f.pane) ?? panes().find((p) => p.terminal && p.terminal === f.terminal);
    const cwd = f.cwd ?? pane?.cwd ?? space?.folder ?? null;
    return cwd ? { cwd, machine: space?.machine ?? null } : null;
  }

  key() {
    const t = this.target();
    return t ? JSON.stringify([t.machine, t.cwd]) : null;
  }

  refresh(cx) {
    const t = this.target(), key = this.key();
    if (!t || this.looking === key) return;
    this.looking = key;
    cx.spawn(async (cx) => {
      try {
        // Another machine runs it without a shell's PATH, so gh is named in full there.
        const r = await exec(t.machine ? "/opt/homebrew/bin/gh" : "gh", ["pr", "list", "--state", "open", "--limit", "50", "--json", FIELDS], { cwd: t.cwd, on: t.machine, timeout: 20000 });
        if (r.code === 0) this.prs[key] = { list: JSON.parse(r.stdout) };
        else if (NO_REPO.test(r.stderr)) this.prs[key] = { error: "No GitHub repo here" };
        else this.prs[key] = { error: r.stderr.trim().split("\n")[0] || "Couldn't list pull requests" };
      } catch {
        // gh is missing or the machine is away: keep what it showed.
        this.prs[key] ??= { error: "Couldn't run gh" };
      }
      if (this.looking === key) this.looking = null;
      cx.notify();
    });
  }

  badge(count, t) {
    const { within, opens } = props();
    const row = h_flex().id("ya-prs-badge").size_full().items_center().justify_end();
    if (!count) return row;
    return row.child(h_flex().id("ya-prs-count").flex_none().h(22).px(8).gap(5).items_center().rounded(11).cursor_pointer()
      .bg(t.raised).text_size(11.5).font_medium().text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(count === 1 ? "1 open pull request" : `${count} open pull requests`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => { run("layout.show", { id: opens }); run("layout.hide", { id: within }); })
      .child(svg("mods/ya-prs/pull-request.svg").size(13))
      .child(String(count)));
  }

  render() {
    const t = theme();
    const found = this.prs[this.key()];
    const list = found?.list ?? [];
    if (props()?.badge) return this.badge(list.length, t);
    const mark = { failed: t.ansi1, running: t.ansi3, passed: t.ansi2 };
    const review = { APPROVED: ["Approved", t.ansi2], CHANGES_REQUESTED: ["Changes requested", t.ansi1] };
    const note = (text) => div().px(8).py(6).text_size(12).text_color(t.dim).child(text);

    const row = (pr) => {
      const state = checks(pr.statusCheckRollup);
      const [verdict, verdictColor] = pr.isDraft ? ["Draft", t.dim] : review[pr.reviewDecision] ?? [];
      return v_flex().id(`pr-${pr.number}`).flex_none().px(8).py(6).gap(2).rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => exec("open", [pr.url]).catch(() => null))
        .child(h_flex().gap(6).items_center()
          .child(div().flex_none().size(6).rounded(3).bg(mark[state] ?? t.border))
          .child(div().flex_none().text_color(t.dim).child(`#${pr.number}`))
          .child(div().flex_1().min_w(0).truncate().text_color(pr.isDraft ? t.muted : t.foreground).child(pr.title)))
        .child(h_flex().pl(12).gap(6).items_center().text_size(11.5).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(`${pr.author?.login ?? ""} · ${pr.headRefName}`))
          .when(Boolean(verdict), (el) => el.child(div().flex_none().text_color(verdictColor).child(verdict))));
    };

    return v_flex().id("ya-prs").size_full().bg(t.chrome).text_size(12.5).overflow_hidden()
      .child(h_flex().flex_none().h(32).px(12).items_center().text_size(12).text_color(t.muted)
        .child(div().flex_1().child("Pull requests"))
        .when(list.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(list.length)))))
      .child(v_flex().id("ya-prs-list").flex_1().min_h(0).px(4).pb(4).overflow_y_scrollbar()
        .when(Boolean(found?.error), (el) => el.child(note(found.error)))
        .when(Boolean(found?.list) && !list.length, (el) => el.child(note("No open pull requests")))
        .children(list.map(row)));
  }
}
