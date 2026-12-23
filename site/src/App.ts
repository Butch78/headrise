import { Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { Install } from "./Install.ts"
import { PostureDemo } from "./PostureDemo.ts"
import { AppRoute } from "./routes.ts"

const fact = <M>(h: Html.H<M>, title: string, text: string) =>
  h.div.class("fact").children(h.h3.children(title), h.p.children(text))

export const App = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $,
  head: ({ props }) => [
    Head.title(props.route._tag === "Home" ? "Headrise: your screen glows when you slouch" : "Page not found: Headrise")
  ],
  view: (h) =>
    h.props.route._tag === "NotFound"
      ? h.main.class("missing").children(
        h.h1.children("There is no page here"),
        h.p.children(h.a.attr("href", "/").children("Go to the Headrise home page"))
      )
      : h.div(
        h.header.class("bar").children(
          h.a.class("name").attr("href", "/").children("Headrise"),
          h.a.attr("href", "#install").children("Install")
        ),
        h.main.children(
          PostureDemo(h, {}),
          h.section.class("facts").children(
            h.h2.children("How it watches"),
            fact(h, "5 minutes to learn", "Sit the way you want to sit. Headrise remembers it and compares you with that, not with a textbook."),
            fact(h, "3 seconds a minute", "The camera is on for a short look, then off again. If you have slipped, it looks again before it says anything."),
            fact(h, "Glows until you sit up", "The edge of the screen turns orange, and a short note says what slipped. It clears when you are back.")
          ),
          h.section.class("private").children(
            h.h2.children("The pictures never leave your computer"),
            h.p.children("Each look is turned into a few numbers in memory, and the picture is thrown away. The monitor cannot open internet connections at all."),
            h.p.children("Your history is a file on your own disk. If you use several devices, you can choose to sync the results through your own Cloudflare account.")
          ),
          h.section.class("breaks").children(
            h.h2.children("Slouch a lot, and it is time to stretch"),
            h.p.children(
              "Add the ",
              h.a.attr("href", "https://github.com/talhacaglar/stretch-buddies").children("Stretch Buddies"),
              " plugin and a small character leads you through a stretch after three slouches in an hour. It waits while you are on a call."
            )
          ),
          Install(h, {})
        ),
        h.footer.children(
          h.p.children("Headrise sees your head and shoulders, not your back. It is a reminder, not medical advice."),
          h.p.children("Pose tracking by MoveNet. This page is built with Effect UI.")
        )
      )
})
