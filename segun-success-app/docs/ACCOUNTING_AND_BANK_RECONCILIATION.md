# Accounting, double-entry posting and bank reconciliation

This package adds a server-authoritative accounting layer and a separate finance control centre at `finance.html`. It is an accounting implementation foundation; it must be configured and tested against the real business records before it is used as the official books.

## Included capabilities

- Standard NGN chart of accounts with owner-only creation of additional accounts.
- Automatic double-entry journals when a source document is marked exactly `status: "Posted"`.
- Automatic postings for sales, purchases, expenses, payments, refunds, supplier returns, stock adjustments and block-production cost transfers.
- Deterministic journal IDs to prevent duplicate journal posting when Firestore triggers retry.
- Apps Script execution locking serializes sensitive posting, reversal, bank import/matching/reconciliation and accounting-period operations to reduce concurrent double-processing.
- Append-only journal entries; direct client creation, editing and deletion are denied by Firestore rules.
- Source documents record `ledgerStatus`, `ledgerJournalId`, `ledgerPeriod` and any posting error. The Finance Control Centre also provides a controlled **Post an approved transaction** action for existing completed/approved source records.
- Opening balance journal, reversal journal and failed-posting retry.
- Cumulative trial balance, selected-period income statement, balance sheet and cash/bank movement summary.
- Bank account to ledger account mapping, CSV statement import, duplicate detection, conservative automatic matching, audited manual matching and accountant sign-off.
- Accounting period close/reopen controls. A closing period blocks new automatic postings; unresolved posted source records prevent closure.

## Chart of accounts

| Code | Account | Type | Normal balance |
|---|---|---|---|
| 1000 | Cash on hand | Asset | Debit |
| 1010 | Bank (default) | Asset | Debit |
| 1100 | Trade receivables | Asset | Debit |
| 1200 | Raw materials / resale inventory | Asset | Debit |
| 1210 | Finished goods inventory | Asset | Debit |
| 1300 | Input VAT recoverable | Asset | Debit |
| 2000 | Trade payables | Liability | Credit |
| 2100 | Output VAT payable | Liability | Credit |
| 2200 | Wages payable | Liability | Credit |
| 2300 | Manufacturing overhead clearing | Liability | Credit |
| 3000 | Owner capital | Equity | Credit |
| 3100 | Retained earnings | Equity | Credit |
| 4000 | Sales revenue | Income | Credit |
| 4050 | Sales returns and allowances | Contra-income | Debit |
| 4100 | Other income | Income | Credit |
| 4200 | Stock gains and adjustments | Income | Credit |
| 5000 | Cost of goods sold | Expense | Debit |
| 6000 | Operating expenses | Expense | Debit |
| 6100 | Stock losses | Expense | Debit |
| 6200 | Production variance | Expense | Debit |

Create a separate asset account for each real bank account (for example `1011` Access Bank, `1012` GTBank). Link each bank account to its own ledger account code. Do not link two different bank accounts to the same ledger code; doing so would mix their reconciliation activity. The default bank settlement code is `1010`. If more than one bank account is used, make sure each sale, purchase, payment or refund records the correct `bankLedgerAccountCode` (or `refundBankLedgerAccountCode`); the Finance Control Centre can add this field as a posting override for existing approved records.

## Required source document fields

All automatic posting triggers require the source record to be saved with `status: "Posted"`. Use a Firestore Timestamp or ISO date string in `date`. Amounts are NGN and non-negative; the system calculates debit and credit lines.

### Sales (`sales/{id}`)
- `status`: `Posted`
- `date`, `subtotal`, `taxAmount`, `total`
- `paidAmount`, `costOfGoodsSold` (or `cogs`; supply an explicit zero for non-inventory sales), and `paymentMethod` whenever `paidAmount` is above zero. For bank settlement, set `bankLedgerAccountCode` to the unique bank asset sub-account code (`cash`, `bank`, `bank_transfer`, `bank transfer`, `bank-transfer`, `transfer`, `pos`, `card`, `online`, `cheque` or `mobile_money`)
- optional `inventoryAccountCode` (defaults to `1200`; use `1210` for finished goods when appropriate)
- optional `invoiceNumber`, `createdBy` and `description`

