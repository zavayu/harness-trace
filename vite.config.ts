import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { createRequestHandler } from "./src/server/http-handler.js";
import { SessionStore } from "./src/server/session-store.js";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "harness-trace-local-api",
      configureServer(server) {
        const handler = createRequestHandler(new SessionStore());
        server.middlewares.use((request, response, next) => {
          if (!request.url?.startsWith("/api/")) {
            next();
            return;
          }
          void handler(request, response).catch(next);
        });
      },
    },
  ],
});
