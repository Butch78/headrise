import { recommended } from "@effect/tsgo/oxlint-presets"
import { plugin as htmlServer } from "effect/ui/html/HtmlServerVite"
import { defineConfig, lazyPlugins } from "vite-plus"

import { fmt, lint } from "../lint.ts"

// No `serverOutDir`: every page is rendered at build time and served as a file.
export default defineConfig({
  fmt,
  lint: lint(recommended),
  plugins: lazyPlugins(() => [htmlServer({ entry: "/src/entry.server.ts" })])
})
