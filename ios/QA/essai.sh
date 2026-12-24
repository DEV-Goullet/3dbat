# Écrans de la mesure sur simulateur, captures en base64 dans le journal
cd ios && mkdir -p QA/gen QA/captures && python3 QA/modeles.py && cd QA && xcodegen generate >/dev/null
id=$(xcrun simctl list devices available | grep -E "iPhone 1[4-9]( Pro)? \(" | head -1 | grep -oE "[0-9A-F-]{36}")
ipad=$(xcrun simctl list devices available | grep -E "iPad" | head -1 | grep -oE "[0-9A-F-]{36}")
petit=$(xcrun simctl list devices available | grep -E "iPhone SE|iPhone 1[67]e" | head -1 | grep -oE "[0-9A-F-]{36}")
echo "SIMULATEURS $id $petit"
xcrun simctl boot "$id" || true
xcodebuild -project QA.xcodeproj -scheme Ecrans -sdk iphonesimulator -destination "id=$id" -derivedDataPath b build 2>&1 | grep -E "error: |BUILD|App/.*warning"
app=b/Build/Products/Debug-iphonesimulator/Ecrans.app
prendre() {
  local d=$1 pref=$2 s; shift 2
  xcrun simctl bootstatus "$d" -b >/dev/null; xcrun simctl install "$d" "$app"
  for s in "$@"; do
    xcrun simctl terminate "$d" qa.ecrans 2>/dev/null
    SIMCTL_CHILD_SCENE=$s xcrun simctl launch --stdout=/tmp/log-$s.txt "$d" qa.ecrans >/dev/null
    sleep 3
    xcrun simctl io "$d" screenshot --type=png /tmp/c.png >/dev/null 2>&1
    sips -s format jpeg -s formatOptions 60 -Z 1100 /tmp/c.png --out "captures/$pref$s.jpg" >/dev/null
    echo "SHOT $pref$s $(base64 -i "captures/$pref$s.jpg" | tr -d '\n')"
  done
}
prendre "$id" "" aide-piece aide-reprise aide-details aide-mesure aide-choix aide-niche aide-fenetre aide-porte aide-passage aide-objet aide-plateau aide-placement ecran-placement ecran-objet ecran-choix ecran-mesure
xcrun simctl shutdown "$id"; xcrun simctl boot "$petit"; prendre "$petit" petit- aide-fenetre aide-niche ecran-placement
xcrun simctl shutdown "$petit"; xcrun simctl boot "$ipad"; prendre "$ipad" ipad- aide-niche
true
