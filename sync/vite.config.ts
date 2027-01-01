import { recommended } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "vite-plus"

import { fmt, lint } from "../lint.ts"

// The app in the browser. The Worker serves what this builds.
export default defineConfig({
  fmt,
  lint: lint(recommended),
  root: "app",
  build: { outDir: "../dist", emptyOutDir: true }
})
