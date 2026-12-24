import { defineConfig } from "vite"

// The app in the browser. The Worker serves what this builds.
export default defineConfig({
  root: "app",
  build: { outDir: "../dist", emptyOutDir: true }
})
