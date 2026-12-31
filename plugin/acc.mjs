// acc.ts
import fs from "node:fs/promises";

// src/accounts/desktop/folders.ts
var DATA_MARKS = ["config.json", "Local State"];
function desktopPathsOf(execPath, isWindows) {
  if (!execPath) return void 0;
  const separator = isWindows ? "\\" : "/";
  const parts = execPath.split(isWindows ? /[\\/]+/ : /\/+/);
  const at = parts.map((p) => isWindows ? p.toLowerCase() : p).lastIndexOf("claude-code");
  if (at < 3) return void 0;
  const name = parts[at - 1];
  const parentParts = parts.slice(0, at - 1);
  const parent = parentParts.join(separator) || separator;
  return {
    data: parent + separator + name,
    parent,
    name,
    separator,
    isWindows,
    isOwnParent: /claude/i.test(parentParts[parentParts.length - 1] ?? "")
  };
}
function mayBeDesktopFolder(paths, folder) {
  if (folder === paths.name || folder.startsWith(".")) return false;
  return paths.isOwnParent || folder.startsWith(paths.name + ".");
}
async function foldersBeside($2, paths) {
  const entries = await $2.fs.list(paths.parent).catch(() => []);
  const candidates = entries.filter((e) => e.kind === "dir" && !e.isLink && mayBeDesktopFolder(paths, e.name)).map((e) => e.name);
  const checked = await Promise.all(candidates.map(async (name) => {
    const marks = await Promise.all(DATA_MARKS.map((mark) => $2.fs.exists(paths.parent + paths.separator + name + paths.separator + mark).catch(() => false)));
    return marks.every(Boolean) ? name : void 0;
  }));
  return checked.filter((name) => name !== void 0).sort();
}

// acc.ts
var kind = (s) => s.isFile() ? "file" : s.isDirectory() ? "dir" : "other";
var $ = { fs: {
  exists: async (p) => fs.stat(p).then(() => true, () => false),
  list: async (p) => Promise.all((await fs.readdir(p)).map(async (n) => {
    const s = await fs.lstat(p + "/" + n);
    return { name: n, kind: kind(s), isLink: s.isSymbolicLink() };
  }))
} };
var real = process.env.CLAUDE_CODE_EXECPATH;
console.log("\u0111\u01B0\u1EDDng d\u1EABn th\u1EADt  =>", desktopPathsOf(real, false));
var usual = desktopPathsOf(real.replace("claude-code-fixed/a", "claude-code/2.1.358"), false);
console.log("\u0111\u01B0\u1EDDng d\u1EABn th\u01B0\u1EDDng =>", usual);
console.log("h\u1ED3 s\u01A1 c\u1EA5t c\u1EA1nh  =>", await foldersBeside($, usual));
