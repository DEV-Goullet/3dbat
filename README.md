# 3DBat

Outil d'aide à la préparation des chantiers de rénovation : scan LiDAR sur iPhone Pro, plans cotés, calques électricité et plomberie, métrés. Nom provisoire.

- `ios/` : app iPhone (Swift, SwiftUI, RoomPlan, ARKit). Le projet Xcode est généré par XcodeGen à partir de `ios/project.yml`.
- `.github/workflows/ios-build.yml` : compile l'app sur un Mac GitHub et produit une IPA non signée.
- `web/` : WebApp (TypeScript, three.js), en ligne sur https://x3dbat.web.app (ancienne adresse https://dbat-d2b5d.web.app toujours active). `npm ci && npm run dev` dans `web/`. Installable comme application depuis Chrome et Edge (`web/public/manifest.webmanifest`).
  - Plan d'architecte : murs épais (épaisseur globale et par mur), portes avec débattement, fenêtres, chaînes de cotes, surfaces et HSP, dessin de pièces sans scan, outil de mesure, annuler/refaire.
  - Portes, fenêtres, baies, claustras et niches se glissent sur le plan le long de leur mur ou vers un autre, s'élargissent par leurs bords, se placent au centimètre dans la fiche et se dupliquent. Les lignes de coupe se déplacent, s'allongent et pivotent. Retoucher au même endroit passe à l'élément caché dessous.
  - Porte-fenêtre à deux vantaux : soubassement, petits bois et imposte vitrée réglables, côté de la poignée et sens d'ouverture. Dessinée sur le plan, les coupes, les élévations et dans la 3D, comptée à part dans les menuiseries et le devis.
  - Plusieurs éléments à la fois (meubles, équipements, tracés, photos, murs, portes, fenêtres, niches) : bouton « Plusieurs », Maj + clic ou cadre tracé sur le plan, puis tout se déplace d'un bloc, sur le plan et dans la 3D. Un mur choisi avance de face et ses voisins s'allongent ; une ouverture dont le mur ne bouge pas glisse le long de lui. Les coupes restent une par une.
  - Au clavier, sur le plan : flèches pour déplacer ce qui est choisi de 1 cm (10 cm avec Maj), Ctrl+D pour dupliquer, y compris une seule prise, un équipement d'eau ou un tracé.
  - Mobilier (28 meubles aimantés aux murs), calques électricité et plomberie, coupes et façades, tableau des menuiseries et métrés.
  - Meubles dans la 3D : toucher un meuble pour tirer ses faces, le déplacer, taper ses mesures ou changer son type. « Colonne de fours » remplace en un geste les éléments séparés par le scan.
  - Eau : sortie d'évacuation au sol ou à travers un mur (avec colonne de descente en façade), pente réglable et contrôlée jusqu'à chaque appareil, nourrices eau froide et eau chaude de 2 à 12 départs.
  - Dans la 3D, tout équipement d'électricité ou d'eau se touche et se tire : le long des murs, dans la pièce ou au plafond, avec sa hauteur et sa distance aux angles à taper. Les hauteurs restent entre le sol et le plafond.
  - Un tracé choisi se corrige sur le plan et dans la 3D : tirer un point (il s'accroche aux équipements, aux murs, à l'équerre), décaler un tronçon, ajouter ou retirer un point, régler la hauteur de passage ou la pente.
  - 3D : maquette, visite à la 3e personne (clavier ZQSD ou joystick tactile), cotes, coupes horizontale et verticale, capture d'image.
  - Pièces (3D) : masquer une pièce, l'isoler en un clic, tout réafficher. Une cloison commune reste visible tant qu'une de ses deux pièces l'est. Seul l'affichage change : plans, métrés, devis et exports gardent tout le logement.
  - Plan + 3D (ordinateur et iPad) : les deux vues côte à côte, ou l'une sous l'autre sur un iPad tenu en hauteur, avec sélection, calques et modifications communs. Recliquer au même endroit de la 3D passe à l'élément situé derrière.
  - Devis : assistant travaux pièce par pièce, chiffrage par lots (prix modifiables), planning, devis PDF ; vue 3D avant / après travaux.
  - Exports : dossier de plans PDF à l'échelle avec cartouche (A3/A4), IFC (murs, portes, fenêtres, sols, pièces, mobilier), DXF par calques, OBJ.
  - Sauvegarde du projet : le fichier `.bat3d.json` contient aussi les photos, les modèles des objets scannés et le maillage LiDAR. Un élément absent de l'appareil est signalé, à la sauvegarde comme à l'import. Les anciennes sauvegardes restent lisibles.
- `.github/workflows/web-deploy.yml` : publie la WebApp sur Firebase Hosting (si le secret `FIREBASE_SERVICE_ACCOUNT` existe) et sur GitHub Pages (si activé).

Configuration complète (Firebase, GitHub, droits du robot, liaison iPhone) : [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Installer l'app sur l'iPhone avec SideStore (recommandé, mises à jour en un geste)

Chaque build réussi sur `main` publie l'IPA dans une GitHub Release et met à jour la source SideStore :

`https://github.com/DEV-Goullet/3dbat/releases/download/sidestore/source.json`

1. Installer SideStore une fois en suivant [docs/sidestore/INSTALLATION.md](docs/sidestore/INSTALLATION.md) (chemin testé : WireGuard, Sideloadly, fichier de jumelage via iloader, groupe d'apps, réinstallation de SideStore par lui-même).
2. Dans SideStore : onglet Sources, « + », coller l'adresse ci-dessus, puis installer 3DBat.
3. Les nouvelles versions apparaissent dans l'onglet My Apps (« Update »). SideStore renouvelle l'app avant les 7 jours, tunnel WireGuard activé.

## Installer l'app sur l'iPhone avec Sideloadly (Windows, Apple ID gratuit)

1. Installer iTunes depuis le site d'Apple (pas la version Microsoft Store), puis Sideloadly (sideloadly.io).
2. Télécharger `3DBat.ipa` dans la dernière release `ios-build-N` (onglet **Releases**), ou l'artefact `3DBat-ipa-N` dans l'onglet **Actions**.
3. Brancher l'iPhone en USB, le déverrouiller et accepter « Faire confiance à cet ordinateur ».
4. Dans Sideloadly : glisser `3DBat.ipa`, saisir l'Apple ID, cliquer sur **Start**.
5. Sur l'iPhone : Réglages > Général > VPN et gestion de l'appareil > faire confiance au profil de l'Apple ID.
6. Si iOS le demande : Réglages > Confidentialité et sécurité > Mode développeur > activer, puis redémarrer.

L'app expire au bout de 7 jours : relancer l'étape 4 pour la renouveler.
