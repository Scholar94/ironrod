# Google Apps Script Accounting Backend — Deployment Runbook

## Architecture

The Finance Control Centre continues to use Firebase Authentication and Firestore for staff sign-in and operational data. Trusted accounting writes now run through a Google Apps Script Web App that executes as the business owner's Google account and calls the Firestore REST API with the owner's OAuth token.

This removes the Firebase Cloud Functions dependency and therefore removes the requirement to upgrade the Firebase project to the Blaze plan solely for accounting functions. It does **not** make Google/Firebase usage unlimited: Firebase Spark quotas, Apps Script execution quotas, URL Fetch limits and Firestore request limits still apply.

## 1. Prepare Firebase / Google Cloud

1. Keep the existing Firebase project and Firestore database. Do not create a second database.
2. In Firebase Authentication, enable Email/Password and ensure the finance users already have active documents at `users/{uid}` with `role` equal to `owner`, `manager`, or `accountant`.
3. Copy the Firebase Web App configuration values: API key, Auth domain, Project ID, App ID and Messaging Sender ID.
4. In Google Cloud Console for the same Firebase project, note the **project number**. Under IAM, grant the Google account that will own/deploy the Apps Script project the **Cloud Datastore User** role (or the least-privilege Firestore data role available in that project). Do not grant broad Owner access just to make the script work.
5. Publish the repository's `firestore.rules` and `firestore.indexes.json` to the Firebase project. The rules keep journal entries and bank reconciliation artefacts protected from browser-side edits.

## 2. Create the Apps Script project

1. Open [Google Apps Script](https://script.google.com/) using the business owner's Google account.
2. Create a new standalone project named **SEGUN SUCCESS Accounting Gateway**.
3. Open **Project Settings**. Enable **Show "appsscript.json" manifest file in editor**.
4. Replace the default `Code.gs` with the complete contents of `accounting-apps-script/Code.gs` in this repository.
5. Replace the manifest with `accounting-apps-script/appsscript.json`.
6. In Project Settings, change the Apps Script project's Google Cloud Platform project to the **same Firebase/Google Cloud project number** recorded in Step 1. This ensures the OAuth token is issued in the project that owns Firestore.
7. In Apps Script **Project Settings → Script Properties**, add:
   - `FIREBASE_PROJECT_ID` = your Firebase project ID (not its display name)
   - `FIREBASE_WEB_API_KEY` = the Web API key from Firebase project settings
8. Save the project. Select `installAccountingTrigger` and run it once in the editor. Review and approve the requested scopes using the owner's account. This installs a five-minute scheduled posting scan.
9. Select `doGet` and run it once if the editor asks for authorisation. The first authorisation may require reviewing the OAuth consent screen for the linked Google Cloud project.

## 3. Deploy the Web App

1. Select **Deploy → New deployment → Web app**.
2. Description: `SEGUN SUCCESS Accounting Gateway`.
3. Execute as: **Me** (the business owner's account).
4. Who has access: **Anyone**. The endpoint is callable without a Google login, but every accounting request must carry a valid Firebase ID token and the server checks the caller's active Firestore user role.
5. Deploy, authorise if prompted, and copy the Web App URL ending in `/exec`. Do not share the Apps Script editor or owner account.
6. If you edit the code later, create a new deployment version or edit the deployment to point to the latest version. Saving the script alone does not update an existing versioned deployment.

## 4. Connect the Finance Control Centre

1. Open the deployed website and select **Finance / Accounting**.
2. Enter the same Firebase Web App configuration as the main business app.
3. Paste the Apps Script Web App `/exec` URL into the new **Google Apps Script Web App URL** field.
4. Connect and sign in with an active owner, manager or accountant account.
5. Initialise the chart of accounts as the owner. Add a separate active asset ledger sub-account for every bank account and map each bank account to its unique ledger code.
6. Test in a separate test Firebase project before processing live records.

## 5. Posting and reconciliation controls

- The five-minute trigger scans approved/completed source documents and attempts to post them. It covers sales, purchases, expenses, payments, refunds, supplier returns, stock movements and production records.
- The Finance Control Centre also supports controlled manual posting of a selected approved transaction, opening balance journals, reversals, financial statements, CSV statement import, reconciliation, manual matches, review sign-off and accounting period close/reopen.
- Posting is idempotent by source journal ID. If a record fails validation, its `ledgerStatus` is set to `error`; correct the source or mapping and use Retry from the Finance Control Centre.
- Sales require an explicit `costOfGoodsSold` (including zero for non-inventory sales). Refunds require an explicit `costOfGoodsReversed`. The app does not guess inventory valuation.
- Bank transactions must specify their settlement method. For multiple bank accounts, provide the correct `bankLedgerAccountCode` or use the finance console's posting override.
- Reconciliation never creates an unexplained balancing journal. An authorised reviewer must document outstanding timing differences before sign-off.
- Period close is blocked if source postings are pending, journals are out of balance, or active bank accounts lack a reviewed reconciliation for that period.

## 6. Security and operating limits

- Never put a Google service-account key, OAuth access token or Firebase private credential in the browser.
- The Firebase Web API key is not a secret; the Apps Script endpoint URL is also not an authentication credential.
- The gateway verifies Firebase ID tokens with Firebase Authentication and checks `users/{uid}` for an active authorised role before every action.
- The Apps Script executes with the owner's Firestore permissions. Protect the Apps Script project, restrict editor access, enable two-step verification on the owner account and review Apps Script executions regularly.
- The five-minute trigger is best-effort. Apps Script quotas and execution time limits apply. Large imports should be split into smaller files. The current import limit is 2,000 rows per request.
- This implementation uses multiple Firestore REST writes rather than a single Firestore transaction for every multi-document operation. Use a test project first, retain backups, and review the audit log. Do not run simultaneous reconciliation jobs for the same bank account/date range.
- Apps Script and Firebase free quotas can change. Google may enforce daily quotas or throttling. This design avoids a mandatory billing-account upgrade for Cloud Functions; it does not guarantee unlimited or zero-cost operation.

## 7. Verification checklist

- [ ] Apps Script is linked to the same Google Cloud project as Firebase.
- [ ] Owner has the required Firestore IAM data permission.
- [ ] Script Properties contain the correct project ID and API key.
- [ ] `installAccountingTrigger` completed successfully.
- [ ] Web App deployment executes as owner and has the intended access setting.
- [ ] Finance console accepts a valid authorised Firebase login.
- [ ] An unauthorised role is rejected by the gateway.
- [ ] A test sale posts a balanced journal exactly once.
- [ ] A duplicate trigger run does not create a duplicate journal.
- [ ] A test bank CSV imports, matches and signs off as expected.
- [ ] Opening balances and trial balance are independently reviewed before live use.

## Troubleshooting

- **Firestore 403:** confirm the Apps Script project is linked to the correct GCP project and the deploying account has Firestore data permissions.
- **Invalid/expired sign-in:** sign out and sign back into the Finance Control Centre; the gateway validates the Firebase ID token on every request.
- **Apps Script authorisation error:** run `installAccountingTrigger` manually from the editor and approve the requested scopes.
- **Gateway URL error:** use the deployed Web App URL ending in `/exec`, not the Apps Script editor URL or a `/dev` test URL.
- **Posting error:** inspect the source record's `ledgerError`; verify status, totals, VAT, settlement method, account mapping and explicit COGS values.
