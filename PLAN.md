# eria-ui-app (ex-ui-user) — plan de conception

> Interface utilisateur pour piloter les Things ERIA (W3C WoT).
> Statut : **lots 1-11 faits** (2026-10-06), **lot 12 (types de pages, terminaux) en étude** (LCARS retiré le 2026-10-08) — accessibilité CONDITIONAL (vérifications humaines, REPORT.md §3) ; lot 8 : dépôt GitHub, tag et déploiement à faire par Cédric.
> **2026-10-08 : changement d'architecture** — ui-user devient l'app Tauri **eria-ui-app**, son
> backend devient **eria-ui-server** (relais). Voir §2.1 ; **lot 13 fait** (2026-10-08), lots 14-17 faits (2026-10-16) ; lots 14-20 redécoupés le 2026-10-11 (ordre : 14-15 serveur, 16 app Tauri, 17 thème Base, 18 thèmes signés, 19 `auth`, 20 administration ; reportés : groupes de services, LCARS).

## 1. Philosophie

- **Contrôler, pas administrer.** ui-admin découvre/configure/déploie ; ui-user sert à allumer,
  ouvrir, lire une température, changer de contexte. Rien de technique visible par défaut.
- **Le TD est la vérité.** L'UI se construit à partir des Thing Descriptions : aucun widget
  codé pour un appareil précis, seulement pour une *capacité* (LightDimmer, ShutterPosition…),
  avec repli générique piloté par le schéma de données.
- **Widgets autonomes.** Chaque widget est un web component (Lit) réutilisable hors de
  ui-user (hass, ui-admin, page statique). Le layout commun SvelteKit ne fait que naviguer.
- **Un seul point d'entrée réseau.** Le navigateur ne parle qu'au backend ui-user, jamais
  directement aux Things (mDNS impossible en navigateur, protection des ESP32).
- **Accessible par construction.** WCAG 2.2 AA selon A11Y.md ; mêmes widgets au doigt, au
  clavier et au lecteur d'écran.
- **Téléphone, tablette murale, ordinateur** : une seule UI responsive, pas de versions séparées.
- **Des services, pas des apps.** L'utilisateur voit des lampes, des volets, des contextes —
  jamais les apps qui les exposent (gateway-knx, App Controller, orchestrateur).
- **Écrans prédéfinis + écrans personnalisés**, mélangés dans une même navigation (§5).

## 2. Architecture

```
navigateur
 ├─ SvelteKit (routes, layout, navigation, login)
 │    └─ <eria-light>, <eria-shutter>, <eria-sensor>, <eria-context>…   (Lit)
 │          ↑ reçoivent un objet ThingHandle, pas d'URL
 └─ client TS (1 module) ── REST /api/* + 1 WebSocket /api/ws ──┐
                                                                ▼
backend Go « ui-user » (app eria-core, déployable via le catalogue)
 ├─ découverte mDNS _wot._tcp (+ /eria à côté de chaque app) + cache des TD
 ├─ détection des capacités (catalogue eria-core/model)
 ├─ multiplexeur WS : N observations amont ⇄ 1 WS par navigateur (refcount)
 ├─ proxy lecture / écriture / actions
 ├─ comptes (profil + PIN), sessions, rôles
 ├─ SQLite (comptes ; plus tard pièces/organisation)
 └─ sert le build statique SvelteKit
```

### 2.1 Nouvelle architecture : eria-ui-app + eria-ui-server (décidé le 2026-10-08)

Remplace le schéma ci-dessus, en cohérence avec `src/AUTH-DESIGN.md` (application ERIA unique,
relais §3.6).

```
eria-ui-app (Tauri 2 : macOS, Windows, Linux, iOS, Android)
 ├─ frontend actuel (SvelteKit SPA statique + widgets Lit), embarqué dans le binaire signé
 ├─ Rust : découverte du serveur (mDNS, saisie manuelle en secours), jeton de session,
 │         identité du terminal, vérification de signature des packs
 └─ client TS ── HTTPS + 1 WebSocket ──┐
                                       ▼
eria-ui-server (Go, l'actuel backend ; app eria-core déployée par le coordinateur)
 ├─ relais : actions, lectures, données et événements (proxy + multiplexeur WS existants)
 ├─ ressources : packs signés, pages et leurs attributions…
 ├─ configuration des terminaux (§5.5 : type, pages, responsable, sons)
 └─ comptes provisoires (profils, PIN, sessions) jusqu'au service `auth`
```

- **Nom** : ui-user → **eria-ui-app** (front) + **eria-ui-server** (back), deux dossiers
  `src/eria-ui-app`, `src/eria-ui-server`.
- **Application unique** : eria-ui-app reprend le pilotage (ce plan) puis, plus tard,
  l'administration d'ui-admin, qui disparaîtra (AUTH-DESIGN §0).
- **Tauri seulement** : plus d'interface servie par navigateur ; le serveur ne sert que des
  API et des ressources. Le frontend reste une SPA statique (`ssr = false`), embarquée telle quelle.
- **Session** : jeton porteur gardé côté Rust (coffre du système), plus de cookie. La garde
  CSRF « écritures en JSON seulement » n'est plus nécessaire.
- **Identité du terminal** (§5.5) : identifiant secret généré et gardé par l'app, à la place
  du cookie `terminal` ; remplacé plus tard par la clé de terminal et l'enrôlement d'AUTH-DESIGN.
- **Comptes** : restent provisoirement dans eria-ui-server (SQLite), puis passent dans `auth`.
- **Packs servis par le serveur, signés** : contredit AUTH-DESIGN §0 (« aucun serveur ne lui
  sert de JavaScript »). Garde-fou : chaque pack est signé (Ed25519) avec la clé de mise à jour de l'app (§10) ; la
  partie Rust vérifie la signature avant de le charger, pack non signé = refusé. Le SDK
  (`eria-widgets.js`) est embarqué dans l'app, plus servi par le serveur. **AUTH-DESIGN.md
  est à amender** (hors de ce répertoire).

### 2.2 Communication widgets ↔ serveur (décidé le 2026-10-09)

Le widget ne touche jamais le réseau : il reçoit une poignée (`ThingHandle`) et des options.

1. **Client réseau côté Rust** : HTTP et WebSocket vers eria-ui-server passent par la partie
   Rust d'eria-ui-app, qui seule détient le jeton (AUTH-DESIGN §3.4). La poignée n'est qu'une
   interface vers les commandes et événements Tauri ; un pack ne peut agir qu'à travers elle
   (`fetch` direct sans jeton = refusé). Lot 15.
2. **Erreurs typées** : `offline`, `refused`, `confirm-required`, `confirm-declined`,
   `timeout`, `invalid` (+ message), à la place du texte libre de `eria-error` ; chaque widget
   réagit selon le type, l'app traduit.
3. **Confirmation décidée par le Thing** (`confirm_when`, AUTH-DESIGN) : sur
   `confirm-required`, l'app demande la confirmation native (biométrie) et renvoie la commande
   avec la preuve (`X-Eria-Confirm`) ; le widget n'en sait rien. Le réglage `confirm` des
   cartes et la boîte de dialogue `renderConfirm` disparaissent.
4. **État « commande en cours »** (`busy`) : du départ de la commande à l'arrivée de la
   nouvelle valeur observée, ou jusqu'au délai (`timeout`) ; contrôle désactivé, indicateur
   discret, annoncé aux technologies d'assistance.
5. **Événements WoT** : `thing.subscribe(event, listener)` dans la poignée (sonnette,
   mouvement, alarme), relayés par le WebSocket comme les propriétés.
6. **Contrat par capacité** : une fiche par capacité (propriétés lues, actions et leurs
   entrées, événements), publiée et versionnée avec le SDK, pour les auteurs de packs.

7. **Liaison widget ↔ fonction** : chaque placement est une liaison explicite
   `cible + widget + options`.
   - **Cibles** : **service** (Thing + capacité : lampe, volet…), **propriété** seule (une
     valeur), **action** seule avec entrée fixe éventuelle (scène, ouverture), **événement**
     (sonnette, mouvement, alarme), **groupe** de services de même capacité (toutes les lampes
     du rez-de-chaussée) ; plus les données de l'app (widget navigation, §5.0).
   - **Chaque widget déclare ce qu'il accepte** (`accepts` dans `pack.json`, ou dans le modèle
     d'une page statique ; ex. `[{ service: "LightDimmer" }, { property: "boolean" }]`) ; un
     emplacement de modèle statique déclare de même ce qu'il accepte. L'interface ne propose
     que les widgets compatibles avec la cible ; plusieurs peuvent convenir. Remplace la table
     « capacité → widget » actuelle des packs.
   - **Pas de correspondance manuelle des rôles** : un Thing dont la capacité n'est pas
     reconnue ne se pilote que par des widgets génériques (propriété, action, événement).
   - **Organisation des widgets** (tranché le 2026-11-24, maquette « Ajouter un élément »
     https://claude.ai/artifact/6ZiccoPtyBXJQ32ergFXqT) — trois axes :
     - **Format** : chaque emplacement d'une page type a **un** format (`hex` ou `rect`
       aujourd'hui, liste ouverte) ; chaque widget déclare les formats qu'il dessine.
       L'éditeur ne propose que ceux du format de l'emplacement ; la personne ne choisit pas
       le format. Base : rectangulaire en attendant (à revoir).
     - **Widgets d'appareil** : liés à un type de service (capacité) ; **plusieurs par
       type** possibles (galerie). Proposés en premier pour un appareil typé.
     - **Widgets de données** (génériques) : liés à un type de valeur ou d'action
       (booléen modifiable, nombre modifiable, lecture seule, liste de valeurs, action,
       événement) ; plusieurs par type possibles (liste déroulante). Seuls choix pour un
       appareil sans type ; pour un appareil typé, « Détailler les fonctions » à la place
       du widget d'appareil : **un élément séparé par fonction cochée**.
     - **Fenêtre « Ajouter »** : plusieurs dizaines d'appareils → recherche (nom, pièce,
       type, fonctions), classement par **pièce** ou par **famille** (pastilles pour filtrer
       sur l'autre), badge « Sur la page » (ajout répété possible, avec un autre widget) ;
       widgets indisponibles dans le format montrés grisés.
     - **Codé le 2026-11-24** (non commité, à essayer dans l'app) : contrat THEMES.md (`format` des
       pages types, `name` / `description` / `formats` des widgets, `writable` dans `accepts`,
       `eria-add {cell, format?, options?}`), widget choisi gardé sur l'élément ; pièces = zones du
       Thing (`rooms` dans la liste des services d'eria-ui-server) ; Hex 0.9.0 tout en `hex` (la barre
       de la page Pièce reste en mini-hexagones) + `hex-number`, `hex-value`, `hex-button`. Pas
       encore de widget rectangulaire dans Hex (Journal, `hex-reading`, `hex-power`).
   - **Identité d'une cible** (2026-10-09) : **id du Thing + nom** (capacité, propriété, action
     ou événement), jamais l'adresse.
   - **Cible disparue** (2026-10-09) : l'emplacement garde sa place et affiche « introuvable »
     (distinct de « hors ligne ») ; le responsable peut le relier à une autre cible.
   - **Composition d'un groupe** (liste choisie, règle, ou les deux) : à voir plus tard.

S'y ajoutent les droits (§5.0) : `can: { read, invoke, write }` par service, calculé par
eria-ui-server, à la place de `viewonly`. Tout cela change le contrat des packs : **SDK 2**.

## 3. Constat technique (ce que le code impose)

| Constat | Conséquence pour ui-user |
|---|---|
| Pas de Thing Directory ; le coordinateur ne donne pas les URLs des TD | Le backend parcourt le mDNS lui-même |
| `@type` absent des TD Go (**vérifié** sur les TD réels le 2026-10-05) | Capacités détectées **par signature** (propriétés présentes), `@type` utilisé s'il existe. À corriger dans eria-core (hors session) |
| Aucune propriété marquée `readOnly` ; or dans gateway-knx, écrire `on`/`brightness`/`position` change seulement la valeur en cache, **sans piloter l'équipement** (gestionnaires par défaut) | Toutes les propriétés de capacité sont en lecture seule côté ui-user ; **les commandes passent par les actions** (`toggle`, `fade`, `open`/`close`/`stop`, `setPosition`) |
| WS maison : 1 socket par propriété, valeur JSON brute | Le backend mutualise ; 1 seule observation amont par propriété quel que soit le nombre de clients |
| PUT/POST exigent `Content-Type: application/json` | Respecté par le proxy |
| Pas d'événements HTTP ; pas d'événements dans le catalogue | v1 sans événements |
| `title` pas toujours lisible (KNX : id en title, nom en description) | Libellé = `description` si `title` ressemble à un id ; renommage local plus tard |
| `nosec` partout, CORS `*` | Voir §7 : la sécurité réelle est hors de l'UI |
| Unités hétérogènes (`°C` en Go, `celsius` sur ESP32) | Table de normalisation des unités côté backend |
| Chaque app expose aussi un App Controller (ref `eria`, id `eria:app:controler:*`) ; le coordinateur et les agents sont des Things | Filtrés par le backend : jamais exposés à l'UI |
| Un Thing peut porter plusieurs capacités (ex. piscine : pH, ORP, température) | L'unité affichée est le **service** = (Thing, capacité), pas le Thing |

## 4. Technique

### Versions (2026-10-05)
- Go 1.26 (go.work), `eria-core` / `go-wot` du workspace, `modernc.org/sqlite` (Go pur, cross-compilation ARM).
- SvelteKit 3.0, Svelte 5.57, `@sveltejs/adapter-static` 4, Vite 8.3, Lit 3.3, Paraglide JS 2.25 (FR/EN, comme ui-admin), TypeScript 6.0 (SvelteKit 3 n'accepte pas encore TS 7).
- Tests : `go test`, Vitest, Playwright + axe-core.

### Arborescence
```
src/ui-user/
  PLAN.md
  backend/            module Go autonome (eria-core / go-wot **publiés**, hors go.work), embarquera frontend/build via go:embed
  frontend/           un seul package pnpm
    src/routes/       SvelteKit (layout commun)
    src/lib/client/   client TS (REST + WS, ThingHandle)
    src/widgets/      web components Lit — aussi buildés en bundle autonome eria-widgets.js
    messages/         Paraglide fr/en
```

### API backend ⇄ navigateur
REST (cookie de session HttpOnly, SameSite=Strict) :
- `GET  /api/auth/profiles` — liste des profils (nom, avatar), sans secret
- `POST /api/auth/login` `{profile, pin}` · `POST /api/auth/logout` · `GET /api/me`
- `GET  /api/services` — services : `{id: "<thingId>#<capacité>", thing, capability, label, online, properties{}, actions{}}`
  (App Controllers, coordinateur et agents exclus ; propriétés hors capacité → service `generic`)
- `GET|PUT /api/things/{id}/properties/{name}` · `POST /api/things/{id}/actions/{name}`
- `GET /api/screens` · `PUT /api/screens/{id}` (avec `version`, 409 si conflit) — écriture : `editRole` pour les partagés, propriétaire pour les personnels

WebSocket `/api/ws` (enveloppe JSON) :
- client → `{op:"observe"|"unobserve", thing, property}`
- serveur → `{thing, property, value}` · `{thing, online:bool}` · `{op:"things-changed"}`

### Contrat des widgets
- Entrée : propriété JS `.thing` (ThingHandle : `read`, `write`, `invoke`, `observe` → désabonnement)
  et, pour les widgets génériques, `.property` / `.action`. Aucun accès réseau direct.
- Sortie : rendu de l'état + commandes ; erreurs signalées par un évènement DOM
  `eria-error` que le layout commun affiche.
- Attributs d'affichage : `variant` (`tile` | `full` | `value`), `label` (libellé
  personnalisé), `props` (propriétés affichées), `confirm` (booléen). Détail en §5.1.
