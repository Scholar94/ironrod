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
- Finance Control Centre UI, controlled posting of approved existing source transactions, standard chart of accounts, server-side double-entry posting functions, reversal and opening-balance journals, cumulative trial balance, period income statement, balance sheet and cash/bank movement summary.
- Bank statement CSV import, duplicate detection, one-to-one automatic matching, audited manual matching, reconciliation reports and accounting-period controls.
- Firestore rules deny browser-side journal creation/editing; ledger journals are written by trusted backend functions only.
- Staff role changes are owner-controlled; manager updates cannot change a user's role or active state.
- Customer-facing order reads are scoped to the authenticated creator; order documents are not publicly readable even when their status is Published. Internal customer, supplier, production and file metadata reads are restricted to relevant staff roles.
- Firestore staff access requires an existing `users/{uid}` profile with `active: true`; missing or false activation does not grant access.
- Audit reports are read-only to clients; only trusted backend code using privileged server credentials can create or modify them.
- Apps Script serializes sensitive posting, reversal, bank import/matching/reconciliation and period-control operations with a script lock.
- Automated Node VM tests execute the Apps Script journal builders directly, covering sales, purchases, expenses, receipts/payments, refunds, supplier returns, stock movements and production variance.
- GitHub Pages deployment workflow is included.

## Must be tested after configuration

- Owner sign-in/out and all role boundaries, including attempts by a manager to promote their own account or change another user's role.
- Customer isolation: a customer must not read another customer's orders, internal customer records, supplier records, production records or private file metadata.
- Unauthorised access to financial collections is denied.
- Product/customer/supplier/expense workflows.
- POS stock validation, concurrent sales and duplicate retries.
- Part payments and outstanding balances.
- Cloud Functions deployment, source-to-journal posting for all supported document types, including supplier returns, idempotency and failed-posting retry.
- Journal balance, reversals, opening balances, trial balance, period P&L and balance sheet against known fixtures.
- Bank CSV import, duplicate rows, unique/ambiguous matches, manual match audit trail, outstanding items and statement opening/closing variance.
- Accounting period closing, blocked pending postings, required reviewed reconciliations for each active bank account, owner-only reopening and retry after reopening.
- Audit warnings against known test fixtures.
- Online order lifecycle: customer order creation, customer-only order visibility, staff workflow updates, payment-field immutability and explicit payment confirmation from a trusted provider/backend.
- Report totals against known balanced journal fixtures, date boundaries, trial balance, period profit, balance sheet and cash/bank movement; verify CSV export contents, print layout and empty-report behaviour.
- Drive upload allow-list, actual decoded 8 MB limit, malformed base64 rejection, invalid/expired token rejection, inactive-role rejection and private access.
- New backup SHA-256 integrity verification, legacy-backup handling, create/restore locking and restore rejection when a checksummed file is modified.
- Daily backup trigger, backup file integrity, restore into a test project, and reconciliation after restore.
- Apps Script CORS behaviour on Android, iOS and desktop.
- PWA installation over HTTPS.
- Firestore and Apps Script quotas.

## Not production-accepted / still requires further implementation or independent verification

- The new Firestore rules and Apps Script changes must be deployed to their respective live services before the protections and serialization changes take effect. The GitHub Pages workflow does not deploy Apps Script or Firebase rules.
- Static security regression checks and Apps Script journal-builder unit tests do not replace Firebase Emulator or live role-account testing.

- Server-authoritative public checkout and payment gateway integration. Firestore now blocks client-side payment-status/paid-amount claims on order creation and blocks client edits to payment confirmation fields; this is a protective restriction, not a payment integration.
- Live posting and reconciliation are not accepted until the Firebase Cloud Functions backend is deployed and tested against the business's actual Firestore document schema.
- The current financial report set is not a complete indirect cash-flow statement, statutory tax return or certified set of accrual accounts. CSV and print presentation still require browser-level acceptance checks against known fixtures.
- Full bank-feed integration, automatic statement retrieval and bank-side API verification.
- Full role invitation and staff lifecycle administration.
- Verified point-in-time disaster recovery including nested Firestore subcollections.
- Independent professional audit or statutory certification.
- End-to-end live Firebase/Drive tests (requires the owner's Firebase and Google configuration).

Cloud Functions deployment requires Firebase Blaze and a linked Cloud Billing account; the no-cost invocation tier does not remove that requirement. Do not deploy if the business will not accept a billing account. Unchecked items must not be reported as passed. Do not use dashboard totals as statutory financial statements until posting workflows and reconciliations have been independently reviewed.
