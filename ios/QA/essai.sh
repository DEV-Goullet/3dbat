# Gestes du plan sur simulateur, captures en base64 dans le journal
cd ios && mkdir -p QA/gen QA/captures /tmp/qa-shots && python3 QA/modeles.py && cd QA && xcodegen generate >/dev/null
trouver() { xcrun simctl list devices available | grep -E "$1" | head -1 | grep -oE "[0-9A-F-]{36}"; }
id=$(trouver "iPhone 1[4-9]( Pro)? \("); petit=$(trouver "iPhone SE|iPhone 1[67]e"); ipad=$(trouver "iPad")
echo "SIMULATEURS $id $petit $ipad"
essayer() {
  local d=$1; echo "$2" > /tmp/qa-pref; shift 2
  xcrun simctl boot "$d" 2>/dev/null; xcrun simctl bootstatus "$d" -b >/dev/null
  xcodebuild test -project QA.xcodeproj -scheme Ecrans -sdk iphonesimulator -destination "id=$d" -derivedDataPath b "$@" 2>&1 | grep -E "error: |TEST|Test Case|App/.*warning"
  xcrun simctl shutdown "$d"
}
essayer "$id" ""
essayer "$petit" petit- -only-testing:Gestes/Gestes/test1Plan
essayer "$ipad" ipad- -only-testing:Gestes/Gestes/test1Plan -only-testing:Gestes/Gestes/test2Volume
for f in /tmp/qa-shots/*.png; do
  n=$(basename "$f" .png)
  sips -s format jpeg -s formatOptions 65 -Z 1300 "$f" --out "captures/$n.jpg" >/dev/null
  echo "SHOT $n $(base64 -i "captures/$n.jpg" | tr -d '\n')"
done
true
