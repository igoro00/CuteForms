import { join } from "node:path";

export const windows = process.platform === "win32";
export const target = (windows ? "windows" : process.platform) + "-" + process.arch;
export const exe = windows ? ".exe" : "";

/** Bun flags that ignore project-level bunfig.toml and .env files (no untrusted preloads). */
export const bunFlags = (dir: string) =>
  ["--no-env-file", "--config=" + (windows ? join(dir, "empty.toml") : "/dev/null"), "--no-install"];
