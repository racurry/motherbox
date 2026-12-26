#!/usr/bin/env node
// Writes the icon and emoji names the spaces icon dialog shows and searches.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const GLYPHS = "https://raw.githubusercontent.com/ryanoasis/nerd-fonts/master/glyphnames.json";
const EMOJI = "https://raw.githubusercontent.com/github/gemoji/master/db/emoji.json";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const mod = path.join(repo, "home/dot_config/herdr-app/mods/ya-spaces");

const USAGE = `Usage: icon-names.mjs

Download the names the ya-spaces icon dialog shows and searches, and write them
into home/dot_config/herdr-app/mods/ya-spaces/:

  glyphs.txt   Nerd Font glyphs, one "name hex" line each, from the Nerd Fonts
               project's list
  emoji.txt    emoji, one "emoji<tab>name and search words" line each, from
               GitHub's gemoji list

Run it again after a Nerd Font or emoji update, then
chezmoi apply ~/.config/herdr-app.

  -h, --help   show this help
`;

if (process.argv.slice(2).some((arg) => arg === "-h" || arg === "--help")) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const log = (level, message) => execFileSync("logger", ["-t", "motherbox", "-p", `user.${level}`, `motherbox: ${message}`]);

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

// Powerline separators and indent guides are shapes, not icons.
const SKIP = new Set(["pl", "ple", "indent", "indentation"]);

try {
  const glyphs = Object.entries(await fetchJson(GLYPHS))
    .filter(([name, glyph]) => glyph.code && !SKIP.has(name.split("-")[0]))
    .map(([name, glyph]) => `${name} ${glyph.code}`)
    .sort();
  fs.writeFileSync(path.join(mod, "glyphs.txt"), `${glyphs.join("\n")}\n`);

  // The name first, then the aliases and tags not already in it.
  const emoji = (await fetchJson(EMOJI)).map((e) => {
    const words = [...new Set([...e.aliases, ...e.tags].flatMap((w) => w.toLowerCase().split(/[_\s]+/)))];
    const extra = words.filter((w) => !e.description.toLowerCase().split(/\s+/).includes(w));
    return `${e.emoji}\t${[e.description, ...extra].join(" ")}`;
  });
  fs.writeFileSync(path.join(mod, "emoji.txt"), `${emoji.join("\n")}\n`);

  log("notice", `icon-names wrote ${glyphs.length} glyph names and ${emoji.length} emoji names`);
  process.stdout.write(`Wrote ${glyphs.length} glyph names and ${emoji.length} emoji names to ${path.relative(repo, mod)}\n`);
} catch (error) {
  log("error", `icon-names failed: ${error.message}`);
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
