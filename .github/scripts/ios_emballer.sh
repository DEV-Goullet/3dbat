#!/usr/bin/env bash
# Emballe l'app compilée (dossier ios/build) dans ios/3DBat.ipa, avec la version de project.yml.
# Le numéro de build est écrit à la publication.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)/ios"
APP=build/Build/Products/Release-iphoneos/Bat3D.app
MV=$(grep -E '^ *MARKETING_VERSION:' project.yml | head -1 | sed -E 's/.*: *"?([^"]+)"?.*/\1/')
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${MV}" "$APP/Info.plist"
rm -rf Payload 3DBat.ipa
mkdir Payload
cp -R "$APP" Payload/
zip -qry 3DBat.ipa Payload
