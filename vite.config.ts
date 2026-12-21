import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
  // permite abrir pelo endereço do GitHub Codespaces (…app.github.dev)
  server: { allowedHosts: [".app.github.dev", ".githubpreview.dev"] },
  preview: { allowedHosts: [".app.github.dev", ".githubpreview.dev"] },
  ssr: {
    // mysql2 é usado apenas nas funções de servidor
    external: ["mysql2", "mysql2/promise"],
  },
});
