# Shared Blacklist — serveur et application compagnon

Partage la liste noire de l'add-on **Shared Blacklist** (WoW Forever) entre tous les joueurs qui ont l'application : une seule liste commune.

- `server/` : site et serveur Next.js + Postgres (Neon), hébergés sur Vercel : https://shared-blacklist.vercel.app (page de téléchargement + API)
- `companion/` : application Windows qui fait le lien entre le jeu et le serveur
- L'add-on est dans un autre dépôt : `NicolasMarafetti/SharedBlacklist` (conception détaillée : `DESIGN.md` de ce dépôt-là)

## Guide pour les joueurs

1. **Installer l'add-on** : télécharger le .zip sur https://shared-blacklist.vercel.app et le décompresser dans `World of Warcraft\_forever_\Interface\AddOns\` (on obtient le dossier `SharedBlacklist`).
2. **Télécharger l'application** sur https://shared-blacklist.vercel.app et lancer `SharedBlacklist.exe` (double-clic). Windows peut afficher « Windows a protégé votre ordinateur » parce que le fichier n'est pas signé : *Informations complémentaires* → *Exécuter quand même*.
3. La première fois, l'application trouve le dossier du jeu et s'inscrit toute seule : pas de compte, pas de code, aucune question.
4. **Laisse la fenêtre ouverte quand tu joues** (tu peux la réduire). En jeu, la liste se met à jour à la connexion ou avec `/reload`.

Un joueur n'apparaît chez les autres que s'il a été signalé par **deux joueurs différents**, ou si l'add-on a repéré un jet anormal (jets de l'objet en preuve). Ses propres signalements, on les voit toujours. Chaque joueur peut faire 30 nouveaux signalements par jour ; au-delà, ils attendent le lendemain.

Au premier lancement, l'application crée l'add-on `SharedBlacklist_Data` : vérifie dans la liste des add-ons du jeu qu'il est bien coché.

Ce que fait l'application, et rien d'autre :

- elle **lit** les données de l'add-on Shared Blacklist (`WTF\Account\*\SavedVariables\SharedBlacklist.lua`), sans exécuter leur contenu ;
- elle **écrit** uniquement dans `Interface\AddOns\SharedBlacklist_Data\` ;
- elle envoie les captures d'écran que tu as jointes à un signalement (dossier `Screenshots`) ;
- elle ne demande ni ne lit jamais tes identifiants Battle.net.

Ton jeton personnel est dans `%APPDATA%\SharedBlacklist\config.json` : ne le partage pas. En cas de doute, `SharedBlacklist.exe nouveau-jeton` le remplace.

### Commandes (dans une invite de commandes, à côté de l'exécutable)

| Commande | |
|---|---|
| `SharedBlacklist.exe` | s'inscrit la première fois, puis surveille le jeu |
| `SharedBlacklist.exe voir "Harald Köttgrotta" --captures` | signalements, jets et captures d'un joueur |
| `SharedBlacklist.exe statut` | réglages et connexion |
| `SharedBlacklist.exe dossier-wow "D:\Jeux\World of Warcraft\_forever_"` | si le jeu n'est pas trouvé |

## Développement

### Serveur

```
cd server
npm install
npm test            # API complète sur Postgres en mémoire (PGlite)
npm run dev         # avec DATABASE_URL dans .env.local
```

- Tables : `src/lib/db/schema.ts` ; après un changement : `npm run db:generate` (nouvelle migration dans `drizzle/`).
- Les migrations s'appliquent à chaque déploiement (`npm run build`), par la connexion directe de Neon (`DATABASE_URL_UNPOOLED`).
- Vercel : projet `shared-blacklist`, dossier racine `server`, base Neon reliée par l'intégration (variables `DATABASE_URL…` fournies). Chaque push sur `main` déploie.
- Les commits doivent utiliser une adresse liée au compte GitHub, sinon Vercel bloque le déploiement (ce dépôt utilise l'adresse `…@users.noreply.github.com`).

### Application compagnon

```
cd companion
npm install
npm test
npm start -- statut         # lancer depuis les sources
npm run exe                 # fabrique dist/SharedBlacklist.exe (Node 25+)
```

L'exécutable proposé sur le site est fabriqué par Vercel à chaque déploiement (`server/scripts/build-companion.ts`, lancé par `npm run build`) : le programme est injecté dans le `node.exe` officiel de la même version de Node, vérifié par sa somme SHA-256, puis servi en `/SharedBlacklist.exe` avec sa version et son empreinte dans `/SharedBlacklist.json`. Pour l'essayer en local : `cd server && npm run build:exe`. Pour un build du site sans l'exécutable : `SBL_SKIP_EXE=1`.

Le workflow `Companion` peut aussi fabriquer l'exécutable sur GitHub (tag `app-v*`), en pré-version du dépôt.

### Paquet de l'add-on

`/SharedBlacklist.zip` est fabriqué à la demande (`server/src/app/SharedBlacklist.zip/route.ts`) à partir de la branche `main` du dépôt public de l'add-on : un seul dossier `SharedBlacklist/`, sans les fichiers exclus par son `.pkgmeta` (README, DESIGN, tests…), comme le paquet CurseForge. Vercel le garde en cache une heure : un push sur l'add-on est donc en ligne au plus tard une heure après, sans redéployer le site.
