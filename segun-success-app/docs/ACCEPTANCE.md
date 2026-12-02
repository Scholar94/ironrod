# Acceptance and verification checklist
## Source checks represented in the package
- Application shell, responsive navigation and PWA manifest included.
- Service worker caches the app shell only.
- Firestore rules included.
- POS stock deduction uses a Firestore transaction and rechecks stock.
- Journal form enforces equal debit and credit totals.
- Audit screen labels its checks as internal automated review.
- CSV export helpers included.
- Drive gateway validates Firebase ID tokens and leaves files private by default.

## Must be tested after configuration
- Owner sign-in/out and role permissions.
- Unauthorised access to financial collections is denied.
- Product/customer/supplier/expense workflows.
- POS stock validation, concurrent sales and duplicate retries.
- Part payments and outstanding balances.
- Journal balance and rules rejection of unbalanced entries.
- Audit warnings against known test fixtures.
- Drive upload allow-list, size limit, invalid token rejection and private access.
- Apps Script CORS behaviour on Android, iOS and desktop.
- PWA installation over HTTPS.
- Firestore and Apps Script quotas.

## Not production-accepted
- Server-authoritative public checkout.
- Automatic journal posting for every business transaction.
- Opening balance reconciliation and complete accrual statements.
- Full role administration and invitations.
- Offline financial write queue.
- Scheduled verified backups and disaster recovery drill.
- Independent professional audit or statutory certification.

Unchecked items must not be reported as passed.
