import QtQuick

// A few German questions, answered with the mouse. Something new is shown first and asked after that.
// `answered` is for the history; `order` is a word for the monitor.
Rectangle {
  id: root

  /** Begins with an invitation. */
  property bool invite: false
  /** You have Anki, so you can choose. */
  property bool anki: false
  property var steps: []
  property int at: 0
  /** What you picked, or -1. */
  property int picked: -1
  property int known: 0
  property bool began: !invite && !anki
  signal finished()
  signal order(string word)
  signal answered(string id, bool right)

  readonly property var step: steps[at] || null
  readonly property bool over: steps.length > 0 && at >= steps.length
  readonly property int questions: steps.filter((s) => !s.teach).length
  readonly property color ink: "#12302c"
  readonly property color soft: "#48625d"

  function begin() {
    began = true
    idle.restart()
  }
  function later() {
    order("german-later")
    finished()
  }
  function next() {
    if (over) return
    picked = -1
    at++
  }
  function pick(n) {
    if (picked >= 0 || !step || step.teach) return
    picked = n
    const right = n === step.right
    if (right) known++
    answered(step.id, right)
    if (right) onwards.restart()
  }

  width: 400
  height: column.implicitHeight + 40
  radius: 20
  color: "#e4ebe8"
  border { width: 1; color: "#a9beb8" }

  // Long enough to read the whole sentence once more.
  Timer { id: onwards; interval: 1600; onTriggered: root.next() }
  // You are busy. Another one comes later.
  Timer {
    id: idle
    interval: root.began ? 120000 : 45000
    running: !root.over
    onTriggered: root.finished()
  }
  onAtChanged: if (!over) idle.restart()
  Timer { interval: 5000; running: root.over; onTriggered: root.finished() }

  component Title: Words {
    width: parent.width
    color: root.ink
    font { pixelSize: 24; letterSpacing: -0.5; variableAxes: ({ wght: 720 }) }
  }

  component Answer: Rectangle {
    id: answer
    required property int index
    required property string modelData
    readonly property bool told: root.picked >= 0
    readonly property bool good: told && index === root.step.right
    readonly property bool bad: told && index === root.picked && !good
    width: (parent.width - 10) / 2
    height: Math.max(44, words.implicitHeight + 20)
    radius: 10
    opacity: told && !good && !bad ? 0.45 : 1
    color: good ? root.ink : bad ? "#ffd8bd" : area.containsMouse && !told ? "#d3dfda" : "transparent"
    border { width: 2; color: good ? root.ink : bad ? "#ff7a1a" : "#a9beb8" }
    Words {
      id: words
      anchors.centerIn: parent
      width: parent.width - 20
      horizontalAlignment: Text.AlignHCenter
      text: (answer.good ? "✓ " : answer.bad ? "✗ " : "") + answer.modelData
      color: answer.good ? "#e4ebe8" : root.ink
      font.variableAxes: ({ wght: 650 })
    }
    MouseArea {
      id: area
      anchors.fill: parent
      enabled: !answer.told
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onClicked: root.pick(answer.index)
    }
  }

  Column {
    id: column
    x: 20
    y: 20
    width: parent.width - 40
    spacing: 14

    // The invitation.
    Column {
      width: parent.width
      spacing: 4
      visible: !root.began
      Title { text: "A little German?" }
      Words { width: parent.width; text: root.anki ? "Your Anki cards, or a minute of questions here." : "A few clicks, about a minute." }
    }
    Row {
      width: parent.width
      spacing: 10
      visible: !root.began && !root.anki
      Choice { width: (parent.width - 20) * 0.26; label: "Start"; onChosen: root.begin() }
      Choice { width: (parent.width - 20) * 0.42; label: "In 10 minutes"; onChosen: root.later() }
      Choice { width: (parent.width - 20) * 0.32; label: "Not now"; onChosen: root.finished() }
    }
    Grid {
      id: choices
      readonly property real half: (width - 10) / 2
      width: parent.width
      columns: 2
      spacing: 10
      visible: !root.began && root.anki
      Choice { width: choices.half; label: "Open Anki"; onChosen: { root.order("anki"); root.finished() } }
      Choice { width: choices.half; label: "Quick quiz"; onChosen: root.begin() }
      Choice { width: choices.half; label: "In 10 minutes"; onChosen: root.later() }
      Choice { width: choices.half; label: "Not now"; onChosen: root.finished() }
    }

    // One step.
    Item {
      width: parent.width
      height: topic.implicitHeight
      visible: root.began && root.step !== null
      Words { id: topic; text: root.step ? root.step.topic : ""; font.pixelSize: 14 }
      Words { anchors.right: parent.right; text: `${root.at + 1} of ${root.steps.length}`; font.pixelSize: 14 }
    }
    Column {
      width: parent.width
      spacing: 4
      visible: root.began && root.step !== null
      Title {
        text: !root.step ? "" : root.step.teach || (root.picked >= 0 && root.step.means !== "") ? root.step.solved
          : root.step.ask.replace("___", "____")
      }
      // A word has its English above already, unless it is new.
      Words {
        width: parent.width
        visible: text !== ""
        text: !root.step ? "" : root.step.means || (root.step.teach ? root.step.ask : root.picked >= 0 ? root.step.solved : "")
      }
      Words {
        width: parent.width
        topPadding: 6
        visible: text !== ""
        text: root.step && root.step.rule && (root.step.teach || (root.picked >= 0 && root.picked !== root.step.right)) ? root.step.rule : ""
        font.pixelSize: 15
      }
    }
    Flow {
      width: parent.width
      spacing: 10
      visible: root.began && root.step !== null && !root.step.teach
      Repeater { model: root.step ? root.step.choices : []; Answer {} }
    }
    Row {
      width: parent.width
      spacing: 10
      visible: root.began && root.step !== null
      Choice {
        width: (parent.width - 10) / 2
        visible: root.step !== null && (root.step.teach || (root.picked >= 0 && root.picked !== root.step.right))
        label: root.step && root.step.teach ? "Got it" : "Next"
        onChosen: root.next()
      }
      Choice { width: (parent.width - 10) / 2; label: "Stop here"; onChosen: root.finished() }
    }

    // The end.
    Column {
      width: parent.width
      spacing: 4
      visible: root.over
      Title { text: root.known === root.questions ? "Sehr gut!" : "Gut gemacht!" }
      Words {
        width: parent.width
        text: `You knew ${root.known} of ${root.questions}.` + (root.known < root.questions ? " The others come back today." : "")
      }
    }
  }
}
