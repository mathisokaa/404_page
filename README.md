# Page 404 personnalisée pour Nginx Proxy Manager

Page de remplacement pour le 404 par défaut de Nginx Proxy Manager (NPM), avec
formulaire de contact permettant à un visiteur de signaler qu'un service est
injoignable. La soumission déclenche l'envoi d'un email de notification via un
petit backend Node.js/Express.

Le backend sert lui-même la page à sa racine (`GET /`) : une fois déployé, il
n'y a **qu'une seule URL** à donner à NPM (mode **Redirect**), pas de HTML à
copier-coller ni à maintenir à la main.

## Structure du repo

```
.
├── frontend/
│   └── 404.html         # Page (HTML + CSS + JS inline), servie par le backend sur GET /
├── backend/
│   ├── server.js         # Sert la page sur GET /, API sur POST /api/notify et GET /api/health
│   ├── package.json
│   └── Dockerfile
├── docker-compose.yml
└── .env.example
```

## 1. Déploiement du backend

Le backend est un serveur Express minimal (image `node:20-alpine`), pensé pour
tourner sur un Raspberry Pi 4 (2 Go de RAM).

### Configuration

```bash
cp .env.example .env
```

Éditez `.env` et renseignez au minimum :

| Variable | Description |
|---|---|
| `PORT` | Port exposé côté hôte (défaut `5050`) |
| `CORS_ORIGIN` | Domaine(s) autorisés à appeler l'API (`*` ou liste séparée par des virgules) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Identifiants du serveur SMTP utilisé pour l'envoi |
| `MAIL_FROM` | Adresse d'expédition des notifications |
| `MAIL_TO` | Adresse(s) qui reçoivent les signalements |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Anti-abus par IP (défaut : 5 requêtes / 10 min) |

### Build & run avec Docker Compose

Depuis la racine du repo (le build utilise `frontend/` et `backend/`) :

```bash
docker compose up -d --build
```

Vérifiez que le backend tourne et sert bien la page :

```bash
curl http://localhost:5050/api/health
# {"status":"ok"}
curl -o /dev/null -s -w "%{http_code}\n" http://localhost:5050/
# 200
```

Pour changer le port exposé côté hôte, modifiez `PORT` dans `.env` (le port
interne du conteneur reste `5050`).

## 2. Exposer le backend via NPM

1. Dans NPM, **Proxy Hosts → Add Proxy Host**.
2. **Domain Names** : `status.mondomaine.fr` (ou le nom de votre choix).
3. **Forward Hostname / IP** : l'IP/hostname du conteneur backend (ex :
   `192.168.x.x` ou le nom du service Docker si NPM et le backend partagent un
   réseau Docker).
4. **Forward Port** : le port choisi dans `.env` (défaut `5050`).
5. Onglet **SSL** : activez **Request a new SSL Certificate** (Let's Encrypt),
   **Force SSL**, et **HTTP/2 Support** si souhaité.
6. Sauvegardez.

Le backend est maintenant joignable en HTTPS sur `https://status.mondomaine.fr`,
et sa page d'accueil (`https://status.mondomaine.fr/`) affiche directement le
formulaire.

## 3. Configurer NPM pour l'afficher automatiquement

Dans NPM : **Settings → Default Site**, sélectionnez **Redirect**, puis
renseignez l'URL de l'étape précédente :

```
https://status.mondomaine.fr/
```

Sauvegardez. C'est tout : aucun HTML à coller, aucune constante à modifier
dans `frontend/404.html` (le formulaire appelle `/api/notify` en relatif,
donc ça fonctionne tel quel puisque la page et l'API sont servies par le même
backend).

> Vous ne devez modifier la constante `API_URL` en haut de `frontend/404.html`
> que si vous hébergez cette page ailleurs que via ce backend (par exemple en
> la collant dans l'option **Custom HTML** de NPM plutôt qu'en utilisant
> **Redirect** comme ci-dessus) — dans ce cas, remplacez-la par l'URL absolue
> de votre backend, ex. `https://status.mondomaine.fr/api/notify`.

## 4. 404 vs 502 : quel cas couvre réellement cette redirection ?

C'est un point important si votre setup diffère de celui décrit ci-dessus,
car **Default Site ne couvre qu'un seul des deux cas** :

- **404 — aucune règle NPM ne correspond au domaine demandé.**
  NPM ne trouve aucun Proxy Host configuré pour le `Host` demandé (ou la
  résolution échoue en amont) et retombe sur le comportement **Default Site**.
  C'est le cas couvert par `Settings → Default Site → Redirect`, tel que
  configuré à l'étape 3.

- **502/503/504 — une règle NPM existe, mais le service en amont est
  injoignable.** Le Proxy Host est bien configuré (domaine reconnu), mais le
  conteneur/service cible ne répond pas (arrêté, crashé, mauvais port...).
  Dans ce cas, NPM sert sa propre page d'erreur 502, **pas** le Default Site.

Si vous voulez que la **même page** s'affiche aussi en cas de 502/503/504
pour un Proxy Host spécifique, ajoutez ceci dans l'onglet **Advanced** de ce
Proxy Host (**Custom Nginx Configuration**) :

```nginx
error_page 502 503 504 = @maintenance;

location @maintenance {
    return 302 https://status.mondomaine.fr/;
}
```

Répétez cette configuration **Advanced** sur chaque Proxy Host pour lequel
vous voulez ce comportement en cas de 502/503/504 — elle n'est pas globale,
contrairement au réglage Default Site qui couvre le 404.

## Notes de sécurité

- Le champ `website` du formulaire est un honeypot invisible : s'il est
  rempli, le backend répond `200 OK` sans envoyer d'email (piège à bots sans
  révéler l'anti-spam).
- Rate limiting par IP (`RATE_LIMIT_MAX` requêtes par `RATE_LIMIT_WINDOW_MS`)
  sur `POST /api/notify`.
- Aucune donnée n'est stockée : chaque requête déclenche un envoi d'email
  puis est oubliée, sans base de données.
