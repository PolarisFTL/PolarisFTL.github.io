import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { registerAdminApi } from "./admin/server/api.mjs";
import { configureGitHubNetwork } from "./admin/server/github-network.mjs";

const projectRoot = dirname(fileURLToPath(import.meta.url));
const adminRoot = join(projectRoot, "admin");
const port = 5174;

export default defineConfig({
  root: adminRoot,
  publicDir: false,
  cacheDir: join(projectRoot, "node_modules", ".vite-admin"),
  plugins: [react(), {
    name: "local-homepage-admin",
    configureServer(server) {
      const restoreNetwork = configureGitHubNetwork();
      if (restoreNetwork) server.httpServer?.once("close", restoreNetwork);
      server.middlewares.use(registerAdminApi(projectRoot, port));
    },
  }],
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    cors: false,
    fs: { allow: [adminRoot, join(projectRoot, "node_modules")] },
    headers: {
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    },
  },
});
