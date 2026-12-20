# Idée à réaliser : meubles de cuisine paramétriques

Demande du parent (20/12/2026) : les standards du marché restent IKEA et Leroy Merlin. On ne peut pas reprendre leurs modèles ni leurs noms, mais les modules de 3DBat doivent avoir **les mêmes dimensions**, pour qu'un projet dessiné dans 3DBat se commande ensuite tel quel.

## Principe

- Modules paramétriques sous nos propres noms : meuble bas, meuble haut, colonne, plan de travail, fileur, plinthe, électroménager encastré (four, lave-vaisselle, réfrigérateur, plaque, hotte).
- Largeur choisie dans une liste de largeurs standard, pas au centimètre près.
- Aimantation aux murs et entre modules (comme le mobilier actuel), alignement automatique des hauts sur la même ligne.
- Métrés et devis : liste des modules, mètres linéaires de plan de travail, crédence, plinthes, fileurs.
- Aucune marque, aucun nom de gamme, aucune image de produit dans l'app.

## Dimensions de référence (à vérifier sur les catalogues avant de coder)

| Élément | Valeurs courantes |
|---|---|
| Largeurs des caissons | 15, 20, 30, 40, 45, 60, 80, 90, 120 cm (les deux gammes n'ont pas toutes les mêmes) |
| Meuble bas | profondeur du caisson environ 56 à 60 cm, hauteur du caisson 70 à 80 cm selon la gamme, sur pieds réglables avec plinthe |
| Plan de travail | épaisseur 2 à 4 cm, profondeur 60 à 65 cm, dessus du plan vers 88 à 92 cm du sol |
| Meuble haut | profondeur environ 35 à 37 cm, hauteurs 40, 60, 80, 100 cm, bas des meubles hauts vers 140 à 150 cm du sol |
| Colonne | profondeur environ 60 cm, hauteurs 200, 220, 240 cm |
| Électroménager | niches de 60 cm (four, lave-vaisselle, frigo intégrable), plaque 60 ou 80 cm, évier 60 à 120 cm |

Ces valeurs sont des repères généraux. Avant le développement, relever les vraies dimensions des deux gammes (fiches techniques publiques) et faire valider le tableau par le parent.

## Méthode retenue (20/12/2026)

Demande du parent : partir de modèles existants pour modéliser avec précision.

- Les cotes viennent des fiches techniques publiques des modèles existants (largeur, hauteur, profondeur, pieds, plinthe, épaisseur de façade et de plan, cotes de niche de l'électroménager).
- Chaque module est redessiné dans 3DBat, en géométrie paramétrique, à ces cotes exactes.
- On ne télécharge pas les fichiers 3D des marques et on ne recopie pas le dessin propre de leurs façades (poignées, moulures, motifs). Les façades de 3DBat restent génériques : lisse, cadre, rainurée, avec un choix de couleurs.
- Le tableau des cotes relevées (source, date) est ajouté à ce fichier et validé par le parent avant le développement.
