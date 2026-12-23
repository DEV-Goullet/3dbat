#!/usr/bin/env bash
# Nom de l'artefact qui contient l'app compilée à partir du code iOS présent : même code, même nom.
# Une app compilée et contrôlée sur une branche est ainsi publiée telle quelle après la fusion, sans second Mac.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
H=$({ git rev-parse HEAD:ios/App; git rev-parse HEAD:ios/project.yml; } | git hash-object --stdin)
echo "app-ios-${H:0:16}"
