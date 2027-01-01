#!/usr/bin/env bash
# Runs the tests on an emulated phone with Chrome, and takes pictures. Needs Linux with KVM and Android's tools.
set -euo pipefail
apk=$1
tools=$ANDROID_HOME/cmdline-tools/latest/bin
export PATH=$tools:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
# Two of the tools would otherwise look in different places.
export ANDROID_AVD_HOME=$HOME/.android/avd
mkdir -p "$ANDROID_AVD_HOME"
image="system-images;android-36;google_apis_playstore;x86_64"
sudo chmod 666 /dev/kvm
(yes || true) | sdkmanager --install "$image" emulator platform-tools > /dev/null
echo no | avdmanager create avd -n phone -k "$image" -d pixel_7 --force
start() { emulator -avd phone -no-window -gpu swiftshader_indirect -no-audio -no-boot-anim -no-snapshot > emulator.log 2>&1 & }
trap 'adb emu kill || true' EXIT
# The connection breaks off while the phone starts, so this asks again each time.
booted() { [ "$(timeout 10 adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; }
# Now and then one hangs while it starts, and the next one does not. On a slow machine all need longer.
for try in 1 2 3; do
  start
  for ((n = 0; n < 60 * try; n++)); do booted && break 2; sleep 2; done
  echo "Start $try took too long"
  tail -5 emulator.log
  kill %% && wait %% || true
  rm -f "$ANDROID_AVD_HOME"/phone.avd/*.lock
done
booted
until timeout 10 adb shell service check package 2> /dev/null | grep -q ": found"; do sleep 2; done
sleep 10
adb shell settings put global window_animation_scale 0
# The emulated phone is slow at first, and "System UI is not responding" would cover the app.
adb shell settings put global hide_error_dialogs 1
adb shell input keyevent 82
mkdir -p pictures
adb install -r "$apk"/debug/app-debug.apk
adb install -r "$apk"/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w -e notClass cards.fruit.headrise.UpdateTest cards.fruit.headrise.test/androidx.test.runner.AndroidJUnitRunner | tee pictures/tests.txt
adb pull /sdcard/Android/data/cards.fruit.headrise/files/. pictures/ || true
# The next version, as it will come from GitHub.
mkdir -p next
cp "$apk"/next/app-debug.apk next/headrise.apk
echo "{\"code\":2,\"name\":\"1.0.2\",\"sha256\":\"$(sha256sum next/headrise.apk | cut -d' ' -f1)\"}" > next/headrise.json
python3 -m http.server 8000 --directory next &
site=$!
trap 'kill $site; adb emu kill || true' EXIT
adb shell appops set cards.fruit.headrise REQUEST_INSTALL_PACKAGES allow
adb shell am instrument -w -e class cards.fruit.headrise.UpdateTest cards.fruit.headrise.test/androidx.test.runner.AndroidJUnitRunner || true
# Android may still be at it, because Google looks at each new app first.
for _ in {1..30}; do
  adb shell dumpsys package cards.fruit.headrise | grep -m1 versionCode > pictures/version.txt || true
  grep -q "versionCode=2 " pictures/version.txt && break
  sleep 3
done
cat pictures/version.txt
adb logcat -d -s Headrise
if ! grep -q "versionCode=2 " pictures/version.txt; then
  adb logcat -d | grep -iE "PackageInstaller|PackageManager|verif|WM-Worker" | tail -60 || true
fi
# As on the first day: the setup, and then the pages in Chrome.
adb shell pm clear cards.fruit.headrise
adb shell am start -W -n cards.fruit.headrise/.OpenActivity
sleep 6
adb exec-out screencap -p > pictures/first.png
adb shell pm grant cards.fruit.headrise android.permission.POST_NOTIFICATIONS
adb shell am start -W -n cards.fruit.headrise/.SetupActivity
sleep 3
adb exec-out screencap -p > pictures/first-setup.png
# Chrome without its welcome, and without asking the site about the key that only this test uses.
adb shell am set-debug-app --persistent com.android.chrome
adb shell "echo 'chrome --disable-fre --no-first-run --disable-digital-asset-link-verification-for-url=\"https://headrise.fruit.cards\"' > /data/local/tmp/chrome-command-line"
adb shell input keyevent KEYCODE_HOME
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n cards.fruit.headrise/.OpenActivity
sleep 25
adb exec-out screencap -p > pictures/pages.png
adb shell dumpsys activity activities | grep -m3 -E "topResumedActivity|ResumedActivity"
grep -q "^OK (" pictures/tests.txt
grep -q "versionCode=2 " pictures/version.txt
