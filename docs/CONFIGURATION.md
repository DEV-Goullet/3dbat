# Configuration de 3DBat, de zéro

Chemin suivi pour mettre en place 3DBat (décembre 2026), remis dans l'ordre qui marche du premier coup. À suivre tel quel si tout est à refaire (nouveau compte, nouveau projet Firebase, nouveau dépôt).

Rien de secret n'est écrit ici. La clé du compte de service ne doit jamais être envoyée à Claude ni versionnée : elle vit seulement dans le secret GitHub `FIREBASE_SERVICE_ACCOUNT`.

## Vue d'ensemble

| Élément | Valeur actuelle |
|---|---|
| Dépôt GitHub | `DEV-Goullet/3dbat` (public, gratuit), branche `main` |
| Projet Firebase | `dbat-d2b5d`, formule Blaze |
| WebApp | https://x3dbat.web.app (adresse choisie par le parent), et https://dbat-d2b5d.web.app (adresse d'origine, même contenu) |
| App iPhone | identifiant `com.devgoullet.bat3d`, IPA non signée compilée par GitHub Actions |
| Installation iPhone | SideStore, voir [sidestore/INSTALLATION.md](sidestore/INSTALLATION.md) |

Chaque push sur `main` déclenche deux robots (`.github/workflows/`) :
- `web-deploy.yml` : compile la WebApp, la publie sur Firebase Hosting, puis publie les règles Firestore et Storage ;
- `ios-build.yml` : compile l'IPA sur un Mac de GitHub et met à jour la source SideStore.

## 1. GitHub

1. Créer le dépôt (public : les minutes de Mac de GitHub Actions sont gratuites pour un dépôt public).
2. Installer l'app GitHub de Claude sur ce dépôt (https://github.com/apps/claude) et connecter GitHub à claude.ai, pour que Claude puisse pousser le code.
3. Réglages du dépôt > Actions > General > Workflow permissions : « Read and write permissions » (le robot iOS publie des releases).

## 2. Projet Firebase

1. https://console.firebase.google.com > « Ajouter un projet » > nom `3DBat` (l'identifiant généré est `dbat-d2b5d`). Google Analytics : inutile.
2. Passer en formule Blaze (Utilisation et facturation > Modifier la formule). Facturation à l'usage, gratuite à notre échelle.
3. Paramètres du projet > Général > « Vos applications » > icône Web `</>` : nom `3DBat web`, cocher « Firebase Hosting ». Copier l'objet `firebaseConfig` affiché et le donner à Claude : il va dans `web/src/cloud.ts` et dans `ios/App/CloudLink.swift` (clé API). Cette configuration n'est pas secrète.

## 3. Hosting

Rien à faire dans la console. Trois sites dans le même projet Firebase, tous publiés par le robot (`.github/workflows/web-deploy.yml`) :

- `x3dbat-test.web.app` : site d'essai (choix du parent du 20/12/2026). Chaque push sur `main` y est publié d'abord.
- `x3dbat.web.app` : adresse lisible (nom choisi par le parent le 20/12/2026).
- `dbat-d2b5d.web.app` : site par défaut, ancienne adresse, toujours à jour.

Ordre de mise en ligne : construction, publication sur le site d'essai, contrôle visuel automatique sur ce site (`tools/qa/qa.mjs` : la démo parcourue sur ordinateur, tablette en paysage et en portrait, téléphone, en 2D et en 3D avec les calques ; échec en cas d'erreur JavaScript, de bouton introuvable, de réseau sans source, de tuyaux qui se croisent ou de meuble devant une porte), puis seulement si le contrôle est réussi, publication sur `x3dbat.web.app` et `dbat-d2b5d.web.app` et publication des règles. En cas d'échec, la version reste sur le site d'essai et le résumé de l'action dit pourquoi ; les captures sont dans l'artefact « captures-controle » de l'action. Contrôle en local : `cd web && npx vite preview`, puis `cd tools/qa && npm i && node qa.mjs http://localhost:4173 captures`.

Le robot ajoute les domaines des trois sites aux domaines autorisés de la connexion Google. Les projets non synchronisés restent propres à chaque adresse (stockage du navigateur) : se connecter avec Google pour les retrouver.

## 4. Connexion Google

Authentication > « Commencer » > Sign-in method > Google > Activer > choisir l'e-mail d'assistance > Enregistrer. Les domaines `dbat-d2b5d.web.app` et `dbat-d2b5d.firebaseapp.com` sont autorisés d'office, `x3dbat.web.app` et `x3dbat-test.web.app` sont ajoutés par le robot.

Autres modes de connexion (choix du parent du 20/12/2026), dans la fenêtre « Se connecter » :

