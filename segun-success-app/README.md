# SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS — Business Suite

A mobile-first Progressive Web App for a building-materials business. The application shell and source are in `segun-success-app/`.

## Included in this repository

- Responsive business workspace and PWA manifest/service worker.
- Firebase Authentication and Firestore client integration.
- Product, inventory, POS sales, orders, customer and supplier registers.
- Purchases, expenses, block-production and delivery registers.
- Finance Control Centre for chart of accounts, opening balances, trial balance, income statement, balance sheet and cash/bank movement summary.
- Google Apps Script accounting gateway for double-entry posting, financial statements, bank reconciliation, audit trails and accounting-period controls.
- Bank statement CSV import, automatic and manual matching, reconciliation reports and accounting period controls.
- Append-only server-created journals, reversal journals and failed-posting retry.
- Internal audit checks and management report exports.
- Google Drive upload gateway (Google Apps Script) with Firebase ID-token and active staff-role verification.
- Owner-controlled daily Firestore JSON backups to private Google Drive, plus a conservative create-only restore utility.
- Firestore security rules and index configuration.
- Setup, data model and acceptance documentation, including the Drive backup/restore deployment runbook.

## Important project status

This is a configurable application foundation, **not a verified live production deployment**. The Firebase project values, owner account, Drive folder and Apps Script URL must be supplied by the business owner. No real business data is included.

The Apps Script accounting gateway, Drive upload endpoint, private Firestore backup, create-only restore and Finance Control Centre source are included. They are not live until the business owner updates and deploys the Apps Script Web App, links it to the Firebase Google Cloud project, configures Script Properties, authorises Google Drive access and installs the scheduled triggers. The live Drive connection and restore test must be run by the owner; a source-code commit alone does not constitute a successful production test. Existing transaction field names must be verified against `docs/ACCOUNTING_AND_BANK_RECONCILIATION.md`. Do not use reports as statutory financial statements until opening balances, source postings and bank reconciliations have been independently reviewed.

Automated audit checks are internal control checks, not an independent statutory audit.

The PWA caches the application shell only; it does not queue or replay offline financial writes. Do not record live financial transactions offline.

## Source bundle note

To keep the GitHub transfer reliable, the application module is stored as gzip-compressed base64 in `segun-success-app/src/app-source.gz.b64`. `src/app.js` is a small browser loader that decompresses and imports it. To extract a readable copy for editing, run:

```bash
node segun-success-app/scripts/extract-app-source.mjs
```

This writes `segun-success-app/src/app.full.js`. Edit the source and regenerate the compressed bundle only if you intentionally want to keep the loader-based delivery arrangement.

## 1. Firebase setup (Spark plan for the static app)

The main PWA can use Firebase Authentication and Firestore on the Spark plan. However, the trusted accounting posting backend uses Firebase Cloud Functions. Deploying Cloud Functions requires the Blaze plan and a linked Cloud Billing account, even though Functions has a no-cost usage tier. If you will not link a billing account/payment method, do not deploy the Cloud Functions backend; the finance console's callable accounting actions will not work. This requirement is documented by [Firebase](https://firebase.google.com/docs/functions/faq-and-troubleshooting).

1. Create a Firebase project on the no-cost Spark plan. Do not add a billing account.
2. Register a Web App and copy the configuration values into the Firebase configuration object in the decompressed app source (`src/app.full.js` after extraction).
3. Enable Email/Password in Firebase Authentication.
4. Create a Firestore database.
5. Publish `firestore.rules` in Firestore Rules.
6. Create the first administrator in Authentication.
7. In Firestore, create `users/{AUTH_UID}` with `displayName`, `email`, `role: "owner"`, and `active: true` using a trusted administrator setup process. Ordinary users must never self-assign the owner role.
8. Add composite indexes if Firestore reports that a query needs one.

## 2. Accounting and bank reconciliation backend (Google Apps Script)

The Finance Control Centre now calls the Apps Script gateway in `accounting-apps-script/`. This avoids Firebase Cloud Functions and the mandatory Blaze billing-account requirement for Cloud Functions. Follow the complete runbook in [APPS_SCRIPT_ACCOUNTING_DEPLOYMENT.md](docs/APPS_SCRIPT_ACCOUNTING_DEPLOYMENT.md).

