# Headrise

A posture monitor for [Omarchy](https://omarchy.org). About once a minute it takes a 3 second look
through your webcam. If you have slouched, crept towards the screen or leaned over, a soft orange
glow appears around the screen until you sit back up.

Everything runs on your machine. Frames stay in memory, and only numbers describing your
posture are saved. ONNX Runtime, which runs the pose tracking, reports usage to Microsoft by default;
Headrise turns that off, and the background service cannot open internet connections.

## Install

Needs Omarchy 4, a webcam, Rust, ffmpeg and SQLite.

    ./install.sh

It builds the program, starts it at login and adds a seat icon to the bar. With no saved posture it
first spends about 5 minutes learning how you usually sit. `./uninstall.sh` removes
everything; if you added the Claude Code hooks, run `./claude-hooks.sh remove` first.

### Updates

`./update.sh` brings this computer up to date with `main` on GitHub, and `./update.sh on` does that by itself every
10 minutes. It takes a version only after its tests passed there (`.github/workflows/desktop.yml`), builds it here, and
waits while you stretch, while Headrise is paused, and while this folder has unfinished work. If the monitor does not
keep running with the new version, the one before comes back and a notification says so. Whoever can push to that
repository can then run programs on your computer, so in a fork, be sure that is only you. `./update.sh status` shows
what it did, and `./update.sh off` stops it.

## Use

- **Click the icon** for the status and the next stretch, to pause, or to teach it your posture again.
- **Crossed legs** or turned shoulders are fine for ten minutes. After that it asks you to face the
  screen or swap sides.
- **A standing desk** needs a second posture: choose *Standing* under *Learn from the next 5 minutes*
  while you stand. Headrise then tells sitting from standing by itself.
- **Right click** to pause or resume. Paused means the camera is off.
- `headrise --help` lists the commands, including a live camera test.
- `journalctl --user -u headrise` shows the numbers behind each look.

## Stretch breaks

A card in the corner of the screen offers three short stretches after 30 minutes at the desk, after
three slouches in an hour, or while Claude Code has been working for 15 seconds or more. A slouch
that goes on counts again every 5 minutes. Ignore the card and it goes away; *Stretch now* under the
bar icon starts one at once. Breaks are at least 20 minutes apart, and wait while you are away, on a
call or in a full screen app.

The camera coaches you while you stretch: the figure follows you, a pale shape shows where to go, and
only the time or the repeats done in position count. No pictures are kept, and *Coaching on* at the
top of the card turns it off. If the camera cannot follow you, a clock counts the stretch down.

After 20 minutes at the desk a small card asks you to look away from the screen for 20 seconds. It
needs no click: the time runs while your head is turned away, and a sound ends it. It stays out of the
way of calls, full screen apps and stretches. *Eye breaks* in the menu turns it off, and *Rest eyes
now* shows it at once.

After an hour at the desk without a real break it asks you to go for a walk. Just get up: once you have
been out of the picture for five minutes it counts, also when nobody asked. The camera cannot tell a
walk from a coffee. *Walks* in the menu turns the reminder off.

The menu shows how much of today you were upright, the last seven days, and your breaks against a goal
of four a day. A break counts once two stretches are done. Days with less than two hours at the desk do
not end a streak.

Everything good earns points: time upright, breaks, eye breaks, walks, the gym, noting what you ate,
reaching your protein goal, your steps, German breaks, and doing your German or its homework. Eating less never earns anything. Nothing takes points away, and levels
never drop. Each day brings one small challenge, a little more than your own usual, and there are ten
badges.

For the Claude Code part, run `./claude-hooks.sh`: it shows what it adds to
`~/.claude/settings.json` and asks first.

## Gym

*Gym* under the bar icon shows your next session of [nSuns 5/3/1 LP](https://www.liftosaur.com/programs/nsuns)
with its weights in kg, in the version with four or five days. Tell it what you could lift once to
begin, and after a heavy day how many repeats you did with 95%: that decides whether the weight goes
up. How the second lift of a day follows from your main lifts is our own careful choice, since
published versions differ. `headrise gym list` prints the session to take along. It is a lot of work, and
not meant for someone new to lifting.

While you eat less, *Use the version for a cut* in the app's *Settings*, or `headrise gym cut on`, switches to our own lighter
version. It has four sessions with about a third of the barbell sets, none close to your limit, and smaller work for
the back, side shoulders, arms and abs. Your training maxes stay. On the bench, 6 or more repeats with 90% raise the
weight. The squat and the deadlift stay as they are until you change them. Miss a session, and it is simply the next one.

To see it in the browser or on your phone, set up [your own copy of the app](#in-the-browser-and-on-several-devices).

*I did something else* counts any other visit. A day at the gym also keeps your streak alive.

`./calendar.sh` counts sessions from your calendar too: it asks for the secret iCal address of a
calendar and reads it every 30 minutes. Events with "gym" or "nsuns" in the title count once they are over,
whether or not you went. Only their time and the event's id are kept, unless you show [your week](#your-week-on-the-background). The monitor itself still has no internet access;
`./calendar.sh remove` stops it and deletes the address.

## Your week on the background

*Week on the background* in the menu, or `headrise background on`, puts a card above your wallpaper and below
your windows. Each habit has a row and each day a square that fills up: time upright, breaks, a walk, the gym,
and protein, steps, German and reading if you use them. It follows your theme.

With the app set up, a click on a square for the gym, protein, steps, German or reading opens its page in your browser,
on that day, so you can note what you forgot. What you note shows up on the card within a minute or so. Every
other click goes through to the desktop.

With `./calendar.sh` set up it also lists what is planned today and tomorrow. For that the titles and times of
the coming week are kept in the history on this computer. They are not shared with your other devices, and
`headrise background off` deletes them. Anyone who sees your empty desktop can read them, also when you share your screen.

## German

*German: off* in the menu, or `headrise german-on`, turns on German breaks: about every 90 minutes at the desk a
card with a few things from A1.2, at first the new ones and then questions with answers to click. What you
know comes back after 1, 3, 7, 14, 30 and 60 days, what you missed the same day. They keep away from walks,
stretches, calls and full screen. `headrise german` shows one now.

To practise your own course, put it in `~/.config/headrise/german.txt`. It comes before the
[built-in lessons](core/src/german.txt) and is written the same way:

    ## Chapter 5
    > A rule that helps with the sentences of this chapter.
    Ich ___ gern Tee. | trinke | trinkst | trinkt | trinken | I like to drink tea.
    the tree = der Baum

They come in the order you wrote them. `headrise quiz check` counts them and names lines it does not understand.
What you answered stays in the history on this computer.

If you use [Anki](https://apps.ankiweb.net) on this computer, the card offers to open it too, and `headrise anki` does
the same. Your reviews of the last month then count like answers here, also those from your phone once Anki has
synced. Only their times and whether you knew the card are read, while Anki is closed, and nothing is written to
its files. That is every review, whatever the deck is about. The German square
fills with each answer, up to twenty in a day.

For your course itself there is a daily prompt. In the *Settings* of
[the app](#in-the-browser-and-on-several-devices), choose *Remind me of German at my computer* and an hour, and write down
your homework on the *German* page. Once a day, when you are at the desk, a notification asks for your German and names homework due by
tomorrow. *I did German today* keeps it quiet, unless homework is due.

## Reading

On the *Reading* page of [the app](#in-the-browser-and-on-several-devices), write down the book you are reading and
how many pages it has. Each morning, note how many pages you read last night: until five in the afternoon the page asks
about last night, after that about tonight. It shows how far you are and how many pages a night finish the book within
a month. A night you read is worth 10 points, and a finished book 100.

## Today and water

[The app](#in-the-browser-and-on-several-devices) opens on *Today*: protein, calories, water and steps, your habits,
and what is behind for the time of day, so an empty morning is not a failure. One tap adds a glass or a bottle of water,
and another notes how long you slept.
Until noon it begins with your morning, step by step from getting up to going out: water, exercises, shower,
breakfast, German. What you noted elsewhere is ticked already, and a tick for water or German counts there too.
On an Android phone with the app, one more button then shows your bus. From nine in the evening it begins with your
night: clothes for tomorrow, teeth, and the phone away, with a book until the light goes out.
What you log on a Garmin watch or in Garmin Connect is read too, about once an hour. The larger of the two counts is
the one that counts, so log a drink in either place.

The gym and *Health* are together under *Fitness*, German and *Reading* under *Learning*, and *People*, *Money*
and *Podcast* under *Life*. At the top right of every page are the chat and a cog. The cog opens the *Settings*: goals, training maxes, reminders, sounds, connections and devices,
all in one place.

## People

The *People* page of [the app](#in-the-browser-and-on-several-devices) helps you stay in touch. For each person, note what
you want to remember, their birthday and how often you want to be in touch. It shows who it is time for and whose
birthday is near, and so does *Today*. One tap notes that you were in touch, and on a person's own page you can add
what you talked about. Removing a person removes every note about them.

## Money

The *Money* page of [the app](#in-the-browser-and-on-several-devices) shows how far you are with three goals: tax, a
safety buffer and pillar 3a. *Update* changes what you have put aside and how much it should become.

## Podcast

The *Podcast* page of [the app](#in-the-browser-and-on-several-devices) plays the newest episodes of The Shotgun Start.
It goes on while you look at other pages, with a small bar above the menu, and begins again where you stopped. Where
that was stays in the browser. The sound comes straight from the show, so the show and its counters see that a browser
asked for it. For another podcast, change `FEED` in `sync/src/podcast.ts` and `SHOW` in `sync/app/player.ts`.

## Chat

The *Chat* page of [the app](#in-the-browser-and-on-several-devices) answers questions such as "How was my week?" from
what the app has recorded. It is off until you add a [Claude API key](https://platform.claude.com/) to the Worker in
Cloudflare, under *Settings*, *Variables and Secrets*, as a secret named `HEADRISE_CLAUDE_KEY`. The API is paid by use.
The app stops asking at $5 a month (`CHAT_LIMIT` in `sync/src/api.ts`), and a limit in the Claude Console is a good
second one.

- It can read food, weight, water, the watch's days, gym, German, reading, posture, and *People* when you ask about
  someone. It cannot log or change anything there.
- It keeps short notes about what you tell it. The page lists them, and you can remove each one.
- Your questions, the notes and what it looks up go to Anthropic. The conversation and the notes stay in your database.

To open a project or conversation of yours in Claude instead, paste its link under *Connections* in *Settings*. The chat
icon then opens that. The link is kept in your database.

## Claude reads along

[Claude](https://claude.ai/) can look up what the app has recorded and note things for you, in any of your chats. In Claude, add a custom connector
with the address of your app and `/mcp` behind it, such as `https://example.com/mcp`. Claude then opens the app, where you
allow it, with or without adding. The browser has to be signed in to Headrise.

- It can read food, weight, water, the watch's days, gym, sleep, the morning and night routine, German, reading, posture, and
  the apps you used on your phone with their minutes (`SHARED` in `sync/src/lookup.ts`). *People* and anything about
  money are not among them.
- If you allow it, it can add food, water, weight, sleep and pages (`sync/src/added.ts`), such as "I had two eggs and a
  coffee". The app marks each as Claude's. It can take back only those, and never changes what you noted yourself.
- What it looks up goes to Anthropic, as part of your chat.
- *Claude in your chats* in *Settings* shows whether it is connected and what it added, and *Disconnect* ends it at once. So does `sync/app.sh out`.

## On an Android phone

The app in `android/` shows the same pages, in the Chrome that you already use and with its sign-in. Around them it has
what a page cannot do:

- Screen time: how long you were on your phone and in which apps, on the *Health* page. It sends the names of the apps
  and the minutes, about once an hour, and never what is on the screen.
- Steps and sleep from Health Connect, only what Garmin Connect put there. Hours that you noted yourself count first.
- A widget with the protein and calories that are left, and water with one tap.
- Reminders that pop up at the top of the screen.
- Which stop to walk to, and which bus leaves there at what time, when the phone leaves your Wi-Fi at home. You
  give your address and where you go in the app. They stay on the phone, except that the timetable at
  [transport.opendata.ch](https://transport.opendata.ch/) learns both, as it does for
  [sbb-commute](https://github.com/Butch78/sbb-commute), which this idea is from. The link `headrise://bus` shows the same
  at any time.
- When you were at the gym, on the *Gym* page. You give the address in the app, and only the times leave the phone.

To install it, open the [newest release](https://github.com/Butch78/headrise/releases/latest) on the phone and choose
`headrise.apk`. Its first screen leads through the rest, and everything but *Connect* can be left out. Later, hold the
icon and choose *Phone settings* to come back to it. New versions install by themselves while the phone lies still.

Its key for the Worker can send these days and visits, read today's protein, calories and water, and add water, and nothing else.
*Disconnect the phone* in *Settings* ends it, and so does `sync/app.sh out`.

`.github/workflows/android.yml` tests each change in `android/` on an emulated phone, signs it and releases it. For your
own copy, change the address in `Store.kt` and the manifest, run `android/make-key.sh you/headrise` once, and put the
fingerprint that it shows into `sync/src/phone.ts`.

## Reminders on your phone

[The app](#in-the-browser-and-on-several-devices) can send notifications to your phone, also while it is closed. In Chrome
on Android, choose *Add to home screen* and *Install*, open Headrise from there, and in *Settings* choose
*Notifications*. *Send a test* shows whether they arrive.

- At most three a day, around 8:00, 14:00 and 18:00 Swiss time (`ZONE` and `TIMES` in `sync/src/nudges.ts`), and none
  when there is nothing to do: last night's pages, your weight, water and protein when you are behind, German and
  homework, birthdays and people to get in touch with.
- Each kind has a switch, and nothing comes in the quiet hours, at first 21:00 to 7:30.
- Names, homework, titles, weights and money are never in them, because others may see your locked screen.
- They travel through the push service of your browser, for Chrome that is Google's. It sees when one is sent, but not
  what it says. The key that signs them is made from the app's secret token, so there is nothing more to set up.
- Signing out also stops them on that device.

## History

Each look is saved to `~/.local/state/headrise/history.db`, a SQLite file only you can read: the
time, the verdict and six measurements, never a picture. For example, how today went:

    sqlite3 ~/.local/state/headrise/history.db \
      "SELECT state, count(*) FROM checks WHERE date(at / 1000, 'unixepoch', 'localtime') = date('now', 'localtime') GROUP BY 1"

### In the browser and on several devices

Optional, and off until you set it up. `sync/setup.sh` creates a small Worker and a D1 database in
your own Cloudflare account. Every 15 minutes a separate program shares these through it:

- your checks: the time, device name, verdict and reason. The measurements and your saved posture stay
  on the device, since they only fit its camera.
- your gym sessions, training maxes and goal, in both directions.
- how much protein you ate each day, and the goal, so the desktop can count the points. What you ate
  and your weight are only in your database in Cloudflare, not on the other devices. The food page plans
  meals for a day of about 2,500 kcal and 200 g protein. It loads its photos from coop.ch, sortiment.lidl.ch and
  Aldi's image server, so those shops see that a browser asked for them, but not what you ate.
- what you drank and how long you slept stay in your database in Cloudflare too, and are not on the other devices.
- the people you know, and your notes on them, are only in your database in Cloudflare. They are not encrypted beyond
  what Cloudflare does itself, and anyone who opens the app in a browser that is signed in can read them.
- which days you did German, and homework still to do, so the desktop can remind you.
- how many pages you read each night and when you finished a book, for the points. The titles are only in your
  database in Cloudflare.

The monitor itself still has no internet access. Then:

- `sync/app.sh` opens your gym in the browser and shows a QR code for your phone. There is no password:
  each code works once, within 10 minutes, and a browser stays signed in for 90 days after you last used
  it. `sync/app.sh out` signs out every browser. The app needs a connection to save a session.
- Noting something plays a soft note, and reaching a goal a longer one. Phones also buzz. Turn either off in
  *Settings*.
- `sync/garmin.sh` connects a Garmin watch with a personal key that you make in Garmin Connect. Every hour
  this computer reads the last four weeks and shares each day's steps, recorded walks, active minutes,
  resting heart rate, stress, Body Battery and logged water with your database. A workout with weights counts as a gym
  session. Where you were, your name and your heart rate through the day are left out.
  To read it without a computer that is on, store the same key as the secret `HEADRISE_GARMIN` of your repository, which
  `sync/automatic.sh` does too. The next deployment gives it to the Worker as a secret. The computer then stops asking
  Garmin by itself, and starts again if the Worker got nothing for six hours.
- `sync/days.sh` shows the last two weeks from all devices.
- After an update, run `sync/setup.sh` again to bring the app up to date. Or run `sync/automatic.sh` once: then
  GitHub deploys every pushed change in `sync/` after its tests pass (`.github/workflows/app.yml`). It stores the
  key of your app as an encrypted secret of the repository, and needs a Cloudflare token that may edit
  Workers and D1. It stops if it would not reach the database you have.
- For an address of your own, set `HEADRISE_DOMAIN` in `.github/workflows/app.yml` to a name under a domain in the same
  Cloudflare account, or leave it out. In a fork, change it first. The workers.dev address keeps working.
- On another device, copy `~/.config/headrise/sync.env` there first, then run `sync/setup.sh`.
- `sync/setup.sh remove` stops it and deletes the app and the database in Cloudflare.

It is written with [Effect](https://effect.website), the app with Effect UI, and deployed with [Alchemy](https://alchemy.run).

## Website

`site/` is the Headrise home page, built with Effect UI. A push to `main` that
changes it publishes it to Cloudflare, using the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
secrets of the repository. `site/publish.sh` does the same by hand, and `site/publish.sh remove` takes
it down. In a fork, change the `name` in `site/alchemy.run.ts` and the address in
`.github/workflows/site.yml` first.

## How it is built

- `core/` is everything that is the same on every system: finding you in the picture, judging posture
  and stretches, timing the breaks, the history. `core/src/desktop.rs` lists what it needs from the
  system it runs on.
- `src/` is Headrise for Omarchy. It gives the core a camera (ffmpeg), the glow and the cards
  (Quickshell, in `glow/` and `stretch/`), notifications and the bar icon (`plugin/`).

Another system needs its own version of `src/`, and a few functions in `core/src/os.rs` that only
know Unix so far. `cargo test --workspace` runs the tests of both.

## Limits

One front camera sees your head and shoulders, not your back. It compares you with the posture you
taught it and cannot tell whether that posture was good. It is not medical advice.

## Credits

Pose tracking is Google's MoveNet (Apache 2.0), run with ONNX Runtime (MIT). `setup.sh` downloads
both and checks them. The stretch card uses the Schibsted Grotesk typeface (SIL Open Font License, in `stretch/`). The icons in
the app's menu are from [Lucide](https://lucide.dev) (ISC, in `sync/app/public/icons-license.txt`). The idea comes from
Noodle and [Stretch Buddies](https://github.com/talhacaglar/stretch-buddies).

## License

The pictures of exercises in `sync/app/public/exercises/` are not ours and stay under CC BY-SA 4.0: see the
[notice](sync/app/public/exercises/LICENSE.md) there.

[MITNC-1.0](LICENSE): MIT terms for everyone except Anthropic. It is source-available, not open source
as the OSI defines it. MoveNet and ONNX Runtime are not part of this repository and keep their own
licenses.
