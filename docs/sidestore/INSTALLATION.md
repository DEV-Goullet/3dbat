# Installer 3DBat sur l'iPhone avec SideStore (Windows, Apple ID gratuit)

Chemin qui a fonctionné le 20 décembre 2026, sur un iPhone 14 Pro (iOS 27.2.1) et un PC Windows, complété le 21 décembre. Suis les étapes dans l'ordre, sans en sauter.

But : SideStore renouvelle 3DBat tout seul avant les 7 jours, et chaque nouvelle version s'installe d'un geste (« Mettre à jour »).

## Ce qu'il faut avoir

- Sur le PC : iTunes (version du site d'Apple), Sideloadly, iloader (fichier Windows `.msi` sur https://github.com/nab138/iloader/releases).
- Le fichier `SideStore.ipa`, dernière version stable sur https://github.com/SideStore/SideStore/releases.
- L'Apple ID secondaire, et son mot de passe.
- Sur l'iPhone : l'app WireGuard (App Store).

## Règle d'or : ne pas insister avec le compte Apple

Apple bloque temporairement le compte après plusieurs connexions dans la journée (« 503 Service Temporarily Unavailable », ou code de validation jugé incorrect). Une seule tentative. Après un échec, attendre au moins 30 minutes, et après plusieurs essais dans la journée, attendre le lendemain. Ne pas se connecter au compte Apple dans iloader : ça ne fonctionne pas en ce moment, et ça consomme des tentatives.

## Avant chaque connexion Apple dans SideStore

1. iPhone sur le Wi-Fi, tunnel WireGuard allumé.
2. Settings > Health Check : tout est vert (Network Connectivity, VPN Tunnel, Device Reachability, Pairing file).
3. Settings > User Customizations > Anisette Client Configuration : « Client Info » contient `Mac OS X` et non `macOS`. Sinon « Fetch » puis « Save as Overrides ».
4. Une seule tentative.

## Erreur -29004 à la connexion (« possible environment mismatch »)

Constatée le 22/12/2026 dans SideStore, 1 h 30 après la connexion précédente. Ce n'est pas un délai d'attente : Apple refuse les données Anisette (identité de la « machine » simulée). Correctif essayé : Anisette Client Configuration > « Fetch » > « Save as Overrides », puis « Reset adi.pb », fermer et rouvrir SideStore, une seule tentative. La connexion suivante a semblé passer (compte visible juste après), mais ce n'est pas confirmé.

## Prérequis réseau : être connecté au Wi-Fi

SideStore 0.7.0 refuse de travailler en 4G/5G seule : Health Check affiche « NoConnection: No wifi interface satisfied » et Connection Config reste en N/A, même avec WireGuard connecté. L'iPhone doit être connecté à un réseau Wi-Fi (celui de la maison suffit) pour toute installation, re-signature ou renouvellement. Diagnostic : Settings > Health Check.

## Étape 1 : le VPN local (WireGuard)

LocalDevVPN, le VPN conseillé par SideStore, n'est pas disponible dans l'App Store français. On utilise WireGuard à la place.

1. Installer WireGuard depuis l'App Store.
2. Afficher sur l'écran du PC le QR code `wireguard-sidestore-qr.png` (dans ce dossier).
3. Dans WireGuard : « + », « Créer à partir d'un code QR », scanner, nommer « SideStore », accepter l'ajout de la configuration VPN.
4. Activer le tunnel. Il reste dans l'iPhone, rien ne sort sur Internet.

Le fichier `SideStore.conf` contient la même configuration, si le QR code ne passe pas.

## Étape 2 : installer SideStore avec Sideloadly

1. Brancher l'iPhone en USB, le déverrouiller, toucher « Faire confiance ».
2. Dans Sideloadly : glisser `SideStore.ipa`, saisir l'Apple ID.
3. Ouvrir « Advanced Options ». Cliquer sur le bouton des plug-ins (« Dropping 0 of 1 plug-ins ») et retirer le plug-in. Sans ça, SideStore refuse de démarrer (« The app extension is missing a valid provisioning profile »).
4. « Start ».
5. Sur l'iPhone, si demandé : Réglages > Général > VPN et gestion de l'appareil > faire confiance au compte. Mode développeur activé (Réglages > Confidentialité et sécurité).

## Étape 3 : le fichier de jumelage, avec iloader (sans compte Apple)

1. Ouvrir iloader, iPhone branché et déverrouillé. Il doit apparaître dans « iDevice » (sinon « Actualiser »).
2. Ne pas remplir le compte Apple.
3. « Gérer le fichier de jumelage » (Ctrl+P), puis « Placer » sur la ligne SideStore.

## Étape 4 : régler SideStore avant de se connecter

WireGuard activé, ouvrir SideStore (autoriser réseau local et notifications), puis Settings > User Customizations :

1. « EMProxy (WireGuard) Server » : activé, puis « Restart Now ». Rouvrir SideStore.
2. « On-Device Anisette » : désactivé.
3. « Anisette Client Configuration » : en bas, « Remote Server Sync », « Fetch » (serveur ani.sidestore.io), puis « Save as Overrides ». Remonter et vérifier que « Client Info » contient `Mac OS X` et non `macOS`. Apple refuse `macOS` depuis le 20 novembre 2026 (erreur « Apple PTM/TK endpoint returned HTTP 401 »).
4. Revenir et toucher « Reset adi.pb ».
5. Fermer SideStore complètement (balayage vers le haut dans le sélecteur d'apps) et le rouvrir.

## Étape 5 : se connecter dans SideStore

1. WireGuard activé. Settings > se connecter avec l'Apple ID, une seule fois, code de validation si demandé.
2. SideStore propose de révoquer l'ancien certificat (celui de Sideloadly) : « Revoke ».
3. Écran « Resign SideStore » : choisir « Revoke and Resign Now », WireGuard activé. Surtout pas « Resign Later ».
4. SideStore se ferme : le rouvrir. Dans My Apps, il doit afficher « Expires in 7 days ».

Si SideStore affiche « REVOKED » : My Apps, appui long sur SideStore, « Resign », WireGuard activé.

## Étape 6 : ajouter 3DBat

1. Onglet Sources > « + » > coller :
   `https://github.com/DEV-Goullet/3dbat/releases/download/sidestore/source.json`
2. Ouvrir la source et installer 3DBat (bouton « FREE »). Si l'ancienne version installée par Sideloadly est encore là, la supprimer.

Si l'installation échoue avec « SideStore.OperationError error 28 » : SideStore n'a plus la session Apple (« You are not signed in »). Si ça revient après chaque réouverture de SideStore, voir la section « SideStore oublie le compte Apple à chaque réouverture ».

Si l'installation échoue avec « VPN tunnel iface is up but tunnel peer IP is not yet reachable… DeviceEndpointNotInitialized » : refaire l'étape 3 (« Placer » le fichier de jumelage avec iloader), fermer SideStore, couper et rallumer WireGuard, rouvrir SideStore. Dans Settings > « Connection Configuration », la ligne « Reachable » doit indiquer « Yes » en vert.

## SideStore oublie le compte Apple à chaque réouverture

Constaté le 21/12/2026 avec SideStore 0.7.0-alpha (build 20260911) installé par Sideloadly. Symptômes : « Sign in with Apple ID » à chaque réouverture, erreur 28 « You are not signed in » à chaque installation ou renouvellement, code de validation Apple refusé.

Cause, lue dans le journal (Settings > View Error Log > Console Log) et dans le code de SideStore : « reconcileSelfReinstallation: Failed to get App Group container », puis « Running maintenance pass 1 » et « Clearing all Keychain items » à chaque lancement. Le binaire installé par Sideloadly n'a pas de groupe d'apps (App Group). SideStore ne trouve pas son dossier partagé, croit à une première installation et vide le trousseau : compte, jetons, adi.pb. Le renouvellement automatique est impossible tant que ce n'est pas corrigé.

Ce qui ne marche pas tant que le groupe manque (lu dans le code de SideStore 0.6.4, 0.7.0-alpha et de la version en développement de décembre 2026) :
- L'appui long sur une app dans My Apps fait planter SideStore : le menu cherche le dossier des sauvegardes, qui est dans le groupe, et l'app s'arrête quand il n'existe pas (`backupDirectoryURL(for:)!`). SideStore se rouvre, le trousseau est vidé, le compte disparaît. « Resign » par l'appui long est donc impossible dans cet état.
- L'association du groupe à la main dans Developer Portal ne suffit pas seule : la liste des groupes (`ALTAppGroups`) n'est écrite dans l'app qu'au moment d'une re-signature.

Correctif recommandé (22/12/2026) : faire réinstaller SideStore par lui-même, en important le fichier officiel SideStore.ipa avec le « + » de My Apps, dans la foulée de la connexion. Vérifié dans le code de SideStore 0.7.0-alpha et dans le fichier officiel (téléchargé et ouvert) :
- Le SideStore.ipa officiel demande le groupe `group.com.SideStore.SideStore` (droits du binaire et `ALTAppGroups`). Le « + » passe par la même chaîne que les mises à jour : SideStore remplace ce groupe par `group.com.SideStore.SideStore.<Team ID>`, l'attache à l'identifiant, télécharge le profil, re-signe, écrit `ALTAppGroups` et son certificat dans l'app, puis se réinstalle.
- Identifiant gardé : `com.SideStore.SideStore.<Team ID>` (celui déjà installé est réutilisé), données gardées. Aucun nouvel identifiant si on retire les extensions.
- Ni le « + » ni l'installation ne passent par le menu de l'appui long : pas de plantage attendu en route.
- Au premier lancement avec le groupe, SideStore vide le trousseau une dernière fois (passe de maintenance, puis le compteur est enregistré dans le groupe). Il faut donc se reconnecter une fois après. SideStore reprend alors le certificat glissé dans l'app : pas de « Revoke » attendu.

Étapes (deux connexions Apple dans SideStore, aucune dans iloader) :
1. Sur l'iPhone, Safari : télécharger https://github.com/SideStore/SideStore/releases/download/0.7.0-alpha/SideStore.ipa (Fichiers > Téléchargements).
2. Wi-Fi, WireGuard allumé. Ouvrir SideStore, faire les vérifications « Avant chaque connexion » (Reachable vert).
3. Se connecter au compte Apple (Settings). Ne pas fermer SideStore ensuite : chaque réouverture vide le compte tant que le groupe manque.
4. Tout de suite : My Apps > « + » > choisir SideStore.ipa. À la question sur les extensions : « Remove App Extensions ».
5. SideStore revient tout seul à l'écran d'accueil au début de l'installation : c'est normal. Ne pas le forcer à quitter. Attendre 2 minutes que l'icône finisse.
6. Rouvrir SideStore. Le compte a disparu une dernière fois. Si « Reachable » est rouge, replacer le fichier de jumelage avec iloader (étape 3).
7. Se reconnecter une fois (attendre 30 minutes si Apple répond 503).
8. Fermer et rouvrir SideStore : le compte doit rester. Dans le journal : plus de « Failed to get App Group container », plus de « Clearing all Keychain items ».
9. Installer ou réinstaller 3DBat depuis la source.

En cas d'échec à l'étape 4 (message d'erreur) : rien n'est remplacé, SideStore reste tel quel. Noter le message et le journal avant de réessayer.

Autres chemins étudiés le 22/12 :
- Mise à jour depuis la page Sources/Browse : même chaîne que le « + », mais la version publiée est celle déjà installée, donc rien à mettre à jour (supposé, non testé). Le « + » fait la même chose sans dépendre de ça.
- iloader : échoue avec ce compte. Le code reçu par SMS est refusé et redemandé en boucle (22/12). Dans le code d'iloader 2.4.5, la fenêtre de code n'envoie que la réponse « appareil de confiance », sans proposer le SMS. Sans autre appareil Apple connecté à ce compte, pas de solution côté iloader.
- Sideloadly avec le fichier officiel : `ALTAppGroups` est déjà dans le fichier, mais rien ne garantit que Sideloadly crée et attache le groupe au bon nom. Non retenu.
- Révoquer le certificat sur le site Developer pour faire apparaître l'écran de re-signature : SideStore ne peut plus se re-signer si la suite échoue. Non retenu.

Repli : garder 3DBat installé par Sideloadly (IPA des Releases), renouvelé à la main tous les 7 jours.

## Après toute réinstallation ou re-signature de SideStore

Une réinstallation peut effacer le fichier de jumelage, la connexion au compte Apple et la clé du certificat. Dans cet ordre :

1. Replacer le fichier de jumelage avec iloader (étape 3), puis couper et rallumer WireGuard.
2. Vérifier « Reachable » = « Yes » dans « Connection Configuration ». Ne rien révoquer tant que ce n'est pas vert.
3. Se connecter une seule fois au compte Apple, « Revoke », puis « Revoke and Resign Now ». Ne jamais choisir « Resign Later », et ne pas toucher « Cancel » sur la révocation : SideStore ne peut plus signer sans elle.

## Ensuite, au quotidien

Renouvellement automatique (à régler une fois, et seulement quand SideStore garde le compte Apple après réouverture) :
- Réglages iPhone > Général > Actualisation en arrière-plan : activée, et activée pour SideStore.
- App Raccourcis > Automatisation > « + » > Heure de la journée (par exemple 3 h, tous les jours) > « Exécuter immédiatement ». Actions, dans cet ordre : « Ouvrir l'app » SideStore, « Attendre » 15 secondes, SideStore « Refresh All Apps ». Sans l'ouverture et l'attente, le raccourci échoue avec « tunnel peer IP is not yet reachable… DeviceEndpointNotInitialized ». L'iPhone doit être sur le Wi-Fi à cette heure-là, WireGuard allumé.
- Tester d'abord à la main : My Apps > « Refresh All », SideStore à l'écran. Si ça marche mais pas le raccourci, essayer 30 secondes d'attente.
- Filet de sécurité : le certificat dure 7 jours. Ouvrir SideStore une fois par semaine et toucher « Refresh All » suffit.

- Laisser le tunnel WireGuard activé, et être sur le Wi-Fi pour que le renouvellement passe. SideStore renouvelle les apps en arrière-plan. Ouvrir SideStore de temps en temps (au moins une fois par semaine) aide.
- Les nouvelles versions de 3DBat apparaissent dans My Apps : toucher « Update ».
- Compte gratuit : 3 apps au maximum (SideStore compris) et 10 identifiants d'app par semaine.

## Ce qui n'a pas marché (inutile de le refaire)

- LocalDevVPN : indisponible en France.
- Connexion au compte Apple dans iloader : erreur 503, puis fenêtre de code à deux facteurs bloquée (20/12), puis code SMS refusé en boucle (22/12). iloader ne sait pas valider un code SMS avec ce compte.
- SideStore installé par Sideloadly avec son plug-in : refuse de démarrer.
- « Resign Later » après la révocation : SideStore passe en « REVOKED ».
- Révoquer alors que « Reachable » est rouge : SideStore ne peut pas se re-signer.
- SideStore en 4G/5G seule : rien ne se connecte (Wi-Fi obligatoire).
- Raccourci « Refresh All Apps » seul, sans ouvrir SideStore avant : « DeviceEndpointNotInitialized ».
- Se reconnecter à chaque erreur 28 quand SideStore oublie le compte à chaque lancement : la connexion ne tient qu'un quart d'heure, et les essais répétés mènent au 503.
- Enchaîner les connexions au compte Apple : Apple répond 503 pendant un long moment. Une tentative, puis attendre au moins 30 minutes, voire le lendemain.
