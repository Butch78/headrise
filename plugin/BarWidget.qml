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
  readonly property var known: ["good", "checking", "slipped", "away", "no-camera", "paused", "learning", "stretching", "off", "starting"]

  property string status: "off"
  property string advice: ""
  property int learned: 0
  property int learnOf: 0
  /** When the next stretch is planned, in seconds since 1970. 0 when none is. */
  property real stretchAt: 0
  property real clock: 0
  property bool heard: false
  property bool popupOpen: false

  readonly property bool running: status !== "off"
  readonly property string headline: status === "learning"
    ? strings.t("status.learning").arg(Commons.I18n.formatNumber(learned)).arg(Commons.I18n.formatNumber(learnOf))
    : strings.t("status." + status)
  readonly property string detail: status === "slipped" ? advice
    : status === "starting" ? "" : strings.t("detail." + status)

  readonly property int stretchIn: Math.ceil((stretchAt - clock) / 60)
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
        text: root.nextStretch
        wrapMode: Text.WordWrap
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }
      Item { width: 1; height: Style.space(2) }
      Ui.Button {
        width: parent.width
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t(!root.running ? "action.start" : root.status === "paused" ? "action.resume" : "action.pause")
        onClicked: root.toggle()
      }
      Ui.Button {
        width: parent.width
        visible: root.running && root.status !== "stretching"
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t("action.stretch")
        onClicked: root.order("stretch")
      }
      Ui.Button {
        width: parent.width
        visible: root.running
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t(root.status === "learning" ? "action.relearn" : "action.learn")
        onClicked: root.order("learn-work")
      }
      Ui.Button {
        width: parent.width
        visible: root.running
        bordered: true
        foreground: Commons.Color.popups.text
        text: strings.t("action.save")
        onClicked: root.order("save-now")
      }
    }
  }
}
