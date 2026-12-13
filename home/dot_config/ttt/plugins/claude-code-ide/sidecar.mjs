#!/usr/bin/env node
// Claude Code IDE bridge for ttt. The ttt plugin next to this file spawns it.
//
// Claude Code finds an editor through a lock file in ~/.claude/ide/ and talks
// to it over a local WebSocket, speaking MCP. ttt plugins cannot listen on a
// socket, so this process does it and relays to the plugin over stdio as
// newline-delimited JSON.

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

const HELP = `Usage: node sidecar.mjs [-h|--help]

Claude Code IDE bridge for the ttt editor. Started by the claude-code-ide ttt
plugin; not meant to be run by hand.

Serves Claude Code's IDE protocol (MCP over WebSocket) on a random 127.0.0.1
port and advertises it in ~/.claude/ide/<port>.lock, so the editor appears
under /ide in Claude Code. The lock file is removed on exit.

stdin   JSON lines from the plugin: hello, selection, mention, diff_decision
stdout  JSON lines to the plugin: open_file, open_diff, close_diff, clients, notify
stderr  log lines
`;

if (process.argv.includes("-h") || process.argv.includes("--help")) {
  process.stdout.write(HELP);
  process.exit(0);
}

const IDE_NAME = "ttt";
const LOCK_DIR = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "ide");
const AUTH_TOKEN = randomUUID();
const EDITOR_PID = process.ppid;
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

let workspaceFolders = [process.cwd()];
let latestSelection = null;
let lockPath = null;
const clients = new Set();
// Diffs Claude is waiting on, oldest first: { tabName, client, id, contents, diff }
const pendingDiffs = [];

const log = (...args) => process.stderr.write(args.join(" ") + "\n");
const toPlugin = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");

// ---------------------------------------------------------------- lock file

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

// Remove lock files left by earlier bridges: ones whose editor has exited, and
// ones for this editor (a plugin reload starts a fresh bridge on a new port).
function removeStaleLocks() {
  let names = [];
  try {
    names = fs.readdirSync(LOCK_DIR).filter((name) => name.endsWith(".lock"));
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(LOCK_DIR, name);
    try {
      const lock = JSON.parse(fs.readFileSync(file, "utf8"));
      if (lock.ideName !== IDE_NAME) continue;
      if (lock.pid === EDITOR_PID || !isAlive(lock.pid)) fs.unlinkSync(file);
    } catch {
      // Unreadable or mid-write: leave it to its owner.
    }
  }
}

function writeLock(port) {
  fs.mkdirSync(LOCK_DIR, { recursive: true });
  removeStaleLocks();
  lockPath = path.join(LOCK_DIR, `${port}.lock`);
  const body = JSON.stringify({
    pid: EDITOR_PID,
    workspaceFolders,
    ideName: IDE_NAME,
    transport: "ws",
    authToken: AUTH_TOKEN,
  });
  fs.writeFileSync(lockPath + ".tmp", body, { mode: 0o600 });
  fs.renameSync(lockPath + ".tmp", lockPath);
}

function shutdown() {
  if (lockPath) {
    try {
      fs.unlinkSync(lockPath);
    } catch {}
  }
  process.exit(0);
}

// ---------------------------------------------------------------- websocket

function encodeFrame(opcode, payload) {
  const data = typeof payload === "string" ? Buffer.from(payload) : payload;
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, data.length]);
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  return Buffer.concat([header, data]);
}

// Returns { fin, opcode, payload, size } or null when the buffer holds less
// than one whole frame.
function decodeFrame(buf) {
  if (buf.length < 2) return null;
  const fin = (buf[0] & 0x80) !== 0;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let length = buf[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buf.length < 4) return null;
    length = buf.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buf.length < 10) return null;
    length = Number(buf.readBigUInt64BE(2));
    offset = 10;
  }
  const maskOffset = offset;
  if (masked) offset += 4;
  if (buf.length < offset + length) return null;
  const payload = Buffer.from(buf.subarray(offset, offset + length));
  if (masked) {
    for (let i = 0; i < length; i++) payload[i] ^= buf[maskOffset + (i % 4)];
  }
  return { fin, opcode, payload, size: offset + length };
}

