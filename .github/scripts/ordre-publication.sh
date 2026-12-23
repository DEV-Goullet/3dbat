#!/usr/bin/env bash
# Décide si cette exécution peut publier. Le contrôle visuel dure plus ou moins longtemps :
# sans cette vérification, une version ancienne peut finir après une récente et la remplacer en ligne.
# Affiche « oui » ou « non » ; les détails vont sur la sortie d'erreur.
# Entrées : GITHUB_REPOSITORY, GITHUB_RUN_ID, GH_TOKEN
set -euo pipefail
REPO="repos/$GITHUB_REPOSITORY/actions"
NUM=$(gh api "$REPO/runs/$GITHUB_RUN_ID" --jq .run_number)

runs() { gh api "$REPO/workflows/web-deploy.yml/runs?branch=main&per_page=30" --jq ".workflow_runs[] | select($1) | .id"; }
# État d'une tâche : « statut/conclusion », vide si elle n'est pas encore créée
job() { gh api "$REPO/runs/$1/jobs?per_page=50" --jq ".jobs[] | select(.name == \"$2\") | \"\(.status)/\(.conclusion)\""; }

for ESSAI in $(seq 60); do
  # Une version plus récente a passé le contrôle : c'est elle qui doit rester en ligne
  for R in $(runs ".run_number > $NUM"); do
    if [ "$(job "$R" qa)" = "completed/success" ]; then
      echo "Version plus récente déjà contrôlée (exécution $R)" >&2
      echo non
      exit 0
    fi
  done
  # Une version plus ancienne est en train de publier : la laisser finir pour passer après elle
  ATTENTE=""
  for R in $(runs ".run_number < $NUM and .status != \"completed\""); do
    if [ "$(job "$R" qa)" = "completed/success" ]; then
      case "$(job "$R" firebase)" in completed/*) ;; *) ATTENTE=$R ;; esac
    fi
  done
  if [ -z "$ATTENTE" ]; then echo oui; exit 0; fi
  echo "Attente de la publication en cours (exécution $ATTENTE)" >&2
  sleep 10
done
echo "Une publication plus ancienne ne se termine pas" >&2
exit 1