### Purchases (`purchases/{id}`)
- `status`, `date`, `subtotal`, `taxAmount`, `total`
- `paidAmount`, `paymentMethod` whenever `paidAmount` is above zero, optional `bankLedgerAccountCode` for the selected bank sub-account, and optional `inventoryAccountCode` (defaults to `1200`)

### Expenses (`expenses/{id}`)
- `status`, `date`, `subtotal`, `taxAmount`, `total`
- `paidAmount` (defaults to zero, so an expense is treated as unpaid unless the amount paid is explicitly supplied), `paymentMethod` whenever the paid amount is above zero, optional `bankLedgerAccountCode`, and optional `expenseAccountCode` (must point to an active account of type `expense`; defaults to `6000`)

### Additional receipts and payments (`payments/{id}`)
- `status`, `date`, `amount`, `direction` and `paymentMethod`
- `paymentMethod` is required for every payment. Supported settlement values include cash, bank, bank transfer, POS/card, online, cheque and mobile money. Set `bankLedgerAccountCode` for the actual bank sub-account; optional `counterAccountCode` identifies the account being settled.
- `direction` values: `received`, `receipt`, `customer_receipt`, `in`, `paid`, `payment`, `supplier_payment` or `out`
- optional `counterAccountCode` to settle a specific receivable, payable or other approved ledger account.

**Avoid duplicate receipts:** `paidAmount` on a sale, purchase or expense already posts the initial payment portion. Create a separate `payments` record only for a later receipt/settlement that is not already included in that `paidAmount`.

### Supplier returns (`supplier_returns/{id}`)
- `status`, `date`, `subtotal`, `taxAmount`, `total` and optional `inventoryAccountCode` (defaults to `1200`).
- The journal debits trade payables, credits inventory and reverses input VAT. If the supplier pays cash back later, record a separate incoming payment with `counterAccountCode: "2000"`.

### Refunds (`refunds/{id}`)
- `status`, `date`, `subtotal`, `taxAmount`, `total`, `refundMethod`, optional `refundBankLedgerAccountCode`, and `costOfGoodsReversed` (or `cogsReversal`; supply explicit zero for a non-inventory refund)
- optional `inventoryAccountCode`

### Stock adjustments (`stock_movements/{id}`)
- `status`, `date`, `valuation` and `movementType`
- supported in: `in`, `adjustment_in`, `found`
- supported out: `out`, `adjustment_out`, `write_off`, `damage`, `loss`
- optional `inventoryAccountCode`

Do not separately post ordinary purchase receipts or sale stock issues as adjustment movements; the purchase and sale journals already account for inventory value and cost of goods sold.

### Production (`production_records/{id}`)
- `status`, `date`, `materialCost`, `labourCost`, `overheadCost` and optional `finishedGoodsValue`.
- The posting transfers raw materials and accrued labour/overhead into finished goods. Any difference between input cost and finished goods value is posted to production variance.

## Deploy the Firebase backend

The `firebase.json` file is in this folder.

1. Install Node.js 20 and the Firebase CLI.
2. From this `segun-success-app` directory, run `npm install --prefix functions`.
3. Sign in with the Google account that owns the Firebase project: `firebase login`.
4. Deploy the backend and rules: `firebase deploy --only functions,firestore:rules,firestore:indexes --project YOUR_FIREBASE_PROJECT_ID`.
5. In Firebase Console → Project settings → General → Your apps, copy the Firebase Web App config. Open `finance.html` on the deployed site, paste the config, and sign in as an active owner/manager/accountant.

