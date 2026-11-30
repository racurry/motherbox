#!/usr/bin/env node
// Theme lab: a Herdr window to restyle live, and a browser page of controls for it.

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

const USAGE = `Usage: theme-lab.mjs [--layout <name>] [--fresh] [--my-spaces] [--no-browser]

Open the Herdr theme lab: a second Herdr window, and a browser page of controls
for its colors, type, pane frames and layout blocks. Every change repaints the
window at once, and the page shows a picture of it. Ctrl-C closes both.

The window lists your real spaces and agents and shows a space named theme-lab
with sample terminal output. The space exists while the lab runs.

The lab window has its own Herdr home, ~/.config/herdr-app-windows/theme-lab/,
so nothing in the main window changes while you experiment. The work in
progress is kept there between runs.

Save, on the page, writes into this checkout:
  home/dot_config/herdr-app/themes/<name>.json     the colors
  home/dot_config/herdr-app/layouts/<layout>.json  the look, when ticked
Review the diff and run \`chezmoi apply\` to use them in the main window.

Options:
  --layout <name>  the layout to restyle (default: the main window's)
  --fresh          discard the work in progress and start from the layout as it is
  --my-spaces      skip the sample space and show the space the main window shows;
                   its terminals take this window's size while the lab is open
  --no-browser     don't open the page; its address is printed
  -h, --help       show this help
`;

const PROBE = "theme-lab-probe";
const LAB = "theme-lab";
const PRESETS = ["graphite", "ink", "moss", "paper"];
// Ghostty ships several hundred published terminal themes; the lab offers them as starting points.
const GHOSTTY_THEMES = "/Applications/Ghostty.app/Contents/Resources/ghostty/themes";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../../..");
const source = path.join(repo, "home/dot_config/herdr-app");
const mainHome = path.join(os.homedir(), ".config/herdr-app");
const labHome = path.join(os.homedir(), ".config/herdr-app-windows", LAB);
const labEnv = { ...process.env, HERDR_APP_HOME: labHome };

const files = {
  layout: path.join(labHome, "layouts", `${LAB}.json`),
  theme: path.join(labHome, "themes", `${LAB}.json`),
  meta: path.join(labHome, "theme-lab.json"),
  shot: path.join(labHome, "theme-lab-shot.png"),
  running: path.join(labHome, "theme-lab-running.json"),
};

function parseArgs(argv) {
  const options = { layout: null, fresh: false, browser: true, demo: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      process.stdout.write(USAGE);
      process.exit(0);
    } else if (arg === "--fresh") options.fresh = true;
    else if (arg === "--no-browser") options.browser = false;
    else if (arg === "--my-spaces") options.demo = false;
    else if (arg === "--layout" && argv[i + 1]) options.layout = argv[++i];
    else {
      process.stderr.write(`Unknown argument: ${arg}\n\n${USAGE}`);
      process.exit(2);
    }
  }
  return options;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const readJsonOr = (file, fallback) => {
  try {
    return readJson(file);
  } catch {
    return fallback;
  }
};
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

