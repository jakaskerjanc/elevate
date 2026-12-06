import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset URLs, so the build works at any path (e.g. https://<user>.github.io/<repo>/).
  base: "./",
  build: { target: "es2022" },
});
