#!/usr/bin/env python3
"""Génère la source SideStore (format AltStore v2) pour la dernière IPA de 3DBat.

Usage : sidestore_source.py <chemin .app> <chemin .ipa> <url de l'IPA> <sortie.json>
Version, build et permissions sont lus dans l'Info.plist de l'app compilée :
SideStore refuse l'installation si la source et l'app ne concordent pas.
"""
import datetime
import hashlib
import json
import os
import plistlib
import re
import sys

app_path, ipa_path, ipa_url, out_path = sys.argv[1:5]

with open(os.path.join(app_path, "Info.plist"), "rb") as f:
    info = plistlib.load(f)

with open(ipa_path, "rb") as f:
    data = f.read()

repo = os.environ.get("GITHUB_REPOSITORY", "DEV-Goullet/3dbat")
sha = os.environ.get("GITHUB_SHA", "main")
raw = f"https://raw.githubusercontent.com/{repo}/{sha}"
icon = f"{raw}/ios/App/Assets.xcassets/AppIcon.appiconset/icon-1024.png"

privacy = {k: v for k, v in info.items() if re.fullmatch(r"NS\w*UsageDescription", k)}
commit_msg = os.environ.get("COMMIT_MESSAGE", "").strip().splitlines()
notes = commit_msg[0] if commit_msg else "Nouvelle version"

source = {
    "name": "3DBat",
    "identifier": "com.devgoullet.bat3d.source",
    "subtitle": "Scan LiDAR, plans cotés et WebApp",
    "iconURL": icon,
    "website": "https://dbat-d2b5d.web.app",
    "tintColor": "#186A77",
    "apps": [
        {
            "name": info.get("CFBundleDisplayName", "3DBat"),
            "bundleIdentifier": info["CFBundleIdentifier"],
            "developerName": "DEV-Goullet",
            "subtitle": "Scan LiDAR et plans cotés",
            "localizedDescription": "Scan des pièces au LiDAR, plans 2D cotés, mesures, envoi vers la WebApp 3DBat.",
            "iconURL": icon,
            "tintColor": "#186A77",
            "category": "utilities",
            "screenshots": [],
            "versions": [
                {
                    "version": info["CFBundleShortVersionString"],
                    "buildVersion": info["CFBundleVersion"],
                    "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "localizedDescription": notes,
                    "downloadURL": ipa_url,
                    "size": len(data),
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "minOSVersion": info.get("MinimumOSVersion", "17.0"),
                }
            ],
            "appPermissions": {"entitlements": [], "privacy": privacy},
        }
    ],
    "news": [],
}

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(source, f, ensure_ascii=False, indent=2)
print(json.dumps(source["apps"][0]["versions"][0], indent=2))
