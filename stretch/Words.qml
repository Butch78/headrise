import QtQuick

Text {
  textFormat: Text.PlainText
  wrapMode: Text.WordWrap
  color: "#48625d"
  font { family: face.name; pixelSize: 16; variableAxes: ({ wght: 400 }) }

  FontLoader { id: face; source: "SchibstedGrotesk.woff2" }
}