1. Keep Firebase Authentication and Firestore on the existing project.
2. Create the standalone Apps Script project, copy `accounting-apps-script/Code.gs` and `appsscript.json`, link it to the same Google Cloud project as Firebase, and grant the deploying owner account Firestore data access.
3. Set Script Properties `FIREBASE_PROJECT_ID` and `FIREBASE_WEB_API_KEY`.
4. Run `installAccountingTrigger()` once and authorise the script.
5. Deploy as a Web App executing as the owner, with access set to Anyone. Every accounting action is still authenticated by a Firebase ID token and the gateway checks the caller's active Firestore role.
6. Paste the deployed `/exec` URL into the Finance Control Centre connection form.
7. Publish Firestore rules and indexes, initialise the chart, configure bank mappings, then test every posting type and reconciliation workflow in a separate test project before live use.

The legacy `functions/` folder is retained as source/reference material; it is no longer the Finance Control Centre's runtime dependency. GitHub Pages still deploys only the static website and does not deploy Apps Script. Apps Script quotas and Firestore Spark quotas apply; no unlimited or guaranteed zero-cost service is implied.

## 3. Google Drive uploads without Google sign-in for staff/customers

1. Create a Drive folder named `SEGUN SUCCESS BUSINESS FILES` in the business owner's Google account.
2. Copy the folder ID from its URL.
3. Open `segun-success-app/backend/Code.gs` in Google Apps Script.
4. In Script Properties set `DRIVE_ROOT_FOLDER_ID` and `FIREBASE_WEB_API_KEY`.
5. Run `initialiseDriveFolders()` once and authorise the owner account.
6. Deploy as a Web App, executing as the owner. Choose access "Anyone" only if the account policy permits it. The endpoint still validates a Firebase ID token before accepting an upload.
7. Save the deployed `/exec` URL in the app's Settings.
8. Test using a non-sensitive file and confirm it remains private in the owner's Drive.

The uploader does not ask the uploader to sign into Google. It uses the business owner's Apps Script execution identity. This does not bypass Workspace administrator policies or Apps Script quotas. Uploads are limited to 8 MB and an allow-list of MIME types.

## 4. Hosting and installation

Deploy the contents of `segun-success-app/` to GitHub Pages (Settings → Pages → Deploy from branch → `main` → `/segun-success-app` if supported by the Pages setup, or configure a workflow to publish that folder). Use HTTPS. On Android, use the browser's Install app / Add to Home Screen option. On iPhone, use Safari → Share → Add to Home Screen. Browser support varies.

## 5. First-time operational setup

- Configure the business profile, currency, units and categories.
- Create staff Firebase Auth accounts and role documents using a trusted administrator process.
- Enter opening stock and opening balances with documented references.
- Verify units and product prices before processing live sales.
- Reconcile cash and bank opening balances before relying on reports.

## 6. Security and finance

- Never put Firebase Admin credentials or service-account private keys in browser code.
- Never make customer evidence or Drive folders public by default.
- Keep Firestore security rules enabled; never use test mode for production.
- Keep owner-role creation restricted to trusted setup.
- Correct posted financial records using reversing/adjusting entries, not destructive deletion.
- Require approval and independent review for refunds, discounts, stock adjustments and write-offs.
- Enable multi-factor authentication for owner/admin accounts where available.

## 7. Testing

Run `node --check src/app.js` and `node segun-success-app/scripts/extract-app-source.mjs` followed by `node --check src/app.full.js` for the PWA source. For the accounting backend run `npm install --prefix functions`, `npm run lint --prefix functions` and `npm test --prefix functions`. Check the finance console with `node --input-type=module --check < src/finance.js`. The Pages workflow runs these checks before publishing. Use `docs/ACCEPTANCE.md`, `docs/BACKUP_RECOVERY.md` and `docs/ACCOUNTING_AND_BANK_RECONCILIATION.md` for manual integration and recovery testing. Firebase and live Drive tests must be run after configuration; they cannot be marked passed beforehand.

## 8. Free-tier notes

Firebase Spark, GitHub Pages and Apps Script have quotas and product-specific limits. Firebase Cloud Functions require Blaze and a linked Cloud Billing account; the no-cost invocation tier does not remove the billing-account requirement and deployment storage can incur charges. Large-scale scheduled Firestore exports, SMS, WhatsApp and guaranteed push delivery may also require paid infrastructure. This repository does not automatically enable paid billing. Monitor provider quotas and stop before any paid upgrade.

See `docs/ACCOUNTING_AND_BANK_RECONCILIATION.md` for the full posting schema, reconciliation process, deployment steps and limitations.

See `docs/APPS_SCRIPT_ACCOUNTING_DEPLOYMENT.md` for the complete Google Apps Script, Drive upload, scheduled backup, restore and acceptance procedure.
