import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui

// Shows what the headrise monitor last saw, and passes it orders. The monitor keeps a small
// status file in the runtime folder; this only reads it, so it never touches the camera itself.
Ui.BarWidget {
  id: root
  moduleName: "aylwardm.headrise"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  readonly property string program: Quickshell.env("HOME") + "/.local/share/headrise/bin/headrise"
  readonly property var known: ["good", "checking", "slipped", "away", "no-camera", "paused", "learning", "stretching", "resting", "walk", "german", "off", "starting"]

  property string status: "off"
  property string advice: ""
  property int learned: 0
  property int learnOf: 0
  /** When the next stretch is planned, in seconds since 1970. 0 when none is. */
  property real stretchAt: 0
  property real clock: 0
  property string stance: "sitting"
  /** How you are doing: percentages, breaks, minutes. -1 when there is not enough to go by. */
  property var progress: ({})
  /** Eye breaks come by themselves. */
  property bool eyes: true
  /** And so do walks. The time of the next one is like stretchAt. */
  property bool walks: true
  property real walkAt: 0
  /** German breaks too, once you turn them on. */
  property bool german: false
  /** Your week is on the desktop background. */
  property bool background: false
  property bool heard: false
  property bool popupOpen: false

  readonly property bool running: status !== "off"
  readonly property string headline: status === "learning"
    ? strings.t("status.learning").arg(Commons.I18n.formatNumber(learned)).arg(Commons.I18n.formatNumber(learnOf))
    : status === "good" && stance === "standing" ? strings.t("status.good.standing")
    : strings.t("status." + status)
  readonly property string detail: status === "slipped" ? advice
    : status === "starting" ? "" : strings.t("detail." + status)

  readonly property int stretchIn: Math.ceil((stretchAt - clock) / 60)
  readonly property int walkIn: Math.ceil((walkAt - clock) / 60)
  readonly property string nextWalk: walkAt <= 0 ? ""
    : walkIn > 0 ? strings.t("walk.next").arg(Commons.I18n.formatNumber(walkIn)) : strings.t("walk.soon")
  readonly property string nextStretch: stretchAt <= 0 ? ""
    : stretchIn > 0 ? strings.t("stretch.next").arg(Commons.I18n.formatNumber(stretchIn)) : strings.t("stretch.soon")

  function close() { popupOpen = false }

  // Only fixed words reach the command line.
  function order(word) {
    close()
    Quickshell.execDetached([program, word])
  }
  function start() {
    close()
    status = "starting"
    Quickshell.execDetached(["systemctl", "--user", "start", "headrise.service"])
  }
  function toggle() {
    if (!running) start()
    else order(status === "paused" ? "resume" : "pause")
  }

  function read(raw) {
    try {
      const said = JSON.parse(String(raw || "").slice(0, 2000))
      status = known.indexOf(said.state) >= 0 ? said.state : "off"
      advice = String(said.advice || "").slice(0, 200)
      learned = Math.max(0, parseInt(said.learned, 10) || 0)
      learnOf = Math.max(0, parseInt(said.learnOf, 10) || 0)
      stretchAt = Math.max(0, Number(said.stretchAt) || 0)
      clock = Date.now() / 1000
      eyes = said.eyes !== false
      walks = said.walksOn !== false
      german = said.germanOn === true
      walkAt = Math.max(0, Number(said.walkAt) || 0)
      stance = said.stance === "standing" ? "standing" : "sitting"
      const number = (value) => typeof value === "number" && isFinite(value) ? Math.round(value) : -1
      progress = {
        upright: number(said.upright), usual: number(said.usual), best: number(said.best),
        longest: number(said.longest), breaks: number(said.breaks), goal: number(said.goal), streak: number(said.streak), walks: number(said.walks),
        points: number(said.points), level: number(said.level), into: number(said.into), levelTakes: number(said.levelTakes),
        challenge: ["upright", "breaks", "walks", "eyes"].indexOf(said.challenge) >= 0 ? said.challenge : "", have: number(said.have), want: number(said.want),
        gymWeek: number(said.gymWeek), gymGoal: number(said.gymGoal),
        badges: Array.isArray(said.badges) ? said.badges.slice(0, 10).map((has) => has === true) : [],
        week: Array.isArray(said.week) ? said.week.slice(0, 7).map(number) : []
      }
      heard = true
    } catch (e) {
      // Not written yet; the next change brings it.
    }
  }

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  FileView {
    id: statusFile
    path: Quickshell.env("XDG_RUNTIME_DIR") + "/headrise.json"
    watchChanges: true
    printErrors: false
    onLoaded: root.read(text())
    onFileChanged: reload()
  }

  // Written when the background is turned on or off, and by the background itself.
  FileView {
    id: weekFile
    path: Quickshell.env("XDG_RUNTIME_DIR") + "/headrise-week.json"
    watchChanges: true
    printErrors: false
    onLoaded: root.background = text().startsWith('{"on":true')
    onFileChanged: reload()
  }
  onPopupOpenChanged: if (popupOpen) weekFile.reload()

  // Looks for the file only until the monitor has written it once.
  Timer {
    interval: 3000
    repeat: true
    running: !root.heard
    onTriggered: statusFile.reload()
  }

  // Counts down only while someone can see it.
  Timer {
    interval: 5000
    repeat: true
    triggeredOnStart: true
    running: root.popupOpen
    onTriggered: root.clock = Date.now() / 1000
  }

  Ui.WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.status === "slipped" ? "\u{F0480}"
      : root.status === "paused" || root.status === "off" ? "\u{F0CC4}"
      : root.status === "stretching" ? "\u{F117C}"
      : root.status === "resting" ? "\u{F0208}"
      : root.status === "walk" ? "\u{F0583}"
      : root.status === "german" ? "\u{F05CA}"
      : root.status === "learning" ? "\u{F1180}" : "\u{F0CC3}"
    active: root.status === "slipped"
    dimmed: root.status === "paused" || root.status === "off" || root.status === "away" || root.status === "no-camera"
    tooltipText: root.headline + "\n" + strings.t("tooltip.hints")
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) root.toggle()
      else root.popupOpen = !root.popupOpen
    }
  }

  Ui.PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(290))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Column {
      id: column
      width: parent.width
      spacing: Style.space(6)

      Text {
        width: parent.width
        textFormat: Text.PlainText
        text: root.headline
        wrapMode: Text.WordWrap
        color: root.status === "slipped" ? Commons.Color.urgent : Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.subtitle
        font.bold: true
      }
      Text {
        width: parent.width
        visible: text !== ""
        textFormat: Text.PlainText
        text: root.detail
        wrapMode: Text.WordWrap
        color: Commons.Color.popups.text
        opacity: 0.75
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }
      Text {
        width: parent.width
        visible: text !== ""
        textFormat: Text.PlainText
        text: [root.nextStretch, root.nextWalk].filter((line) => line !== "").join("\n")
        wrapMode: Text.WordWrap
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }

      component Line: Text {
        width: parent.width
        visible: text !== ""
        textFormat: Text.PlainText
        wrapMode: Text.WordWrap
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }

      Item { width: 1; height: Style.space(4) }
      Line {
        text: {
          const p = root.progress, n = Commons.I18n.formatNumber
          return p.level > 0 ? strings.t("game.level").arg(n(p.level)).arg(n(p.points)) : ""
        }
      }
      // How far into this level.
      Rectangle {
        width: parent.width
        height: Style.space(6)
        radius: height / 2
        visible: root.progress.levelTakes > 0
        color: Qt.alpha(Commons.Color.popups.text, 0.1)
        Rectangle {
          width: parent.width * Math.max(0, Math.min(1, root.progress.into / root.progress.levelTakes)) || 0
          height: parent.height
          radius: parent.radius
          color: Commons.Color.popups.text
        }
      }
      Line {
        text: {
          const p = root.progress, n = Commons.I18n.formatNumber
          if (!p.challenge || !(p.want > 0)) return ""
          return p.have >= p.want ? strings.t("game.done").arg(strings.t("game." + p.challenge).arg(n(p.want)))
            : strings.t("game.today").arg(strings.t("game." + p.challenge).arg(n(p.want))).arg(n(p.have))
        }
      }
      Line {
        opacity: 0.75
        text: {
          const has = root.progress.badges || [], n = Commons.I18n.formatNumber
          if (has.length === 0) return ""
          const next = has.indexOf(false)
          return strings.t("game.badges").arg(n(has.filter((b) => b).length)).arg(n(has.length))
            + (next >= 0 ? strings.t("game.next").arg(strings.t("badge." + next)) : "")
        }
      }
      Item { width: 1; height: Style.space(4) }
      Line {
        text: {
          const p = root.progress, n = Commons.I18n.formatNumber
          return p.gymGoal > 0 ? strings.t("gym.week").arg(n(p.gymWeek)).arg(n(p.gymGoal)) : ""
        }
      }
      Line {
        text: {
          const p = root.progress
          if (!(p.goal > 0)) return ""
          const n = Commons.I18n.formatNumber
          return strings.t("progress.breaks").arg(n(p.breaks)).arg(n(p.goal))
            + (p.streak > 1 ? strings.t("progress.streak").arg(n(p.streak)) : "")
        }
      }
      Line { text: root.progress.walks > 0 ? strings.t("progress.walks").arg(Commons.I18n.formatNumber(root.progress.walks)) : "" }
      Line {
        text: {
          const p = root.progress, n = Commons.I18n.formatNumber
          if (!(p.upright >= 0)) return ""
          return p.usual >= 0 ? strings.t("progress.upright.usual").arg(n(p.upright)).arg(n(p.usual))
            : strings.t("progress.upright").arg(n(p.upright))
        }
      }
      // Time upright on each of the last seven days, today on the right.
      Row {
        id: week
        readonly property var days: root.progress.week || []
        width: parent.width
        height: visible ? Style.space(62) : 0
        spacing: Style.space(6)
        visible: days.some((day) => day >= 0)
        Repeater {
          model: week.days
          Item {
            id: day
            required property int modelData
            required property int index
            readonly property bool today: index === week.days.length - 1
            width: (week.width - week.spacing * 6) / 7
            height: week.height
            Rectangle {
              id: track
              width: parent.width
              height: parent.height - letter.height - Style.space(3)
              radius: Style.space(2)
              color: Commons.Color.popups.text
              opacity: 0.1
            }
            Rectangle {
              visible: day.modelData >= 0
              anchors.bottom: track.bottom
              width: parent.width
              height: Math.max(track.height * day.modelData / 100, 2)
              radius: Style.space(2)
              color: Commons.Color.popups.text
              opacity: day.today ? 1 : 0.5
            }
            Text {
              id: letter
              anchors.bottom: parent.bottom
              anchors.horizontalCenter: parent.horizontalCenter
              textFormat: Text.PlainText
              text: Qt.locale().dayName(new Date(Date.now() - (6 - day.index) * 86400000).getDay(), Locale.NarrowFormat)
              color: Commons.Color.popups.text
              opacity: day.today ? 1 : 0.6
              font.family: Style.font.family
              font.pixelSize: Style.font.caption || Style.font.body * 0.8
            }
          }
        }
      }
      Line {
        opacity: 0.75
        text: {
          const p = root.progress, n = Commons.I18n.formatNumber
          if (!(p.longest >= 5)) return ""
          return strings.t("progress.longest").arg(n(p.longest)) + (p.best >= 0 ? strings.t("progress.best").arg(n(p.best)) : "")
        }
      }
      Item { width: 1; height: Style.space(4) }
      Ui.Button {
        width: parent.width
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t(!root.running ? "action.start" : root.status === "paused" ? "action.resume" : "action.pause")
        onClicked: root.toggle()
      }
      // Two buttons side by side: the words on each, and the order it gives.
      component Pair: Row {
        id: pair
        property var choices: []
        width: parent.width
        spacing: Style.space(6)
        visible: root.running
        Repeater {
          model: pair.choices
          Ui.Button {
            required property var modelData
            width: (pair.width - pair.spacing) / 2
            bordered: true
            foreground: Commons.Color.popups.text
            text: strings.t(modelData[0])
            onClicked: root.order(modelData[1])
          }
        }
      }

      Ui.Button {
        width: parent.width
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t("action.gym")
        onClicked: root.order("gym")
      }
      Ui.Button {
        width: parent.width
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t(root.background ? "background.on" : "background.off")
        onClicked: {
          root.close()
          Quickshell.execDetached([root.program, "background", root.background ? "off" : "on"])
        }
      }
      Pair {
        visible: root.running && ["stretching", "resting", "walk", "german"].indexOf(root.status) < 0
        choices: [["action.stretch", "stretch"], ["action.eyes", "look-away"]]
      }
      Pair {
        choices: [root.eyes ? ["eyes.on", "eyes-off"] : ["eyes.off", "eyes-on"],
          root.walks ? ["walks.on", "walks-off"] : ["walks.off", "walks-on"]]
      }
      Pair {
        choices: [["action.german", "german"], root.german ? ["german.on", "german-off"] : ["german.off", "german-on"]]
      }

      // Each posture is only compared with itself, so a standing desk needs both.
      Line { visible: root.running; opacity: 0.75; text: strings.t("action.learn") }
      Pair { choices: [["posture.sitting", "learn-work"], ["posture.standing", "learn-standing"]] }
      Line { visible: root.running; opacity: 0.75; text: strings.t("action.save") }
      Pair { choices: [["posture.sitting", "save-now"], ["posture.standing", "save-standing"]] }
    }
  }
}
