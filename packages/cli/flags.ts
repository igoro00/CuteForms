import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const windows = process.platform === "win32";
export const target = (windows ? "windows" : process.platform) + "-" + process.arch;
export const exe = windows ? ".exe" : "";

// An empty config, so a project's bunfig.toml (e.g. a preload) never runs from qtf.
// Windows has no /dev/null path that Bun accepts, so use an empty file there.
function emptyConfig() {
  if (!windows) return "/dev/null";
  const file = join(tmpdir(), "cuteforms-empty-bunfig.toml");
  if (!existsSync(file)) writeFileSync(file, "");
  return file;
}

/** Bun flags that ignore project-level bunfig.toml and .env files (no untrusted preloads). */
export const bunFlags = ["--no-env-file", "--config=" + emptyConfig(), "--no-install"];
