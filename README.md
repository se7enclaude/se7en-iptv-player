# se7en IPTV Player

**[Télécharger se7en IPTV Player](https://github.com/se7enclaude/se7en-iptv-player/releases/latest/download/se7en-IPTV-Player-Setup.exe)**
(ou depuis Seventh OS)

Lecteur IPTV pour Windows, présenté comme une plateforme de streaming : ton abonnement **Xtream Codes** (serveur,
identifiant, mot de passe) ou ta liste **M3U / M3U8**, avec un guide **XMLTV**. se7en IPTV Player ne fournit aucune
chaîne, aucune liste ni aucun abonnement.

- **Accueil** : bannière à la une, carrousels Reprendre la lecture, Ma liste et catégories de ta source.
- **Direct** : chaînes par catégorie, programme en cours et suivant, guide en grille, replay, rappels, enregistrements.
- **Films et séries** : fiches détaillées, saisons et épisodes, reprise à la position exacte, épisode suivant automatique.
- **Recherche** instantanée, tolérante aux fautes de frappe.
- **Lecteur** libmpv (MPEG-TS, HLS, H.264, HEVC, AC3, E-AC3 sans conversion) : pistes audio et sous-titres, plein écran,
  image dans l'image, reconnexion automatique.
- Navigation complète au clavier et à la manette. Profils, contrôle parental, télécommande sur téléphone.
- Identifiants gardés dans le Gestionnaire d'identifiants de Windows, adresses de flux masquées dans les journaux.

## Raccourcis

| Partout | Lecteur |
|---|---|
| Flèches : se déplacer · Entrée : valider · Échap : revenir | Espace : pause · ← → : ±10 s · ↑ ↓ : volume (direct : zapping) |
| `/` ou Ctrl+K : rechercher | F : plein écran · P : image dans l'image · M : son · S : pistes |

Manette : croix ou stick pour se déplacer, A valide, B revient, X ouvre les pistes, Y le plein écran.

## Code

- `backend/medialab` : moteur en Python + FastAPI. `stream/` contient les clients Xtream, M3U et XMLTV, la base SQLite
  (`store.py`), le catalogue et la recherche, le lecteur (`player.py`, libmpv) et les enregistrements. `shell.py` gère
  la fenêtre : la vidéo est dessinée sous la page web, rendue transparente pendant la lecture.
- `frontend/src` : interface en React + TypeScript. `pages/` (accueil, direct, films et séries, fiche, lecteur,
  recherche, paramètres), `ui/` (carrousel et listes virtualisés, cartes, navigation clavier / manette).
- `packaging/` : PyInstaller, installateur Inno Setup, mises à jour par `latest.json`.

```
backend\.venv\Scripts\python -m pytest backend\tests
backend\.venv\Scripts\python backend\tests\demo_server.py        # faux serveur Xtream pour développer (demo / s3cret)
backend\.venv\Scripts\python -m medialab --dev                   # moteur seul, puis « npm run dev » dans frontend
powershell -ExecutionPolicy Bypass -File packaging\build.ps1     # appli + installateur dans dist\
powershell -ExecutionPolicy Bypass -File packaging\publish.ps1   # publication GitHub
```

## Licence

AGPL-3.0. Le lecteur [mpv](https://mpv.io) (libmpv, build GPL-3.0 de
[shinchiro](https://github.com/shinchiro/mpv-winbuild-cmake)) est fourni dans `bin\mpv`.
