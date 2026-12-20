# 3DBat

Outil d'aide à la préparation des chantiers de rénovation : scan LiDAR sur iPhone Pro, plans cotés, calques électricité et plomberie, métrés. Nom provisoire.

- `ios/` : app iPhone (Swift, SwiftUI, RoomPlan, ARKit). Le projet Xcode est généré par XcodeGen à partir de `ios/project.yml`.
- `.github/workflows/ios-build.yml` : compile l'app sur un Mac GitHub et produit une IPA non signée.
- `web/` : WebApp (TypeScript, three.js), en ligne sur https://dbat-d2b5d.web.app. `npm ci && npm run dev` dans `web/`.
  - Plan d'architecte : murs épais (épaisseur globale et par mur), portes avec débattement, fenêtres, chaînes de cotes, surfaces et HSP, dessin de pièces sans scan, outil de mesure, annuler/refaire.
  - Mobilier (27 meubles aimantés aux murs), calques électricité et plomberie, coupes et façades, tableau des menuiseries et métrés.
  - 3D : maquette, visite à la 3e personne (clavier ZQSD ou joystick tactile), cotes, coupes horizontale et verticale, capture d'image.
  - Exports : dossier de plans PDF à l'échelle avec cartouche (A3/A4), IFC (murs, portes, fenêtres, mobilier), DXF par calques, OBJ.
- `.github/workflows/web-deploy.yml` : publie la WebApp sur Firebase Hosting (si le secret `FIREBASE_SERVICE_ACCOUNT` existe) et sur GitHub Pages (si activé).

## Installer l'app sur l'iPhone (Windows, Apple ID gratuit)

1. Installer iTunes depuis le site d'Apple (pas la version Microsoft Store), puis Sideloadly (sideloadly.io).
2. Sur GitHub, onglet **Actions**, ouvrir le dernier build réussi et télécharger l'artefact `3DBat-ipa-N`. Le dézipper pour obtenir `3DBat.ipa`.
3. Brancher l'iPhone en USB, le déverrouiller et accepter « Faire confiance à cet ordinateur ».
4. Dans Sideloadly : glisser `3DBat.ipa`, saisir l'Apple ID, cliquer sur **Start**.
5. Sur l'iPhone : Réglages > Général > VPN et gestion de l'appareil > faire confiance au profil de l'Apple ID.
6. Si iOS le demande : Réglages > Confidentialité et sécurité > Mode développeur > activer, puis redémarrer.

L'app expire au bout de 7 jours : relancer l'étape 4 pour la renouveler.
