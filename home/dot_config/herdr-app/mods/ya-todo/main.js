// The plan an agent keeps in the repo the focused pane is in: the phases, tasks
// and checkpoints of `tasks/todo.md`, with how far each has got. Click a row to
// open the file.
//
// props: { within?: "<node id>", file?: "<path in the repo>" }
// `within` names the layout node this copy sits in: it reads only while that
// node shows. `file` defaults to "tasks/todo.md".
//
// The file is Markdown. A heading starting "Task" or "Checkpoint" is a row, and
// the checkboxes under it are its steps. A checkbox straight under any other
// heading is a row itself, and the checkboxes indented under it are its steps.
// Every other heading starts a section.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, focused, layout, props, theme, window, exec, readTextFile, checking } from "herdr";

const POLL_MS = 3000;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BOX = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
const ROW_HEADING = /^(Task|Checkpoint)\b/i;

// "**Task 2: Atomic writes**" -> "Task 2: Atomic writes"
function plain(text) {
  return text.replace(/\*\*|__|`/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
}

// The file as { title, sections: [{ title, rows: [{ title, line, checkpoint, checked, steps: [{ text, checked }] }] }] }.
export function parse(text) {
  const plan = { title: null, sections: [] };
  let section = null, row = null, headed = false, fenced = false;
  const into = () => (section ??= plan.sections[plan.sections.push({ title: null, rows: [] }) - 1]);
  text.split("\n").forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) { fenced = !fenced; return; }
    if (fenced) return;
    const heading = HEADING.exec(raw);
    if (heading) {
      const title = plain(heading[2]);
      if (heading[1].length === 1) { plan.title ??= title.replace(/^(Tasks|Todo|To-do|Plan)\s*:\s*/i, ""); return; }
      if (ROW_HEADING.test(title)) {
        row = { title, line: i + 1, checkpoint: /^Checkpoint/i.test(title), checked: null, steps: [] };
        into().rows.push(row);
        headed = true;
      } else {
        section = { title, rows: [] };
        plan.sections.push(section);
        row = null;
        headed = false;
      }
      return;
    }
    const box = BOX.exec(raw);
    if (!box) return;
    const checked = box[2] !== " ", title = plain(box[3]);
    if (row && (headed || box[1].length > 0)) row.steps.push({ text: title, checked });
    else {
      row = { title, line: i + 1, checkpoint: /^Checkpoint/i.test(title), checked, steps: [] };
      into().rows.push(row);
      headed = false;
    }
  });
  plan.sections = plan.sections.filter((s) => s.rows.length);
  return plan;
}

// "done", "started" or "todo".
function state(row) {
  const done = row.steps.filter((s) => s.checked).length;
  if (row.checked ?? (row.steps.length > 0 && done === row.steps.length)) return "done";
  return done > 0 ? "started" : "todo";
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

export default class YaTodo extends View {
  init(_props, cx) {
    this.roots = {}; // JSON([machine, cwd]) -> the repo's top folder
    this.plans = {}; // JSON([machine, cwd]) -> { path, text, plan } | { none: true }
    this.looking = null;
    this.last = null;
    if (checking()) return;
    // Focus moved to another pane or folder: look there at once.
    cx.timer.every(1000, (cx) => {
      if (!this.shown()) { this.last = null; return; }
      const key = this.key();
      if (key === this.last) return;
      this.last = key;
      this.refresh(cx);
    });
    cx.timer.every(POLL_MS, (cx) => { if (window()?.visible && this.shown()) this.refresh(cx); });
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
      const before = this.plans[key];
      try {
        if (!this.roots[key]) {
          // Another machine runs it without a shell's PATH, so git is named in full there.
          const r = await exec(t.machine ? "/usr/bin/git" : "git", ["rev-parse", "--show-toplevel"], { cwd: t.cwd, on: t.machine, timeout: 10000 });
          this.roots[key] = (r.code === 0 && r.stdout.trim()) || t.cwd;
        }
        const path = `${this.roots[key]}/${props()?.file ?? "tasks/todo.md"}`;
        const text = await readTextFile(path, { on: t.machine }).catch(() => null);
        if (text == null) this.plans[key] = { none: true };
        else if (text !== before?.text) this.plans[key] = { path, text, plan: parse(text), machine: t.machine };
      } catch {
        // The machine is away: keep what it showed.
      }
      if (this.looking === key) this.looking = null;
      if (this.plans[key] !== before) cx.notify();
    });
  }

  render() {
    const t = theme();
    const found = this.plans[this.key()];
    const plan = found?.plan;
    const rows = plan?.sections.flatMap((s) => s.rows) ?? [];
    const tasks = rows.filter((r) => !r.checkpoint);
    const done = tasks.filter((r) => state(r) === "done").length;
    const next = rows.find((r) => state(r) !== "done");
    const note = (text) => div().px(8).py(6).text_size(12).text_color(t.dim).child(text);
    const open = () => { if (found?.path && !found.machine) exec("open", [found.path]).catch(() => null); };

    const mark = (row) => {
      const s = state(row);
      const box = div().flex_none().size(11).mt(3).rounded(row.checkpoint ? 6 : 3).border(1);
      if (s === "done") return box.border_color(t.done).bg(t.done);
      if (s === "started" || row === next) return box.border_color(t.working);
      return box.border_color(t.border);
    };

    const line = (row) => {
      const s = state(row);
      const checked = row.steps.filter((x) => x.checked).length;
      const left = row.steps.filter((x) => !x.checked);
      return v_flex().id(`row-${row.line}`).flex_none().px(8).py(4).gap(2).rounded(6).cursor_pointer()
        .hover((st) => st.bg(t.hover)).on_click(open)
        .child(h_flex().gap(7).items_start()
          .child(mark(row))
          .child(div().flex_1().min_w(0).text_color(s === "done" ? t.dim : row === next ? t.foreground : t.muted).child(row.title))
          .when(s === "started", (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${checked}/${row.steps.length}`))))
        // What is still open in the row being worked on, and in a checkpoint.
        .when(s !== "done" && left.length > 0 && (row === next || row.checkpoint), (el) => el.child(
          v_flex().pl(18).gap(1).text_size(11.5).text_color(row.checkpoint ? t.blocked : t.dim)
            .children(left.map((x) => div().child(x.text)))));
    };

    const section = (s, i) => {
      const own = s.rows.filter((r) => !r.checkpoint);
      const finished = own.filter((r) => state(r) === "done").length;
      return v_flex().id(`section-${i}`).flex_none().pb(6)
        .when(Boolean(s.title), (el) => el.child(h_flex().px(8).pt(6).pb(2).gap(6).items_center().text_size(11.5).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().font_medium().child(s.title ?? ""))
          .when(own.length > 0, (e) => e.child(div().flex_none().child(`${finished}/${own.length}`)))))
        .children(s.rows.map(line));
    };

    return v_flex().id("ya-todo").size_full().bg(t.chrome).text_size(12.5).overflow_hidden()
      .child(h_flex().flex_none().h(32).px(12).gap(6).items_center().text_size(12).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child(plan?.title ? `Plan · ${plan.title}` : "Plan"))
        .when(tasks.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${done}/${tasks.length}`))))
      .when(tasks.length > 0, (el) => el.child(div().flex_none().mx(12).mb(4).h(3).rounded(2).bg(t.border).overflow_hidden()
        .child(div().h_full().w(`${Math.round((done / tasks.length) * 100)}%`).bg(t.done))))
      .child(v_flex().id("ya-todo-list").flex_1().min_h(0).px(4).pb(4).overflow_y_scrollbar()
        .when(Boolean(found?.none), (el) => el.child(note("No plan in this repo")))
        .when(Boolean(plan) && !rows.length, (el) => el.child(note("No tasks in the plan")))
        .children((plan?.sections ?? []).map(section)));
  }
}
