set -e
export PATH=$HOME/workspace/tools/android-build/jdk-17.0.21.1+2/bin:$PATH
export JAVA_HOME=$HOME/workspace/tools/android-build/jdk-17.0.21.1+2
SDK=$HOME/workspace/tools/android-build/sdk
BT=$SDK/build-tools/34.0.0
APP=$HOME/workspace/muse-android-app
W=/tmp/apkbuild; rm -rf $W/out; mkdir -p $W/out/gen $W/out/classes $W/out/dex
cd $W/deps
for a in webkit core; do mkdir -p $a && unzip -oq $a.aar -d $a; done
# compile resources (app + aar res)
$BT/aapt2 compile --dir $APP/app/src/main/res -o $W/out/res.zip
$BT/aapt2 compile --dir $W/deps/webkit/res -o $W/out/res-webkit.zip 2>/dev/null || true
$BT/aapt2 compile --dir $W/deps/core/res -o $W/out/res-core.zip 2>/dev/null || true
$BT/aapt2 link -o $W/out/base.apk -I $SDK/platforms/android-34/android.jar \
  --manifest $APP/app/src/main/AndroidManifest.xml \
  --java $W/out/gen --min-sdk-version 26 --target-sdk-version 34 \
  --version-code 2 --version-name 1.1.0 \
  $W/out/res.zip $W/out/res-webkit.zip $W/out/res-core.zip
CP=$SDK/platforms/android-34/android.jar:$W/deps/webkit/classes.jar:$W/deps/core/classes.jar:$W/deps/annotation.jar:$W/deps/collection.jar
find $APP/app/src/main/java $W/out/gen -name '*.java' > $W/out/sources.txt
$JAVA_HOME/bin/javac -encoding UTF-8 -source 17 -target 17 -cp "$CP" -d $W/out/classes @$W/out/sources.txt
cd $W/out/classes && $JAVA_HOME/bin/jar cf $W/out/app.jar . && cd $W
$BT/d8 --min-api 26 --lib $SDK/platforms/android-34/android.jar --output $W/out/dex \
  $W/out/app.jar $W/deps/webkit/classes.jar $W/deps/core/classes.jar $W/deps/annotation.jar $W/deps/collection.jar
cp $W/out/base.apk $W/out/unsigned.apk
cd $W/out/dex && zip -q ../unsigned.apk classes*.dex
$BT/zipalign -f 4 $W/out/unsigned.apk $W/out/aligned.apk
if [ ! -f $W/debug.keystore ]; then
  $JAVA_HOME/bin/keytool -genkeypair -keystore $W/debug.keystore -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
fi
mkdir -p $APP/dist
$BT/apksigner sign --ks $W/debug.keystore --ks-pass pass:android --key-pass pass:android \
  --out $APP/dist/Muse-1.1.0-android.apk $W/out/aligned.apk
$BT/apksigner verify --verbose $APP/dist/Muse-1.1.0-android.apk
$BT/aapt2 dump badging $APP/dist/Muse-1.1.0-android.apk | head -5
ls -lh $APP/dist/
