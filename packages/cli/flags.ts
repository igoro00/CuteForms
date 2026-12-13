/** Bun flags that ignore project-level bunfig.toml and .env files (no untrusted preloads). */
export const bunFlags = ["--no-env-file", "--config=" + (process.platform === "win32" ? "NUL" : "/dev/null"), "--no-install"];