function send(client, msg) {
  if (client.socket.writable) client.socket.write(encodeFrame(0x1, JSON.stringify(msg)));
}

function broadcast(msg) {
  for (const client of clients) send(client, msg);
}

function dropClient(client) {
  if (!clients.delete(client)) return;
  client.socket.destroy();
  const before = pendingDiffs.length;
  for (let i = pendingDiffs.length - 1; i >= 0; i--) {
    if (pendingDiffs[i].client === client) pendingDiffs.splice(i, 1);
  }
  if (pendingDiffs.length !== before) showCurrentDiff();
  toPlugin({ type: "clients", count: clients.size });
}

function onSocketData(client, chunk) {
  client.buffer = Buffer.concat([client.buffer, chunk]);
  for (;;) {
    const frame = decodeFrame(client.buffer);
    if (!frame) return;
    client.buffer = client.buffer.subarray(frame.size);
    switch (frame.opcode) {
      case 0x8: // close
        if (client.socket.writable) client.socket.write(encodeFrame(0x8, Buffer.alloc(0)));
        dropClient(client);
        return;
      case 0x9: // ping
        if (client.socket.writable) client.socket.write(encodeFrame(0xa, frame.payload));
        break;
      case 0xa: // pong
        client.alive = true;
        break;
      case 0x0: // continuation
      case 0x1: // text
        client.parts.push(frame.payload);
        if (frame.fin) {
          const text = Buffer.concat(client.parts).toString("utf8");
          client.parts = [];
          onMessage(client, text);
        }
        break;
    }
  }
}

const server = createServer((_req, res) => {
  res.writeHead(400);
  res.end();
});

server.on("upgrade", (req, socket, head) => {
  const key = req.headers["sec-websocket-key"];
  if (req.headers["x-claude-code-ide-authorization"] !== AUTH_TOKEN) {
    socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
    return;
  }
  if (typeof key !== "string") {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    return;
  }
  const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
  const protocol = req.headers["sec-websocket-protocol"];
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      (protocol ? `Sec-WebSocket-Protocol: ${String(protocol).split(",")[0].trim()}\r\n` : "") +
      "\r\n",
  );
  const client = { socket, buffer: Buffer.alloc(0), parts: [], alive: true };
  clients.add(client);
  toPlugin({ type: "clients", count: clients.size });
  socket.on("data", (chunk) => onSocketData(client, chunk));
  socket.on("close", () => dropClient(client));
  socket.on("error", () => dropClient(client));
  if (head.length > 0) onSocketData(client, head);
});

setInterval(() => {
  for (const client of clients) {
    if (!client.alive) {
      dropClient(client);
      continue;
    }
    client.alive = false;
    if (client.socket.writable) client.socket.write(encodeFrame(0x9, Buffer.alloc(0)));
  }
}, 30_000).unref();

// ---------------------------------------------------------------------- mcp

const noArgs = { type: "object", properties: {} };
const TOOLS = [
  {
    name: "openFile",
    description: "Open a file in the editor, optionally at the line containing startText",
    inputSchema: {
      type: "object",
      properties: { filePath: { type: "string" }, startText: { type: "string" } },
      required: ["filePath"],
    },
  },
  {
    name: "openDiff",
    description: "Show a proposed change to a file as a diff in the editor",
    inputSchema: {
      type: "object",
      properties: {
        old_file_path: { type: "string" },
        new_file_path: { type: "string" },
        new_file_contents: { type: "string" },
        tab_name: { type: "string" },
      },
      required: ["old_file_path", "new_file_path", "new_file_contents", "tab_name"],
    },
  },
  {
    name: "close_tab",
    description: "Close a diff opened with openDiff",
    inputSchema: { type: "object", properties: { tab_name: { type: "string" } }, required: ["tab_name"] },
  },
  { name: "closeAllDiffTabs", description: "Close every diff opened with openDiff", inputSchema: noArgs },
  { name: "getCurrentSelection", description: "Get the selection in the active editor", inputSchema: noArgs },
  { name: "getLatestSelection", description: "Get the most recent selection", inputSchema: noArgs },
  { name: "getOpenEditors", description: "Get the active editor tab", inputSchema: noArgs },
  { name: "getWorkspaceFolders", description: "Get the workspace folder paths", inputSchema: noArgs },
];

