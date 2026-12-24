// German exercises for A1.2. An answer can have several right forms, the usual one first.
export interface Card {
  readonly id: string
  readonly topic: string
  readonly ask: string
  readonly answers: ReadonlyArray<string>
  /** What a sentence means, or the verb to use. */
  readonly hint: string | null
}

/** English = German, with other right answers after a |. */
const words: Record<string, string> = {
  Body: `the head = der Kopf
the back = der Rücken
the neck = der Nacken | der Hals
the shoulder = die Schulter
the belly = der Bauch
the arm = der Arm
the leg = das Bein
the knee = das Knie
the foot = der Fuß
the eye = das Auge
the ear = das Ohr
the doctor (a woman) = die Ärztin
the medicine = das Medikament | die Medizin
the pharmacy = die Apotheke
the appointment = der Termin
the fever = das Fieber
the cough = der Husten
healthy = gesund
ill = krank
tired = müde`,
  Food: `the breakfast = das Frühstück
the lunch = das Mittagessen
the dinner = das Abendessen | das Abendbrot
the bread = das Brot
the egg = das Ei
the cheese = der Käse
the meat = das Fleisch
the fish = der Fisch
the vegetables = das Gemüse
the fruit = das Obst
the apple = der Apfel
the potato = die Kartoffel
the milk = die Milch
the bill = die Rechnung
the menu = die Speisekarte | die Karte
to order = bestellen
to pay = bezahlen | zahlen
to cook = kochen
delicious = lecker | köstlich`,
  Home: `the flat = die Wohnung
the kitchen = die Küche
the bathroom = das Bad | das Badezimmer
the bedroom = das Schlafzimmer
the living room = das Wohnzimmer
the table = der Tisch
the chair = der Stuhl
the bed = das Bett
the window = das Fenster
the door = die Tür
the rent = die Miete
expensive = teuer
cheap = billig | günstig | preiswert
bright = hell
quiet = ruhig | leise`,
  "Every day": `to get up = aufstehen
to go shopping = einkaufen | einkaufen gehen
to tidy up = aufräumen
to watch television = fernsehen
to call someone = anrufen
to forget = vergessen
yesterday = gestern
the day after tomorrow = übermorgen
in the evening = am Abend | abends
early = früh
late = spät
always = immer
often = oft | häufig
sometimes = manchmal
never = nie | niemals
the homework = die Hausaufgabe | die Hausaufgaben`,
  "In town": `the train station = der Bahnhof
the ticket (for a train) = die Fahrkarte | das Ticket | der Fahrschein
the street = die Straße
the train = der Zug
the stop (for a bus) = die Haltestelle | die Bushaltestelle
the bicycle = das Fahrrad | das Rad
the airport = der Flughafen
to change trains = umsteigen
left = links
right (the direction) = rechts
straight ahead = geradeaus`,
  Sport: `to swim = schwimmen
to run = laufen | rennen | joggen
to go for a walk = spazieren gehen | spazierengehen
the walk = der Spaziergang
strong = stark
heavy = schwer`
}

