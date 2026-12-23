#!/usr/bin/env python3
"""Compile l'app iPhone sur un Mac de Codemagic et rapporte les résultats.

Usage : codemagic.py <branche> <dossier de réception>
Jeton : variable CODEMAGIC_TOKEN (secret du dépôt). Le dépôt est ajouté au compte s'il n'y est pas.
"""
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

API = "https://api.codemagic.io"
ENDED = {"finished", "failed", "canceled", "timeout", "skipped", "warning"}
branch, out = sys.argv[1], pathlib.Path(sys.argv[2])
token = os.environ.get("CODEMAGIC_TOKEN", "").strip()
repo = os.environ.get("GITHUB_REPOSITORY", "DEV-Goullet/3dbat")
if not token:
    sys.exit("Secret CODEMAGIC_TOKEN absent : voir docs/CONFIGURATION.md")


def call(path, body=None, raw=False):
    url = path if path.startswith("https://") else API + path
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={"x-auth-token": token, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            content = r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Codemagic a répondu {e.code} à {url.split('?')[0]} : {e.read()[:400].decode(errors='replace')}") from None
    return content if raw else json.loads(content or b"{}")


apps = call("/apps").get("applications", [])
name = repo.split("/")[1].lower()
app = next((a for a in apps if repo.lower() in json.dumps(a.get("repository") or {}).lower()), None) \
    or next((a for a in apps if (a.get("appName") or "").lower() == name), None)
if not app:
    app = call("/apps", {"repositoryUrl": f"https://github.com/{repo}.git"})
    print("Dépôt ajouté au compte Codemagic")

build = call("/builds", {"appId": app["_id"], "workflowId": "ios", "branch": branch})["buildId"]
print("Essai Codemagic :", build, flush=True)

status, state, errors = "", {}, 0
limit = time.time() + 140 * 60
while status not in ENDED:
    if time.time() > limit:
        sys.exit("Essai trop long, abandon du suivi")
    time.sleep(20)
    try:
        state = call(f"/builds/{build}")["build"]
        errors = 0
    except (RuntimeError, OSError) as e:
        errors += 1
        if errors > 8:
            raise
        print(e, flush=True)
        continue
    if state["status"] != status:
        status = state["status"]
        print(time.strftime("%H:%M:%S"), status, flush=True)

out.mkdir(parents=True, exist_ok=True)
for a in state.get("artefacts") or []:
    if a.get("url"):
        target = out / os.path.basename(a["name"])
        target.write_bytes(call(a["url"], raw=True))
        print("Reçu :", target.name, target.stat().st_size)
for log in ("compilation.txt", "essai.txt"):
    if (out / log).exists():
        for line in (out / log).read_text(errors="replace").splitlines():
            if not line.startswith("SHOT "):
                print(line[:400])
if state.get("message"):
    print("Message :", state["message"])
sys.exit(0 if status == "finished" else f"Essai Codemagic : {status}")
