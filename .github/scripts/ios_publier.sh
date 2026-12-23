#!/usr/bin/env bash
# Publie une IPA pour SideStore, depuis Linux ou macOS : ios_publier.sh <chemin de l'IPA>
# L'IPA va dans une GitHub Release (téléchargeable sans compte GitHub) et la source source.json est
# remplacée dans la release fixe « sidestore ». Adresse de la source à ajouter dans SideStore :
# https://github.com/DEV-Goullet/3dbat/releases/download/sidestore/source.json
# ESSAI=1 : prépare les fichiers sans rien publier.
set -euo pipefail
SCRIPTS=$(cd "$(dirname "$0")" && pwd)
IPA=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
W=$(mktemp -d)
cd "$W"
unzip -q "$IPA"
# SideStore compare version et build de la source à ceux de l'app : le numéro de build est celui de cette publication.
python3 - "$GITHUB_RUN_NUMBER" <<'P'
import plistlib, sys
path = "Payload/Bat3D.app/Info.plist"
with open(path, "rb") as f: info = plistlib.load(f)
info["CFBundleVersion"] = sys.argv[1]
with open(path, "wb") as f: plistlib.dump(info, f, fmt=plistlib.FMT_BINARY)
print("Version", info["CFBundleShortVersionString"], "build", info["CFBundleVersion"])
P
zip -qry 3DBat.ipa Payload
TAG="ios-build-${GITHUB_RUN_NUMBER}"
python3 "$SCRIPTS/sidestore_source.py" Payload/Bat3D.app 3DBat.ipa \
  "https://github.com/${GITHUB_REPOSITORY}/releases/download/${TAG}/3DBat.ipa" source.json
if [ -n "${ESSAI:-}" ]; then echo "Essai : fichiers prêts dans $W"; exit 0; fi
if ! gh release create "$TAG" 3DBat.ipa --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" \
  --title "3DBat iOS, build ${GITHUB_RUN_NUMBER}" \
  --notes "IPA non signée, à installer avec SideStore ou Sideloadly." --latest; then
  gh release view "$TAG" --repo "$GITHUB_REPOSITORY" >/dev/null
  echo "Déjà publié par une autre machine"
  exit 0
fi
if ! gh release view sidestore --repo "$GITHUB_REPOSITORY" >/dev/null 2>&1; then
  gh release create sidestore --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" --title "Source SideStore" \
    --notes "Source SideStore de 3DBat, mise à jour à chaque build. Adresse : https://github.com/${GITHUB_REPOSITORY}/releases/download/sidestore/source.json" \
    --latest=false
fi
gh release upload sidestore source.json --clobber --repo "$GITHUB_REPOSITORY"
