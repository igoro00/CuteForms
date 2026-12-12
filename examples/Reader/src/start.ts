import { start } from "./generated/runtime";
await start(() => import("./generated/registry"));
