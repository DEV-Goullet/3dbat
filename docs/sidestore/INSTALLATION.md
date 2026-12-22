# Installer 3DBat sur l'iPhone avec SideStore (Windows, Apple ID gratuit)

Chemin qui a fonctionné de bout en bout le 22 décembre 2026, sur un iPhone 14 Pro (iOS 27.2.1) et un PC Windows, avec SideStore 0.7.0-alpha. Suivre les étapes dans l'ordre, sans en sauter.

But : SideStore renouvelle 3DBat tout seul avant les 7 jours, et chaque nouvelle version s'installe d'un geste (« Update »).

## Ce qu'il faut avoir

- Sur le PC : iTunes (version du site d'Apple), Sideloadly, iloader (fichier Windows `.msi` sur https://github.com/nab138/iloader/releases).
- Le fichier `SideStore.ipa` : https://github.com/SideStore/SideStore/releases (0.7.0-alpha : 27,8 Mo). À télécharger sur le PC pour l'étape 2 et sur l'iPhone (Safari) pour l'étape 7.
- L'Apple ID secondaire, et son mot de passe.
- Sur l'iPhone : l'app WireGuard (App Store).

## Trois règles

- Une seule tentative de connexion au compte Apple. Après un échec, attendre au moins 30 minutes, et le lendemain après plusieurs essais (Apple répond « 503 » ou refuse le code). Ne jamais se connecter au compte Apple dans iloader (voir la fin du guide).
- Toujours sur le Wi-Fi, tunnel WireGuard allumé. En 4G/5G seule, SideStore ne se connecte à rien.
- Aucun appui long sur une app dans My Apps avant la fin de l'étape 8 : SideStore plante et oublie le compte.

## Étape 1 : le VPN local (WireGuard)

LocalDevVPN, le VPN conseillé par SideStore, n'est pas disponible dans l'App Store français. On utilise WireGuard.

1. Installer WireGuard depuis l'App Store.
2. Afficher sur l'écran du PC le QR code `wireguard-sidestore-qr.png` (dans ce dossier).
3. Dans WireGuard : « + », « Créer à partir d'un code QR », scanner, nommer « SideStore », accepter l'ajout de la configuration VPN.
4. Activer le tunnel. Il reste dans l'iPhone, rien ne sort sur Internet.

Le fichier `SideStore.conf` contient la même configuration, si le QR code ne passe pas.

## Étape 2 : installer SideStore avec Sideloadly

1. Brancher l'iPhone en USB, le déverrouiller, toucher « Faire confiance ».
2. Dans Sideloadly : glisser `SideStore.ipa`, saisir l'Apple ID.
3. « Advanced Options » : cliquer sur le bouton des plug-ins (« Dropping 0 of 1 plug-ins ») et retirer le plug-in. Sans ça, SideStore refuse de démarrer (« The app extension is missing a valid provisioning profile »).
4. « Start ».
5. Sur l'iPhone, si demandé : Réglages > Général > VPN et gestion de l'appareil > faire confiance au compte. Mode développeur activé (Réglages > Confidentialité et sécurité).

SideStore installé ainsi n'a pas de groupe d'apps : il oublie le compte à chaque réouverture. Les étapes 5 à 8 corrigent ça.

## Étape 3 : le fichier de jumelage, avec iloader (sans compte Apple)

1. Ouvrir iloader, iPhone branché et déverrouillé. Il doit apparaître dans « iDevice » (sinon « Actualiser »).
2. Ne pas remplir le compte Apple.
3. « Gérer le fichier de jumelage » (Ctrl+P), puis « Placer » sur la ligne SideStore.

## Étape 4 : régler SideStore

WireGuard activé, ouvrir SideStore (autoriser réseau local et notifications), puis Settings > User Customizations :

1. « EMProxy (WireGuard) Server » : activé, puis « Restart Now ». Rouvrir SideStore.
2. « On-Device Anisette » : désactivé.
3. « Anisette Client Configuration » : en bas, « Remote Server Sync », « Fetch » (serveur ani.sidestore.io), puis « Save as Overrides ». Remonter et vérifier que « Client Info » contient `Mac OS X` et non `macOS` (Apple refuse `macOS` depuis le 20 novembre 2026 : erreur « Apple PTM/TK endpoint returned HTTP 401 »).
4. Revenir et toucher « Reset adi.pb ».
5. Fermer SideStore complètement (balayage vers le haut dans le sélecteur d'apps) et le rouvrir.
6. Settings > Health Check : tout doit être vert. Settings > « Connection Configuration » : « Reachable » = « Yes ».

## Étape 5 : se connecter dans SideStore

1. Wi-Fi, WireGuard, Health Check vert.
2. Settings > se connecter avec l'Apple ID, une seule fois, code de validation si demandé.
3. Si SideStore propose de révoquer l'ancien certificat : « Revoke ». Si l'écran « Resign SideStore » apparaît : « Revoke and Resign Now », jamais « Resign Later ».
4. À partir d'ici, ne plus fermer SideStore jusqu'à la fin de l'étape 7 : tant que le groupe d'apps manque, chaque réouverture efface le compte. (Si SideStore s'est fermé tout seul à l'étape 3, le rouvrir et se reconnecter une fois, 30 minutes plus tard si Apple répond 503.)

## Étape 6 : créer le groupe d'apps, dans SideStore

Toujours dans la même session de SideStore. Le Team ID est affiché en haut de Developer Portal. Si le groupe existe déjà et est associé (réinstallation), passer à l'étape 7.

1. Settings > Developer Portal > App Groups > « + ».
2. Name : « SideStore ». Identifiant : `group.com.SideStore.SideStore.<Team ID>` (effacer le préfixe `group.` déjà saisi pour ne pas le doubler). « Create ».
3. Developer Portal > App IDs > SideStore > cocher le groupe dans « Associated App Groups » > « Save Group Associations ».

## Étape 7 : faire réinstaller SideStore par lui-même

Toujours sans avoir fermé SideStore depuis l'étape 5.

1. My Apps > « + » > choisir `SideStore.ipa` (Fichiers > Téléchargements). Il doit faire 27,8 Mo : si SideStore répond « Archive appears to be corrupt », le retélécharger dans Safari et recommencer.
2. Question sur les extensions : « Remove App Extensions ».
3. SideStore revient tout seul à l'écran d'accueil : c'est normal. Ne pas le forcer à quitter, attendre 2 minutes.

Ce que fait cette étape (lu dans le code de SideStore) : le fichier officiel demande le groupe d'apps ; SideStore l'attache à son identifiant, re-signe et se réinstalle à la place de l'ancien, données gardées. Une erreur à ce moment ne remplace rien.

## Étape 8 : se reconnecter et vérifier

1. Rouvrir SideStore. Le compte a disparu une dernière fois : c'est prévu. Si « Reachable » est rouge, refaire l'étape 3.
2. Se reconnecter une fois.
3. Fermer complètement SideStore et le rouvrir : le compte doit rester. Dans le journal (Settings > View Error Log > Console Log) : plus de « Failed to get App Group container » ni de « Clearing all Keychain items ».

## Étape 9 : ajouter 3DBat

1. Onglet Sources > « + » > coller :
   `https://github.com/DEV-Goullet/3dbat/releases/download/sidestore/source.json`
2. Ouvrir la source et installer 3DBat (bouton « FREE »). Si une version installée par Sideloadly est encore là, la supprimer avant.
3. My Apps doit afficher « Expires in 7 days » pour SideStore et 3DBat.

## Ensuite, au quotidien

- Laisser WireGuard allumé et rester sur le Wi-Fi.
- Les nouvelles versions de 3DBat apparaissent dans My Apps : toucher « Update » (constaté le 22/12).
- Compte gratuit : 3 apps au maximum (SideStore compris) et 10 identifiants d'app par semaine.

Renouvellement (à constater, pas encore testé au 22/12) :
1. À la main d'abord : My Apps > « Refresh All », SideStore à l'écran.
2. Puis automatique : Réglages iPhone > Général > Actualisation en arrière-plan, activée pour SideStore. App Raccourcis > Automatisation > « + » > Heure de la journée (par exemple 3 h, tous les jours) > « Exécuter immédiatement ». Actions, dans cet ordre : « Ouvrir l'app » SideStore, « Attendre » 15 secondes, SideStore « Refresh All Apps ». Sans l'ouverture et l'attente, le raccourci échoue (« DeviceEndpointNotInitialized »). Si la main marche mais pas le raccourci, essayer 30 secondes.
3. Filet de sécurité : ouvrir SideStore une fois par semaine et toucher « Refresh All ».

## Erreurs connues et leur correctif

- -29004 « possible environment mismatch » à la connexion (deux fois le 22/12, à 14 h 15 et 15 h) : Anisette Client Configuration > « Fetch » > « Save as Overrides », puis « Reset adi.pb », fermer et rouvrir SideStore, une tentative. Les deux fois, la connexion a réussi ensuite. Ce n'est pas un délai d'attente.
- 401 « Apple PTM/TK endpoint » : « Client Info » contient `macOS` ; refaire l'étape 4.3.
- 503 « Service Temporarily Unavailable » : trop de connexions. Attendre au moins 30 minutes, ou le lendemain.
- « SideStore.OperationError error 28 » (« You are not signed in ») : SideStore a perdu la session. Si ça revient à chaque réouverture, le groupe d'apps manque : étapes 5 à 8.
- « tunnel peer IP is not yet reachable… DeviceEndpointNotInitialized » : refaire l'étape 3, fermer SideStore, couper et rallumer WireGuard, rouvrir. « Reachable » doit être vert.
- « Archive appears to be corrupt » à l'import : fichier mal téléchargé, le retélécharger (27,8 Mo).
- « REVOKED » sur SideStore : seulement une fois le groupe d'apps en place (étape 8 réussie), My Apps > appui long sur SideStore > « Resign ».

## Après toute réinstallation de SideStore

1. Replacer le fichier de jumelage avec iloader (étape 3), puis couper et rallumer WireGuard.
2. Vérifier « Reachable » = « Yes ». Ne rien révoquer tant que ce n'est pas vert.
3. Si SideStore oublie le compte à la réouverture : étapes 5 à 8.

## Ce qui n'a pas marché (inutile de le refaire)

- LocalDevVPN : indisponible en France.
- Connexion au compte Apple dans iloader : erreur 503, fenêtre de code bloquée (20/12), puis code SMS refusé en boucle (22/12). Sa fenêtre de code ne gère que le code d'un appareil de confiance, pas le SMS.
- SideStore installé par Sideloadly avec son plug-in : refuse de démarrer.
- « Resign Later » après la révocation : SideStore passe en « REVOKED ».
- Révoquer alors que « Reachable » est rouge : SideStore ne peut pas se re-signer.
- Appui long dans My Apps sans groupe d'apps : plantage, compte perdu.
- Créer et associer le groupe sans l'étape 7 : SideStore ne l'utilise pas.
- Créer le groupe sur developer.apple.com : un compte gratuit n'a pas accès à cette partie du site. Passer par Developer Portal dans SideStore.
- Se reconnecter à chaque erreur 28 tant que le groupe manque : la session ne tient pas, et les essais répétés mènent au 503.
- Raccourci « Refresh All Apps » seul, sans ouvrir SideStore avant : « DeviceEndpointNotInitialized ».