// Claude Code calls these whether or not they are listed. ttt plugins cannot
// read LSP diagnostics or buffer dirty state, so they answer with nothing.
const STUBS = {
  getDiagnostics: () => [],
  checkDocumentDirty: () => ({ isDirty: false }),
  saveDocument: () => ({ success: true }),
  executeCode: () => ({ success: false }),
};

const textResult = (...texts) => ({ content: texts.map((text) => ({ type: "text", text })) });
const jsonResult = (value) => textResult(JSON.stringify(value));

function selectionParams(sel) {
  return {
    text: sel.text,
    filePath: sel.filePath,
    fileUrl: "file://" + sel.filePath,
    selection: { start: sel.start, end: sel.end, isEmpty: sel.isEmpty },
  };
}

function onMessage(client, text) {
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    send(client, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (msg.id === undefined || msg.id === null) {
    if (msg.method === "ide_connected" && latestSelection) {
      // Give Claude Code a moment to finish connecting before the first update.
      setTimeout(() => {
        if (clients.has(client) && latestSelection) {
          send(client, { jsonrpc: "2.0", method: "selection_changed", params: selectionParams(latestSelection) });
        }
      }, 500);
    }
    return;
  }
  if (msg.method === undefined) return; // a reply to nothing we asked
  const reply = (result) => send(client, { jsonrpc: "2.0", id: msg.id, result });
  const fail = (code, message) => send(client, { jsonrpc: "2.0", id: msg.id, error: { code, message } });

  switch (msg.method) {
    case "initialize":
      reply({
        protocolVersion: msg.params?.protocolVersion || "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "ttt-claude-code-ide", version: "1.0.0" },
      });
      return;
    case "ping":
      reply({});
      return;
    case "tools/list":
      reply({ tools: TOOLS });
      return;
    case "tools/call":
      callTool(client, msg.id, msg.params?.name, msg.params?.arguments || {}, reply, fail);
      return;
    default:
      fail(-32601, "Method not found");
  }
}

function callTool(client, id, name, args, reply, fail) {
  switch (name) {
    case "openFile":
      toPlugin({ type: "open_file", path: args.filePath, line: findLine(args.filePath, args.startText) });
      reply(textResult(`Opened file: ${args.filePath}`));
      return;
    case "openDiff":
      openDiff(client, id, args).catch((err) => {
        log("openDiff failed:", err.message);
        fail(-32603, err.message);
      });
      return; // answered when the diff is accepted or rejected
    case "close_tab": {
      const index = pendingDiffs.findIndex((diff) => diff.tabName === args.tab_name);
      if (index !== -1) {
        pendingDiffs.splice(index, 1);
        showCurrentDiff();
      }
      reply(textResult("TAB_CLOSED"));
      return;
    }
    case "closeAllDiffTabs": {
      const count = pendingDiffs.length;
      pendingDiffs.length = 0;
      showCurrentDiff();
      reply(textResult(`CLOSED_${count}_DIFF_TABS`));
      return;
    }
    case "getCurrentSelection":
    case "getLatestSelection":
      reply(jsonResult(latestSelection ? selectionParams(latestSelection) : { success: false, message: "No active editor" }));
      return;
    case "getOpenEditors":
      reply(
        jsonResult({
          tabs: latestSelection
            ? [{ uri: "file://" + latestSelection.filePath, isActive: true, label: path.basename(latestSelection.filePath) }]
            : [],
        }),
      );
      return;
    case "getWorkspaceFolders":
      reply(jsonResult({ folders: workspaceFolders.map((folder) => ({ name: path.basename(folder), uri: "file://" + folder, path: folder })) }));
      return;
    default:
      if (name in STUBS) reply(jsonResult(STUBS[name]()));
      else fail(-32601, `Tool not found: ${name}`);
  }
}

// 1-based line of the first occurrence of startText, or undefined.
function findLine(filePath, startText) {
  if (!startText) return undefined;
  try {
    const text = fs.readFileSync(filePath, "utf8");
    const index = text.indexOf(startText);
    if (index === -1) return undefined;
    return text.slice(0, index).split("\n").length;
  } catch {
    return undefined;
  }
}

// -------------------------------------------------------------------- diffs

function displayPath(filePath) {
  for (const folder of workspaceFolders) {
    const rel = path.relative(folder, filePath);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
  }
  return filePath.replace(/^\/+/, "");
}

// Unified diff with git-style headers, or "" when nothing changes.
async function unifiedDiff(filePath, newContents) {
  const exists = fs.existsSync(filePath);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ttt-claude-diff-"));
  try {
    const oldFile = path.join(dir, "old");
    const newFile = path.join(dir, "new");
    fs.writeFileSync(oldFile, exists ? fs.readFileSync(filePath) : "");
    fs.writeFileSync(newFile, newContents);
    const stdout = await new Promise((resolve, reject) => {
      execFile(
        "git",
        ["diff", "--no-index", "--no-color", "--no-ext-diff", "--", oldFile, newFile],
        { maxBuffer: 64 * 1024 * 1024 },
        // git exits 1 when the files differ.
        (err, out) => (err && err.code !== 1 ? reject(err) : resolve(out)),
      );
    });
    const hunks = stdout.indexOf("\n@@");
    if (hunks === -1) return "";
    const name = displayPath(filePath);
    const header = exists
      ? `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}`
      : `diff --git a/${name} b/${name}\nnew file mode 100644\n--- /dev/null\n+++ b/${name}`;
    return header + stdout.slice(hunks);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function openDiff(client, id, args) {
  const filePath = args.old_file_path || args.new_file_path;
  const diff = await unifiedDiff(filePath, args.new_file_contents ?? "");
  if (!clients.has(client)) return;
  const stale = pendingDiffs.findIndex((entry) => entry.tabName === args.tab_name);
  if (stale !== -1) pendingDiffs.splice(stale, 1);
  pendingDiffs.push({ tabName: args.tab_name, client, id, contents: args.new_file_contents ?? "", diff, filePath });
  showCurrentDiff();
}

// The editor shows one diff at a time: the newest one Claude is waiting on.
function showCurrentDiff() {
  const current = pendingDiffs[pendingDiffs.length - 1];
  if (current && current.diff) {
    toPlugin({ type: "open_diff", title: `Claude: ${path.basename(current.filePath)}`, diff: current.diff });
  } else {
    toPlugin({ type: "close_diff" });
  }
}

function decideDiff(accept) {
  const current = pendingDiffs.pop();
  if (!current) {
    toPlugin({ type: "notify", message: "No Claude diff is waiting" });
    return;
  }
  const result = accept ? textResult("FILE_SAVED", current.contents) : textResult("DIFF_REJECTED", current.tabName);
  send(current.client, { jsonrpc: "2.0", id: current.id, result });
  showCurrentDiff();
}

// ------------------------------------------------------------------- plugin

function onPluginMessage(msg) {
  switch (msg.type) {
    case "hello":
      if (Array.isArray(msg.workspaces) && msg.workspaces.length > 0) workspaceFolders = msg.workspaces;
      server.listen(0, "127.0.0.1", () => {
        writeLock(server.address().port);
        log(`listening on 127.0.0.1:${server.address().port}`);
      });
      return;
    case "selection":
      latestSelection = { filePath: msg.filePath, text: msg.text, start: msg.start, end: msg.end, isEmpty: msg.isEmpty };
      broadcast({ jsonrpc: "2.0", method: "selection_changed", params: selectionParams(latestSelection) });
      return;
    case "mention":
      if (clients.size === 0) {
        toPlugin({ type: "notify", message: "Claude Code is not connected. Run /ide in Claude Code." });
        return;
      }
      broadcast({
        jsonrpc: "2.0",
        method: "at_mentioned",
        params: { filePath: msg.filePath, lineStart: msg.lineStart, lineEnd: msg.lineEnd },
      });
      return;
    case "diff_decision":
      decideDiff(msg.accept === true);
      return;
  }
}

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  try {
    onPluginMessage(JSON.parse(line));
  } catch (err) {
    log("bad message from plugin:", err.message);
  }
});
lines.on("close", shutdown); // the editor went away

server.on("error", (err) => {
  log("server error:", err.message);
  process.exit(1);
});
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, shutdown);
