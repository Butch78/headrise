import { Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"

import { Install } from "./Install.ts"
import { PostureDemo } from "./PostureDemo.ts"
import { AppRoute } from "./routes.ts"
import { Stretches } from "./stretches.ts"

const fact = <M>(h: Html.H<M>, title: string, text: string) =>
  h.div.class("fact").children(h.h3.children(title), h.p.children(text))

const study = <M>(h: Html.H<M>, title: string, text: string, link: string, href: string) =>
  h.div
    .class("fact")
    .children(h.h3.children(title), h.p.children(text), h.p.children(h.a.attr("href", href).children(link)))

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
      ? h.main
          .class("missing")
          .children(
            h.h1.children("There is no page here"),
            h.p.children(h.a.attr("href", "/").children("Go to the Headrise home page"))
          )
      : h.div(
          h.header
            .class("bar")
            .children(
              h.a.class("name").attr("href", "/").children("Headrise"),
              h.a.attr("href", "#install").children("Install")
            ),
          h.main.children(
            PostureDemo(h, {}),
            h.section
              .class("facts")
              .children(
                h.h2.children("How it watches"),
                fact(
                  h,
                  "5 minutes to learn",
                  "Sit the way you want to sit. Headrise remembers it and compares you with that, not with a textbook."
                ),
                fact(
                  h,
                  "3 seconds a minute",
                  "The camera is on for a short look, then off again. If you have slipped, it looks again before it says anything."
                ),
                fact(
                  h,
                  "Glows until you sit up",
                  "The edge of the screen turns orange, and a short note says what slipped. It clears when you are back."
                )
              ),
            h.section
              .id("research")
              .class("facts")
              .children(
                h.h2.children("What the research says"),
                study(
                  h,
                  "Neck pain and a forward head go together in adults",
                  "A review of 15 studies found that adults with neck pain held their heads further forward on average, and that a more forward head went with more pain and disability. In teenagers, most measures showed no link.",
                  "Mahmoud and others, 2019",
                  "https://pmc.ncbi.nlm.nih.gov/articles/PMC6942109/"
                ),
                study(
                  h,
                  "That does not make it the cause",
                  "Those studies measured people once, so they cannot show which came first. Another followed 686 people from age 17 to 22. Slumping did not raise the risk of lasting neck pain, and women who sat more upright had more of it.",
                  "Richards and others, 2021",
                  "https://doi.org/10.1093/ptj/pzab007"
                ),
                fact(
                  h,
                  "What Headrise can see",
                  "A camera in front of you cannot measure ear to shoulder. Headrise notices your head coming closer or sinking, compared with the posture you taught it."
                )
              ),
            h.section
              .class("private")
              .children(
                h.h2.children("The pictures never leave your computer"),
                h.p.children(
                  "Each look is turned into a few numbers in memory, and the picture is thrown away. The monitor cannot open internet connections at all."
                ),
                h.p.children(
                  "Your history is a file on your own disk. If you use several devices, you can choose to sync the results through your own Cloudflare account."
                )
              ),
            h.section
              .class("breaks")
              .children(
                h.h2.children("Slouch a lot, and it is time to stretch"),
                h.p.children(
                  "After half an hour at your desk, or three slouches, a card in the corner of your screen leads you through three of these. The camera watches your technique while you stretch and gives you one tip at a time. It waits while you are on a call."
                ),
                Stretches(h)
              ),
            Install(h, {})
          ),
          h.footer.children(
            h.p.children("Headrise sees your head and shoulders, not your back. It is a reminder, not medical advice."),
            h.p.children("Pose tracking by MoveNet. This page is built with Effect UI.")
          )
        )
})