// The theme files in this repo keep the 16 terminal colors on two rows.
function formatTheme(theme) {
  const lines = ["{"];
  const entries = Object.entries(theme).filter(
    ([key, value]) => !(key === "colors" && Object.keys(value).length === 0),
  );
  entries.forEach(([key, value], index) => {
    const comma = index < entries.length - 1 ? "," : "";
    if (key === "ansi") {
      const row = (colors) => colors.map((c) => JSON.stringify(c)).join(", ");
      lines.push(`  "ansi": [`, `    ${row(value.slice(0, 8))},`, `    ${row(value.slice(8))}`, `  ]${comma}`);
    } else if (key === "colors") {
      const inner = Object.entries(value).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
      lines.push(`  "colors": {`, inner.join(",\n"), `  }${comma}`);
    } else {
      lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(value)}${comma}`);
    }
  });
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

// Ghostty's themes as the colors a Herdr theme file needs, each marked light or dark.
let catalog = null;
function ghosttyThemes() {
  if (catalog) return catalog;
  catalog = [];
  if (!fs.existsSync(GHOSTTY_THEMES)) return catalog;
  const hex = (value) => (/^#?[0-9a-f]{6}$/i.test(value) ? `#${value.replace("#", "").toLowerCase()}` : null);
  for (const name of fs.readdirSync(GHOSTTY_THEMES).sort((a, b) => a.localeCompare(b))) {
    const colors = {};
    for (const line of fs.readFileSync(path.join(GHOSTTY_THEMES, name), "utf8").split("\n")) {
      const [key, ...rest] = line.split("=").map((part) => part.trim());
      if (key === "palette") colors[`ansi${rest[0]}`] = hex(rest[1] ?? "");
      else if (key === "background") colors.background = hex(rest[0]);
      else if (key === "foreground") colors.terminal_foreground = hex(rest[0]);
      else if (key === "cursor-color") colors.cursor = hex(rest[0]);
      else if (key === "selection-background") colors.selection = hex(rest[0]);
    }
    const needed = ["background", "terminal_foreground", "selection", ...Array.from({ length: 16 }, (_, i) => `ansi${i}`)];
    if (!needed.every((key) => colors[key])) continue;
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(colors.background.slice(at, at + 2), 16));
    catalog.push({ name, light: 0.299 * r + 0.587 * g + 0.114 * b > 140, colors });
  }
  return catalog;
}

function walk(node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function withoutProbe(layout) {
  const copy = structuredClone(layout);
  walk(copy, (node) => {
    if (node.children) node.children = node.children.filter((child) => child.id !== PROBE);
  });
  return copy;
}

// The probe needs a block that is drawn, so it gets one pixel at the end of a column.
function withProbe(layout, reportUrl) {
  const copy = withoutProbe(layout);
  const column =
    copy.type === "column" ? copy : ((copy.children ?? []).findLast((child) => child.type === "column") ?? copy);
  column.children = [
    ...(column.children ?? []),
    { id: PROBE, type: "block", content: { mod: PROBE, props: { report: reportUrl } }, size: { px: 1 } },
  ];
  return copy;
}

function socketAlive() {
  return new Promise((resolve) => {
    const socket = net.connect(path.join(labHome, "herdr-app.sock"));
    const done = (alive) => {
      socket.destroy();
      resolve(alive);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(1500, () => done(false));
  });
}

async function prepareHome(options, reportUrl) {
  if (!fs.existsSync(mainHome)) throw new Error(`No Herdr home at ${mainHome}`);
  for (const dir of ["mods", "layouts", "themes"]) fs.mkdirSync(path.join(labHome, dir), { recursive: true });

  // Herdr's installed mods, then this checkout's on top, so unapplied mod changes show.
  await run("rsync", ["-aL", "--delete", `${mainHome}/mods/`, `${labHome}/mods/`]);
  if (fs.existsSync(path.join(source, "mods"))) await run("rsync", ["-aL", `${source}/mods/`, `${labHome}/mods/`]);
  fs.cpSync(path.join(here, "probe"), path.join(labHome, "mods", PROBE), { recursive: true });
  for (const from of [path.join(mainHome, "themes"), path.join(source, "themes")]) {
    if (!fs.existsSync(from)) continue;
    for (const name of fs.readdirSync(from)) {
      if (name.endsWith(".json") && name !== `${LAB}.json`) fs.copyFileSync(path.join(from, name), path.join(labHome, "themes", name));
    }
  }
  for (const name of ["keys.json", "settings.json", "programs.json"]) {
    if (fs.existsSync(path.join(mainHome, name))) fs.copyFileSync(path.join(mainHome, name), path.join(labHome, name));
  }

  const layoutName = options.layout ?? readJsonOr(path.join(mainHome, "shared.json"), {}).layout ?? "main";
  const inRepo = path.join(source, "layouts", `${layoutName}.json`);
  const installed = path.join(mainHome, "layouts", `${layoutName}.json`);
  const layoutSource = fs.existsSync(inRepo) ? inRepo : installed;
  if (!fs.existsSync(layoutSource)) throw new Error(`No layout named ${layoutName}`);

  const meta = readJsonOr(files.meta, {});
  const keep = !options.fresh && meta.layout === layoutName && fs.existsSync(files.layout);
  if (!keep) {
    fs.rmSync(files.theme, { force: true });
    fs.rmSync(path.join(labHome, "layouts/.state", `${LAB}.json`), { force: true });
  }
  const layout = withProbe(keep ? readJson(files.layout) : readJson(layoutSource), reportUrl);
  if (fs.existsSync(files.theme)) layout.theme = LAB;
  writeJson(files.layout, layout);
  writeJson(files.meta, { layout: layoutName });

  const shared = readJsonOr(path.join(labHome, "shared.json"), {});
  if (shared.layout !== LAB) {
    writeJson(path.join(labHome, "shared.json"), { ...shared, layout: LAB, "frame.welcomed": "finished" });
  }

  return { layoutName, saveLayoutTo: fs.existsSync(inRepo) ? inRepo : null };
}

async function openWindow() {
  if (await socketAlive()) {
    await run("herdr-app", ["do", "layout.switch", JSON.stringify({ name: LAB })], { env: labEnv }).catch(() => {});
    return;
  }
  await run("open", ["-n", "-b", "dev.herdr.app", "--env", `HERDR_APP_HOME=${labHome}`]);
  for (let i = 0; i < 60; i++) {
    if (await socketAlive()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The lab window did not start");
}

const herdr = async (...args) => (await run("herdr-app", args, { env: labEnv })).stdout;
const command = (name, args = {}) => herdr("do", name, JSON.stringify(args));

// The lab window shows a space of its own with sample output. Looking at a
// space the main window also shows would resize those terminals to this window.
async function openDemoSpace() {
  const find = async () => JSON.parse(await herdr("ls")).spaces.find((space) => space.name === LAB);
  let space = await find();
  if (!space) {
    const demo = path.join(here, "demo.sh");
    // Started in this checkout, so the status bar has git to show.
    await command("space.new", { name: LAB, folder: repo, tab: "sample", argv: ["bash", demo, "palette"], focus: false });
    space = await find();
    await command("pane.split", { direction: "right", pane: space.tabs[0].terminals[0].pane, argv: ["bash", demo, "log"] });
  }
  await command("space.select", { id: space.id });
  return space.id;
}

const options = parseArgs(process.argv.slice(2));

// One lab at a time: a second one would take over the first one's window and work.
const other = readJsonOr(files.running, null);
if (other) {
  let alive = true;
  try {
    process.kill(other.pid, 0);
  } catch {
    alive = false;
  }
  if (alive) {
    process.stderr.write(`The theme lab is already running: ${other.address}\n`);
    process.exit(1);
  }
}

let probe = null;
let shotVersion = 0;
let shotRunning = false;
let lastChange = 0;
let problems = [];
const listeners = new Set();
let lab = null;

function broadcast(event, data) {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of listeners) res.write(message);
}

function findProblems() {
  const found = [];
  for (const dir of ["", "layouts", "themes"]) {
    const folder = path.join(labHome, dir);
    for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
      if (name.endsWith(".error")) found.push(`${path.join(dir, name)}: ${fs.readFileSync(path.join(folder, name), "utf8").trim()}`);
    }
  }
  return found;
}

// Frames are asked of the window while changes arrive and for a moment after:
// they give the page its picture, and make a covered window draw (and the probe
// report). Herdr takes up to 200 ms to notice a changed file, so the last frame
// comes well after the last change.
const SETTLE_MS = 800;
async function requestShot() {
  lastChange = Date.now();
  if (shotRunning) return;
  shotRunning = true;
  while (Date.now() - lastChange < SETTLE_MS) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    try {
      await herdr("shot", files.shot);
      shotVersion += 1;
      broadcast("shot", shotVersion);
    } catch {
      // The window is closed or still starting; the next change asks again.
    }
    const found = findProblems();
    if (found.join("\n") !== problems.join("\n")) {
      problems = found;
      broadcast("problems", problems);
    }
  }
  shotRunning = false;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function save({ name, look }) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? "")) throw new Error("Use lowercase letters, digits and dashes for the name");
  if (name === LAB || PRESETS.includes(name)) throw new Error(`${name} is taken by Herdr`);
  const written = [];
  const themeFile = path.join(source, "themes", `${name}.json`);
  fs.writeFileSync(themeFile, formatTheme(readJson(files.theme)));
  written.push(path.relative(repo, themeFile));
  if (look && lab.saveLayoutTo) {
    const layout = withoutProbe(readJson(files.layout));
    layout.theme = name;
    writeJson(lab.saveLayoutTo, layout);
    written.push(path.relative(repo, lab.saveLayoutTo));
  }
  return written;
}

