import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

import { arrow, bust, face, pair, shoulders, TILT, torso } from "./silhouette.ts"

const FRONT = "0 0 300 262"
/** Wider, with room for the elbows. */
const ARMS_OUT = "-30 -14 360 314"

const card = <M>(
  h: Html.H<M>,
  title: string,
  seconds: number,
  text: string,
  viewBox: string,
  drawing: (h: Html.H<M>) => ReadonlyArray<View.Input<M, never>>
) =>
  h.li
    .class("stretch")
    .children(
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
    card(
      h,
      "Chin tuck",
      15,
      "Draw your chin straight back. Hold for 3 seconds, let go, repeat.",
      "26 22 412 360",
      (h) => [...bust(h, 0).paths, arrow(h, "M50 232 H146", [146, 232], [1, 0])]
    ),
    card(h, "Shoulder rolls", 15, "Lift your shoulders to your ears, then roll them back and down.", FRONT, (h) => [
      h.g.attr("transform", "translate(0 -20)").children(shoulders(h)),
      face(h),
      arrow(h, "M18 186 A56 56 0 0 1 80 134", [80, 134], [1, 0.06]),
      arrow(h, "M282 186 A56 56 0 0 0 220 134", [220, 134], [-1, 0.06])
    ]),
    card(
      h,
      "Shoulder blade squeeze",
      15,
      "Pull your elbows back and squeeze. Hold for 3 seconds, let go.",
      ARMS_OUT,
      (h) => [
        torso(h),
        face(h),
        ...pair(h, [
          [82, 204, 24],
          [58, 226, 24],
          [34, 276, 18],
          [16, 322, 15]
        ]),
        h.path.class("blade").attr("d", "M126 204 C120 222 123 240 135 254 M174 204 C180 222 177 240 165 254"),
        arrow(h, "M78 230 H112", [112, 230], [1, 0]),
        arrow(h, "M222 230 H188", [188, 230], [-1, 0])
      ]
    ),
    card(h, "Chest opener", 12, "Hands behind your head, elbows wide, chest gently up.", ARMS_OUT, (h) => [
      torso(h),
      face(h),
      ...pair(h, [
        [84, 208, 24],
        [48, 168, 21],
        [16, 124, 16],
        [12, 102, 14],
        [32, 92, 15],
        [72, 82, 13],
        [116, 74, 10]
      ]),
      arrow(h, "M42 50 H0", [0, 50], [-1, 0]),
      arrow(h, "M258 50 H300", [300, 50], [1, 0])
    ]),
    card(h, "Reach up", 12, "Stretch both arms to the ceiling and breathe in deeply.", "-64 -86 428 374", (h) => [
      torso(h),
      face(h),
      ...pair(
        h,
        [
          [84, 210, 24],
          [62, 164, 21],
          [50, 116, 18],
          [46, 80, 14],
          [51, 44, 15],
          [63, -8, 9],
          [69, -34, 12],
          [75, -56, 9],
          [78, -72, 5]
        ],
        // The thumb.
        [
          [70, -24, 7],
          [82, -34, 5],
          [88, -48, 4]
        ]
      ),
      arrow(h, "M150 2 V-58", [150, -58], [0, -1])
    ])
  )