- Choix du widget : fonction pure `widgetFor(service)` → `{tag, variants permises}`.
- v1 : `eria-light` (on/off, variation), `eria-shutter` (ouvrir/fermer/stop/position),
  `eria-garage`, `eria-sensor` (toutes les capacités capteur), `eria-trigger`,
  `eria-context` (manager-contexts) ; génériques `eria-switch`, `eria-number`, `eria-value`,
  `eria-button`.
- Mise à jour optimiste interdite : l'état affiché est toujours celui renvoyé par l'observation
  (évite les interrupteurs qui mentent).

### Accessibilité (A11Y.md, profil Standard AA)
- Contrôles natifs dans le shadow DOM (`button`, `input type=range`), jamais de `div` cliquable.
- Patterns APG : interrupteur = `button aria-pressed` ou switch ; volet/variateur = slider.
- Cibles ≥ 44×44 px (usage tablette/doigt), focus visible, `forced-colors`, `prefers-reduced-motion`.
- Changements d'état distants annoncés sobrement (pas de live region par capteur : bruit).
- Livrables : `REPORT.md` + `A11Y-DECISIONS.md` comme ui-admin ; vérifs humaines (VoiceOver, zoom 200 %).

## 5. Écrans

### 5.000 Simplification (décidée le 2026-10-16, prime sur §5.0, §5.00 et §5.5)

Pour l'instant :
- **Toutes les pages sont disponibles sur tous les terminaux.** Plus d'attribution de pages par
  terminal, **plus de pages personnelles** : uniquement des pages partagées, créées par l'admin
  (niveau 0). La personne connectée voit les mêmes pages ; ses droits (`can`) font varier les
  contrôles.
- **Le thème se choisit par page** : à la création d'une page, on choisit son **thème**, son
  **aspect** (couleurs, clair / sombre / auto) et son **layout** (page type du thème, ou
  disposition de Base). Ce choix **définit les contrôles proposés** dans l'éditeur (widgets du
  thème dont `accepts` correspond, pour ce layout). Thème, aspect et layout sont **fixés à la
  création** : pour en changer, on crée une autre page.
- **Terminal** : ne garde que son **nom** et son **type** (le type choisit la version la plus
  proche d'une page type). L'écran Terminaux sert à les identifier, les nommer et les oublier.
- Conséquences sur le code déjà fait (lots 15, 17, 18) : attribution des pages et thème/aspect
  par terminal, pages personnelles et propriétaire de page à retirer ; la page porte
  `theme`, `aspect`, `layout` ; le manifeste de ressources liste toutes les pages et les
  thèmes qu'elles utilisent. À faire avec le lot 21.

### 5.00 Thèmes, pages et fonctionnalités (décidé le 2026-10-09, prime sur §5.0, §5.2, §5.3)

Simplification : **packs, thèmes et familles de modèles fusionnent en « thèmes »**.

| Notion | Définition |
|---|---|
| **Thème** | ensemble cohérent : **pages types**, **widgets** et **aspects** ; ex. Base, Hex |
| **Aspect** | variante visuelle d'un thème : couleurs, polices, clair / sombre… (les anciens « thèmes » Ardoise, Contraste deviennent des aspects de Base) |
| **Page** | **une liste de fonctionnalités à afficher** (cibles §2.2 point 7 : services, propriétés, actions, événements), **indépendante de tout thème** ; le thème du terminal la met en forme |

- **Un seul thème par terminal**, avec **son aspect**, choisis par l'admin (§5.0 : admin
  responsable des terminaux). Plus de choix par profil ni par page.
- **Thème « Base »** : par défaut, **accessible** (WCAG 2.2 AA, l'actuel pack Standard + aspects
  Ardoise / Contraste), **intégré à l'app** ; c'est le thème à attribuer à un terminal qui
  doit être accessible (pas de lien depuis les autres thèmes, 2026-10-16). **Base seul propose les dispositions configurables**
  (grille, colonnes…) ; les autres thèmes n'ont que des pages types.
- **Autres thèmes servis par eria-ui-server, signés** avec la clé de mise à jour de l'app
  (AUTH-DESIGN §3.4), ajoutables sans recompiler ; jamais chargés sur l'écran du PIN ni en mode
  admin (AUTH-DESIGN).
- **La page s'adapte** : la même page s'affiche dans n'importe quel thème ; le thème choisit
  ses pages types, ses widgets (selon `accepts`, §2.2) et leur placement. Une page de profil
  s'affiche donc dans le thème du terminal où la personne se connecte.

À préciser :
- **Fonctionnalité qu'aucun widget du thème n'accepte** (tranché le 2026-10-09) : masquée,
  avec un **avertissement sur la page**.
- **Configuration / vue** (tranché le 2026-10-10) :
  - **configuration de page** (eria-ui-server, indépendante du thème) : `id`, `title`,
    `elements` [{ `target`, `label`, `options` }], `options` ;
  - **vue** = le thème : reçoit la configuration et les droits (`can`), choisit ses pages types
    et ses widgets (`accepts`), applique ses options, masque ce qu'il ne sait pas afficher
    (avertissement).
  - **Options à trois niveaux** : **thème** (admin, par terminal : aspect, couleurs, polices),
    **page** (`page.options` : disposition de Base, centre de Hex…), **élément / widget**
    (`element.options` : couleur, taille, libellé). Options **communes** comprises par tous
    (libellé, ordre, masquer) ; options **propres à un thème rangées sous son nom**
    (`options.base`, `options.hex`) : chaque thème ne lit que les siennes, valeurs par défaut
    sinon ; changer de thème ne perd rien.
  - **Chaque thème déclare ses options dans son manifeste** (type, valeurs, défaut) :
    l'administration en génère le formulaire, le serveur valide.
  - Les **réglages de Base** (disposition, position et taille des cartes) vivent donc sous
    `options.base` de la page et de ses éléments.
- **Contrat d'un thème** (tranché le 2026-10-11, remplace PACKS.md) :
  - **Livraison** : **une seule archive signée** (`<id>-<version>.tar` + signature par la clé de
    mise à jour de l'app), servie par eria-ui-server ; la partie Rust vérifie la signature puis
    la décompresse. Archive non signée ou altérée → thème refusé, repli sur Base avec message.
  - **Contenu** : `theme.json` (manifeste), `index.js` (module ES : pages types et widgets),
    `aspects/*.css`, `messages/<langue>.json`, polices et icônes, `REPORT.md`.
  - **Manifeste** : `id` (= nom de l'archive ; `base` réservé ; balises préfixées `<id>-`),
    `name`, `version`, `sdk` ; `aspects` [{id, name, css, scheme}] ; `pages` [{tag,
    terminals}] (versions par type de terminal, règle de la plus proche, §5.4) ; `widgets`
    [{tag, accepts}] (§2.2 point 7) ; `options` déclarées pour les trois niveaux `theme`,
    `page`, `element` (format proche de JSON Schema : type, valeurs, défaut).
  - **SDK** intégré à l'app (poignée, bases de widget, formatage, fiches de capacité, textes
    communs) ; le thème n'embarque jamais sa propre copie de Lit.
  - **Aspects** : variables CSS **libres**, aucun jeu commun imposé.
  - **Textes** : le thème peut apporter **ses propres traductions**, en plus de celles du SDK.
  - **Accessibilité** : statut tiré du seul `REPORT.md` (sans rapport ou en échec → « non
    vérifié » ; pas de champ `accessible` dans le manifeste). Toute page d'un thème autre que
    Base respecte la non-interférence (§5.4) ; **pas de lien vers Base** (2026-10-16). Le focus visible et
    les contrastes ne sont plus garantis par l'app : à vérifier dans le `REPORT.md`.
  - **Restrictions** : jamais chargé sur l'écran du PIN ni en mode admin ; ni `fetch` ni
    `eval` (CSP de l'app).
  - **Base** suit le même contrat, intégré à l'app ; il sert de référence.
- **Contrat d'exécution thème ↔ app** (2026-10-16) :
  - **Chargement** : signature vérifiée, `theme.json` lu, `index.js` importé ; il définit les
    éléments déclarés. Balise manquante ou import en échec → thème refusé, repli sur Base.
  - **L'app donne à une page type** : `page` (configuration), `elements` (résolus : cible,
    poignée, schémas, `can`, état `ok` / `offline` / `missing`, libellé, options de l'élément
    pour ce thème), `options` (de page, défauts appliqués), `themeOptions` (du terminal),
    `terminal` (type), `session` (connecté, nom, niveau), `pages` (du terminal + du profil,
    pour le widget navigation).
  - **Choix du widget** : `widgetFor(element)` (SDK) prend le premier widget du thème dont
    `accepts` correspond ; `null` → élément masqué avec avertissement. **L'élément ou la page
    type peut forcer un widget.**
  - **Le widget reçoit** : `target`, `thing`, `schemas`, `can`, `status`, `label`, `options`.
  - **Le thème renvoie** (événements) : `eria-navigate {page}`, `eria-signin`,
    `eria-error {type, message}`, `eria-warning {element, reason}`.
  - **Toujours à l'app** : écran du PIN, mode admin, confirmations natives, page « terminal
    non configuré », chargement de l'aspect (CSS de l'aspect + options de thème en variables).
- **Contrat du contenu d'une page** (2026-10-16) : `id`, `title`, `version` (incrémentée à
  chaque enregistrement), `elements`, `options` (`options.<thème>`).
  - **Liste plate** d'éléments, ordonnée (indication que chaque thème interprète), **chaque
    élément typé** : `{ id, type, …, label?, hidden?, widget?, options? }` avec `type` ∈
    `service` (`thing`, `capability`), `property` (`thing`, `name`), `action` (`thing`,
    `name`, `input?`), `event` (`thing`, `name`), `app` (`name` : `navigation`, `contexts`…) ;
    `group` plus tard. `widget` = widget forcé.
  - `id` d'élément stable dans la page (options gardées quand on réordonne).
  - Options communes : `label`, `hidden` ; options propres sous `options.<thème>`, validées
    d'après le manifeste si le thème est installé, gardées telles quelles sinon.
  - **Que des fonctions** (2026-10-16) : pas de type structurel (`title`, `separator`) ; le
    regroupement et les titres sont l'affaire de chaque thème. La carte « titre » des écrans
    personnalisés actuels disparaît.

### 5.0 Types de pages (décidé le 2026-10-08, remplace la suite de cette section)

> 2026-10-09 : en partie remplacé par §5.00 (page = liste de fonctionnalités ; modèles et
> packs fondus dans les thèmes ; un thème par terminal).

Deux types de pages :

| | **Page statique** | **Page configurable** |
|---|---|---|
| Design | fixé dans le code (un **modèle** de page) | une **disposition** au choix : grille, colonnes… |
| Emplacements | prévus par le modèle ; certains acceptent plusieurs contrôles, au choix | créés selon la disposition |
| Contrôles | **propres au modèle ou à sa famille de modèles** (ex. Hex ; pas les packs) | **widgets des packs** (§5.2) |
| Thèmes (§5.3) | non : le style appartient au modèle | oui |
| Exemple | modèles Hex (§5.6) | écrans personnalisés actuels (grille) |

- **Une page est définie indépendamment du terminal et du profil** (modèle ou disposition +
  choix des contrôles + services liés), puis **attribuée à un terminal ou à un profil**.
- **Dispositions livrées avec l'app**, comme les thèmes (liste fixe, nouvelle version pour en
  ajouter) ; la grille actuelle (§5.1) est la première.
- **Écrans prédéfinis supprimés** (Accueil, Lumières, Ouvrants, Climat, Contextes, Tous) :
  plus de pages fixées dans le code utilisant les packs. Code à retirer dans un lot à venir.

À préciser :
- **Attribution** : **tranché le 2026-10-08 : les pages s'additionnent dans la navigation** —
  celles du terminal, plus celles du profil connecté. Proposé (non validé) : pages du
  terminal d'abord (visibles avant connexion), puis celles du profil ; à la déconnexion, seules
  restent celles du terminal. **Une page attribuée aux deux n'apparaît qu'une fois.**
- **Navigation = un widget de type navigation** (tranché le 2026-10-08), placé dans un
  emplacement de la page ; ses options définissent son contenu (ex. pages du terminal et du
  profil, une sélection de pages…). Les pages statiques n'ont donc pas de navigation codée
  en dur.
- **Notion de « set » supprimée** (2026-10-08) : un terminal n'a plus de set, seulement des
  pages attribuées. Les modèles statiques qui partagent leurs contrôles (ex. Hex) forment une
  **famille de modèles**.
- ~~Qui crée et modifie une page~~ **Tranché le 2026-10-09 : l'admin est le responsable de
  tous les terminaux** : lui seul configure leurs pages et préférences. Pas de délégation à un
  utilisateur pour le moment (proposée puis retirée le 2026-10-09). Le propriétaire
  d'AUTH-DESIGN §2.5 reste une notion de sécurité seulement (connexion sans PIN).
- **Préférences du terminal et profil utilisateur** (2026-10-09) :
  - **préférences du terminal**, réglées par l'admin : pages attribuées, thème, pack, type de
    terminal, sons… ;
  - **profil utilisateur** : ses pages (ajoutées à la navigation) et **l'accès aux contrôles
    selon ses droits** — certains contrôles lui sont accessibles, d'autres non (niveau `auth`,
    contrôles adaptés aux droits, ci-dessous).
  **Pas de thème ni de pack par profil** (retirés le 2026-10-09, remplace §5.2-5.3 sur ce
  point ; code des lots 10-11 à retirer : préférences pack / thème / schéma du profil, page
  Préférences). Pas de superposition du profil sur le terminal.
- **Modèle statique** : le modèle (code) déclare ses emplacements et les contrôles acceptés
  par chacun ; la personne qui crée la page y place les services et choisit les contrôles.
  ~~Contrôle choisi par niveau d'utilisateur, par tranches~~ (proposé puis écarté le 2026-10-08).
  **Tranché le 2026-10-08 : les contrôles s'adaptent dynamiquement aux droits.** `auth`
  définit la table des accès aux actions et aux informations de chaque device (niveaux 0-9,
  AUTH-DESIGN §2) ; l'app reçoit, pour chaque service, ce que le jeton effectif permet (lire
  telle propriété, invoquer telle action) et le contrôle se règle en conséquence (ex. variateur
  si `fade` est permis, interrupteur si seul `toggle` l'est, valeur seule en lecture, masqué
  sans accès). Recalculé à chaque changement de jeton, de table ou de connexion. Vaut aussi
  pour les widgets des pages configurables. Ce n'est que de l'affichage : le Thing décide.
  **Tranché le 2026-10-08 : eria-ui-server calcule ces permissions** avec la même fonction de
  décision (`authz`) que pour filtrer les lectures observées (AUTH-DESIGN §3.6), appliquée au
  jeton de la personne, et les envoie à eria-ui-app avec chaque service (ex.
  `can: { read: [...], invoke: [...], write: [...] }`, qui remplace `viewonly`) ; il les
  renvoie à chaque renouvellement de jeton, changement de table ou révocation. eria-ui-app
  n'a ni la table des accès ni la logique de décision.
