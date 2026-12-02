# SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS — Business Suite

A mobile-first Progressive Web App for a building-materials business. The application shell and source are in `segun-success-app/`.

## Included in this repository

- Responsive business workspace and PWA manifest/service worker.
- Firebase Authentication and Firestore client integration.
- Product, inventory, POS sales, orders, customer and supplier registers.
- Purchases, expenses, block-production and delivery registers.
- Double-entry journal entry screen with balanced debit/credit validation.
- Internal audit checks and management report exports.
- Google Drive upload gateway (Google Apps Script) with Firebase ID-token and active staff-role verification.
- Owner-controlled daily Firestore JSON backups to private Google Drive, plus a conservative create-only restore utility.
- Firestore security rules and index configuration.
- Setup, data model and acceptance documentation.

## Important project status

This is a configurable application foundation, **not a verified live production deployment**. The Firebase project values, owner account, Drive folder and Apps Script URL must be supplied by the business owner. No real business data is included.

Some navigation sections are scaffolding or require further implementation. In particular, the current client-side accounting screens do not yet constitute a complete general ledger posting engine for every sale, receipt, purchase, expense, refund and inventory cost movement. Do not use dashboard totals as statutory financial statements until all posting workflows, opening balances and reconciliations have been completed and independently reviewed.

Automated audit checks are internal control checks, not an independent statutory audit.

The PWA caches the application shell only; it does not queue or replay offline financial writes. Do not record live financial transactions offline.

## Source bundle note

To keep the GitHub transfer reliable, the application module is stored as gzip-compressed base64 in `segun-success-app/src/app-source.gz.b64`. `src/app.js` is a small browser loader that decompresses and imports it. To extract a readable copy for editing, run:

```bash
node segun-success-app/scripts/extract-app-source.mjs
```

This writes `segun-success-app/src/app.full.js`. Edit the source and regenerate the compressed bundle only if you intentionally want to keep the loader-based delivery arrangement.

## 1. Firebase setup (Spark plan)

1. Create a Firebase project on the no-cost Spark plan. Do not add a billing account.
2. Register a Web App and copy the configuration values into the Firebase configuration object in the decompressed app source (`src/app.full.js` after extraction).
3. Enable Email/Password in Firebase Authentication.
4. Create a Firestore database.
5. Publish `firestore.rules` in Firestore Rules.
6. Create the first administrator in Authentication.
7. In Firestore, create `users/{AUTH_UID}` with `displayName`, `email`, `role: "owner"`, and `active: true` using a trusted administrator setup process. Ordinary users must never self-assign the owner role.
8. Add composite indexes if Firestore reports that a query needs one.

## 2. Google Drive uploads without Google sign-in for staff/customers

1. Create a Drive folder named `SEGUN SUCCESS BUSINESS FILES` in the business owner's Google account.
2. Copy the folder ID from its URL.
3. Open `segun-success-app/backend/Code.gs` in Google Apps Script.
4. In Script Properties set `DRIVE_ROOT_FOLDER_ID` and `FIREBASE_WEB_API_KEY`.
5. Run `initialiseDriveFolders()` once and authorise the owner account.
6. Deploy as a Web App, executing as the owner. Choose access "Anyone" only if the account policy permits it. The endpoint still validates a Firebase ID token before accepting an upload.
7. Save the deployed `/exec` URL in the app's Settings.
8. Test using a non-sensitive file and confirm it remains private in the owner's Drive.

The uploader does not ask the uploader to sign into Google. It uses the business owner's Apps Script execution identity. This does not bypass Workspace administrator policies or Apps Script quotas. Uploads are limited to 8 MB and an allow-list of MIME types.

## 3. Hosting and installation

Deploy the contents of `segun-success-app/` to GitHub Pages (Settings → Pages → Deploy from branch → `main` → `/segun-success-app` if supported by the Pages setup, or configure a workflow to publish that folder). Use HTTPS. On Android, use the browser's Install app / Add to Home Screen option. On iPhone, use Safari → Share → Add to Home Screen. Browser support varies.

## 4. First-time operational setup

- Configure the business profile, currency, units and categories.
- Create staff Firebase Auth accounts and role documents using a trusted administrator process.
- Enter opening stock and opening balances with documented references.
- Verify units and product prices before processing live sales.
- Reconcile cash and bank opening balances before relying on reports.

## 5. Security and finance

- Never put Firebase Admin credentials or service-account private keys in browser code.
- Never make customer evidence or Drive folders public by default.
- Keep Firestore security rules enabled; never use test mode for production.
- Keep owner-role creation restricted to trusted setup.
- Correct posted financial records using reversing/adjusting entries, not destructive deletion.
- Require approval and independent review for refunds, discounts, stock adjustments and write-offs.
- Enable multi-factor authentication for owner/admin accounts where available.

## 6. Testing

Run `node --check segun-success-app/src/app.js` for loader syntax. Run `node segun-success-app/scripts/extract-app-source.mjs` and then `node --check segun-success-app/src/app.full.js` for the application module. The Pages workflow now runs these checks and the static smoke test before publishing. Use `docs/ACCEPTANCE.md` and `docs/BACKUP_RECOVERY.md` for manual integration and recovery testing. Firebase and live Drive tests must be run after configuration; they cannot be marked passed beforehand.

## 7. Free-tier notes

Firebase Spark, GitHub Pages and Apps Script have quotas and product-specific limits. Large-scale scheduled Firestore exports, SMS, WhatsApp, guaranteed push delivery and some advanced backup workflows may require paid infrastructure. This repository does not automatically enable paid billing. Monitor provider quotas and stop before any paid upgrade.
