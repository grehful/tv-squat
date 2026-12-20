#!/usr/bin/env bash
# 홈런 더비 안드로이드 APK 빌드 (Gradle 없이 Ubuntu 패키지 도구만 사용)
#
#   sudo apt-get install -y aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
#   ./homerun/android/build.sh      → homerun/android/build/homerun.apk
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
GAME="$(dirname "$HERE")"
ROOT="$(dirname "$GAME")"
OUT="$HERE/build"
SDK="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
KEYSTORE="$ROOT/android/debug.keystore"   # 스쿼트 앱과 같은 시험용 서명 키
DX="$(command -v dx || echo /usr/lib/android-sdk/build-tools/debian/dx)"

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/assets/www"
cp "$GAME"/{index.html,game.js,physics.js} "$OUT/assets/www/"
# 배경음악은 저장소에 올리지 않는다 (homerun/bgm.mp3 를 직접 넣으면 함께 묶임)
[ -f "$GAME/bgm.mp3" ] && cp "$GAME/bgm.mp3" "$OUT/assets/www/" && echo "== 배경음악 포함"

aapt package -f -m -J "$OUT/gen" -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -I "$SDK"
find "$HERE/src" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -nowarn -encoding UTF-8 --release 8 -classpath "$SDK" -d "$OUT/classes" @"$OUT/sources.txt" 2>&1 \
  | grep -v "^warning: \[options\]" || true
[ -f "$OUT/classes/com/grehful/homerun/MainActivity.class" ] || { echo "컴파일 실패" >&2; exit 1; }
"$DX" --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"

aapt package -f -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -A "$OUT/assets" -I "$SDK" -F "$OUT/unsigned.apk"
(cd "$OUT" && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --min-sdk-version 26 --out "$OUT/homerun.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/homerun.apk"
echo "완료: $OUT/homerun.apk ($(du -h "$OUT/homerun.apk" | cut -f1))"