- ~~Sans attribution~~ **Tranché le 2026-10-08 : une page « terminal non configuré »**, avec
  un message l'indiquant et le **code court** du terminal (§5.5), pour le retrouver dans
  l'administration (validé le 2026-10-09). Rien d'autre : ni connexion, ni type détecté, ni
  pages de profil ; la configuration se fait depuis l'administration.

*Ancienne organisation (2026-10-05), conservée pour l'historique :*

Deux sortes d'écrans, rangés dans **une seule navigation** ordonnée (barre du bas sur téléphone,
rail latéral sur tablette/ordinateur).

**Brique commune : la section.** Une section est un bloc prêt à l'emploi, codé en Svelte :
« Contextes », « Lumières », « Ouvrants » (volets + garage), « Climat » (capteurs)… Elle se remplit
seule avec les services de la bonne capacité.

| | Écran prédéfini | Écran personnalisé |
|---|---|---|
| Défini par | le code (route SvelteKit) | l'utilisateur, en mode édition |
| Contenu | liste fixe de sections, disposition fixe | grille de **cartes** |
| Stockage | aucun | SQLite (`screens` : owner nul = partagé, sinon profil ; `editRole` ; `version` ; layout JSON) |
| Exemples v1 | Accueil (Contextes + Climat), Lumières, Ouvrants, Climat, Contextes | « Salon » (partagé), « Ma chambre » (personnel)… |

**Cartes** (écrans personnalisés) :
- `service` — un service précis, rendu par son widget ;
- `section` — une section prédéfinie insérée telle quelle (c'est ce qui permet de mélanger
  prédéfini et personnalisé dans un même écran) ;
