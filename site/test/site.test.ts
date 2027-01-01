import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"

import { CopyCommands, Install, InstallMessage } from "../src/Install.ts"
import { PostureDemo } from "../src/PostureDemo.ts"

const status = HtmlLocator.role("status")
const slider = HtmlLocator.role("slider", { name: "Drag to sit up" })

describe("PostureDemo", () => {
  it.effect("stops glowing when the visitor sits up", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(PostureDemo, {})
      s.expect(status)
        .toHaveText("Ear in front of shoulder. The glow is on.")
        .type(slider, "95")
        .expect(status)
        .toHaveText("Ear over shoulder. The glow is off.")
    })
  )
})

describe("Install", () => {
  it.effect("says whether the commands were copied", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Install, {})
      s.click("Copy commands")
        .resolve(CopyCommands, InstallMessage.SucceededCopyCommands())
        .expect(HtmlLocator.role("button"))
        .toHaveText("Copied")
        .click("Copied")
        .resolve(CopyCommands, InstallMessage.FailedCopyCommands())
        .expect(HtmlLocator.role("button"))
        .toHaveText("Select the text to copy it")
    })
  )
})