**Billing requirement:** deploying Firebase Cloud Functions requires the Firebase Blaze plan with a linked Cloud Billing account. There is a no-cost usage tier, but a billing account/payment method is still required and usage above free quotas or some deployment storage can incur charges. Do not upgrade if you do not accept that requirement; the Cloud Functions backend is not deployed just because its source is in GitHub. See the official [Firebase Functions FAQ](https://firebase.google.com/docs/functions/faq-and-troubleshooting) and [Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans).

## First-time setup and validation

1. Confirm the signed-in Firebase user has `users/{uid}` with `role: "owner"` and `active: true`.
2. In Finance Control Centre, choose **Initialise accounts**. It creates missing standard accounts and does not overwrite existing account customisations.
3. Add separate bank ledger accounts (e.g. `1011` and `1012`) before adding each bank account.
4. Add the bank account with only the last four account-number digits. Do not store full bank credentials.
5. Enter and independently reconcile opening balances. Opening balance journal lines must balance exactly. The system allows one opening journal per calendar month; use the correct date and retain supporting evidence.
6. Create test transactions in a non-production Firebase project. Verify sale, purchase, expense, receipt, payment, refund, stock adjustment and production postings.
7. Confirm source documents show `ledgerStatus: "posted"` and point to the expected `ledgerJournalId`. Resolve `ledgerStatus: "error"` using the displayed error, correct the source/account setup and use **Retry a failed automatic posting**.
8. Generate trial balance, income statement and balance sheet. Confirm the trial balance is balanced and reconcile key balances to source documents.
9. Import a bank statement CSV with columns `date,amount,reference,description` (or `date,debit,credit,reference,description`). Positive amount = deposit; negative amount = withdrawal. Import is limited to 2,000 rows per call. Duplicate detection uses a bank reference where supplied; rows without a reference are preserved individually to avoid dropping legitimate identical payments. Do not import the same reference-free CSV more than once.
10. Run reconciliation with the bank statement's opening and closing balances. The system compares both balances with the ledger's opening and closing balances and checks that the statement movement equals closing less opening. Unique matches are automatic only when amount and date are close (within three days), with reference used when available. Ambiguous or unmatched items remain for review; a manual match requires a reason and an exact amount match.
11. Investigate unmatched items and statement opening/closing variance. The reconciliation tool does not invent adjustment entries. The accountant must sign off the report with an explanatory note and supplied statement opening/closing balances; period close requires every active bank account's reconciliation reports for that month to be reviewed.
12. Sign off each reconciliation with a review note. Reports with outstanding timing differences remain labelled `reviewed_with_outstanding_items`; the note is retained in the audit log.
13. Close the accounting period only after every posted source record has a ledger journal and every active bank account has all its reconciliation reports for that period signed off. Reopening a closed period is owner-only and requires a reason.

## Important controls and limitations

- Journals are append-only from the browser. Corrections should use a reversal and a new corrected source transaction.
- A cash or bank movement is never guessed: payment method is required whenever money is received or paid. The posting trigger runs when source records are marked `Posted`. For an existing `Completed`, `Paid`, `Received`, `Approved`, `Refunded`, `Adjusted` or `Produced` record, use the finance console's **Validate and post transaction** action; the callable accepts only the approved statuses for that collection and validates the journal before changing the source record to `Posted`. If a source record is missing required fields or accounts, it is marked with a posting error; it is not silently omitted.
- The accounting functions use the explicit fields listed above. If the existing POS/purchase/expense screens store different field names or use a different status label, map those fields before enabling live posting. Do not assume the current records are compatible without checking them.
- The trial balance is cumulative through the report end date. The income statement is for the selected period. The balance sheet is cumulative through the end date and includes accumulated earnings. The cash/bank figure is a movement summary, not a full indirect cash-flow statement.
- Bank reconciliation status is `review_required` until an accountant has reviewed the outstanding items. No automatic write-off or unexplained balancing adjustment is created.
- Firestore indexes, Firebase rules and Cloud Functions must all be deployed to the same project. The GitHub Pages workflow only deploys the static website.
- No live Firebase project was available to this source change, so no production posting, bank reconciliation, statutory audit or accounting certification is claimed.
