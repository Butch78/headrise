import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { arrow, bust, face, shoulders, TILT } from "./silhouette.ts"

const FRONT = "0 0 300 262"

const card = <M>(
  h: Html.H<M>,
  title: string,
  seconds: number,
  text: string,
  viewBox: string,
  drawing: (h: Html.H<M>) => ReadonlyArray<View.Input<M, never>>
) =>
  h.li.class("stretch").children(
    h.svg.attrs({ viewBox, "aria-hidden": "true" }).children(...drawing(h)),
    h.h3.children(title),
    h.p.children(text),
    h.p.class("seconds").children(`${seconds} seconds`)
  )

/** Six of the nine stretches the breaks choose from, with their real lengths. */
export const Stretches = <M>(h: Html.H<M>) =>
  h.ul.class("stretches").children(
    card(h, "Neck tilt", 20, "Lower one ear towards its shoulder, then change sides.", FRONT, (h) => [
      shoulders(h, TILT.neck),
      h.g.attr("transform", TILT.transform).children(face(h)),
      arrow(h, "M184 14 A142 142 0 0 0 82 27", [82, 27], [-0.88, 0.48])
    ]),
    card(h, "Chin tuck", 15, "Draw your chin straight back. Hold for 3 seconds, let go, repeat.", "26 22 412 360", (h) => [
      ...bust(h, 0).paths,
      arrow(h, "M50 232 H146", [146, 232], [1, 0])
    ]),
    card(h, "Shoulder rolls", 15, "Lift your shoulders to your ears, then roll them back and down.", FRONT, (h) => [
      h.g.attr("transform", "translate(0 -20)").children(shoulders(h)),
      face(h),
      arrow(h, "M18 186 A56 56 0 0 1 80 134", [80, 134], [1, 0.06]),
      arrow(h, "M282 186 A56 56 0 0 0 220 134", [220, 134], [-1, 0.06])
    ]),
    card(h, "Shoulder blade squeeze", 15, "Pull your elbows back and squeeze. Hold for 3 seconds, let go.", FRONT, (h) => [
      shoulders(h),
      face(h),
      h.path.class("blade").attr("d", "M118 198 C112 216 116 234 130 246 M182 198 C188 216 184 234 170 246"),
      arrow(h, "M60 222 H102", [102, 222], [1, 0]),
      arrow(h, "M240 222 H198", [198, 222], [-1, 0])
    ]),
    card(h, "Chest opener", 12, "Hands behind your head, elbows wide, chest gently up.", FRONT, (h) => [
      h.path.class("limb").attr("d", "M66 200 L42 108 L122 80 M234 200 L258 108 L178 80"),
      shoulders(h),
      face(h),
      arrow(h, "M74 54 H28", [28, 54], [-1, 0]),
      arrow(h, "M226 54 H272", [272, 54], [1, 0])
    ]),
    card(h, "Reach up", 12, "Stretch both arms to the ceiling and breathe in deeply.", FRONT, (h) => [
      h.g.attr("transform", "translate(0 58)").children(
        h.path.class("limb").attr("d", "M68 204 L62 86 L104 -28 M232 204 L238 86 L196 -28"),
        shoulders(h),
        face(h)
      ),
      arrow(h, "M150 68 V18", [150, 18], [0, -1])
    ])
  )
