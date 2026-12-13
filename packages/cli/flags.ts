import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// An empty config, so a project's bunfig.toml (e.g. a preload) never runs from qtf.
// Windows has no /dev/null path that Bun accepts, so use an empty file there.
function emptyConfig() {
  if (process.platform !== "win32") return "/dev/null";
  const file = join(tmpdir(), "cuteforms-empty-bunfig.toml");
  if (!existsSync(file)) writeFileSync(file, "");
  return file;
}

/** Bun flags that ignore project-level bunfig.toml and .env files (no untrusted preloads). */
export const bunFlags = ["--no-env-file", "--config=" + emptyConfig(), "--no-install"];
