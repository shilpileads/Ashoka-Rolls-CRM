# Ashoka Rolls ERP & CRM

Ashoka Rolls ERP & CRM is an internal business application for **Ashoka Rolls LLP**. It brings customer enquiries, quotations, roll jobwork, orders, dispatch, invoicing, and payments into one place so the team can follow each customer request from its first enquiry through completion.

The application is designed for Ashoka Rolls' sales, data-entry, management, and administration teams. It is not a public customer portal.

## What the application does

### Track the customer and order journey

- Keep company, contact, and enquiry records together.
- Assign enquiries to sales managers and track their status, next steps, and activity.
- Follow the full workflow: **enquiry → costing and quotation → purchase order → jobwork and dispatch → proforma/invoice → payment**.
- Filter and review the sales dashboard by customer, manager, date, status, and other business criteria.

### Prepare and manage quotations

- Create quotations from enquiry and roll details, with configurable rates and commercial terms.
- Prepare costing sheets, manage revisions, and route costings for approval.
- Generate quotation documents and keep sent quotations linked to their enquiries.

### Manage roll jobwork and documents

- Record work such as recoating, grinding, and repair, including roll specifications.
- Track jobwork records, challans, dispatches, and related documents.
- Upload and organize enquiry and order files.

### Connect related business information

- Keep purchase orders, proforma invoices, invoices, and payment records linked to their enquiries and customers.
- Support mail intake and triage, document reading, and other AI-assisted workflows when the required integrations are configured.
- Support Tally-related invoice and payment reconciliation.
- Provide role-based access for administrators, management, data-entry staff, and sales users.

Some integrations require credentials or services configured by the application administrator. The core application can be run locally without configuring AI or Google Drive credentials.

## Technology

- [Next.js](https://nextjs.org) App Router and React
- TypeScript and Tailwind CSS
- PostgreSQL for hosted deployments, using [Neon](https://neon.tech)
- [PGlite](https://electric-sql.com/docs/pglite) for the default local development database

## Run locally

### Requirements

- Node.js 20.9 or newer
- npm

### Install and start

Run these commands from the repository root:

```bash
npm ci
```

Create a local environment file by copying `env.example` to `.env.local`. For example, in PowerShell:

```powershell
Copy-Item env.example .env.local
```

For the default local database, leave `ASHOKA_DB_TARGET` blank or set it to `local`. No `DATABASE_URL` is needed for local development; the app initializes a local PGlite database automatically. By default, its data is stored in `../data/pgdata`, outside this repository.

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Sign-in and user access are managed by the application administrator.

## Configuration

Environment values belong in `.env.local` for local development or in the hosting provider's secret/environment settings for deployment. Never commit credentials or production data.

| Variable | Purpose |
| --- | --- |
| `ASHOKA_DB_TARGET` | Database selection. Local development defaults to `local`; hosted production must use `neon`. |
| `DATABASE_URL` | Neon PostgreSQL connection string. Required when using Neon; use the provider's pooled connection string for the hosted app. |
| `DB_POOL_MAX` | Maximum Neon database connections. Defaults to `5`. |
| `DB_STATEMENT_TIMEOUT_MS` | Database statement timeout in milliseconds. Defaults to `60000`. |
| `DB_LOCK_TIMEOUT_MS` | Database lock timeout in milliseconds. Defaults to `10000`. |
| `ANTHROPIC_API_KEY` | Enables Claude-powered document, enquiry, quotation, and assistant features. Optional. |
| `GOOGLE_DRIVE_CLIENT_ID` | Google Drive integration client ID. Optional. |
| `GOOGLE_DRIVE_CLIENT_SECRET` | Google Drive integration client secret. Optional. |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Google Drive integration refresh token. Optional. |
| `GOOGLE_DRIVE_ROOT_FOLDER_ID` | Drive folder used by the document integration. Optional. |

[`env.example`](./env.example) is a starter template for common settings. Some mail and accounting integrations also require separate service configuration; configure only the integrations your deployment uses.

## Database and hosting

The hosted application is configured to use Neon; production does **not** fall back to local PGlite. Set `ASHOKA_DB_TARGET=neon` and provide `DATABASE_URL` in the hosting environment. The Neon database must be initialized with the schema version supported by the application before deployment. On startup, the app checks the schema and applies its supported v1-to-v2 migration; unsupported or missing schemas cause an explicit startup error.

Do not point the application at a production database until its schema and data have been prepared and verified. Database initialization and local-to-Neon migration utilities are in [`scripts/`](./scripts/); read the relevant script before running it, confirm the target database, and make a backup when migrating existing business data.

For a production build and start:

```bash
npm run build
npm start
```

Configure the hosting provider to use a supported Node.js version, install dependencies with `npm ci`, set the production environment variables above, and run the build before starting the application.

## Project structure

| Path | Contents |
| --- | --- |
| `src/app/` | Application pages and API route handlers |
| `src/components/` | Shared interface components |
| `src/lib/` | Database access, business logic, authentication, and integrations |
| `scripts/` | Database utilities and operational scripts |
| `public/` | Static assets |

## Quality checks

```bash
npm run lint
npm run test:costing
npm run build
```

## Security and data

This application handles internal customer and business records. Keep production data and all database, AI, Google, and service credentials out of source control. The repository ignores `.env.local`; use your hosting provider's secret manager for deployed environments.
