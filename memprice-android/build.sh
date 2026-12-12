#!/usr/bin/env bash
# 메모리 시세 안드로이드 APK 빌드 (Android Studio/Gradle 없이 Ubuntu 패키지 도구만 사용)
#
#   sudo apt-get install -y aapt apksigner zipalign dalvik-exchange android-sdk-platform-23 openjdk-17-jdk-headless
#   ./memprice-android/build.sh   → memprice-android/build/memprice.apk
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/build"
SDK="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
KEYSTORE="$HERE/debug.keystore"
PKG_DIR="com/grehful/memprice"

for tool in aapt zipalign apksigner javac; do
  command -v "$tool" >/dev/null || { echo "필요한 도구가 없습니다: $tool (파일 맨 위의 apt-get 명령을 실행하세요)" >&2; exit 1; }
done
DX="$(command -v dx || echo /usr/lib/android-sdk/build-tools/debian/dx)"
[ -x "$DX" ] || { echo "dx 가 없습니다 (dalvik-exchange 패키지)" >&2; exit 1; }
[ -f "$SDK" ] || { echo "android.jar 가 없습니다: $SDK" >&2; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/assets/www"

echo "== 화면 복사"
cp "$HERE"/www/* "$OUT/assets/www/"

echo "== 리소스 (R.java)"
aapt package -f -m -J "$OUT/gen" -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -I "$SDK"

echo "== 자바 컴파일"
find "$HERE/src" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -nowarn -encoding UTF-8 --release 8 -classpath "$SDK" -d "$OUT/classes" @"$OUT/sources.txt" 2>&1 \
  | grep -v "^warning: \[options\]" || true
[ -f "$OUT/classes/$PKG_DIR/MainActivity.class" ] || { echo "컴파일 실패" >&2; exit 1; }

echo "== dex 변환"
"$DX" --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"

# dx 는 람다·메서드 참조를 안드로이드에 없는 LambdaMetafactory 호출로 남긴다 → 실행하면 앱이 죽는다
if grep -aq "LambdaMetafactory" "$OUT/classes.dex"; then
  echo "람다(->)나 메서드 참조(::)를 쓰지 마세요: 익명 클래스로 바꿔야 앱이 죽지 않습니다" >&2
  exit 1
fi

echo "== APK 묶기"
aapt package -f -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -A "$OUT/assets" -I "$SDK" -F "$OUT/unsigned.apk"
(cd "$OUT" && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "== 서명"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi
apksigner sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --min-sdk-version 26 --out "$OUT/memprice.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/memprice.apk"

echo "완료: $OUT/memprice.apk ($(du -h "$OUT/memprice.apk" | cut -f1))"
