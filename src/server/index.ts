import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { createRequestHandler } from "./http-handler.js";
import { SessionStore } from "./session-store.js";

const directory = dirname(fileURLToPath(import.meta.url));
const staticRoot = resolve(directory, "../../dist");
const port = Number.parseInt(process.env.HARNESS_TRACE_PORT ?? "4173", 10);
const store = new SessionStore();
const server = createServer(createRequestHandler(store, staticRoot));

server.listen(Number.isFinite(port) ? port : 4173, "127.0.0.1", () => {
  console.log(`Harness Trace listening on http://127.0.0.1:${Number.isFinite(port) ? port : 4173}`);
});
