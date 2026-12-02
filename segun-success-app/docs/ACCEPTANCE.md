# Acceptance and verification checklist

## Implemented source components (not live-service verification)

- Responsive application shell, PWA manifest and service worker.
- Firebase Authentication/Firestore client foundation and role-aware Firestore rules.
- Product, inventory, POS, customer, supplier, purchase, expense, production and delivery workflows in the application module.
- POS stock deduction uses a Firestore transaction and rechecks stock.
- Journal form checks debit/credit equality before submission.
- Internal audit checks and CSV export helpers.
- Google Drive upload gateway validates Firebase ID tokens, checks the Firestore user profile for an active staff role, restricts file types and size, and stores files in the owner's Drive.
- Apps Script backup utility supports private JSON snapshots and create-only document restoration.
- GitHub Pages deployment workflow is included.

## Must be tested after configuration

- Owner sign-in/out and all role boundaries.
- Unauthorised access to financial collections is denied.
- Product/customer/supplier/expense workflows.
- POS stock validation, concurrent sales and duplicate retries.
- Part payments and outstanding balances.
- Journal balance and Firestore rules rejection of invalid entries.
- Audit warnings against known test fixtures.
- Drive upload allow-list, 8 MB limit, invalid/expired token rejection, inactive-role rejection and private access.
- Daily backup trigger, backup file integrity, restore into a test project, and reconciliation after restore.
- Apps Script CORS behaviour on Android, iOS and desktop.
- PWA installation over HTTPS.
- Firestore and Apps Script quotas.

## Not production-accepted / still requires further implementation or independent verification

- Server-authoritative public checkout and payment gateway integration.
- Automatic general-ledger posting for every sale, receipt, purchase, expense, refund, stock movement and production cost.
- Reconciled opening balances, bank reconciliation and complete accrual financial statements.
- Full role invitation and staff lifecycle administration.
- Verified point-in-time disaster recovery including nested Firestore subcollections.
- Independent professional audit or statutory certification.
- End-to-end live Firebase/Drive tests (requires the owner's Firebase and Google configuration).

Unchecked items must not be reported as passed. Do not use dashboard totals as statutory financial statements until posting workflows and reconciliations have been independently reviewed.
