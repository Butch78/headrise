import { plugin as htmlServer } from "effect/ui/html/HtmlServerVite"
import { defineConfig } from "vite"

// No `serverOutDir`: every page is rendered at build time and served as a file.
export default defineConfig({
  plugins: [htmlServer({ entry: "/src/entry.server.ts" })]
})
