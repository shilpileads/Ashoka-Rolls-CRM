This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Database and PDF storage

Local development continues to use PGlite in `..\data\pgdata`. Do not set
`ASHOKA_DB_TARGET=neon` locally unless you intentionally want to use a hosted
database. For hosting, set `ASHOKA_DB_TARGET=neon` and provide `DATABASE_URL`;
the app refuses to start on Neon until schema version 1 has been applied.

To migrate the current local database:

1. Make and verify a restorable backup of `data\pgdata` and stop the local app
   so the source cannot change during the copy.
2. Create a new, empty Neon database and securely set `DATABASE_URL` to its
   connection string in the migration process environment.
3. From this `app` directory, run:

   ```powershell
   npx tsx scripts\migrate-local-to-neon.ts --confirm-empty-target
   ```

4. Verify the table counts and important records in Neon before deploying. The
   script never clears a target. If a failed run leaves a partial schema or
   data, do not point the app at it; use a new empty Neon database for a clean
   retry. The script transfers database rows only, not attachment files.

For a blank-data test database, initialize the schema without copying local
business records:

```powershell
npx tsx scripts\initialize-neon-schema.ts --confirm-empty-target
```

Set `DATABASE_URL` and `ASHOKA_DB_TARGET=neon` in the process environment first.
The initializer refuses any target that already has public tables, derives the
expected tables and columns from `src/lib/schema.ts`, and applies the schema,
baseline seed, and schema-version marker in one transaction. It adds the
normal starter units, placeholder team, rates, and settings; customer and
transaction tables remain empty. It does not open the local database or copy
local records or files.

For production, configure `DATABASE_URL`, `ASHOKA_DB_TARGET=neon`,
`SESSION_SECRET`, and `SETUP_KEY` in the host's secret manager. `SESSION_SECRET`
and `SETUP_KEY` must each be at least 32 characters. Configure `SHARE_KEY` if
the share gate is used. Configure the `GOOGLE_DRIVE_*` variables in
[`env.example`](./env.example) to enable automatic uploads of newly generated
quote, PI, and invoice PDFs. The company folder is created below
`GOOGLE_DRIVE_ROOT_FOLDER_ID`; the OAuth-connected account must have access to
that folder.

The PDF request waits for the Drive upload and returns an explicit service
error if storage fails. Uploads are serialized within one app process; keep a
single hosted app instance until a cross-instance queue is implemented. The
in-app quote print button opens the server-generated PDF route, so the exact
PDF returned to the browser is also uploaded. This does not migrate historical
PDFs or make existing local attachment paths available on the host.
