<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img alt="Tunako Home" src=".github/assets/logo.svg" height="48">
  </picture>
</p>

**The start page that links every app.** Tunako Home is one of the sixteen apps of [Tunako](https://tunako-app.github.io/landing/), a suite of business apps with one account, one look, and links between the apps instead of copies, made by the team behind [Invoicerr](https://invoicerr.app).

## What works now

An MVP, built against `home.yaml` and `todo.yaml` of [tunako-app/platform](https://github.com/tunako-app/platform) (version 2026.12.3).

- **Home page**: the launcher (pinned apps first, disabled apps never shown, tiles of outside tools by ID group), "À faire" (the aggregated to-do: every enabled app's `/api/todo`, merged by due date, apps that did not answer listed, quick actions called on the owning app), "Pour vous" (the hub inbox), recents, and a placeholder for today's meetings until Mail serves a calendar.
- **Search** across apps through the hub, with filters by app. Ctrl+K focuses the bar's search.
- **Per user**: pins, dashboard layout, notification preferences (app x bell/push/mail, digest, quiet hours), web push subscriptions. Nobody can read or write another person's.
- **Admin console** (organization admins only): apps by family with `requires` and `uses`, with the disable and enable preview computed in the browser from `@tunako/contracts/apps` and the command to apply it (`node scripts/apps.mjs disable <app>` in the platform repository, because the apps are chosen at start); external tool tiles; the unified audit journal and its retention (12 months by default); the privacy request queue (emits `home.privacy.requested`, tracks each app's `privacy.reported`); the last backup of each app (from `backup.reported`) with an alert.
- **Phone**: the same pages, responsive, with a bottom bar (Applis, Recherche, Pour vous, Moi) and a dashboard page (`/dashboard`).

Not yet: the personalisation screen (the layout API exists), notification centre tabs beyond "Pour vous", the daily digest mail and the push sender (preferences and subscriptions are stored, nothing sends), AI accounts, the security alerts screen, the migration report, announcements, per-group app activation.

## Run it locally

Home needs the shared services of [tunako-app/platform](https://github.com/tunako-app/platform) (PostgreSQL, NATS, OpenFGA, Meilisearch) and a Tunako ID to sign in.

```sh
# in the platform repository
npm ci && npm run stack:services && npm run seed

# here
npm ci
npm run build        # server in dist/, web app in web/dist/
npm start            # http://localhost:5111, serves the API and the web app
npm test             # integration tests against the running services (a throwaway database each)
```

The tests read the OpenFGA model from `../platform` (or `PLATFORM_DIR`).

## Environment variables

Home reads the kit's variables (`@tunako/nest`), all with local defaults:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT`, `HOST` | `5111`, `127.0.0.1` | Where it listens (`HOST=0.0.0.0` in a container) |
| `DATABASE_URL` | `postgres://postgres@127.0.0.1:5132/home` | Home's database (migrations run at boot) |
| `NATS_URL`, `NATS_STREAM`, `NATS_SUBJECT_PREFIX` | `nats://127.0.0.1:5122`, `TUNAKO`, `tunako` | Events |
| `OPENFGA_URL`, `OPENFGA_STORE_NAME` | `http://127.0.0.1:5180`, `tunako` | Rights, admins and ID groups |
| `OIDC_ISSUER`, `OIDC_JWKS_URL`, `OIDC_RESOURCE` | ID's URL, `<issuer>/jwks`, `urn:tunako:api` | Token checks |
| `TUNAKO_APPS` | every app | The enabled apps (requirements added, `id` and `home` always on) |
| `TUNAKO_ORG` | `acme` | Organization slug |
| `APP_URL_<APP>` | `http://localhost:<port>` | URL of each app: the server calls it for `/api/todo`, the browser for cards and actions |
| `OUTBOX_RELAY` | on | `off` stops publishing events |

## Image

Pushing a tag `v*` (for example `git tag v2026.12.1 && git push origin v2026.12.1`) runs `.github/workflows/release.yml`,
which publishes `ghcr.io/tunako-app/home:<version>` and `:latest` for `linux/amd64` and `linux/arm64`, with a provenance
attestation. The image listens on port 5111.

## How it fits in the suite

- One account for every app, through [Tunako ID](https://github.com/tunako-app/id).
- One look, from the [Tunako brand](https://github.com/tunako-app/brand): the same type, colours and components in every app.
- Links instead of copies: what Home shares with another app is a link to the original, not a duplicate.

## The mark

<img src=".github/assets/mark.svg" width="64" height="64" alt="">

The launcher's first tile lifts. Every Tunako app cuts the same rounded plane along the same two faults, and the piece that says what the app does takes its family colour, here the Organise family. The logos come from the [brand repository](https://github.com/tunako-app/brand).

## The sixteen apps

| | App | What it is |
| --- | --- | --- |
| <img src="https://raw.githubusercontent.com/tunako-app/chat/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Chat](https://github.com/tunako-app/chat) | Team chat and video calls. |
| <img src="https://raw.githubusercontent.com/tunako-app/mail/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Mail](https://github.com/tunako-app/mail) | Mail, calendars, contacts and booking pages. |
| <img src="https://raw.githubusercontent.com/tunako-app/crm/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako CRM](https://github.com/tunako-app/crm) | Client accounts, contacts and the sales pipeline. |
| <img src="https://raw.githubusercontent.com/tunako-app/ai/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako AI](https://github.com/tunako-app/ai) | One AI chat for the whole company. |
| <img src="https://raw.githubusercontent.com/tunako-app/docs/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Docs](https://github.com/tunako-app/docs) | Documents, spreadsheets and presentations. |
| <img src="https://raw.githubusercontent.com/tunako-app/notes/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Notes](https://github.com/tunako-app/notes) | Collaborative pages, wiki and notes. |
| <img src="https://raw.githubusercontent.com/tunako-app/drive/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Drive](https://github.com/tunako-app/drive) | File storage, sharing and archiving. |
| <img src="https://raw.githubusercontent.com/tunako-app/tasks/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Tasks](https://github.com/tunako-app/tasks) | Tasks and projects. |
| <img src="https://raw.githubusercontent.com/tunako-app/forms/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Forms](https://github.com/tunako-app/forms) | Internal and public forms and surveys. |
| <img src="https://raw.githubusercontent.com/tunako-app/home/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Home](https://github.com/tunako-app/home) | The start page that links every app. |
| <img src="https://raw.githubusercontent.com/tunako-app/expenses/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Expenses](https://github.com/tunako-app/expenses) | Expense reports. |
| <img src="https://raw.githubusercontent.com/tunako-app/people/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako People](https://github.com/tunako-app/people) | Simple HR. |
| <img src="https://raw.githubusercontent.com/tunako-app/vault/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Vault](https://github.com/tunako-app/vault) | A password manager for teams. |
| <img src="https://raw.githubusercontent.com/tunako-app/id/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako ID](https://github.com/tunako-app/id) | One account for every app. |
| <img src="https://raw.githubusercontent.com/tunako-app/devices/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Devices](https://github.com/tunako-app/devices) | Company computers, set up and signed in with Tunako ID. |
| <img src="https://raw.githubusercontent.com/tunako-app/sign/main/.github/assets/icon.svg" width="20" height="20" alt=""> | [Tunako Sign](https://github.com/tunako-app/sign) | Electronic signature of documents. |

## Licence

The code is under the [GNU Affero General Public Licence v3](LICENSE). The Tunako name and logos are not licensed for reuse.
