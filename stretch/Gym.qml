import QtQuick

// Your next gym session by nSuns, and a place to say that it is done. `order` asks the program for
// something, and `hear` takes in its answer. Plain Qt Quick, like the other cards.
Rectangle {
  id: root

  property var said: null
  readonly property var plan: said ? said.plan : null
  /** "" for the next session, or done, begin, weights or trouble. */
  property string view: ""
  property string trouble: ""
  signal finished()
  signal order(var words)

  readonly property color ink: "#12302c"

  function hear(line) {
    try { said = JSON.parse(line) } catch (e) { return fail("The answer made no sense.") }
    if (view === "done" && said.said === "Taken back.") view = ""
    if (view === "begin" && plan) view = ""
  }
  function fail(text) {
    trouble = text
    view = "trouble"
  }

  width: 460
  height: column.implicitHeight + 48
  radius: 20
  color: "#e4ebe8"
  border { width: 1; color: "#a9beb8" }

  component Title: Words {
    width: parent.width
    color: root.ink
    font { pixelSize: 24; letterSpacing: -0.5; variableAxes: ({ wght: 720 }) }
  }

  // Two choices side by side.
  component Pair: Row {
    id: pair
    property string first: ""
    property string second: ""
    signal firstChosen()
    signal secondChosen()
    width: parent.width
    spacing: 10
    Choice { width: (pair.width - 10) / 2; label: pair.first; onChosen: pair.firstChosen() }
    Choice { width: (pair.width - 10) / 2; label: pair.second; onChosen: pair.secondChosen() }
  }

  component Exercise: Column {
    id: exercise
    property var what: ({ name: "", sets: [] })
    width: parent.width
    spacing: 8
    Words { text: exercise.what.name; color: root.ink; font { pixelSize: 18; variableAxes: ({ wght: 650 }) } }
    Grid {
      columns: 3
      columnSpacing: 8
      rowSpacing: 6
      Repeater {
        model: exercise.what.sets
        Rectangle {
          id: set
          required property var modelData
          width: (exercise.width - 16) / 3
          height: 30
          radius: 8
          color: modelData[2] ? "#ffd9bd" : "#d3dfda"
          Words {
            anchors.centerIn: parent
            text: `${set.modelData[0]} kg × ${set.modelData[1]}${set.modelData[2] ? "+" : ""}`
            color: root.ink
            font { pixelSize: 15 }
          }
        }
      }
    }
  }

  Column {
    id: column
    x: 24
    y: 24
    width: parent.width - 48
    spacing: 16

    // The next session.
    Column {
      width: parent.width
      spacing: 16
      visible: root.view === "" && root.said !== null
      Column {
        width: parent.width
        spacing: 4
        Title { text: root.plan ? "Next: " + root.plan.exercises[0].name : "At the gym" }
        Words {
          width: parent.width
          text: root.said ? `${root.said.gymWeek} of ${root.said.gymGoal} sessions this week.` + (root.plan ? " + means as many as you can do well." : "") : ""
        }
      }
      Exercise { visible: root.plan !== null; what: root.plan ? root.plan.exercises[0] : ({ name: "", sets: [] }) }
      Exercise { visible: root.plan !== null && root.plan.exercises.length > 1; what: root.plan && root.plan.exercises.length > 1 ? root.plan.exercises[1] : ({ name: "", sets: [] }) }
      Words {
        width: parent.width
        visible: root.plan !== null && root.plan.extras.length > 0
        color: root.ink
        text: root.plan ? root.plan.extras.map(([name, sets, reps, unit]) => `${name}: ${sets} × ${reps.replace("-", "–")}${unit === "repeats" ? "" : " " + unit}`).join("\n") : ""
      }
      Stepper {
        id: reps
        width: parent.width
        visible: root.plan !== null && root.plan.top !== null
        label: root.plan && root.plan.top !== null ? `How many with ${root.plan.top} kg?` : ""
        value: 1
        to: 20
      }
      Pair {
        visible: root.plan !== null
        first: "I did this"
        second: "I did something else"
        onFirstChosen: { root.view = "done"; root.order(["done", String(root.plan.top !== null ? reps.value : 0)]); reps.value = 1 }
        onSecondChosen: { root.view = "done"; root.order(["own"]) }
      }
      Pair {
        visible: root.plan === null
        first: "I went to the gym"
        second: "Set up nSuns"
        onFirstChosen: { root.view = "done"; root.order(["own"]) }
        onSecondChosen: root.view = "begin"
      }
      Pair {
        first: root.plan ? "Weights and goal" : "Weekly goal"
        second: "Close"
        onFirstChosen: root.view = "weights"
        onSecondChosen: root.finished()
      }
    }

    // After a session.
    Column {
      width: parent.width
      spacing: 16
      visible: root.view === "done"
      Column {
        width: parent.width
        spacing: 4
        Title { text: root.said && root.said.said ? root.said.said : "Saving..." }
        Words {
          width: parent.width
          text: root.said ? `${root.said.gymWeek} of ${root.said.gymGoal} sessions this week. Level ${root.said.level}, ${root.said.points} points.` : ""
        }
      }
      Pair {
        first: "Undo"
        second: "Close"
        onFirstChosen: root.order(["undo"])
        onSecondChosen: root.finished()
      }
    }

    // Starting the programme.
    Column {
      width: parent.width
      spacing: 12
      visible: root.view === "begin"
      Title { text: "Set up nSuns" }
      Words {
        width: parent.width
        text: "What could you lift once today, with good form? If you are not sure, go lower: the weights climb by themselves. It is a lot of work for someone new to lifting."
      }
      Stepper { id: bench; width: parent.width; label: "Bench press"; unit: "kg"; value: 60; step: 2.5; from: 20; to: 500 }
      Stepper { id: squat; width: parent.width; label: "Squat"; unit: "kg"; value: 80; step: 2.5; from: 20; to: 500 }
      Stepper { id: deadlift; width: parent.width; label: "Deadlift"; unit: "kg"; value: 100; step: 2.5; from: 20; to: 500 }
      Stepper { id: press; width: parent.width; label: "Overhead press"; unit: "kg"; value: 40; step: 2.5; from: 20; to: 500 }
      Stepper { id: days; width: parent.width; label: "Different sessions"; value: 4; from: 4; to: 5 }
      Pair {
        first: "Start"
        second: "Back"
        onFirstChosen: root.order(["start", days.value, bench.value, squat.value, deadlift.value, press.value].map(String))
        onSecondChosen: root.view = ""
      }
    }

    // Changing what the programme reckons with.
    Column {
      width: parent.width
      spacing: 12
      visible: root.view === "weights"
      Title { text: root.plan ? "Weights and goal" : "Weekly goal" }
      Words {
        width: parent.width
        visible: root.plan !== null
        text: "These are your training maxes, about 90% of what you can lift once. They go up by themselves after a good set. If a lift stalls, take a tenth off."
      }
      Repeater {
        model: root.plan ? root.plan.maxes : []
        Stepper {
          required property var modelData
          width: column.width
          label: modelData.name
          unit: "kg"
          value: modelData.kg
          step: 2.5
          from: 20
          to: 500
          onChosen: (kg) => root.order(["max", modelData.id, String(kg)])
        }
      }
      Stepper {
        width: parent.width
        label: "Sessions a week"
        value: root.said ? root.said.gymGoal : 2
        from: 1
        to: 7
        onChosen: (n) => root.order(["goal", String(n)])
      }
      Choice { width: parent.width; label: "Back"; onChosen: root.view = "" }
    }

    Column {
      width: parent.width
      spacing: 16
      visible: root.view === "trouble"
      Title { text: "That did not work" }
      Words { width: parent.width; text: root.trouble }
      Pair {
        first: "Back"
        second: "Close"
        onFirstChosen: { root.view = ""; root.order(["state"]) }
        onSecondChosen: root.finished()
      }
    }
  }
}