/** A sentence with a gap = what goes there = what helps. */
const sentences: Record<string, string> = {
  "The past": `Ich ___ gestern Pizza gegessen. = habe = I ate pizza yesterday.
Wir ___ nach Berlin gefahren. = sind = We went to Berlin.
Er ___ um sieben Uhr aufgestanden. = ist = He got up at seven.
___ du gut geschlafen? = Hast = Did you sleep well?
Ich habe einen Kaffee ___. = getrunken = trinken
Sie hat ein Buch ___. = gelesen = lesen
Wir haben Fußball ___. = gespielt = spielen
Ich bin zu Hause ___. = geblieben = bleiben
Er hat im Supermarkt ___. = eingekauft = einkaufen
Ich habe meine Hausaufgaben ___. = gemacht = machen
Hast du den Film schon ___? = gesehen = sehen
Ich ___ gestern sehr müde. = war = I was very tired yesterday.
Wir ___ keine Zeit. = hatten = We had no time.`,
  "Can, must, want": `Ich ___ gut schwimmen. = kann = können
Du ___ mehr Wasser trinken. = sollst = sollen
Er ___ heute arbeiten. = muss = müssen
Hier ___ man nicht rauchen. = darf = dürfen
Anna ___ nach Hause gehen. = will = wollen
Ich ___ gern einen Tee. = möchte = I would like a tea.
___ ihr mir helfen? = Könnt = können`,
  "Den, einen, keinen": `Ich habe ___ Hund. = einen = a dog (der Hund)
Ich kaufe ___ Apfel. = den = the apple (der Apfel)
Sie hat ___ Katze. = eine = a cat (die Katze)
Wir haben ___ Auto. = kein = no car (das Auto)
Ich habe ___ Hunger. = keinen = no hunger (der Hunger)
Das Geschenk ist für ___. = dich = for you (du)
Ich verstehe ___ nicht. = ihn = him (er)`,
  "Mit dem, zur, bei meinen": `Ich fahre mit ___ Bus. = dem = by bus (der Bus)
Ich gehe ___ Arzt. = zum = to the doctor (der Arzt)
Sie geht ___ Schule. = zur = to school (die Schule)
Ich komme aus ___ Schweiz. = der = from Switzerland (die Schweiz)
Das Buch liegt auf ___ Tisch. = dem = on the table (der Tisch)
Ich wohne bei ___ Eltern. = meinen = with my parents (die Eltern)
Kannst du ___ helfen? = mir = me (ich)
Mein Rücken tut ___ weh. = mir = My back hurts.
Ich lerne seit ___ Jahr Deutsch. = einem = for a year (das Jahr)`,
  "Verbs in two parts": `Ich stehe um sechs Uhr ___. = auf = aufstehen
Wann fängt der Kurs ___? = an = anfangen
Rufst du mich morgen ___? = an = anrufen
Der Bus fährt um neun Uhr ___. = ab = abfahren
Am Samstag kaufen wir im Supermarkt ___. = ein = einkaufen`,
  "Do this": `___ bitte langsamer! = Sprechen Sie = sprechen, to a stranger
___ mehr Wasser! = Trink | Trinke = trinken, to a friend
___ die Tabletten nach dem Essen! = Nimm = nehmen, to a friend
___ bitte das Fenster zu! = Mach | Mache = zumachen, to a friend
___ gerade! = Sitz | Sitze = sitzen, to a friend`,
  "Small words": `Ich bleibe zu Hause, ___ ich bin krank. = denn = because
Ich bin müde, ___ ich gehe ins Kino. = aber = but
Der Zug ist ___ als der Bus. = schneller = schnell
Das Brot ist ___ als der Käse. = billiger = billig
Ich trinke ___ Tee als Kaffee. = lieber = gern
Der Kurs ist ___ Montag. = am = on Monday
Ich stehe ___ sieben Uhr auf. = um = at seven
___ Sommer fahren wir ans Meer. = Im = in summer`
}

const cards = (table: Record<string, string>): ReadonlyArray<Card> =>
  Object.entries(table).flatMap(([topic, lines]) =>
    lines.split("\n").map((line) => {
      const [ask, answers, hint] = line.split(" = ")
      return { id: ask!, topic, ask: ask!, answers: answers!.split(" | "), hint: hint ?? null }
    })
  )

/** Takes from every topic in turn, so that a day is never only about food. */
const mixed = (all: ReadonlyArray<Card>): ReadonlyArray<Card> => {
  const topics = [...Map.groupBy(all, (card) => card.topic).values()]
  const longest = Math.max(...topics.map((topic) => topic.length))
  return Array.from({ length: longest }, (_, n) => topics.flatMap((topic) => topic[n] ?? [])).flat()
}

export const DECK = mixed([...cards(sentences), ...cards(words)])