- E-mail : mot de passe (créer un compte, se connecter, mot de passe oublié) ou lien de connexion reçu par e-mail. Activé par le robot (étape « Modes de connexion » de `web-deploy.yml`), rien à faire.
- Comptes reliés : une même adresse e-mail donne un seul compte. Si la personne essaie un autre mode pour une adresse déjà connue, la WebApp lui demande de se connecter avec le mode d'origine, puis relie le nouveau automatiquement.
- Facebook : reporté (pas de compte développeur Meta pour l'instant). Instagram ne propose pas de connexion.

### Connexion Microsoft (mise de côté le 21/12/2026 : bouton masqué, le code reste prêt dans cloud.ts)

1. Ouvrir https://entra.microsoft.com (ou https://portal.azure.com) avec un compte Microsoft. Si le portail demande de créer un annuaire ou un abonnement, l'offre gratuite suffit.
2. « Inscriptions d'applications » (App registrations) > « Nouvelle inscription ».
   - Nom : `3DBat`.
   - Types de comptes pris en charge : « Comptes dans un annuaire organisationnel et comptes Microsoft personnels ».
   - URI de redirection : plateforme « Web », adresse `https://dbat-d2b5d.firebaseapp.com/__/auth/handler`.
   - « S'inscrire ».
3. Sur la page de l'application, copier « ID d'application (client) ».
4. « Certificats et secrets » > « Nouveau secret client » > durée 24 mois > « Ajouter ». Copier tout de suite la colonne « Valeur » (elle ne s'affiche qu'une fois).
5. GitHub, dépôt `DEV-Goullet/3dbat` > Settings > Secrets and variables > Actions > « New repository secret », deux fois :
   - `MS_CLIENT_ID` : l'ID d'application ;
   - `MS_CLIENT_SECRET` : la valeur du secret.
   Ne pas les envoyer à Claude.
6. Actions > « WebApp (build et mise en ligne) » > « Run workflow ». Le robot active la connexion Microsoft ; le résumé de l'action affiche « Connexion Microsoft activée ».

Le secret expire au bout de 24 mois : en créer un nouveau (étape 4) et remplacer `MS_CLIENT_SECRET`.

## 5. Base Firestore

Firestore Database > « Créer une base de données » > édition Standard > emplacement en Europe (l'emplacement ne peut plus changer ensuite) > mode production. Les règles sont publiées par le robot (étape 7). S'il n'en a pas encore le droit, les coller à la main : onglet Règles, remplacer tout par le contenu de `firestore.rules`, Publier.

Storage n'est pas utilisé pour l'instant (les scans passent par Firestore). S'il le faut un jour : Storage > Commencer, même emplacement.

## 6. Clé du robot de mise en ligne (secret GitHub)

1. Paramètres du projet > Comptes de service > « Générer une nouvelle clé privée ». Un fichier JSON se télécharge.
2. GitHub > dépôt > Settings > Secrets and variables > Actions > New repository secret : nom `FIREBASE_SERVICE_ACCOUNT`, valeur = tout le contenu du fichier JSON.
3. Supprimer le fichier JSON de l'ordinateur. Ne jamais l'envoyer par message.

## 7. Droits du robot pour publier les règles (une fois)

Sans cette étape, le robot publie le site mais pas les règles (erreur 403 « The caller does not have permission » dans le journal).

1. Repérer l'adresse du robot : GitHub > Actions > dernier « WebApp (build et mise en ligne) » > résumé en bas de page, ligne « Compte de service du robot » (elle finit par `iam.gserviceaccount.com`).
2. Ouvrir https://console.cloud.google.com/iam-admin/iam?project=dbat-d2b5d (même compte Google que Firebase).
3. Sur la ligne de cette adresse, cliquer sur le crayon (Modifier le compte principal).
4. « Ajouter un autre rôle » > chercher et choisir **Administrateur Firebase**.
5. « Ajouter un autre rôle » > chercher et choisir **Consommateur Service Usage**.
6. Enregistrer.
7. Relancer le robot : Actions > « WebApp (build et mise en ligne) » > « Run workflow ». Le résumé doit afficher « Règles Firestore publiées ».

## 8. App iPhone

Rien à configurer dans Firebase pour l'iPhone : l'app n'a pas de compte, elle utilise le jeton de liaison donné par la WebApp (étape 9). L'installation se fait avec SideStore : [sidestore/INSTALLATION.md](sidestore/INSTALLATION.md).

### Compiler sans attendre un Mac de GitHub

- L'app compilée pendant l'essai d'une branche est publiée telle quelle après la fusion, depuis Linux. `ios-build.yml` la reconnaît à l'empreinte de `ios/App` et `ios/project.yml` (`.github/scripts/ios_empreinte.sh`) : ne plus toucher à ces fichiers après un essai réussi, sinon il faut un nouveau Mac.
- Codemagic sert de second fournisseur (compte personnel gratuit, 250 minutes par mois). `codemagic.yaml` décrit la compilation, `.github/scripts/codemagic.py` la lance et rapporte l'app. L'essai part quand le message d'un commit de branche contient `[codemagic]` (`ios-codemagic.yml`). S'il existe un script `ios/QA/essai.sh`, il est exécuté après la compilation pour contrôler les écrans.
- Le secret GitHub `CODEMAGIC_TOKEN` contient le jeton de Codemagic (Account settings, API token).

## 9. Relier l'iPhone à la WebApp (envoi automatique des scans)

1. Sur le PC ou l'iPad : ouvrir la WebApp, « Se connecter » (Google ou lien par e-mail).
2. Bouton « iPhone » en haut > un QR code s'affiche.
3. Viser le QR code avec l'appareil photo de l'iPhone > « Ouvrir dans 3DBat » > « Connecter ».
4. L'accueil de l'app affiche « WebApp connectée ». Chaque scan enregistré arrive tout seul dans la WebApp.

Fonctionnement : la WebApp crée un jeton secret dans `links/{jeton}` (lié au compte connecté). L'iPhone dépose le projet en morceaux sous `links/{jeton}/scans/…` (droit d'écriture seulement). La WebApp connectée les reçoit en direct, crée ou met à jour le projet, puis efface le dépôt. « Déconnecter les iPhone liés » dans la WebApp supprime le jeton.

## Pièges rencontrés

- Le robot n'avait pas le droit de publier les règles (étape 7) : coller les règles à la main en attendant.
- Compte Apple : après plusieurs connexions ratées, Apple bloque quelques heures. Attendre au moins 30 minutes entre deux essais (détails dans le guide SideStore).
- Les règles ne sont pas publiées par l'action Hosting officielle : ce sont les deux étapes « Règles Firestore » et « Règles Storage » du robot qui s'en chargent.
