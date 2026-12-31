import QtQuick
import qs.Commons
import qs.Commons as Commons

// Your week: a row for each habit, a square for each day, and what is planned today and tomorrow.
Rectangle {
  id: root

  required property var strings
  property var week: ({})
  property date now: new Date()

  readonly property int today: week.today || 0
  readonly property var habits: week.habits || []
  // Null until a calendar has been read.
  readonly property bool planned: week.plans !== undefined && week.plans !== null
  readonly property var plans: planned ? Array.from(week.plans) : []
  readonly property real square: Style.space(24)
  readonly property real gap: Style.space(6)
  readonly property var place: Qt.locale(Commons.I18n.formatLocale)
  readonly property int minutes: now.getHours() * 60 + now.getMinutes()

  // What can be noted, or looked up, in the browser. These come last, so their squares are one block.
  readonly property var pages: ["gym", "protein", "steps", "german", "reading"]
  readonly property int weekday: (now.getDay() + 6) % 7
  readonly property int measured: habits.filter((habit) => !pages.includes(habit.name)).length
  /** The squares that can be clicked. Everywhere else, clicks belong to the desktop. */
  readonly property rect door: week.app === true && habits.length > measured
    ? Qt.rect(content.x + Style.space(84) + gap, content.y + rows.y + measured * (square + gap),
      (weekday + 1) * (square + gap) - gap, (habits.length - measured) * (square + gap) - gap)
    : Qt.rect(0, 0, 0, 0)
  /** The square under the pointer. Only ever one. */
  property Item pointed: null
  signal chosen(string habit, string day)

  implicitWidth: content.implicitWidth + 2 * Style.space(24)
  implicitHeight: content.implicitHeight + 2 * Style.space(22)
  radius: Style.space(14)
  color: Qt.alpha(Commons.Color.background, 0.9)

  component Words: Text {
    textFormat: Text.PlainText
    color: Commons.Color.foreground
    font.family: Style.font.family
    font.pixelSize: Style.font.title
  }

  function time(at) {
    return place.toString(new Date(2000, 0, 1, Math.floor(at / 60), at % 60), "HH:mm")
  }
  function note(habit) {
    const have = habit.days[today]
    if (habit.name === "upright") return have >= 0 ? strings.t("week.percent").arg(Commons.I18n.formatNumber(have)) : ""
    if (habit.name === "breaks") return strings.t("week.of").arg(Commons.I18n.formatNumber(Math.round(have * week.goal / 100))).arg(Commons.I18n.formatNumber(week.goal))
    // Until it is a whole lesson, which is twenty answers.
    if (habit.name === "german" && have > 0 && have < 100) return strings.t("week.of").arg(Commons.I18n.formatNumber(Math.round(have / 5))).arg(Commons.I18n.formatNumber(20))
    return ""
  }

  Row {
    id: content
    anchors.centerIn: parent
    spacing: Style.space(40)

    Column {
      spacing: root.gap

      Words {
        text: root.place.toString(root.now, "dddd d MMMM")
        font.pixelSize: Style.font.display
        font.bold: true
        bottomPadding: Style.space(10)
      }

      // The days, over their squares.
      Row {
        spacing: root.gap
        Item { width: Style.space(84); height: 1 }
        Repeater {
          model: 7
          Words {
            required property int index
            width: root.square
            horizontalAlignment: Text.AlignHCenter
            text: root.place.dayName((index + 1) % 7, Locale.NarrowFormat)
            opacity: index === root.today ? 1 : 0.6
            font.bold: index === root.today
          }
        }
      }

      Column {
      id: rows
      spacing: root.gap
      Repeater {
        model: root.habits
        Row {
          id: habit
          required property var modelData
          spacing: root.gap
          Words {
            width: Style.space(84)
            height: root.square
            verticalAlignment: Text.AlignVCenter
            elide: Text.ElideRight
            text: root.strings.t("week." + habit.modelData.name)
          }
          Repeater {
            model: 7
            Rectangle {
              id: day
              required property int index
              // -1 for a day that is still to come, or that says nothing.
              readonly property int have: habit.modelData.days[index]
              width: root.square
              height: root.square
              radius: Style.space(5)
              readonly property bool opens: root.week.app === true && index <= root.weekday && root.pages.includes(habit.modelData.name)
              color: Qt.alpha(Commons.Color.foreground, have < 0 ? 0 : 0.12)
              border.width: root.pointed === day ? 2 : have < 0 || index === root.today ? 1 : 0
              border.color: Qt.alpha(Commons.Color.foreground, root.pointed === day ? 1 : index === root.today ? 0.7 : 0.14)
              Rectangle {
                visible: day.have > 0
                anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
                height: Math.max(parent.height * day.have / 100, Style.space(4))
                radius: day.have >= 100 ? parent.radius : Math.min(parent.radius, height / 2)
                color: Commons.Color.accent
                opacity: day.index === root.today ? 1 : 0.6
              }
              MouseArea {
                anchors.fill: parent
                enabled: day.opens
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onEntered: root.pointed = day
                onExited: if (root.pointed === day) root.pointed = null
                onClicked: {
                  const date = new Date(root.now.getFullYear(), root.now.getMonth(), root.now.getDate() - root.weekday + day.index)
                  root.chosen(habit.modelData.name, Qt.formatDate(date, "yyyy-MM-dd"))
                }
              }
            }
          }
          Words {
            height: root.square
            verticalAlignment: Text.AlignVCenter
            leftPadding: Style.space(6)
            text: root.note(habit.modelData)
          }
        }
      }
      }
    }

    Column {
      id: agenda
      visible: root.planned
      width: Style.space(270)
      spacing: Style.space(6)

      component Day: Column {
        id: list
        property bool tomorrow: false
        property int most: 6
        readonly property var plans: root.plans.filter((plan) => plan.tomorrow === tomorrow)
        width: agenda.width
        spacing: Style.space(6)

        Words {
          text: root.strings.t(list.tomorrow ? "week.tomorrow" : "week.today")
          font.bold: true
          font.pixelSize: Style.font.heading
        }
        Words {
          visible: list.plans.length === 0
          text: root.strings.t("week.free")
          opacity: 0.7
        }
        Repeater {
          model: list.plans.slice(0, list.most)
          Row {
            id: plan
            required property var modelData
            readonly property bool over: !list.tomorrow && !modelData.whole && modelData.end <= root.minutes
            opacity: over ? 0.5 : 1
            spacing: Style.space(10)
            Words {
              width: Style.space(60)
              opacity: 0.75
              text: plan.modelData.whole ? root.strings.t("week.whole") : root.time(plan.modelData.start)
            }
            Words {
              width: agenda.width - Style.space(70)
              elide: Text.ElideRight
              text: plan.modelData.title || root.strings.t("week.untitled")
            }
          }
        }
        Words {
          visible: list.plans.length > list.most
          opacity: 0.7
          text: root.strings.t("week.more").arg(Commons.I18n.formatNumber(list.plans.length - list.most))
        }
      }

      Day {}
      Item { width: 1; height: Style.space(6) }
      Day { tomorrow: true; most: 3 }
    }
  }
}
