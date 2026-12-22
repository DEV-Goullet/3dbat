# Installer 3DBat sur l'iPhone avec SideStore (Windows, Apple ID gratuit)

Procédure qui a fonctionné le 22 décembre 2026 (iPhone 14 Pro sous iOS 27.2.1, PC Windows, SideStore 0.7.0-alpha). Résultat : 3DBat se met à jour d'un geste et se renouvelle tout seul avant les 7 jours.

Trois cas :
- A. Installation complète (iPhone neuf, ou tout recommencer).
- B. Mettre à jour 3DBat.
- C. Compte Apple ou tunnel perdu.

## Règles à respecter partout

- iPhone sur le Wi-Fi, tunnel WireGuard allumé. En 4G/5G seule, rien ne marche.
- Une seule tentative de connexion au compte Apple. En cas d'échec, attendre au moins 30 minutes (le lendemain après plusieurs essais).
- Le compte Apple se saisit uniquement dans SideStore et Sideloadly. Jamais dans iloader.
- Pas d'appui long sur une app dans My Apps avant la fin de l'étape A7.

## A. Installation complète

### Ce qu'il faut avoir

- PC : iTunes (version du site d'Apple, pas du Microsoft Store), Sideloadly, iloader (fichier `.msi` sur https://github.com/nab138/iloader/releases).
- PC et iPhone : le fichier `SideStore.ipa` (27,8 Mo), https://github.com/SideStore/SideStore/releases/download/0.7.0-alpha/SideStore.ipa. Sur l'iPhone, le télécharger avec Safari : il arrive dans Fichiers > Téléchargements.
- L'Apple ID secondaire et son mot de passe, et le téléphone qui reçoit ses codes par SMS.
- iPhone : l'app WireGuard (App Store).

### A1. WireGuard (iPhone)

1. Ouvrir WireGuard > « + » > « Créer à partir d'un code QR ».
2. Scanner `wireguard-sidestore-qr.png` (dans ce dossier) affiché sur l'écran du PC. Nom : « SideStore ». Accepter l'ajout de la configuration VPN.
3. Activer le tunnel. On doit voir l'icône VPN en haut de l'écran.

(Si le QR code ne passe pas : importer le fichier `SideStore.conf`.)

### A2. Installer SideStore avec Sideloadly (PC)

1. Brancher l'iPhone en USB, le déverrouiller, toucher « Faire confiance ».
2. Sideloadly : glisser `SideStore.ipa`, saisir l'Apple ID.
3. « Advanced Options » > bouton des plug-ins (« Dropping 0 of 1 plug-ins ») > retirer le plug-in.
4. « Start », code de validation si demandé.
5. iPhone : Réglages > Général > VPN et gestion de l'appareil > faire confiance au compte. Mode développeur activé (Réglages > Confidentialité et sécurité), redémarrage si demandé.

### A3. Fichier de jumelage avec iloader (PC, sans compte Apple)

1. Ouvrir iloader, iPhone branché et déverrouillé : il apparaît dans « iDevice » (sinon « Actualiser »).
2. Ne pas saisir de compte Apple.
3. « Gérer le fichier de jumelage » (Ctrl+P) > « Placer » sur la ligne SideStore. On peut débrancher ensuite.

### A4. Régler SideStore (iPhone)

Ouvrir SideStore (autoriser réseau local et notifications), puis Settings > User Customizations :

1. « EMProxy (WireGuard) Server » : activé > « Restart Now ». Rouvrir SideStore.
2. « On-Device Anisette » : désactivé.
3. « Anisette Client Configuration » : en bas, « Fetch » > « Save as Overrides ». En haut, « Client Info » doit contenir `Mac OS X` (pas `macOS`).
4. Revenir, toucher « Reset adi.pb ».
5. Fermer SideStore (balayer vers le haut dans le sélecteur d'apps) et le rouvrir.
6. Settings > Health Check : tout est vert.

### A5. Se connecter (iPhone)

Une fois connecté et jusqu'à la fin de A7, ne pas fermer SideStore : tant que le groupe d'apps manque, chaque réouverture efface le compte.

1. Settings > se connecter avec l'Apple ID, code SMS si demandé. Le compte s'affiche dans Settings.
2. Si SideStore ne propose rien : passer directement à A6.
3. Si SideStore propose de révoquer l'ancien certificat (celui de Sideloadly) :
   - « Revoke », puis sur l'écran « Resign SideStore » : « Revoke and Resign Now » (jamais « Resign Later »).
   - SideStore se ferme et se re-signe : attendre 2 minutes, puis le rouvrir. Le compte a disparu : c'est normal.
   - Settings > Health Check : tout vert (sinon voir C, tunnel perdu).
   - Attendre au moins 30 minutes, puis se reconnecter une fois. Cette fois, plus de « Revoke » : le certificat est maintenant rangé dans SideStore.
   - Enchaîner A6 et A7 sans fermer SideStore.

### A6. Créer le groupe d'apps (iPhone, dans SideStore)

Le Team ID est affiché en haut de Settings > Developer Portal (10 caractères, par exemple `XZ292F9ZUA`).

1. Settings > Developer Portal > App Groups > « + ».
2. Name : « SideStore ». Identifiant : `group.com.SideStore.SideStore.<Team ID>`. Le champ commence déjà par `group.` : ne pas le taper deux fois. « Create ».
3. Developer Portal > App IDs > SideStore > cocher le groupe dans « Associated App Groups » > « Save Group Associations ».

Si le groupe existe déjà (réinstallation), faire seulement le point 3, puis A7.

### A7. Faire réinstaller SideStore par lui-même (iPhone)

1. My Apps > « + » > Téléchargements > `SideStore.ipa`.
2. Question sur les extensions : « Remove App Extensions ».
3. SideStore revient tout seul à l'écran d'accueil : c'est normal. Ne pas le forcer à quitter. Attendre 2 minutes.

Si SideStore répond « Archive appears to be corrupt » : retélécharger `SideStore.ipa` dans Safari (27,8 Mo) et recommencer A7.

### A8. Se reconnecter et vérifier (iPhone)

1. Rouvrir SideStore. Le compte a disparu une dernière fois : c'est normal.
2. Settings > se reconnecter une fois.
3. Fermer SideStore et le rouvrir : le compte doit toujours être là. C'est le signe que tout est en place.
4. Settings > Health Check : tout vert. Sinon : fermer SideStore, couper puis rallumer WireGuard, rouvrir SideStore, attendre 15 secondes.

### A9. Installer 3DBat (iPhone)

Après l'import de A7, 3DBat n'apparaît plus dans My Apps et sa source est à ajouter, même si elle l'était avant.

1. Onglet Sources (pas Browse) > « + » > coller :
   `https://github.com/DEV-Goullet/3dbat/releases/download/sidestore/source.json`
2. Ouvrir la source 3DBat > 3DBat > « FREE ».
3. My Apps : SideStore et 3DBat affichent « Expires in 7 days ».

### A10. Renouvellement automatique (iPhone)

1. Tester à la main : My Apps > « Refresh All ». Les deux apps repassent à 7 jours.
2. App Raccourcis > Automatisation > « + » > « Heure de la journée » : 03:00, Répéter « Tous les jours », « Exécuter immédiatement », « Notifier » activé.
3. Actions, dans cet ordre : « Ouvrir » SideStore, « Attendre » 30 secondes, SideStore « Refresh All Apps ».
4. Tester avec le bouton lecture en bas de l'écran : SideStore s'ouvre et renouvelle.

Laisser l'iPhone sur le Wi-Fi, WireGuard allumé, la nuit. Filet de sécurité : ouvrir SideStore une fois par semaine et toucher « Refresh All ».

## B. Mettre à jour 3DBat

Chaque nouvelle version publiée apparaît dans SideStore.

1. Wi-Fi, WireGuard allumé. Ouvrir SideStore.
2. My Apps > « Update » sur 3DBat. Les données de l'app sont gardées.

## C. Compte Apple ou tunnel perdu

Tunnel perdu (« Refresh All » échoue avec « DeviceEndpointNotInitialized », ou Health Check rouge) :
1. Fermer SideStore, couper puis rallumer WireGuard, rouvrir SideStore, attendre 15 secondes.
2. Toujours rouge : refaire A3 (« Placer » le fichier de jumelage avec iloader), puis le point 1.

Compte perdu (erreur 28 « You are not signed in ») :
1. Vérifier A4.3 (`Mac OS X`) et Health Check vert.
2. Se reconnecter une seule fois dans Settings.
3. Si la connexion affiche -29004 : Anisette Client Configuration > « Fetch » > « Save as Overrides », puis « Reset adi.pb », fermer et rouvrir SideStore, se reconnecter une fois. Ça a suffi les deux fois où c'est arrivé.
4. Si SideStore oublie de nouveau le compte à chaque réouverture : refaire A5 à A9 (en A6, seulement vérifier l'association).

## Messages d'erreur rencontrés

- `-29004` « possible environment mismatch » à la connexion : Anisette Client Configuration > « Fetch » > « Save as Overrides » > « Reset adi.pb », fermer et rouvrir SideStore, une tentative.
- `401` « Apple PTM/TK endpoint » : « Client Info » contient `macOS`, refaire A4.3 et A4.4.
- `503` « Service Temporarily Unavailable » : trop de connexions, attendre au moins 30 minutes.
- « The app extension is missing a valid provisioning profile » au lancement : SideStore installé avec son plug-in, refaire A2 en le retirant.
- « Archive appears to be corrupt » : fichier mal téléchargé, le retélécharger.
- « REVOKED » sur SideStore : après A8 seulement, My Apps > appui long sur SideStore > « Resign ».
