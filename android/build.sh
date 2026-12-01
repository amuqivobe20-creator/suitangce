#!/usr/bin/env bash
# 随堂测 APK 构建脚本（不依赖 Gradle / Android Studio）
# 用法：bash android/build.sh
#
# 流程：aapt2 编译资源 → aapt2 link 出 base.apk → javac → d8 → 合入 dex
#      → zipalign → apksigner 签名 → 输出 android/dist/suitangce-1.0.apk
#
# 注意：本机 D:/android-toolchain 下的 build-tools 可执行文件无法直接写出文件
#      （报 error 13 / Permission denied），所以脚本先把 build-tools 复制到
#      构建目录再调用。换机器时可去掉这步，直接用 $BT。
set -e

SDK="D:/android-toolchain/sdk"
JDK_POSIX="/d/android-toolchain/jdk"     # 给 bash 找命令用
JDK_WIN="D:\\android-toolchain\\jdk"     # 给 .bat 用
AJAR="$SDK/platforms/android-34/android.jar"
export JAVA_HOME="$JDK_WIN"
export PATH="$JDK_POSIX/bin:$PATH"

SRC="$(cd "$(dirname "$0")" && pwd)"
W="/d/apkbuild"          # 纯 ASCII 构建目录，避免 aapt2 在中文路径下出错
KS="$SRC/keystore.jks"   # 固定证书，后续升级包必须用同一个

echo "==> 准备"
rm -rf "$W"; mkdir -p "$W"
cp -r "$SRC/app" "$W/app"
# 每次构建前把最新的网页源码同步进 assets，改完 app/ 直接重跑即可
rm -rf "$W/app/src/main/assets/www"
cp -r "$SRC/../app" "$W/app/src/main/assets/www"
cp -r "$SDK/build-tools/34.0.0" "$W/bt"
cd "$W"

echo "==> 1/6 编译资源"
mkdir -p flats
./bt/aapt2.exe compile --dir app/src/main/res -o flats

echo "==> 2/6 链接生成基础包"
mkdir -p gen
./bt/aapt2.exe link -o base.apk \
  -I "$AJAR" \
  --manifest app/src/main/AndroidManifest.xml \
  --java gen \
  --min-sdk-version 23 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 \
  -A app/src/main/assets \
  flats/*.flat

echo "==> 3/6 编译 Java"
mkdir -p classes
if ! javac -source 8 -target 8 -encoding UTF-8 -nowarn \
      -classpath "$AJAR" -d classes \
      $(find app/src/main/java gen -name "*.java") > build.log 2>&1; then
  echo "    编译失败："; cat build.log; exit 1
fi

echo "==> 4/6 转为 dex"
mkdir -p dex
./bt/d8.bat --lib "$AJAR" --min-api 23 --output dex $(find classes -name "*.class")

echo "==> 5/6 合入 dex 并对齐"
python3 - <<'PY'
import zipfile
src = zipfile.ZipFile('base.apk')
out = zipfile.ZipFile('u.apk', 'w')
# 保留每个条目的原始压缩方式：resources.arsc 在 aapt2 产物里是 STORED，
# Android 11+ 强制要求它未压缩且 4 字节对齐，绝不能改成 DEFLATED。
for it in src.infolist():
    out.writestr(it, src.read(it.filename))
out.writestr('classes.dex', open('dex/classes.dex', 'rb').read(),
             compress_type=zipfile.ZIP_DEFLATED)
out.close()
z = zipfile.ZipFile('u.apk')
info = z.getinfo('resources.arsc')
assert info.compress_type == zipfile.ZIP_STORED, 'resources.arsc 必须是 STORED'
print('    resources.arsc 未压缩 ✓')
PY
./bt/zipalign.exe -f -p 4 u.apk aligned.apk
./bt/zipalign.exe -c -p 4 aligned.apk

echo "==> 6/6 签名"
if [ ! -f "$KS" ]; then
  echo "    首次构建，生成签名证书"
  keytool -genkeypair -keystore "$KS" -alias app -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass android -keypass android \
    -dname "CN=Suitangce, O=App, C=CN" >/dev/null 2>&1
fi
mkdir -p "$SRC/dist"
./bt/apksigner.bat sign \
  --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$SRC/dist/suitangce-1.0.apk" aligned.apk

./bt/apksigner.bat verify "$SRC/dist/suitangce-1.0.apk" >/dev/null && echo "    签名校验通过"
ls -la "$SRC/dist/suitangce-1.0.apk"
echo "完成：$SRC/dist/suitangce-1.0.apk"
