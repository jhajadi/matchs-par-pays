# Matchs par pays

Appli (PWA) qui montre les matchs du jour où jouent les joueurs d'un pays choisi.
Les données viennent de football-data.org et sont mises à jour chaque heure par GitHub Actions.

## Mise en route (une seule fois)

1. **Clé API** : crée un compte gratuit sur https://www.football-data.org/client/register et récupère ta clé (reçue par e-mail).
2. **Secret GitHub** : dans le dépôt → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*
   - Nom : `FOOTBALL_DATA_TOKEN`
   - Valeur : ta clé
3. **Publier le site** : *Settings* → *Pages* → *Source : Deploy from a branch* → branche `main`, dossier `/ (root)` → *Save*.
4. **Première mise à jour** : onglet *Actions* → *Mise à jour des matchs* → *Run workflow*.
5. Ouvre `https://jhajadi.github.io/matchs-par-pays/` dans Safari sur l'iPhone → Partager → **Sur l'écran d'accueil**.

## Réglages

- **Compétitions** : par défaut Ligue 1, LaLiga, Serie A, Bundesliga, Premier League, Ligue des champions
  (`FL1,PD,SA,BL1,PL,CL`). Pour changer, modifie la ligne `COMPS` en haut de `scripts/fetch.mjs`.
- **Binationaux** : football-data.org ne donne qu'une nationalité par joueur.
  Ajoute les autres dans `extras.json` (nom exact du joueur → nationalités en anglais).
