# Page 404 personnalisée pour Nginx Proxy Manager

Page de remplacement pour le 404 par défaut de Nginx Proxy Manager (NPM), avec
formulaire de contact permettant à un visiteur de signaler qu'un service est
injoignable. La soumission déclenche l'envoi d'un email de notification via un
petit backend Node.js/Express.

## Structure du repo

```
.
├── frontend/
│   └── 404.html        # Page autonome (HTML + CSS + JS inline) à coller dans NPM
├── backend/
│   ├── server.js        # API Express (POST /api/notify, GET /api/health)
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
| `PORT` | Port exposé côté hôte (défaut `3000`) |
| `CORS_ORIGIN` | Domaine(s) autorisés à appeler l'API (`*` ou liste séparée par des virgules) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Identifiants du serveur SMTP utilisé pour l'envoi |
| `MAIL_FROM` | Adresse d'expédition des notifications |
| `MAIL_TO` | Adresse(s) qui reçoivent les signalements |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | Anti-abus par IP (défaut : 5 requêtes / 10 min) |

### Build & run avec Docker Compose

```bash
docker compose up -d --build
```

Le backend écoute sur `http://<ip-du-conteneur>:3000` (ou le `PORT` choisi).
Vérifiez qu'il tourne :

```bash
curl http://localhost:3000/api/health
# {"status":"ok"}
```

Pour changer le port exposé côté hôte, modifiez `PORT` dans `.env` (le port
interne du conteneur reste `3000`).

## 2. Exposer le backend via NPM

Le formulaire appelle une URL **absolue**, il faut donc que le backend soit
lui-même accessible via un nom de domaine, typiquement via un Proxy Host NPM
dédié :

1. Dans NPM, **Proxy Hosts → Add Proxy Host**.
2. **Domain Names** : `status.mondomaine.fr` (ou le nom de votre choix).
3. **Forward Hostname / IP** : l'IP/hostname du conteneur backend (ex :
   `192.168.x.x` ou le nom du service Docker si NPM et le backend partagent un
   réseau Docker).
4. **Forward Port** : le port choisi dans `.env` (défaut `3000`).
5. Onglet **SSL** : activez **Request a new SSL Certificate** (Let's Encrypt),
   **Force SSL**, et **HTTP/2 Support** si souhaité.
6. Sauvegardez.

Le backend est maintenant joignable en HTTPS sur `https://status.mondomaine.fr`.

## 3. Coller la page HTML dans NPM

1. Ouvrez `frontend/404.html`.
2. Modifiez la constante en haut du `<script>` pour pointer vers votre
   backend réel :

   ```js
   const API_URL = "https://status.mondomaine.fr/api/notify";
   ```

3. Copiez l'intégralité du contenu du fichier.
4. Dans NPM : **Settings → Default Site → Custom Page**, collez le HTML, puis
   enregistrez.
5. Assurez-vous que **Default Site** est bien réglé sur **Custom Page** (et
   non "Congratulations Page" ou "404").

À partir de là, tout hôte qui tombe sur le comportement "Default Site" de NPM
affichera cette page.

## 4. 404 vs 502 : quel cas couvre réellement cette page ?

C'est un point important si votre setup diffère de celui décrit ci-dessus,
car **Default Site / Custom Page ne couvre qu'un seul des deux cas** :

- **404 — aucune règle NPM ne correspond au domaine demandé.**
  NPM ne trouve aucun Proxy Host configuré pour le `Host` demandé (ou la
  résolution échoue en amont) et retombe sur le comportement **Default Site**.
  C'est le cas couvert par `Settings → Default Site → Custom Page`, tel que
  configuré à l'étape 3.

- **502/503/504 — une règle NPM existe, mais le service en amont est
  injoignable.** Le Proxy Host est bien configuré (domaine reconnu), mais le
  conteneur/service cible ne répond pas (arrêté, crashé, mauvais port...).
  Dans ce cas, NPM sert sa propre page d'erreur 502, **pas** la Custom Page du
  Default Site.

Si vous voulez que la **même page personnalisée** s'affiche aussi en cas de
502/503/504 pour un Proxy Host spécifique, il faut l'ajouter explicitement
dans l'onglet **Advanced** de ce Proxy Host :

1. Ouvrez le Proxy Host concerné → onglet **Advanced**.
2. Ajoutez dans **Custom Nginx Configuration** :

   ```nginx
   error_page 502 503 504 = @custom_error;

   location @custom_error {
       default_type text/html;
       return 502 '<!-- collez ici le contenu de frontend/404.html -->';
   }
   ```

   En pratique, `return` avec un bloc HTML complet inline est peu lisible et
   limité en taille. Une approche plus propre consiste à faire servir le
   fichier directement par NPM :

   ```nginx
   error_page 502 503 504 = @custom_error;

   location @custom_error {
       root /data/custom_ssl; # ou tout chemin monté en volume dans le conteneur NPM
       rewrite ^ /404.html break;
   }
   ```

   Cela suppose de monter `frontend/404.html` dans le conteneur NPM (via un
   volume Docker) à l'emplacement référencé par `root`, en adaptant l'URL de
   l'API dans le fichier monté comme à l'étape 3.

3. Répétez cette configuration **Advanced** sur chaque Proxy Host pour lequel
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