- `title` — un intertitre (structure `h2`, utile au lecteur d'écran).

Écrans personnalisés **partagés** (visibles par tous) et **personnels** (visibles et
modifiables par leur profil seulement). Navigation : prédéfinis, puis partagés, puis personnels.

**Droit de modification par page** : chaque écran partagé porte un `editRole`, le rôle
minimum pour modifier sa configuration (page et widgets). Par défaut `admin` ; peut être
abaissé à `member` page par page (ex. « Salon » modifiable par tous les membres, « Tablette
entrée » réservé à l'admin). Vérifié **côté backend** à l'enregistrement, pas seulement en
masquant le bouton. Comme les rôles sont provisoires (§6), `editRole` sera remplacé par une
permission du futur service d'autorisation.

**Mode édition** (explicite, une page à la fois) :
- bouton **Modifier la page**, affiché seulement si le profil a le droit ;
- en édition, les widgets sont **inertes** (aucune commande envoyée aux Things), chaque carte
  montre ses boutons : Réglages (variante, taille, libellé, propriétés, confirmation),
  Monter, Descendre, Supprimer ; un bouton **Ajouter une carte** ouvre le choix du service
  puis de la variante ;
- réglages de la page : titre, icône, `editRole` (écrans partagés, admin seulement),
  position dans la navigation ;
- les changements forment un **brouillon** : **Enregistrer** (un seul `PUT`, atomique) ou
  **Annuler** ; quitter la page avec un brouillon non enregistré demande confirmation ;
- conflit : si quelqu'un a enregistré entre-temps (version de l'écran), l'enregistrement
  est refusé avec un message, pas d'écrasement silencieux ;
- entrée et sortie du mode annoncées (live region polie), focus ramené sur le bouton
  **Modifier la page** à la sortie.

Le réordonnancement se fait par **boutons Monter / Descendre** (alternative obligatoire au
glisser-déposer, WCAG 2.5.7) ; le glisser-déposer viendra éventuellement en plus.

Service disparu (Thing hors ligne ou retiré) : la carte reste, marquée « indisponible ».

### 5.1 Widgets dans les écrans personnalisés

**Grille** : CSS Grid, colonnes de taille fixe en nombre variable selon la largeur
(`repeat(auto-fill, minmax(80px, 1fr))`, 4 colonnes minimum sur téléphone). Chaque carte occupe
`grid-column: span W` / `grid-row: span H`. **Pas de `grid-auto-flow: dense`** : l'ordre visuel
reste l'ordre du DOM, donc du clavier et du lecteur d'écran (WCAG 1.3.2 / 2.4.3). Largeur
max d'une carte = 4 colonnes, pour tenir sur téléphone sans débordement.

**Variantes** (choisies par l'utilisateur) et **tailles permises** pour chacune :

| Variante | Rôle | Tailles (L×H) |
|---|---|---|
| `value` | la valeur seule (21,4 °C) — capteurs surtout | 1×1, 2×1, 2×2 |
| `tile` | icône + nom + état ; un appui = action principale (allumer, ouvrir…) ; bouton secondaire **Détails** → carte complète dans un `<dialog>` modal | 1×1, 2×1 |
| `full` | toutes les commandes (variateur, position, stop…) | 2×2, 4×2, 4×3 |

Le widget s'adapte à sa case par **container queries** CSS (fonctionnent dans le shadow DOM) :
la taille change la mise en page, jamais les fonctions disponibles d'une variante.
Chaque widget déclare ses variantes et tailles ; l'éditeur ne propose que celles-là.

**Réglages par carte** :
- **Libellé personnalisé** (remplace le nom du service, sur cette carte seulement) ;
- **Propriétés affichées** (services à plusieurs valeurs, ex. anémomètre force + angle) ;
- **Confirmation** avant action : `<dialog>` natif « Ouvrir la porte du garage ? » avec focus
  sur Annuler. Activée par défaut pour `GarageDoor`.

Modèle stocké (élément du layout JSON d'un écran) :
```json
{"kind": "service", "service": "urn:…#ShutterPosition", "variant": "full", "w": 2, "h": 2,
 "label": "Volet salon", "props": ["position"], "confirm": false}
```

Accessibilité propre aux widgets :
- tuile = un `button` (action principale, `aria-pressed` si bascule) + un `button` « Détails »
  distinct ; jamais deux actions sur le même élément (pas d'appui long caché) ;
- le nom accessible reprend le libellé personnalisé ;
- dialogues natifs (`showModal`) : piège et retour du focus fournis par le navigateur.

Autres cartes (groupe de services, lien vers un écran, texte, horloge…) : **voulues, à définir
plus tard** ; le champ `kind` du modèle les accueillera sans migration.

### 5.2 Packs de widgets (lot 10, décidé le 2026-10-06)

> 2026-10-09 : plus de choix **par profil** ; le choix se fait par terminal et par page (§5.0).

Un **pack** est une famille complète de widgets de même style (pas seulement des couleurs :
ses propres composants, styles, polices). « Thème » écarté : il laisse croire que seule
l'apparence change.

- **Forme** : dossier `packs/<id>/` sur le serveur (avec l'orchestrateur : `{data}/packs`),
  ajouté **sans recompiler** : `pack.json` (`id`, `name`, `version`, `sdk: 1`, capacité →
  balise, variantes/tailles, `report` optionnel) + `index.js` (module ES qui définit ses
  éléments, balises préfixées par l'`id`) + CSS, polices, images. `GET /api/packs`, fichiers
  servis sous `/packs/<id>/…`.
- **SDK** : ui-user publie `/sdk/eria-widgets.js` à URL stable (classe de base : suivi des
  propriétés, commandes, confirmation, `eria-error` ; Lit ; formatage valeurs/unités). Un pack
  n'écrit que le rendu et partage le Lit de l'app. Version `sdk` vérifiée ; contrat documenté
  (propriétés `thing`, `schemas`, `label`, `variant`, `confirm`, `viewonly`, `online`,
  `props`, `contexts` ; évènements ; variantes et tailles ; **apparence uniquement par les
  variables `--eria-*` du §5.3**, pour que les thèmes s'appliquent à tout pack).
- **Choix** : pack de l'écran personnalisé > pack du profil > **Standard** (pack par défaut,
  les widgets actuels). Écrans prédéfinis : pack du profil. Capacité absente du pack → widget
  Standard ; pack absent ou en erreur → Standard + message.
- **Sécurité** : un pack est du JavaScript exécuté dans l'app, avec les droits de la personne
  connectée. Installation par un admin (accès serveur) ; liste des packs installés visible.
- **Accessibilité** : non garantie pour un pack ajouté. `pack.json` peut pointer vers son
  `REPORT.md` ; sans rapport, le pack est signalé « non vérifié » au choix. Standard reste
  toujours sélectionnable (repli accessible).
- **À trancher au lot 10** : téléversement depuis l'UI (admin) en plus du dépôt de fichiers ;
  rendu des sections par un pack.

### 5.3 Thèmes (lot 11, décidé le 2026-10-06)

> 2026-10-09 : plus de choix **par profil** ; le choix se fait par terminal et par page (§5.0).

Un **thème** change l'**aspect** des widgets (couleurs, polices, arrondis, espacements…),
pas leur structure : c'est le rôle du pack (§5.2). Les deux se combinent.

- **Prédéfinis et livrés avec l'UI**, jamais ajoutés à chaud : chaque thème est vérifié avec
  la release (contrastes recalculés, axe), et inscrit dans REPORT.md.
- **Variables CSS seulement** : un thème est un jeu de valeurs pour les variables `--eria-*`,
  qui traversent le shadow DOM. Jeu à élargir au lot 10 (aujourd'hui : couleurs + arrondi) :
  polices (texte, chiffres), échelle de tailles, espacements, ombres, épaisseur du focus.
  Le contrat du SDK impose aux packs de s'en servir.
- **Clair et sombre** : chaque thème fournit les deux ; réglage séparé **Auto** (système) /
  **Clair** / **Sombre**, par profil et par écran (ex. tablette murale toujours sombre).
- **Choix** : thème de l'écran personnalisé > thème du profil > **Ardoise** (thème par
  défaut, l'actuel). Écrans prédéfinis : thème du profil.
- **Noms** : « Ardoise » = thème par défaut ; « Standard » = pack par défaut.

### 5.4 Pages statiques : règles communes (en étude depuis le 2026-10-07)

> LCARS retiré le 2026-10-08 (revu à part) ; **sets supprimés le 2026-10-08** (§5.0 :
> pages attribuées au terminal et au profil). Restent les règles communes aux pages statiques.

Une **page statique** suit un modèle fixé dans le code, avec sa propre composition et son
propre style, **en dehors des thèmes et des packs** : ni variables `--eria-*`, ni widgets des
packs. Elle est faite d'**éléments prédéfinis** (web components Lit propres à sa famille de
modèles, ex. `hex-*`).

- **Connexion** : chaque famille de modèles peut avoir sa page de connexion (mêmes règles que
  §6 et que la décision A11Y « Profile + PIN sign-in »).
- **Réutilisé** : client, état `app`, capacités, formatage des valeurs. Seul le rendu change.
- **Routage** : `routes/+layout.svelte` garde connexion, `start()` et erreurs ; une page
  (statique ou configurable) est servie par son identifiant, le modèle ou la disposition
  choisissant le rendu. À reprendre avec la fin des écrans prédéfinis.
- **Pas de cadre commun** : chaque modèle a sa propre composition ; la navigation est un widget
  placé dans un emplacement (§5.0).
- **Versions par type de terminal** : un modèle peut avoir plusieurs versions (ex. tablette,
  téléphone), chacune avec sa propre composition ; mêmes données, mêmes éléments.
  **Tous les types de terminaux** sont visés. Le type d'un terminal est **configuré dans
  l'administration** (§5.5). Version absente pour ce type → **version la plus proche**.
  Ordre des types : montre < téléphone < tablette < tablette murale < ordinateur <
  téléviseur ; à égale distance, la version plus grande. Terminal non configuré : type
  déduit de la taille d'écran.
- **Accessibilité** : **plus de lien vers une version accessible** (retiré le 2026-10-16) :
  un thème autre que Base n'est donc couvert par la conformité WCAG que si son `REPORT.md`
  l'établit ; sinon il sort du périmètre déclaré conforme (à consigner dans
  `EXCEPTIONS.md` d'A11Y.md), et l'accessibilité d'un terminal passe par l'attribution de
  Base par l'admin. Restent obligatoires sur chaque page, connexion comprise :
  - les exigences de non-interférence de WCAG, qui s'appliquent même à une page non
    conforme : aucun clignotement > 3 Hz (2.3.1), aucun piège clavier (2.1.2), son coupé
    par défaut et réglable (1.4.2), animations longues arrêtables ou limitées par
    `prefers-reduced-motion` (2.2.2).
  ~~Version accessible générée~~ (2026-10-09, sans objet depuis le retrait du lien).
- **Pas de maquette ni de code sans l'accord de Cédric.**

### 5.5 Terminaux (lot 12, décidé le 2026-10-07 avec la session ui-admin)

Un **terminal** = un navigateur (téléphone, tablette murale…). Son type et ses pages (§5.0)
sont configurés dans l'administration ; eria-ui-app les applique. *(Sets supprimés le
2026-10-08 : `set` ci-dessous devient la liste des pages attribuées et le responsable du terminal.)*

- **Identité** : à la première visite, le backend pose un cookie `terminal` HttpOnly,
  distinct de la session, contenant un **identifiant secret** aléatoire de 128 bits ;
  rafraîchi à chaque visite (Chrome plafonne un cookie à 400 jours). Effacer les cookies
  = nouveau terminal, set par défaut. Copier le cookie suffit à se faire passer pour un
  terminal : cohérent avec §7 (contrôle d'usage).
- **Identifiant public séparé** : chaque terminal a aussi un identifiant public aléatoire,
  sans lien avec le secret. **Le secret ne sort jamais du cookie** (le backend n'en garde
  que le hash) ; la liste, les actions et le code court n'utilisent que l'identifiant public.
- **Code court** (4-6 caractères, dérivé de l'identifiant public) affiché par le terminal
  (page de connexion ou lien discret) : il sert à retrouver la bonne ligne dans ui-admin,
  ce n'est pas un secret, pas d'échange d'appairage.
- **Canal** : un Thing dédié exposé par le backend ui-user, `ui-user:terminals`, filtré de
  `/api/services` comme les App Controllers (pas l'EriaAppController, commun à eria-core) :
  - propriétés (lecture, sans jeton) : `terminals` = [{id public, code, name, type,
    detectedType, set, lastSeen}], `sets` = [{id, title}] ;
  - actions (avec `token` dans l'entrée, comme les actions du coordinateur) :
    `configureTerminal {id, name?, type|null, set|null, sound?}`, `forgetTerminal {id}`
    (`sound` : bips des pages autonomes, faux par défaut, §5.4).
  - Jeton statique : secret de la config de l'app ui-user, saisi une fois dans les réglages
    de ui-admin ; signature Ed25519 plus tard avec le service d'autorisation (§7).
- **Données** : SQLite de ui-user, table `terminals` (id public, hash du secret, name,
  type — null = auto —, detected_type, set — null = défaut —, sound, first_seen, last_seen).
  Pas dans la config orchestrateur (déclarative : chaque changement redéploierait ui-user).
  La sauvegarde de `ui-user.db` devient importante.
- **Types** : énumération fixe `watch`, `phone`, `tablet`, `wall-tablet`, `desktop`, `tv`,
  en `enum` dans le schéma de `configureTerminal` ; ui-admin lit le TD et traduit les libellés.
- **Écran ui-admin** : panneau dans la page de détail du Thing (`devices/[id]`) quand c'est
  le Thing des terminaux ; tableau nom, code, type (ou « auto : tablette »), set (ou « par
  défaut »), dernière connexion ; actions **Configurer** et **Oublier** (supprime la ligne :
  le terminal revient au set par défaut à sa prochaine visite). Dernier profil connecté non
  affiché.

### 5.6 Modèles « Hex » — page principale en nid d'abeille (en étude depuis le 2026-10-08)

Référence visuelle donnée par Cédric : grille d'hexagones sombres à liseré cyan lumineux,
icône + libellé, case « Ajouter » en pointillés, fond photo flouté (capture d'étude seulement,
jamais versionnée).
Seconde référence (2026-10-08) : **structure hiérarchique** — un hexagone central (logo),
un anneau de 6 grands hexagones (catégories, icône + titre), et autour de chacun une
**grappe de 3 petits hexagones satellites** (sous-éléments, texte seul) posés sur le côté
extérieur ; alternance plein / contour ; fond anthracite uni, une seule teinte (bleu canard).

Décidé le 2026-10-08 :
- **Famille de modèles statiques** (§5.0, §5.4) : ses propres modèles et éléments `hex-*` (Lit),
  pages attribuées par terminal (§5.5) ; mêmes garde-fous (aucun clignotement > 3 Hz, pas de piège clavier, `prefers-reduced-motion`).
- **Page principale dynamique et animée** : hexagones au centre, indicateurs autour.
- **Trois modes** sur la même page : **non connecté**, **connecté**, **admin**.
- **Contenu d'un hexagone : mixte, configurable** — section, pièce ou service, au choix ;
  **disposition par terminal** (point 1).
- **Non connecté** : indicateurs visibles, hexagones grisés (lecture seule), un hexagone
  « Se connecter » ouvre le pavé PIN.
- **Indicateurs** : heure / date / météo (owm, astral), contexte actif (manager-contexts),
  santé du système (Things hors ligne, alertes).

Proposition d'étude (à valider, rien de dessiné) :
- **Disposition hiérarchique** (seconde référence) : un hexagone central, un anneau de
  6 grands hexagones, des grappes de petits satellites (1 à 3) à l'extérieur de chacun.
  Le centre porte l'identité : « Se connecter » (non connecté), profil + contexte actif (connecté).
  Grand hexagone = section ou pièce ; satellites = ses services ou raccourcis (ex. Climat →
  Salon 21 °C, Chambre, Extérieur). Plus de 6 entrées : page suivante, pas de défilement.
- **Plein / contour porteur de sens** (pas décoratif) : plein = actif / allumé, contour =
  inactif ; toujours doublé par un texte ou un état accessible (WCAG 1.4.1).
- **Mode admin** = mode connecté + hexagones d'administration d'une couleur distincte
  (ex. magenta, comme le chauffage de la référence) : Appareils, Profils, Terminaux,
  Catalogue ; l'indicateur Santé devient détaillé.
- **Indicateurs** aux quatre coins (tablette, ordinateur) ou en bandeau haut/bas (téléphone).
- **Animations** (toutes sous `prefers-reduced-motion: no-preference`, sinon état final direct) :
  - entrée : hexagones qui apparaissent du centre vers l'extérieur, en spirale, décalés ;
  - changement de mode : les hexagones grisés « s'allument » de proche en proche depuis le
    centre à la connexion, les hexagones admin glissent depuis le bord ;
  - état vivant : liseré qui s'intensifie quand le service est actif (lumière allumée),
    respiration lente (> 2 s, loin des 3 Hz) pour une alerte ;
  - ouverture : l'hexagone s'agrandit en page de détail (View Transitions API, natif) ;
  - indicateurs : valeurs qui défilent jusqu'à la nouvelle valeur.
- **Technique** : formes en CSS (`clip-path: polygon`), animations CSS + View Transitions ;
  pas de canvas ni de bibliothèque d'animation tant que la fluidité suffit sur la tablette
  murale. Chaque hexagone est un `button` ou un lien ; ordre du DOM = ordre des anneaux.

Points à trancher :
1. ~~Configurable vs « fixé dans le code »~~ **Tranché le 2026-10-08 : par terminal.**
   Exception assumée au §5.4 (pages autonomes fixées dans le code). La disposition est la
   même pour tous les profils d'un terminal, donc connue **avant la connexion** : le mode
   non connecté montre la vraie grille grisée. Reste à préciser : stockage côté serveur lié
   à l'identifiant public du terminal (§5.5), disposition par défaut d'un terminal neuf,
   et qui modifie (admin seulement, sur le terminal lui-même et/ou depuis l'administration).
2. ~~Admin avant le lot 17~~ **Tranché le 2026-10-08 : mode admin reporté au lot 17.**
   D'ici là, deux modes seulement : non connecté et connecté. Le rôle `admin` sert seulement
   à modifier la disposition du terminal (proposé : sur le terminal, en mode édition ; non validé).
3. ~~Mode admin = rôle ou bascule~~ : reporté avec le mode admin (lot 17).
4. ~~Fond~~ **Tranché le 2026-10-08 : fond noir uni pour commencer** (photo ou fond animé
   éventuellement plus tard).
5. ~~Palette~~ **Tranché le 2026-10-08 : couleurs configurables**. Rôles de couleur : principale (actif plein / inactif contour),
   alerte, non connecté. Valeurs par défaut proposées : bleu canard, magenta, gris.
   Reste à préciser : par terminal (comme la disposition) ou par profil ; sélecteur libre
   (`<input type="color">`) ou nuancier ; garde de contraste sur le noir (3:1 pour les
   formes, 4,5:1 pour le texte, WCAG 1.4.11 / 1.4.3) — refus ou simple avertissement.
6. ~~Lien avec LCARS~~ : LCARS retiré du plan le 2026-10-08 (revu à part).
7. **Satellites toujours visibles ou déployés au choix** ? Toujours visibles = tout d'un
   coup d'œil, mais dense sur téléphone ; déployés = un appui sur un grand hexagone fait
   jaillir ses satellites (animation naturelle), les autres se replient.
8. **Satellites cliquables** : pilotage direct (appui = basculer la lumière) ou simple
   navigation vers le détail ?

**Raccordement de Hex à l'app (Cédric, 2026-10-18)** — le visuel est tranché dans la session
« Propositions design UI général » ; le Hex du 11 octobre (widgets, nid en Storybook, dépôt
`eria-ui-app-themes` jamais commité) passe au contrat actuel (THEMES.md : SDK 2, archive
signée, thème choisi par page) :
- **placement : une case choisie par élément** (coordonnées dans le nid, trous possibles),
  rangée dans les options Hex de l'élément ; **placée dans le nid lui-même en mode édition** :
  dans l'éditeur de la page, l'aperçu Hex devient éditable, les cases libres apparaissent en
  pointillés, on choisit un élément puis sa case (clic, ou flèches au clavier) ; le thème
  dessine et propose, l'app enregistre (contrat : la page type reçoit un mode édition et
  émet la case choisie) ;
- **catégorie et icône** : déduites de la capacité, modifiables par élément dans les réglages
  de l'éditeur (options d'élément déclarées par le thème) ;
- **centre, une fois connecté : se déconnecter**, après une confirmation qui appartient à
  l'app (le thème émet un événement, l'app demande et déconnecte) ; non connecté :
  `eria-signin` ; plus de modes « préférences » ni « admin » (le Menu de l'app les remplace) ;
- **aspect de départ : Nuit seulement** (fond noir, liserés lumineux), autonome (ne s'appuie
  plus sur les variables d'Ardoise) ; Jour plus tard ;
- à faire au lot de raccordement : manifeste SDK 2 (`pages` avec la page type du nid,
  `widgets` avec `accepts`, `aspects`, `options`), chemin `/_sdk/eria-widgets.js`, page type
  `hex-nest` (reçoit `elements`, `session`, `pages`, `options`), événement de déconnexion
  ajouté au contrat, archive signée par `pack-theme.sh` et déposée dans le dossier `themes`
  du serveur local, REPORT.md du thème mis à jour.

## 6. Comptes et rôles (v1)

- **Profil + PIN** : on choisit son profil, on tape un PIN. PIN haché argon2id.
- **Anti-force brute obligatoire** (PIN court) : délai croissant + verrouillage par profil
  après N échecs, journalisé.
- Sessions : cookie HttpOnly, durée normale (la tablette se reconnecte comme les autres).
- Rôles **provisoires** : `admin` (gère les profils), `member` (contrôle), `guest` (lecture).
  À supprimer quand le service d'autorisation existera.
- Amorçage : si aucun profil, le backend crée un admin à partir d'un PIN donné en config/CLI.

## 7. Sécurité : la limite assumée

Le contrôle d'accès de ui-user est un **contrôle d'usage**, pas une sécurité : les Things en
`nosec` restent pilotables directement sur le LAN. Décision : **les autorisations vivront dans
un service tiers**, appliquées par les Things eux-mêmes (ex. jetons bearer/OAuth2 vérifiés par
go-wot et rs-wot), pour empêcher le contournement de l'UI.

Préparation côté ui-user, sans rien construire d'avance : toutes les requêtes vers les Things
passent par **une seule fonction** du backend, où l'ajout du jeton de l'utilisateur se fera.

## 8. Plan d'implémentation

| Lot | Contenu | Fini quand |
|---|---|---|
| 1 | Backend : découverte mDNS, cache TD, filtrage des apps, détection capacités → services, `GET /api/services`, proxy PUT/POST | `curl /api/services` sur la machine de test liste les services du banc, sans aucun App Controller |
| 2 | Backend : multiplexeur WS (refcount, reconnexion amont, statut online) | 2 navigateurs observent la même propriété → 1 seule socket amont |
| 3 | Frontend : squelette SvelteKit, navigation, client TS, widgets génériques | On pilote une lumière de test au clavier et au doigt |
| 4 | Widgets de capacité (lumière, volet, garage, capteurs, trigger) + page de démo | Chaque widget passe axe-core et la revue clavier |
| 5 | Sections + écrans prédéfinis (Accueil, Lumières, Ouvrants, Climat, Modes) ; section Modes (manager-contexts) | Activer un mode depuis l'Accueil (« nuit » n'existe pas : testé avec « Invités ») |
| 6 | Comptes : profils, PIN, sessions, rôles, anti-force brute | Un invité ne peut pas écrire (testé) |
| 7 | Écrans personnalisés : SQLite, cartes service/section/titre, mode édition, ordre de la navigation | Un admin crée « Salon » (partagé) et un membre « Ma chambre » (personnel, invisible aux autres), au clavier |
| 8 | Déploiement **par l'orchestrateur** (catalogue eria) : dépôt `project-eria/ui-user`, release par tag, déploiement depuis ui-admin (nœud choisi au déploiement) | UI déployée depuis l'onglet Catalogue, joignable depuis le téléphone |
| 9 | A11y : REPORT.md, décisions, vérifications humaines | Statut PASS ou CONDITIONAL documenté |
| 10 | **Packs de widgets** : SDK publié par l'app (contrat de variables `--eria-*` élargi), packs ajoutables sans recompiler, choix par profil et par écran (§5.2) | Un pack d'exemple installé sur le serveur, choisi pour un écran ; capacité manquante → repli sur Standard ; Standard intact (axe 0 violation) |
| 11 | **Thèmes** prédéfinis (§5.3) : Ardoise + au moins un autre, clair/sombre chacun, réglage Auto/Clair/Sombre, choix par profil et par écran | Un écran en thème B sombre forcé ; contrastes de chaque thème dans REPORT.md ; axe 0 violation par thème |
| ~~12~~ | ~~**Types de pages** (§5.0, §5.4) : pages statiques (modèles, emplacements, contrôles adaptés aux droits) et configurables (dispositions + packs), attribution au terminal et au profil, widget navigation, page « terminal non configuré » ; **terminaux** (§5.5) ; première famille de modèles : Hex (§5.6), en étude~~ (remplacé le 2026-10-11) | — |
| 13 | **Renommage** (§2.1) : `src/ui-user` → `src/eria-ui-app` (frontend) + `src/eria-ui-server` (backend), dépôts GitHub, `eria-app.yml`, GoReleaser, CI | Les deux projets compilent et passent leurs tests sous leur nouveau nom |
| ~~14~~ | ~~**eria-ui-server** : plus de service web (fait au lot 13), jeton porteur au lieu du cookie, CORS limité à l'app, `GET /api/terminal` et identité de terminal fournie par l'app~~ (remplacé le 2026-10-11) | — |
| ~~15~~ | ~~**eria-ui-app** : Tauri 2, découverte du serveur (mDNS + saisie), jeton côté Rust, client branché sur l'adresse du serveur~~ (remplacé le 2026-10-11) | — |
| ~~16~~ | ~~**Packs signés** : signature Ed25519 (outil admin), vérification côté Rust, SDK embarqué dans l'app~~ (remplacé le 2026-10-11) | — |
| ~~17~~ | ~~**Administration** : reprise des fonctions d'ui-admin dans eria-ui-app (à planifier)~~ (remplacé le 2026-10-11) | — |
| 14 | **Serveur : canal et terminaux** — WebSocket unique (commandes, observations, événements, ressources ; erreurs typées, état « en cours ») ; jeton porteur au lieu du cookie (comptes provisoires, niveau 0-9) ; table `terminals` (identité fournie par l'app, type, thème, aspect, pages) ; contextes et Things masqués en SQLite | Un client de test pilote une lumière et reçoit ses valeurs par la seule WebSocket ; un terminal inconnu est enregistré |
| 15 | **Serveur : pages et ressources** — configurations de pages indépendantes du thème, attribuées au terminal ou au profil (remplacent les écrans) ; manifeste de ressources versionné, poussé en cours de session ; `can` par service, provisoire d'après le niveau du profil (en attendant `authz`) | Une page modifiée est poussée au terminal concerné ; `can` change avec le niveau |
| 16 | **App Tauri** — Tauri 2 (bureau ; Android écarté pour l'instant) ; client réseau en Rust (WebSocket, jeton, copie locale) ; découverte du serveur (mDNS + saisie) ; HTTP en développement seulement | L'app de bureau pilote un appareil du banc ; au redémarrage, l'interface s'affiche depuis la copie locale |
| 17 | **Thème Base** — SDK 2 (poignée via Rust, `accepts`, options à trois niveaux, événements) ; Base = widgets Standard + aspects Ardoise / Contraste + dispositions configurables ; pages rendues depuis leur configuration, widget navigation, page « terminal non configuré » ; édition des pages et attribution aux terminaux (admin) ; retrait des écrans prédéfinis, préférences de profil et packs ; REPORT.md | L'admin crée une page, l'attribue à un terminal, elle s'affiche dans Base ; gate a11y PASS |
| 18 | **Thèmes signés** — archive signée (clé de mise à jour), vérifiée en Rust, repli sur Base ; manifeste et options ; Hex premier thème servi ; Contour et Pastille retirés | Hex signé se charge sur un terminal ; archive modifiée refusée avec repli sur Base |
| 19 | **Intégration `auth`** (quand `auth` existe) — vrais jetons, `can` par `authz`, confirmation biométrique native, enrôlement des terminaux, propriétaire | Une action à confirmation demande la biométrie ; un refus d'`auth` grise le contrôle |
| 20a | **Explorateur de Things** (repris d'ui-admin, style Base, niveau 0) : tous les Things découverts, **masqués compris** (le masquage ne vaut que pour les services montrés aux personnes) ; ajout par adresse ; propriétés (lire, écrire), actions (formulaire tiré du schéma), événements, TD brute — le tout par le canal | L'admin invoque une action et suit un événement d'un Thing masqué depuis l'app |
| 20b | **Console du coordinateur** : nœuds (accepter, révoquer, étiquettes), apps par nœud (démarrer, arrêter, journaux), événements du coordinateur ; le jeton du coordinateur reste côté Rust, eria-ui-server le relaie sans le garder | L'admin lit le journal d'une app du banc depuis l'app |
| 20c | **Catalogue et déploiement** : catalogue, déployer / version / placement / configuration / retirer une app, appareils gérés et firmware ; puis **retrait d'ui-admin** | Une app du catalogue se déploie depuis eria-ui-app ; ui-admin supprimé |
| 21 | **Base avec shadcn-svelte** (décidé le 2026-10-16, après validation du design) : Tailwind + shadcn-svelte pour le cadre, la navigation, les formulaires, l'éditeur, les dialogues et l'administration ; widgets Lit gardés, habillés par les variables de shadcn ; aspects Ardoise / Contraste en thèmes de couleurs shadcn (clair, sombre, auto) | Écrans migrés selon le design validé ; widgets inchangés pour le SDK ; gate a11y PASS, axe 0 violation |
| 22 | **Raccordement de Hex** (décidé le 2026-10-18, §5.6) : contrat SDK 2, page type `hex-nest` (case par élément, placement dans le nid en mode édition), centre connexion / déconnexion, aspect Nuit, réglages d'élément du thème dans l'éditeur, liens vers les pages, archive signée | Une page Hex créée par l'assistant s'affiche sur un terminal, ses éléments se placent dans le nid ; axe 0 violation |

### Lot 1 — fait (2026-10-05)

- `backend/` : `registry.go` (mDNS, cache des TD, relecture 5 min, hors ligne après 35 s),
  `services.go` (détection par signature sur le catalogue eria-core + `Contexts`, sous-ensembles
  éliminés, libellé, lecture seule forcée hors `on`/`brightness`/`position`), `main.go`
  (`GET /api/services`, proxy GET/PUT/POST passant par `forward`, JSON validé, 64 Ko max).
- Masquage par motifs dans `config.yml` (`hide`) : App Controllers, agents, orchestrateur.
- Tests : `go test` sur 8 TD réels (`testdata/`).
- Banc : tourne à la main sur le Pi (`~/ui-user`, port 8090, `nohup`) → 52 services, 0 hors ligne.
- Non testé : les écritures réelles (PUT/POST) vers un Thing — maison en production.
- Limites connues : propriétés à `uriVariables` non relayées (501) ; TD lus un par un.

### Lot 2 — fait (2026-10-05)

- `hub.go` : `GET /api/ws` ; une WebSocket upstream par (Thing, propriété), partagée et
  comptée ; fermée au départ du dernier abonné ; reconnexion avec attente 1 s → 30 s (TD relu
  à chaque essai) ; valeur courante lue en HTTP à la connexion (go-wot n'envoie que les
  changements) et gardée en cache pour les abonnés tardifs ; ping/pong 30 s / 70 s des deux
  côtés ; `{thing, online}` et `{op:"things-changed"}` diffusés (scrutation du registre 5 s).
- Garde-fous : origine vérifiée (anti-CSWSH, défaut gorilla), message client ≤ 4 Ko,
  ≤ 500 observations par client, client trop lent déconnecté (jamais de blocage du hub).
- Test `hub_test.go` (faux Thing) : 2 clients → 1 socket amont, valeur initiale + cache,
  fermeture au dernier départ ; passe avec `-race`. Vérifié sur le banc avec la maison réelle.
- Dépendance ajoutée : `github.com/gorilla/websocket` v1.5.3 (déjà présente via go-wot).

### Lot 3 — fait (2026-10-05)

- `frontend/` : SvelteKit 3 (config passée à `sveltekit({ adapter })` dans `vite.config.ts` —
  plus de `svelte.config.js` —, alias `#lib/…` par `imports` de package.json, extensions
  explicites), SPA `adapter-static` écrite dans `../backend/web`, embarquée par `go:embed` et
  servie par le backend (repli sur `index.html`). Workspace pnpm propre (`pnpm-workspace.yaml`
  local : sinon pnpm rattache le paquet au workspace racine v3).
- Client `#lib/client/eria.ts` : poignées de Thing stables (pas de réabonnement au rendu),
  observations partagées et mises en cache côté navigateur, renvoyées après reconnexion.
- Widgets Lit génériques : `eria-switch` (APG switch), `eria-number` (curseur si borné, envoi
  au relâchement), `eria-value`, `eria-button` ; erreurs → évènement `eria-error` → alerte.
- Layout commun : lien d'évitement, barre du bas (téléphone) / rail (≥ 48rem), alertes et
  « reconnexion » en régions live, Paraglide FR/EN.
- Identité : ardoise jour/nuit, ambre réservé à « allumé », Atkinson Hyperlegible Next
  embarquée. Contrastes calculés : texte ≥ 5,6:1, bordures ≥ 3,5:1.
- Tests : Vitest (client : partage, cache, reconnexion, encodage ; formatage).
- Limites : libellés génériques = titres anglais des TD (« On/Off », « Toggle ») → lot 4 ;
  pas encore d'axe-core automatisé.
- Essai sur `lampeCAV` (accord de Cédric) par écriture de `on` : chaîne logicielle validée,
  mais **la lampe n'a pas été pilotée** (écriture = cache seulement, découvert au lot 4).

### Lot 4 — fait (2026-10-05)

- Widgets de capacité Lit (`widgets/capabilities.ts`) : `eria-light` (interrupteur APG via
  `toggle`, variateur via `fade`), `eria-shutter` (Ouvrir / Arrêter / Fermer, ouverture via
  `setPosition` ; position = % d'ouverture), `eria-garage` (confirmation par défaut, focus sur
  Annuler), `eria-trigger`, `eria-sensor` (toutes les mesures, direction du vent en mots).
- Variantes `tile` / `full` / `value` et tailles permises déclarées par capacité
  (`widgets/index.ts`, `catalog`) ; 1 × 1 réservé aux valeurs courtes ; mise en page par
  container queries (resserrée ≤ 12rem, empilée ≤ 9rem) ; grandes valeurs réduites selon leur
  longueur, unité plus petite.
- Dialogues natifs `<dialog>` (Détails, confirmation) : modaux, nommés, Échap, retour du focus
  vérifiés au clavier.
- Page `/demo` (hors navigation) : chaque widget × variante × taille, services réels ;
  45 cases, aucune ne déborde.
- axe-core 4.11 (WCAG 2.2 AA + best practices) : 0 violation sur `/demo` et `/`, clair et
  sombre. 6 « incomplets » contraste dans les cases 1 × 1 (fond non calculable) : couleurs =
  jetons mesurés (≥ 7:1).
- Backend : propriétés de capacité toutes en lecture seule.
- Pilotage réel validé : `lampeCAV` allumée (Espace) puis éteinte (clic) via `toggle` ; l'état
  revient du bus KNX (lu sur le Thing). Porte de garage : confirmation ouverte puis annulée,
  porte restée fermée.
- Reste : `fade` sans schéma d'entrée dans le TD (envoyé : nombre 0-100, non essayé en réel) ;
  `setPosition` non essayé en réel.

### Lot 5 — fait (2026-10-05)

> Renommé le 2026-10-08 : « Modes » → **« Contextes »** (ce sont les états possibles de la maison,
> pas des modes) : `contexts` dans la config, `GET /api/contexts`, `eria-contexts`, `/contexts`,
> propriété `contexts` des widgets. Le texte ci-dessous garde les anciens noms.

- Modes : manager-contexts ne publie pas de liste ; `modes` (id + libellé) dans `config.yml`
  du backend, `GET /api/modes` ; widget `eria-modes` (interrupteurs APG, `setContext` /
  `unsetContext`) qui montre aussi tout contexte actif hors liste (par son id), jamais les
  contextes du jour (lundi…, semaine / week-end). Liste par défaut : Absent, Invités,
  Canicule, Vacances.
- Sections (`#lib/sections.ts`, `#lib/Section.svelte`) : Modes, Lumières (tuiles), Ouvrants
  (tuiles), Climat (valeurs) ; grille de cartes commune (≥ 4 colonnes sur téléphone, lignes
  `minmax(5rem, auto)` qui grandissent si besoin, ordre visuel = ordre de lecture).
- Écrans prédéfinis : `/` Accueil (Modes + Climat), `/lights`, `/openings`, `/climate`,
  `/modes`, `/services` (« Tous ») ; titre de page unique par écran.
- Corrections : hub — un Thing pas encore découvert (backend redémarré) est accepté et suivi
  dès qu'il apparaît (test ajouté) ; transition limitée au halo (le fond et le texte changent
  ensemble : contraste jamais cassé) ; état sous le nom dans les cases ≤ 10,5rem.
- axe-core : 0 violation, 0 débordement sur les 6 écrans.
- Validé sur la maison (accord de Cédric) : « Invités » activé au clavier depuis l'Accueil puis
  désactivé à la souris ; état lu directement sur manager-contexts.
- Limites : barre de navigation téléphone en défilement horizontal (6 entrées texte, pas
  d'icônes) ; libellés « Weather » des mesures météo (renommage : lot 7).

### Lot 6 — fait (2026-10-06)

- Backend `auth.go` : SQLite (`modernc.org/sqlite`, Go pur, fichier `database:` de la config),
  tables `profiles` / `sessions`. PIN 4 à 8 chiffres haché argon2id (m=19 Mio, t=2, p=1).
  Verrouillage par profil après 5 erreurs : 1 min, puis double à chaque erreur (max 1 h),
  journalisé ; réponse 429 + `Retry-After`. Session : jeton aléatoire 256 bits (haché en base),
  cookie HttpOnly SameSite=Strict, 30 jours ; nouveau PIN ou suppression → sessions closes.
- `Protect` : tout `/api` exige une session sauf `GET /api/auth/profiles` et
  `POST /api/auth/login` ; invité = lecture seule (403 sur les commandes) ; `/api/profiles`
  réservé aux admins ; dernier admin ni supprimé ni rétrogradé. Anti-CSRF : toute écriture
  doit être en `application/json` (415 sinon) + SameSite=Strict.
- Premier admin : `UI_USER_ADMIN_PIN` (environnement, jamais en fichier de config ni en
  argument). Banc : PIN généré dans `~/ui-user/admin-pin` (600), à changer.
- Frontend : écran « Qui êtes-vous ? » (profils en boutons radio, PIN numérique, erreur et
  verrouillage annoncés et reliés au champ, focus rendu au champ) ; « Changer de profil »
  (rail ou haut de page sur téléphone) ; page **Profils** (admin) : ajout, nom, rôle, nouveau
  PIN, suppression ; widgets en lecture seule pour les invités, états restés lisibles.
- Pièges notés : Svelte met en minuscules les noms passés par spread aux éléments
  personnalisés, et prend `readonly` pour l'attribut HTML → propriété `viewonly`.
- Tests : `auth_test.go` (SQLite réelle : rôles, CSRF, verrouillage et déblocage, dernier
  admin, PIN changé, déconnexion). Essai navigateur en local (`localhost`, base `dev.db`,
  PIN de test dans `backend/dev.env`, ignoré par git) : connexion, erreur, verrouillage,
  invité, gestion des profils ; axe 0 violation (connexion, Profils, Lumières en invité).

### Lot 7 — fait (2026-10-06)

- Backend `screens.go` : table `screens` (owner NULL = partagé, `edit_role`, `position`,
  `version`, `layout` JSON) dans la même base ; `GET/POST /api/screens`,
  `PUT/DELETE /api/screens/{id}`. Partagé : créé et supprimé par un admin, modifiable à partir de
  `editRole` (admin par défaut, ouvrable aux membres ; seul un admin le change) ; personnel :
  invisible et intouchable par les autres (404). Enregistrement atomique d'un brouillon avec
  sa `version` : 409 si quelqu'un a enregistré entre-temps. Forme des cartes vérifiée
  (type, id, taille ≤ 4 × 8, ≤ 200 cartes) ; les services cités ne le sont pas (peuvent être
  hors ligne). Profil supprimé → ses écrans aussi. Tests : `screens_test.go`.
- Frontend : page **Écrans** (liste partagés / miens, création ; « partagé » réservé aux
  admins) ; écrans dans le menu après les prédéfinis ; `/screens/{id}` : grille commune
  (`.card-grid`), cartes service (widget avec réglages de la carte), section (bloc prédéfini
  pleine largeur), titre (`h2`) ; service absent → carte « Indisponible ».
- Mode modification : bouton « Modifier la page » si autorisé ; focus sur la barre de
  modification, annonce ; widgets `inert` ; par carte : Réglages (dialogue natif : affichage,
  taille permise, nom sur la carte, valeurs affichées, confirmation), Monter / Descendre
  (`aria-disabled` aux extrémités, le focus reste sur le bouton), Retirer ; Ajouter une carte
  (service par capacité, section, titre) ; titre, position dans le menu, rôle requis (admin) ;
  Enregistrer / Annuler (focus rendu) ; conflit expliqué avec « Recharger la page » ; garde
  avant de quitter avec un brouillon (`beforeNavigate`).
- Vérifié en local (admin de test) : création, 4 cartes ajoutées, réglage, déplacement,
  enregistrement (version 2), conflit, garde de sortie, annulation ; axe 0 violation en
  affichage, en modification et dialogue ouvert ; aucun débordement mesuré. Capture d'écran
  non faite (volet navigateur masqué).
- Limites : carte titre haute d'une ligne de grille (5rem) ; menu de plus en plus long sur
  téléphone (défilement horizontal).

### Lot 8 — prêt (2026-10-06), déploiement à faire par Cédric

- Décision : déployer par le coordinateur (catalogue, DESIGN §12) plutôt qu'un service systemd à
  la main ; publication par **dépôt GitHub + CI** ; nœud choisi au déploiement. Constat : le
  coordinateur de production gère Core1, Core3 et garage — pas le Pi du banc (agent non rattaché).
- `eria-app.yml` (kind `service`, base dans `{data}/ui-user.db` via `UI_USER_DATABASE`, santé
  `GET /api/health` publique, modèle de config sans secret avec `adminPin` à remplir).
- Backend : `adminPin` dans la config (canal à secrets du déploiement, utilisé seulement sans
  profil), `UI_USER_DATABASE`, `/api/health`. Module `github.com/project-eria/ui-user`.
- CI propre au dépôt (`.github/workflows/release.yml` + `.goreleaser.yaml`) : la CI partagée
  attend un module Go à la racine et pas de frontend. Tests front et back, puis GoReleaser :
  mêmes assets que les autres apps (binaires bruts, `eria-app.yml`, `checksums.txt`).
  `.gitignore` racine (build `backend/web/` jamais commité, `.gitkeep` gardé pour `go:embed`).
- Vérifié : release à blanc (`goreleaser --snapshot`) sur une copie git temporaire ; binaire
  arm64 lancé sur le Pi comme par l'agent (dossier de données, config avec `adminPin`) :
  santé 204, page 200, admin créé, version injectée.
- À faire (Cédric) : créer `project-eria/ui-user`, y pousser `src/ui-user`, taguer `v0.1.0`,
  « Rafraîchir » le catalogue, déployer en **épinglant un nœud**. Si c'est le Pi : arrêter
  d'abord l'instance lancée à la main (port 8090) et rattacher son agent au coordinateur.

### Lot 9 — fait (2026-10-06), statut CONDITIONAL

- `REPORT.md` et `A11Y-DECISIONS.md` créés depuis les gabarits A11Y.md 2.2.0 (pas
  d'`EXCEPTIONS.md` : aucun écart accepté). Profil Standard (AA), cibles 44 px.
- Contrôles : axe-core 4.11 (+ `label-content-name-mismatch`, règles expérimentales) 0 violation
  sur 9 écrans, clair et sombre, mode modification et dialogues ; reflow 320 px, texte 200 %,
  espacement du texte (SC 1.4.12, jusque dans les shadow roots) ; contrastes recalculés avec
  `contrast-check.py` (26 paires) ; contrôle statique `verify-a11y.py` PASS (Python 3.13 via
  nix ; à lancer **après** le build : le build régénère `src/lib/paraglide`).
- Vérification **fresh-context** par un sous-agent neuf : a trouvé 2 vrais défauts (focus perdu
  entre dialogues, 2e Échap perdant des réglages) + 3 mineurs ; corrigés et revérifiés.
- Autres corrections : réglages non appliqués protégés à l'Échap ; noms jamais tronqués ;
  valeurs longues coupées ; rail défilant ; focus initial des Détails sur le titre ; état
  inconnu non opérable ; régions live toujours présentes ; soulignement de page courante en
  encre (l'ambre ne veut dire qu'« allumé ») ; `outline: none` retiré.
- **Reste (Cédric)** : VoiceOver + Safari (macOS, iOS), Contrôle vocal, couleurs forcées —
  scénarios listés dans REPORT.md §3. Statut PASS seulement après.

### Lot 10 — fait (2026-10-06)

- Backend `packs.go` : lecture des dossiers `packs/<id>/` à chaque requête (pas de
  redémarrage), validation (`id` = dossier, `sdk: 1`, balises préfixées `<id>-`, `entry` et
  `report` dans le dossier, tailles 1-4 × 1-8) ; un pack invalide est listé avec sa raison ;
  `GET /api/packs` (session), fichiers sous `/packs/` (`os.DirFS` : pas de sortie du dossier,
  `nosniff`, `no-cache`). Pack par profil (`PUT /api/me`, tous rôles) et par écran ; colonnes
  ajoutées par migration. `packs:` / `UI_USER_PACKS` (`{data}/packs` via l'orchestrateur).
- Frontend : SDK `/sdk/eria-widgets.js` (build Vite séparé, URL stable : Lit, `EriaWidget`,
  widgets Standard à étendre, formatage, textes localisés) ; résolution pure
  `widgets/catalog.ts` (`resolve` : pack, sinon Standard ; la confirmation reste celle de
  Standard) ; chargement à l'exécution (`#lib/packs.ts`, `import()` dynamique, balises
  vérifiées) ; Standard affiché en attendant et en cas d'échec, avec message. Page
  **Préférences** (choix du pack ; admins : packs installés et leur état) ; choix du pack dans
  la barre de modification d'un écran.
- Contrat de variables `--eria-*` élargi (police, marges, écart, focus, halo) : base des thèmes.
- Exemple `packs-examples/contour/` (lampes en bouton rond cerclé, JS pur, sans build) ;
  contrat documenté dans `PACKS.md`.
- Vérifié : tests Go (validation, sortie du dossier refusée, préférence) et Vitest (résolution,
  repli) ; en local : Contour choisi → 29 lampes en `contour-light`, volets en Standard ; écran
  forcé en Standard ; pack cassé → Standard + message ; axe 0 violation sur 7 écrans ; gate PASS.
- Limites : SDK non minifié (Vite ne minifie pas le format ES en bibliothèque ; 21 ko gzip) ;
  Lit présent deux fois (app + SDK) ; tailles d'une carte gardées si on change de pack ;
  pas de téléversement depuis l'UI (dépôt de fichiers) ; les packs ne redessinent pas les
  sections. Dossier de test `packs-examples/casse/` à supprimer (suppression bloquée).

### Lot 11 — fait (2026-10-06)

- Thèmes livrés : **Ardoise** (défaut, AA) et **Contraste** (« Contraste élevé » : texte
  ≥ 7:1, focus 4 px, sans halo, angles plus nets), chacun clair et sombre. Valeurs des
  variables `--eria-*` dans `app.css`, choisies par `<html data-theme data-scheme>` ;
  `data-scheme` : auto (système) / light / dark.
- Choix par profil (Préférences : thème, clair/sombre, pack) et par écran (barre de
  modification) ; `PUT /api/me` ne change que les champs envoyés ; validation côté backend
  (`themes.go`) ; colonnes `theme`, `scheme` ajoutées par migration. Le thème d'un écran
  s'applique à toute la page pendant qu'il est affiché.
- Dernier thème mémorisé dans le navigateur et appliqué avant le premier affichage (pas de
  flash d'un autre thème au chargement).
- Vérifié : tests Go et Vitest ; parcours réel (Préférences → Contraste sombre ; écran
  « Salon » forcé Ardoise clair ; retour au choix du profil) ; axe 0 violation sur 6 écrans ×
  4 combinaisons ; 20 paires de contraste ajoutées à REPORT.md, recalculées par le gate (PASS).
- Limite : pas d'aperçu du thème pendant la modification d'un écran (appliqué à
  l'enregistrement).

### Lot 13 — fait (2026-10-08), dépôts GitHub à créer par Cédric

- Deux dépôts git locaux, clonés de `src/ui-user` (historique conservé dans les deux) :
  - `src/eria-ui-server` : module Go à la racine (`github.com/project-eria/eria-ui-server`),
    binaire et `eria-app.yml` `eria-ui-server`, base `eria-ui-server.db`, variables
    `ERIA_UI_SERVER_DATABASE` / `_PACKS` / `_ADMIN_PIN`. **N'embarque plus l'interface** (avancé
    du lot 14 : le frontend n'est plus dans ce dépôt) ; sert l'API, le WebSocket et les packs.
    Release par le workflow partagé `project-eria/workflows` (plus de `.goreleaser.yaml` propre).
  - `src/eria-ui-app` : le frontend à la racine (`eria-ui-app`), build dans `build/` ; le SDK
    des packs est construit dans `static/sdk/` et servi par l'app (`pnpm dev` et `pnpm build`) ;
    `pnpm dev` relaie `/api` et `/packs` vers le serveur (`ERIA_UI_SERVER`, banc par défaut).
    PLAN, PACKS, REPORT, A11Y-DECISIONS et les packs d'exemple sont ici. Pas de CI avant Tauri (lot 15).
- Vérifié : `go vet` + `go test` (serveur) ; `pnpm check`, `pnpm test`, `pnpm build` (app) ;
  `pnpm dev` contre le banc (page, SDK, pack Pastille, `/api/health`) ; gate a11y PASS.
- Le banc tourne toujours l'ancien binaire `ui-user` (compatible avec `pnpm dev`).
- `src/ui-user` est conservé tel quel, à supprimer par Cédric une fois les dépôts poussés.
- Reste (Cédric) : créer `project-eria/eria-ui-server` et `project-eria/eria-ui-app` sur
  GitHub et y pousser `main`.

### Lot 14 — fait (2026-10-16), essai réel sur le banc à faire

Dans eria-ui-server (protocole détaillé dans son README) :
- **Canal unique `/api/ws`** : poignée de main avec `X-Eria-Terminal` (secret généré par
  l'app, obligatoire) et `Authorization: Bearer` ; requêtes `{id, op, …}` → une réponse
  `{id, result}` ou `{id, error: {type, message}}` (types `offline`, `refused`, `timeout`,
  `invalid`, **`failed`** — ajouté pour un Thing qui répond en erreur 5xx) ; jusqu'à 16
  requêtes en parallèle par connexion. Poussés : `welcome`, `value`, `event`, `online`,
  `things-changed`, `contexts-changed`, `terminal`.
- **Commandes** (`read`, `write`, `invoke`), **observations** et **événements WoT**
  (`subscribe`, multiplexés comme les propriétés, jamais rejoués) ; routes HTTP des Things,
  `/api/services` et `/api/contexts` supprimées.
- **Jeton porteur** : connexion par PIN dans le canal (`login` → jeton, renvoyé à la
  reconnexion), plus de cookie ni de garde CSRF ; les routes HTTP restantes (profils, écrans,
  préférences) prennent le même jeton. **Niveaux provisoires** dérivés des rôles : admin 0,
  membre 1, invité 9 (= non connecté) ; non connecté ou niveau 9 : lecture seule.
- **Terminaux** : table `terminals` (id public, hash du secret, nom, type, type détecté,
  thème, aspect, pages), code court = 6 premiers caractères de l'id public ; enregistrement à
  la première connexion ; `reportType`, et pour le niveau 0 `terminals`,
  `configureTerminal` (le terminal concerné reçoit `terminal`), `forgetTerminal`
  (déconnecte le terminal).
- **Contextes et Things masqués en SQLite**, copiés de `config.yml` au premier démarrage ;
  `setContexts`, `setHidden` (le registre oublie aussitôt les Things masqués).
- Vérifié : `go vet`, `go test -race` (5 passages) — canal, terminaux, connexion, erreurs
  typées, observation partagée, événements, administration, déconnexion d'un terminal oublié.
- **Non vérifié** : pilotage d'une vraie lumière du banc par le canal (mDNS bloqué depuis
  l'environnement de Claude, écriture sur le Pi refusée). **L'interface actuelle d'eria-ui-app
  ne fonctionne plus avec ce serveur** (HTTP et cookie) jusqu'aux lots 16-17.

### Lot 15 — fait (2026-10-16)

Dans eria-ui-server :
- **Pages** (remplacent les écrans, table `screens` supprimée) : `{id, title, shared, version,
  elements, options}`, éléments typés validés (`service`, `property`, `action`, `event`,
  `app` ; ids uniques ; options = objets). Pages **partagées** faites par le niveau 0 et
  attribuées aux terminaux (seules attribuables) ; pages **personnelles** de chaque profil
  (niveau < 9), qui le suivent partout. Conflit de version refusé. Supprimer une page la
  retire des terminaux. Opérations `page`, `pages`, `savePage`, `deletePage`.
- **Manifeste de ressources** poussé (`resources {theme, aspect, pages: [{id, version}]}`) :
  après `welcome`, à la connexion / déconnexion d'un profil, à chaque page enregistrée ou
  supprimée et à chaque configuration du terminal. Pages du terminal d'abord, puis celles du
  profil.
- **`can` par service** et par connexion (`read`, `write`, `invoke`), provisoire : lecture
  pour tous, commandes en dessous du niveau 9.
- Vérifié : `go vet`, `go test -race` (3 passages) — validation, visibilité, droits
  d'édition, versions, nettoyage des terminaux, manifeste, poussée au terminal concerné,
  `can` selon le niveau.

### Lot 16 — fait (2026-10-16), bureau seulement

- **eria-ui-server** : s'annonce en mDNS (`_eria-ui._tcp`, `announce.go`) ; gestion des
  profils passée dans le canal (`adminProfiles`, `createProfile`, `updateProfile`,
  `deleteProfile`, niveau 0), routes HTTP des profils supprimées.
- **eria-ui-app / `src-tauri/`** (Tauri 2.12, Rust 2024) :
  - `channel.rs` : la WebSocket unique, en-têtes `X-Eria-Terminal` et `Authorization` ;
    reconnexion avec attente croissante (1 s → 30 s) ; requêtes numérotées, réponse ou
    `timeout` (20 s) / `offline` ; **le jeton reste côté Rust** (retiré de la réponse de
    `login`, effacé à `logout` ou si `welcome` dit « personne ») ; pushs relayés à
    l'interface (`eria://push`, `eria://connection`).
  - **Copie locale** : services, profil et ressources (pages téléchargées seulement si leur
    version a changé, `eria://resources`), relus au démarrage (`cached`).
  - `store.rs` : adresse du serveur, secret du terminal (128 bits), jeton — fichier lisible
    par l'utilisateur seul (trousseau du système au lot 19) ; changer de serveur oublie
    jeton et copie.
  - `discovery.rs` : recherche mDNS (`mdns-sd`, compatible Android).
  - **HTTP en développement seulement** (`ws_url` refuse `http://` en build publié).
  - CSP stricte (`connect-src ipc:` : l'interface ne peut joindre aucun serveur).
- **Interface** : client réécrit sur les commandes Tauri (erreurs `OpError` typées) ; écran
  **Choisir le serveur** (trouvés + saisie ; **un seul serveur trouvé et aucun choisi →
  connexion automatique**, sauf après « Changer de serveur ») ; état *Connexion au serveur…* avec *Changer de
  serveur* ; affichage immédiat depuis la copie locale. Packs, préférences et écrans
  personnalisés désactivés en attendant les lots 17-18.
- Vérifié : `cargo test` / `clippy` ; `pnpm check`, 8 tests Vitest, build ; app de bureau
  lancée contre un eria-ui-server local : terminal enregistré, accueil reçu, copie locale
  écrite. Gate a11y PASS (2 avertissements hors lot).
- **Essayé par Cédric le 2026-10-16** : app de bureau contre un eria-ui-server lancé sur le Mac
  (Things réels du banc, annonce mDNS) — connexion et **ouverture d'un volet réel** : ça fonctionne. Ajouté après l'essai : message
  « serveur incompatible » quand la poignée de main est refusée (ex. ancien `ui-user` du Pi,
  401), et connexion automatique au seul serveur trouvé.
- **Pas d'app Android pour l'instant** (décidé le 2026-10-16) : bureau seulement.
  **Serveur en local sur le Mac pendant le développement** ; déploiement d'eria-ui-server (et
  de l'app) sur le banc **en tout dernier** (décidé le 2026-10-16).

### Lot 17 — fait (2026-10-16)

- **Serveur** : packs (`packs.go`), préférences de profil (pack / thème / schéma, `/api/me`) et
  garde HTTP supprimés ; HTTP ne sert plus que `/api/health`. Variable `ERIA_UI_SERVER_PACKS` et
  clé `packs` retirées.
- **App (Rust)** : le terminal (code court, réglages) est gardé dans la copie locale.
- **Thème Base** (interface) :
  - **plus d'écrans prédéfinis, de préférences de profil ni de packs** (code et routes supprimés) ;
  - **navigation** = pages du terminal puis du profil (ressources poussées), liens Pages pour
    les profils connectés, Terminaux et Profils pour le niveau 0 ;
  - **pages visibles avant connexion** (lecture seule) ; « Se connecter » dans le cadre ;
  - **vue de page** (`/page/[id]`) : grille (tailles) ou colonnes (`options.base.layout`) ;
    éléments `service` (widget de capacité), `property` / `action` (widgets génériques),
    `app: navigation` (liste des pages) ; cible absente → « Introuvable sur le réseau » ; type
    non pris en charge (`event`, autre `app`) → « Non affiché par ce thème » ;
  - **éditeur** repris de celui des écrans : ajout de services, réglages par élément sous
    `options.base` (variante, taille, lectures, confirmation) + libellé et masquage ; conflit
    de version → recharger ; création depuis **Pages**, ouverte directement en édition ;
  - **Terminaux** (niveau 0) : nom, type (auto = type détecté, signalé par l'app selon
    l'écran), aspect, pages partagées attribuées et leur ordre ; oublier un terminal ;
  - **page « Terminal non configuré »** avec le code court ;
  - **aspects** de Base : Ardoise et Contraste × auto / clair / sombre, par terminal ;
  - **`can`** : widget en lecture seule quand le service n'autorise ni action ni écriture.
- Vérifié : `go test -race` (serveur), `cargo clippy`, `pnpm check`, 10 tests Vitest, build,
  gate a11y PASS (2 avertissements hors lot).
- **Essayé par Cédric le 2026-10-16** dans l'app : ça fonctionne (création d'une page,
  attribution au terminal, affichage). Reste un passage axe / VoiceOver sur les nouveaux écrans.
- Limites (`ponytail`) : `can` est tout ou rien (pas encore de variateur réduit à un
  interrupteur sans `fade`) ; l'éditeur n'ajoute que des services (pas encore de propriété,
  d'action ou d'événement seuls) ; les événements ne sont pas affichés par Base.

### Lot 18 — fait (2026-10-16)

- **Thème = archive signée** : `scripts/pack-theme.sh` produit `<id>.tar` + `<id>.tar.sig`
  (signature minisign de `tauri signer`, clé de mise à jour). Contrat : [THEMES.md](THEMES.md)
  (remplace PACKS.md).
- **Clés** (`src-tauri/keys/`) : **clé de test** sans mot de passe, versionnée, acceptée par
  les builds de développement seulement ; **clé de mise à jour** générée par Cédric le 2026-10-16
  (`pnpm tauri signer generate -w ~/.tauri/eria.key`, id `FFEFB02551C150E5` depuis le 2026-11-13, la clé `1A35D5889AD48DDA` du 2026-10-16 ayant perdu son mot de passe) : privée dans
  `~/.tauri/eria.key` sur son Mac (jamais dans un dépôt, copie au coffre), publique copiée dans
  `src-tauri/keys/themes.key.pub` — les builds publiés n'acceptent qu'elle
  (`src-tauri/keys/README.md`).
- **eria-ui-server** : dossier `themes` (`ERIA_UI_SERVER_THEMES`, `{data}/themes`) ; ops
  `themes` (niveau 0 : id, nom, version, aspects, rapport ou non, erreur) et `theme`
  (archive + signature, pour tous) ; le manifeste de ressources donne le `themeHash` de
  l'archive ; un terminal ne peut recevoir qu'un thème lisible.
- **App (Rust, `themes.rs`)** : vérifie la signature (clés acceptées selon le build),
  décompresse en mémoire (chemins sûrs, 16 Mo max), vérifie `theme.json` (id, `sdk` 2, entrée,
  balises préfixées, CSS des aspects) ; copie locale **revérifiée à chaque chargement** ; sert
  les fichiers et le SDK (embarqué dans le binaire) par le protocole **`theme://`** ; refus → Base
  + raison (`themeError`).
- **Interface** : import du module du thème, aspect (`<link>`), **page type au plus près du type
  de terminal**, widget de chaque élément d'après `accepts` (ou forcé), options avec valeurs par
  défaut, événements `eria-navigate` / `eria-signin` ; la page du thème occupe toute la fenêtre ;
  l'édition, la connexion et l'administration restent en Base. *Terminaux* : choix du thème
  (Base, thèmes du serveur, « non vérifié » sans REPORT, illisible désactivé) et de ses aspects.
  CSP ouverte au seul protocole `theme:` pour scripts, styles, images et polices.
- **SDK 2** : `widget(element)`, widgets génériques exportés, `sdkVersion` 2.
- **Thème technique `minimal`** (`themes-examples/minimal/`) : test du contrat, pas un design.
  **Hex** viendra après ses séances de design. **Contour et Pastille supprimés**.
- Vérifié : `go test -race` ; `cargo test` (thème signé accepté, archive altérée / id faux /
  signature fausse refusés, copie locale revérifiée), clippy ; 13 tests Vitest (version de page,
  `accepts`, éléments) ; `pnpm check`, build.
- **Essayé par Cédric le 2026-10-16** dans l'app : thème « Minimal » choisi pour un terminal et
  affiché ; archive altérée → refus et retour à Base. Ça fonctionne.

### Lot 20 — planifié (2026-10-16)

Reprise d'ui-admin (explorateur de Things, console du coordinateur, catalogue et déploiement ;
terminaux et profils sont déjà dans l'app) **en attendant le mode admin d'AUTH-DESIGN**
(poste admin enrôlé, biométrie, tunnel vers le coordinateur — lot 19) :
- **Tout passe par eria-ui-server** (canal unique), opérations réservées au niveau 0 ; le
  **jeton du coordinateur reste côté Rust** et le serveur le relaie sans le garder.
- **Things masqués visibles pour l'admin** dans l'explorateur.
- **Interface réécrite dans le style de Base** (pas de shadcn-svelte) ; logique reprise
  (catalogue et semver, formulaire tiré d'un schéma).
- **Sous-lots** 20a (explorateur), 20b (console du coordinateur), 20c (catalogue, déploiement,
  firmware, retrait d'ui-admin).

### Lot 20a — fait (2026-10-16)

- **eria-ui-server** : le registre **garde les Things masqués** (exclus des services ; toute
  opération sur eux réservée au niveau 0) ; **Things ajoutés par adresse** (URL du TD, ou hôte
  puis `/.well-known/wot`), gardés en SQLite et relus toutes les 10 s ; ops `things`, `td`,
  `addThing`, `forgetThing` (niveau 0) ; l'admin écrit toute propriété que le TD permet
  d'écrire (les personnes, seulement ce que les services montrent).
- **eria-ui-app** : *Appareils* (niveau 0) — liste (état en clair : en ligne, masqué, ajouté par
  adresse), ajout par adresse ; page d'un appareil : propriétés (lire, suivre, écrire), actions
  (entrée tirée du schéma : champs natifs, JSON sinon), événements (suivre, journal), TD brute.
  Client : `subscribe` aux événements, renvoyé à chaque reconnexion.
- Vérifié : `go test -race` (Things masqués, explorateur, ajout / oubli par adresse) ; `pnpm check`,
  13 tests, build.
- **Essayé par Cédric le 2026-10-16** : ça fonctionne. L'essai a révélé un enfermement : sur un
  terminal en thème, rien ne menait plus à l'administration → bouton **« Menu de l'app »**,
  propre à l'app et toujours présent sur une page de thème pour une personne connectée (vers
  Pages, en Base) ; ajouté au contrat (THEMES.md).

### Lot 20b — fait (2026-10-16)

- **eria-ui-server** : op `coordinatorAction {name, value, token}` (niveau 0) — action du coordinateur
  (`coordinator:` dans la config, défaut `urn:eria:coordinator:1`) avec le jeton **ajouté à l'entrée et
  jamais gardé** ; op `coordinator` (id, trouvé, en ligne). Les propriétés du coordinateur se lisent par
  `read` (Thing masqué, niveau 0).
- **App (Rust)** : jeton du coordinateur gardé côté Rust (`set_coordinator_token`, `has_coordinator_token`),
  ajouté aux requêtes `coordinatorAction` ; l'interface ne le voit jamais.
- **Interface** : *Orchestration* (niveau 0) — jeton, nœuds (accepter, révoquer, étiquettes ;
  `os:` / `arch:` en lecture), apps par nœud (démarrer, arrêter, journal filtrable),
  événements du coordinateur ; relu toutes les 5 s.
- Vérifié : `go test -race` (relais avec jeton, sans jeton refusé, action inconnue), clippy,
  `pnpm check`, 13 tests, build. **Essayé par Cédric le 2026-10-16** contre le coordinateur du banc :
  ça fonctionne.

### Lot 20c — fait (2026-10-16)

- Logique du catalogue reprise d'ui-admin (`src/lib/coordinator/catalog.ts` : semver, dernière
  stable, placements, statut, compatibilité des nœuds, `<à remplir>`) avec ses tests ;
  accès au coordinateur factorisé (`coordinator.svelte.ts` : relecture toutes les 5 s, partagée entre les
  écrans, actions).
- *Catalogue* (niveau 0) : apps publiées, état (non déployée / déployée / mise à jour), nœuds
  qui la font tourner, panneau de déploiement (version, placement : étiquettes du paquet, en
  plus, ou nœud précis ; nœuds possibles et raison ; configuration, avec blocage tant qu'un
  `<à remplir>` reste ; changer version / placement / configuration, retirer).
- *Orchestration* : **appareils gérés** (accepter, déployer un firmware, le retirer, acquitter
  un échec, étiquettes).
- Vérifié : `pnpm check`, 19 tests (dont ceux du catalogue), build. **Essayé par Cédric le
  2026-10-16** : ça fonctionne.
- **ui-admin retiré le 2026-10-16** : ses dernières modifications commitées (port de dev 1430,
  lockfile, `pnpm-workspace.yaml`), tout son historique (14 commits, sans remote) sauvegardé
  et vérifié dans `v3/archives/ui-admin-2026-10-16.bundle` (`git clone <bundle>` pour le
  retrouver), puis `src/ui-admin` supprimé.

### Lot 21 — fait (2026-10-16), à essayer par Cédric

**Retour sur la décision du lot 20** (« style de Base, sans shadcn-svelte ») : Base passe à
**shadcn-svelte**.
- **Portée** : cadre, navigation, formulaires, éditeur de page, dialogues et écrans
  d'administration. Les **widgets restent en Lit** (shadow DOM, que Tailwind n'atteint pas)
  et prennent les couleurs, rayons et typographie de shadcn par ses **variables CSS** : le SDK
  et les thèmes signés ne changent pas.
- **Aspects** : Ardoise et Contraste deviennent des **thèmes de couleurs shadcn** (variables
  `background`, `foreground`, `primary`… en clair et en sombre, réglage auto) ; Contraste reste
  l'aspect à fort contraste ; l'ambre reste réservé à « allumé ».
- **Démarche** : **design d'abord** — propositions de la session « Propositions design UI
  général » (artefact « Refonte de Base »), validées par Cédric écran par écran — puis le lot
  technique. Aucune maquette ni code sans l'accord de Cédric.
- Accessibilité : les composants shadcn / bits-ui restent soumis à A11Y.md (vérifier focus,
  noms accessibles, contrastes de chaque aspect, `forced-colors`).
- **Décisions de design** (Cédric, 2026-10-16, via la session « Propositions design UI
  général », artefact « Refonte de Base » v3-v5) :
  1. police **Atkinson Hyperlegible Next** conservée ;
  2. contrôles de **36 px sur ordinateur**, 44 px sur tablette et tablette murale — écart au
     profil Standard du projet (cibles de 44 × 44 px, REPORT.md) : **à consigner dans
     `EXCEPTIONS.md`** au moment du lot (WCAG 2.2 AA 2.5.8 n'exige que 24 px) ;
  3. détail d'un terminal dans un **panneau qui glisse par-dessus le tableau (Sheet)** ;
  4. PIN en **InputOTP masqué** avec pavé sur tablette, sous réserve des tests a11y (repli :
     champ mot de passe) ;
  5. **palette de commandes** dans l'éditeur (ajouter une propriété, une action ou un événement
     seuls) et **widget Lit « Journal »** (événements) dans le lot 21 ;
  6. ordre : variables des aspects et cadre → Terminaux et Orchestration → page et éditeur →
     écrans avant connexion → Appareils, Catalogue, Profils.
- **Design validé par Cédric le 2026-10-16** : les 13 écrans de l'artefact « Refonte de Base »
  (version 20), tels que dessinés, avec §5.000. Précisions :
  - connexion : bouton « Valider » gardé (pas de validation au dernier chiffre), dernier profil
    non présélectionné ;
  - « Terminal non configuré » devient **« Aucune page »** (premier démarrage) ; le code du
    terminal reste lisible sans connexion (pied de la barre latérale en Base, Menu de l'app
    sur un autre thème) ;
  - Terminaux : Sheet avec le nom et le type seulement ;
  - **Profils : niveaux 0 à 9** au lieu des rôles (seuls 0, 5 et 9 sont nommés pour l'instant),
    Dialog central ; le dernier niveau 0 ne peut être ni supprimé ni rétrogradé — change le
    serveur (rôles provisoires → niveau stocké) ;
  - éditeur : thème, aspect et layout en badges non modifiables, palette limitée au thème, liste
    ordonnée avec aperçu pour une page dans un autre thème ;
  - Pages : dans Administration, assistant Thème → Aspect → Layout → Titre.
  Lot technique lancé par Cédric le 2026-10-16.
- **Réalisé** (2026-10-16) :
  - Tailwind 4 + shadcn-svelte 1.7 (`components.json` écrit à la main avec les alias `#lib`,
    33 composants dans `src/lib/components/ui`) ; hauteurs des contrôles par variables
    (`--control-h` : 36 px, 44 px sous `html[data-touch]` sur montre, téléphone, tablette et
    tablette murale) ; anneaux de focus à pleine opacité et bordures des boutons « outline »
    en `--input` (3:1) ;
  - `app.css` : Ardoise et Contraste en variables shadcn (clair `:root`, sombre `.dark`,
    palette `data-theme`) + `--lit`, `--success`, `--warning` ; les `--eria-*` deviennent des
    alias lus par les widgets Lit ; texte de 16 px (text-sm = 1rem) ;
  - **§5.000 côté serveur** : niveaux 0-9 stockés (migration des rôles admin → 0,
    member → 5, guest → 9 ; dernier niveau 0 protégé), dernière connexion, pages sans
    propriétaire avec thème / aspect / layout fixés à la création (création et modification
    au niveau 0), manifeste `resources` avec la liste des thèmes utilisés, terminaux réduits
    au nom et au type avec l'état en ligne ;
  - **thèmes multiples côté Rust** : chaque thème utilisé par une page est téléchargé,
    vérifié (minisign) et servi sous `theme://<id>/…` ; erreurs par thème affichées ;
  - cadre (Sidebar « Maison » / « Administration », Breadcrumb, pastille de connexion, menu du
    profil, code du terminal en pied, barre du bas sur fenêtre étroite) ; l'aspect suit la
    page affichée ;
  - écrans réécrits selon l'artefact : Terminaux, Orchestration, page (Alert « N éléments ne
    peuvent pas être affichés », cartes indisponibles en pointillé) et éditeur (barre
    d'outils, badges, Réglages ↑ ↓, palette Command limitée au thème de la page, réglages en
    Sheet appliqués en direct, liste ordonnée + Aperçu pour un autre thème, suppression par
    AlertDialog), Pages + assistant, choix du serveur, « Aucune page », connexion (tuiles,
    InputOTP masqué, pavé sur écran tactile, « Valider »), Appareils, fiche appareil,
    Catalogue, Profils ;
  - widget Lit **`eria-journal`** (dernières occurrences d'un événement) ; `ThingHandle`
    gagne `subscribe` ;
  - pages types d'un thème : champ `layout` (THEMES.md), la version la plus proche est
    choisie parmi celles du layout de la page.
- Vérifié : `pnpm check` (0 erreur), 20 tests, build, `go test -race`, `cargo clippy` /
  `cargo test`, contrôle statique A11Y. **Non vérifié rendu** (fenêtre Tauri) : axe, clavier,
  VoiceOver — REPORT.md note 14.
- Retouches après l'essai de Cédric (2026-10-16/18) : feuille `shadcn-svelte/tailwind.css`
  importée (ses variantes `data-active`, `data-open`, `data-horizontal`… manquaient : fond
  actif sur tous les liens, groupes de filtres cassés) ; page courante marquée par une barre
  et du gras (le fond seul était à 1,18:1) ; filtre sélectionné et bouton enfoncé inversés ;
  panneau de déploiement et `SchemaField` passés en composants shadcn, confirmations du
  déploiement en AlertDialog ; thème sans `REPORT.md` signalé « non vérifié » (champ
  `verified` posé par le côté Rust) dans l'assistant et sur les cartes de Pages.
- Vérifications rendues (2026-10-18) : l'interface tourne aussi dans un navigateur, en
  développement seulement, avec un faux côté Rust et une maison factice
  (`src/lib/client/mock.ts`, `mockIPC` de Tauri ; `.claude/launch.json`). axe sur les 8 écrans
  × 4 aspects, les états ouverts et en 375 px : 0 défaut après corrections ; parcours clavier
  (palette, réglages, connexion). Corrigés : PIN lu à voix haute (champ texte → mot de passe),
  palette (option surlignée non annoncée), `main` imbriqué, textes anglais cachés (« Close »…),
  cibles < 44 px en tactile, onglets à 3,96:1, animations sous mouvement réduit, pluriels.
  Restent pour Cédric : VoiceOver, collage et gestionnaire de mots de passe dans le PIN,
  couleurs forcées, commande vocale, et la fenêtre Tauri elle-même (REPORT.md note 15).

### Lot 22 — fait (2026-10-18), essayé par Cédric le 2026-10-19

- **Thème Hex** (`eria-ui-app-themes`, premier vrai thème) passé au contrat SDK 2 :
  manifeste (`pages` : `hex-nest`, layout `nid` ; `widgets` avec `accepts` : lumières,
  volets, propriété booléenne, lien vers une page ; aspect **Nuit** ; options d'élément
  `cell`, `page`, `category`, `icon`), chemin `/_sdk/eria-widgets.js`, aspect autonome posé
  sur la page (ne dépend plus d'Ardoise), `tokens.css` retiré.
- **`hex-nest`** : centre (connexion ; une fois connecté, déconnexion), éléments à leur case
  (`cell`), les autres sur les cases libres en spirale ; ordre de lecture = anneaux ;
  élément non dessinable en pointillés ; anneaux décoratifs qui se posent une fois (4,5 s) ;
  **mode édition** : « Déplacer {nom} » puis une case libre (ou un autre élément : échange),
  Échap annule, annonce polie, focus rendu. Géométrie testée (`spiral`, `place`).
- **App** : `ThemePage` répond à `eria-signout` (confirmation par AlertDialog, puis
  déconnexion) et, dans l'éditeur, à `eria-place` (la case est gardée dans les options de
  l'élément) ; l'aperçu d'une page dans un autre thème est le nid en mode édition ; le
  panneau Réglages montre les options d'élément déclarées par le thème (`label`,
  `choices`) ; la palette propose des liens vers les autres pages quand le thème les
  dessine. Contrat documenté dans THEMES.md.
- Archive : `pnpm build` dans `eria-ui-app-themes`, puis `scripts/pack-theme.sh` (clé de test)
  vers `eria-ui-server/themes/hex.tar` ; elle passe les contrôles Rust (signature, tags,
  aspect, « vérifié » grâce à son REPORT.md).
- Vérifié : Storybook (nid connecté, non connecté, modification ; axe 0 violation ;
  contrastes de Nuit), `pnpm check` des deux côtés, tests. **Non vérifié** : la page Hex dans
  la fenêtre Tauri. Le dépôt `eria-ui-app-themes` n'a encore aucun commit.
- Reste pour plus tard : aspect Jour, VMC (`hex-fan`, en attente d'une capacité), capteurs
  (pas de widget Hex de valeur), satellites et indicateurs du nid (§5.6).

### Lot 23 — fait (2026-11-18), essayé par Cédric

**Fenêtre « Ajouter un élément » de l'éditeur de page** (remplace la palette Command du
lot 21, design décision 5). Maquettes : artefact « Fenêtre « Ajouter » ERIA »
(https://claude.ai/artifact/8entCkJvyemBtiJpejfb13), validées par Cédric le 2026-10-19.
- **Constat** : liste plate d'une ligne par fonction (plus de 200 lignes sur la maison
  réelle), aucun regroupement, aucun état, noms bruts du TD (`toggle`), un seul ajout, aucun
  aperçu, fenêtre trop petite (384 px, posée au tiers haut).
- **Taille** : **ordinateur seulement** (la configuration se fait sur ordinateur) : environ
  1000 px de large (au plus 90 % de la fenêtre) et 85 % de la hauteur, **hauteur fixe**
  (rien ne saute quand on filtre) ; seule la liste défile. Pas de version téléphone ni
  tablette ; repli imposé par WCAG 1.4.10 : à 320 px, tout s'empile (liste, fonctions,
  aperçu).
- **Deux volets** :
  - en tête : titre qui nomme la page (« Ajouter à « Rez-de-chaussée » » ; en Hex depuis
    une case vide : « Ajouter dans la case libre »), recherche, **filtres par famille** avec
    leur nombre (ToggleGroup, choix inversé, comme Appareils) ;
  - **à gauche** : une ligne par **appareil** (plus par fonction), rangée par **famille**,
    **ordre alphabétique** dans la famille ; sur chaque ligne l'état du moment (« Allumée ·
    60 % ») ; badge **« Sur la page »** (l'ajout reste possible) ; appareils **hors ligne
    proposés** avec le badge « Hors ligne » ;
  - **à droite** : l'appareil choisi (nom, capacité traduite, en ligne), ses fonctions en
    **choix unique**, « L'appareil entier » coché d'office, et l'**aperçu du widget** du
    thème de la page, avec l'état réel, inerte (en Hex : l'hexagone de l'aspect Nuit),
    **sans texte d'explication** : le rendu seul ;
  - en pied : nombre d'appareils, appareils masqués (« 2 appareils masqués : le thème Hex
    ne sait pas les afficher. »), « Annuler » et **« Ajouter « {nom} » »**.
- **Un seul élément à la fois** ; **seul le bouton ajoute** (Entrée dans la liste passe aux
  fonctions). Ensuite : fenêtre fermée, focus sur « Réglages » du nouvel élément, annonce
  « « {nom} » ajouté. ».
- **Recherche** : nom de l'appareil, famille et noms de ses fonctions ; passage trouvé
  souligné et en gras ; une fonction trouvée est cochée d'office ; les nombres des filtres
  suivent ; aucun résultat → message et « Effacer la recherche ».
- **Libellés** : plus de « Propriété / Action / Événement » ; nom tiré du `title` du TD, sinon
  d'une table de l'app (`toggle` → « Allumer / éteindre », `brightness` → « Luminosité »),
  sinon l'identifiant découpé avec l'original en petit ; une description dit ce qu'on obtient
  (« Valeur seule, en % », « Un bouton », journal des événements) ; capacité traduite.
- **Hex** : la fenêtre reste celle de l'app (Ardoise) par-dessus le nid ; depuis une case
  vide l'élément va dans cette case, depuis le bouton sur la première case libre en
  spirale ; familles et fonctions limitées à ce que Hex dessine, plus « Pages » (liens).
- **Familles** : toutes (Lumières, Volets et portes, Capteurs, Énergie, Météo, Autres).
  **À trouver plus tard : comment établir la liste des familles** (déduite des capacités,
  déclarée ailleurs…).

**Variante Hex de la fenêtre « Ajouter » (Cédric, 2026-11-18)** — remplace, pour les pages
Hex, la fenêtre de l'app par-dessus le nid (point « Hex » ci-dessus). Planche des variantes :
https://claude.ai/artifact/WHQG38vWMUArDGoZtS4ME8 (écrans « Colonne à gauche »).
- **Panneau plein écran aux couleurs de l'aspect Nuit**, entrée et sortie en **fondu simple**.
- En tête : « Ajouter dans la case libre », la page et l'anneau, recherche, fermer.
- **Familles en colonne à gauche** : une ligne par famille (hexagone de sa couleur, nom,
  nombre), la famille choisie allumée de sa couleur.
- **Appareils en cartes** : hexagone de la couleur de la famille (allumé si l'appareil
  l'est, pointillés hors ligne), nom en gras, état du moment, « Sur la page » ; carte choisie
  cerclée de bleu.
- **Fonctions dépliées sous la carte choisie** : un panneau s'ouvre sous sa rangée (les
  rangées suivantes descendent) avec l'aperçu de l'hexagone final (état réel), les fonctions
  en choix unique (« L'appareil entier » d'office) et « Ajouter ».
- En pied : nombre d'appareils et appareils masqués, comme au lot 23. Le reste du lot 23
  (recherche, libellés, un seul ajout, focus et annonce après l'ajout) vaut aussi ici.

**Fait (2026-11-18)** :
- **Catalogue commun** `src/lib/add/addable.ts` (pur, testé) : appareils rangés par famille
  puis par nom, fonctions que le thème sait dessiner (« L'appareil entier » en tête), noms
  lisibles (titre de la TD, nom connu, sinon identifiant découpé, montré en petit), aide
  (« Un bouton », « Valeur seule, en % »…), état du moment en mots et « allumé », recherche
  sans accents. Familles : **table capacité → famille dans l'app** (`ponytail:` à déplacer
  si un appareil tombe dans la mauvaise famille). L'état n'est suivi que fenêtre ouverte
  (`states.svelte.ts`).
- **Fenêtre de Base** `AddDialog.svelte` à la place de la palette Command, liens et groupe
  de liens rangés dans la famille « Pages ». `elementName` donne aussi le nom lisible.
- **Contrat** (THEMES.md, SDK `Addable`) : en mode édition l'app donne `addable` au type de
  page ; un thème qui dessine son panneau renvoie `eria-add {cell, device, function}`, l'app
  ajoute aussitôt et annonce ; `eria-add {cell}` seul ouvre la fenêtre de l'app. Pas de
  drapeau dans le manifeste : c'est le type de page qui choisit.
- **Hex 0.3.0** : `hex-add` (dialog natif plein écran, fondu coupé si mouvement réduit),
  ouvert par une case libre du nid ; focus sur le titre à l'ouverture, sur « Déplacer » du
  nouvel élément après l'ajout ; clavier : Entrée sur une carte va aux fonctions.
- Vérifié : svelte-check, vitest (app 44, thèmes 8), Storybook « Hex/Pages/Ajouter » (axe 0
  violation, parcours case libre → recherche → ajout), fenêtre de Base dans la maison
  simulée (focus, annonce, présélection par la recherche). **Non vérifié** : Hex dans la
  fenêtre Tauri sur eria-dummy (la maison simulée ne charge pas les thèmes).

**Réglages d'un élément, variante Hex (Cédric, 2026-11-18)** — remplace, pour les pages Hex,
le volet de réglages de l'app ouvert par « Réglages » dans le nid. Planche :
https://claude.ai/artifact/NUevZdLDAKhp546ybaZ3wW (choisi : « Plein écran à onglets »).
- **Panneau plein écran Nuit** : en tête « Réglages · {nom} », la page, la règle « appliqués tout
  de suite ; Enregistrer les garde », fermer.
- **Aperçu à gauche** : l'hexagone tel qu'il sera dans le nid, mis à jour à chaque réglage
  (couleur, icône, nom ; masqué = pointillés).
- **Onglets à droite** : **Apparence** (nom affiché, couleur en hexagones nommés, icône en grille
  de pictos, « Selon l'appareil » en tête), **Affichage** (masquer sur la page), **Page Pièce**
  (« Ce que l'image de la pièce montre quand il est allumé », « Sa place » : choix en pastilles).
  Contenu propre à l'élément (pages d'un groupe de liens, valeurs d'un choix) : un onglet
  **Contenu** quand il y en a (à dessiner).
- **En pied** : « Retirer de la page » avec confirmation sur place (Annuler / Retirer), « Terminé ».
- **Codé le 2026-11-18** (Hex 0.4.0, `hex-settings`) : contrat `eria-element-set {element, label?,
  hidden?, options?}` et `eria-element-remove {element}`, `label`/`deviceName`/`hidden` donnés aux
  éléments, éléments masqués passés en mode édition (atténués dans le nid). Onglet Contenu : pages
  d'un groupe (cocher, ordonner) ; valeurs d'un choix → bouton vers la fenêtre de l'app
  (`eria-settings`). Storybook : axe 0 violation, onglets au clavier, masquer, retirer et focus.

### Pages d'accueil — fait (2026-10-26)

Décidé par Cédric : une page d'accueil **par terminal**, avec une page d'accueil **de la maison**
en repli. Au démarrage, l'app ouvre la page d'accueil du terminal, sinon celle de la maison,
sinon la première page par ordre alphabétique ; une page d'accueil supprimée depuis est
sautée. Réglages : *Terminaux* (panneau du terminal, « Page d'accueil ») et *Pages* (« Page
d'accueil de la maison », badge « Accueil » sur sa carte). Serveur : colonne
`terminals.home_page`, table `options`, opération `setHomePage`, `homePage` dans les
ressources (README). Écart assumé à §5.000 (un terminal n'avait plus que son nom et son type).

## 9. Hors périmètre / dépendances externes

- eria-core : publier `@type` et `readOnly` dans les TD (simplifie la détection).
- Service d'autorisation + vérification des jetons dans go-wot / rs-wot.
- Pièces comme notion de données (au-delà des écrans personnalisés).
- Déploiement en production via le catalogue eria.
- Historique / graphes, PWA, événements WoT : non retenus en v1.

## 10. Questions ouvertes

Architecture eria-ui-app / eria-ui-server (§2.1) :
- ~~Qui signe les packs~~ **Tranché le 2026-10-09 : la clé de mise à jour de l'application**
  (updater Tauri, AUTH-DESIGN §1.1) : un pack est traité comme du code de l'app ; sa clé
  publique est déjà dans l'app. Conséquence assumée : un vol de cette clé compromet l'app et
  les packs (même remède : nouvelle clé, réinstallation).
- Amender AUTH-DESIGN §0 (packs signés servis par le serveur).
- ~~TLS avant l'autorité interne du coordinateur~~ **Tranché le 2026-10-11 : HTTP en développement
  seulement.** Les builds de développement acceptent HTTP vers une adresse locale ; les builds
  publiés exigent TLS (certificats de l'autorité interne du coordinateur, relais intérieur /
  extérieur, AUTH-DESIGN §3.6) et ne sortent qu'une fois cette autorité en place.
- ~~Récupération des ressources~~ **Tranché le 2026-10-11 : manifeste versionné + copie
  locale.** À la connexion au relais (WebSocket unique, AUTH-DESIGN §3.6), eria-ui-server
  envoie la liste des ressources du terminal avec leur version (thème, configurations de
  pages, configuration du terminal) ; eria-ui-app ne télécharge que ce qui a changé, et le
  serveur pousse une nouvelle version en cours de session. Copie locale côté Rust : au
  redémarrage, l'interface s'affiche aussitôt depuis la copie, puis se met à jour. La copie
  du thème reste vérifiée (signature) à chaque chargement.
- ~~Contextes et Things masqués dans `config.yml`~~ **Tranché le 2026-10-11 : en SQLite,
  modifiables par l'admin** depuis l'administration de l'app, sans redéploiement.
  `config.yml` ne garde que le technique (hôte, port, base) et des valeurs initiales,
  copiées en base au premier démarrage.

Lot 12 : voir les points « à préciser » de §5.0 et §5.4 (sets supprimés le 2026-10-08).

Décidé le 2026-10-05 : profil A11y Standard (AA) ; déploiement sur la machine de test (Pi du
banc, port **8090**) ; on affiche les services, jamais les apps ; écrans prédéfinis (Accueil,
Lumières, Ouvrants, Climat, Contextes) et personnalisés (partagés + personnels) dans une même
navigation.
