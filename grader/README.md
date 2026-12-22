# Deploy the Proctor grader on Vercel with Supabase

Create a second Vercel project from the same repository. Choose **FastAPI**, set **Root Directory** to `grader`, and keep the default build settings. Keep the existing frontend project at the repository root. [FastAPI on Vercel](https://vercel.com/docs/frameworks/backend/fastapi)

Add these environment variables to the **grader** Vercel project.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | The **Transaction pooler** connection string from Supabase **Connect**, with the database password filled in. The Vercel grader requires TLS. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres#shared-pooler-transaction-mode) |
| `PROCTOR_PRIVATE_KEY_PEM` | The full multiline Ed25519 private key PEM, including its first and last lines. Keep this secret stable across deployments. |
| `PROCTOR_SITE_ORIGIN` | The exact public frontend origin, such as `https://proctor-lyart.vercel.app`, without a trailing slash. |

To use the signing identity from an existing local grader, copy its PEM directly to your clipboard from the project root and paste it into the Vercel secret field.

```powershell
Get-Content -LiteralPath .\grader\data\ed25519_private.pem -Raw | Set-Clipboard
```

The grader creates its tables in a private `proctor` schema, using a database role that can create that schema. The database stores new hosted runs and receipts. Existing local SQLite history stays in SQLite.

After deploying the grader, open `/exams` and `/pubkey` on its public HTTPS URL. Then set `PROCTOR_GRADER_URL` to that base HTTPS URL on the **frontend** Vercel project and redeploy the frontend. Test both from the production frontend domain. Visitors supply their model API keys in the app.