const VIEW_COMMANDS = new Set(["layout.select", "layout.show", "layout.hide"]);

async function handle(req, res) {
  const url = new URL(req.url, "http://localhost");
  const route = `${req.method} ${url.pathname}`;
  const json = (value, status = 200) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };

  if (req.method !== "GET" && route !== "POST /probe") {
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return json({ error: "Wrong origin" }, 403);
  }

  switch (route) {
    case "GET /": {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(fs.readFileSync(path.join(here, "ui.html")));
    }
    case "GET /state":
      return json({
        layout: readJson(files.layout),
        theme: readJsonOr(files.theme, null),
        probe,
        problems,
        shot: shotVersion,
        layoutName: lab.layoutName,
        canSaveLook: Boolean(lab.saveLayoutTo),
      });
    case "GET /catalog":
      return json(ghosttyThemes());
    case "GET /events": {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write("retry: 1000\n\n");
      listeners.add(res);
      req.on("close", () => listeners.delete(res));
      return;
    }
    case "GET /shot.png": {
      if (!fs.existsSync(files.shot)) return json({ error: "No picture yet" }, 404);
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
      return res.end(fs.readFileSync(files.shot));
    }
    case "POST /probe": {
      probe = JSON.parse(await readBody(req));
      broadcast("probe", probe);
      return json({});
    }
    case "PUT /theme":
    case "PUT /layout": {
      const value = JSON.parse(await readBody(req));
      fs.writeFileSync(url.pathname === "/theme" ? files.theme : files.layout, `${JSON.stringify(value, null, 2)}\n`);
      requestShot();
      return json({});
    }
    case "POST /do": {
      const { command: name, args } = JSON.parse(await readBody(req));
      if (!VIEW_COMMANDS.has(name)) return json({ error: "Not a view command" }, 400);
      await command(name, args ?? {});
      requestShot();
      return json({});
    }
    case "POST /refresh":
      requestShot();
      return json({});
    case "POST /save":
      return json({ written: save(JSON.parse(await readBody(req))) });
    default:
      return json({ error: "Not found" }, 404);
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: error.message }));
  });
});

async function close() {
  fs.rmSync(files.running, { force: true });
  server.closeAllConnections();
  server.close();
  if (await socketAlive()) {
    if (lab?.space) await command("space.close", { id: lab.space, confirmed: true }).catch(() => {});
    await command("app.quit").catch(() => {});
  }
  process.exit(0);
}

server.listen(0, "127.0.0.1", async () => {
  const address = `http://127.0.0.1:${server.address().port}`;
  try {
    lab = await prepareHome(options, `${address}/probe`);
    writeJson(files.running, { pid: process.pid, address });
    await openWindow();
    if (options.demo) lab.space = await openDemoSpace();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  requestShot();
  process.stdout.write(`Theme lab: ${address}\nRestyling the ${lab.layoutName} layout. Ctrl-C closes the lab window.\n`);
  if (options.browser) spawn("open", [address], { stdio: "ignore", detached: true }).unref();
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
});
