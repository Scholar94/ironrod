# Firestore data model
| Collection | Purpose |
|---|---|
| users | User profile, active status and role |
| products | Catalogue, prices and stock |
| stock_movements | Append-only stock movement records |
| customers | Customer directory and credit terms |
| suppliers | Supplier directory |
| sales | Sales invoices and payment state |
| orders | Customer order lifecycle |
| purchases | Goods received and supplier invoices |
| expenses | Expense claims and approvals |
| payments | Payment receipts and allocations |
| journal_entries | Server-created, append-only double-entry journal headers and lines |
| chart_of_accounts | Account codes, names, types and normal balances |
| bank_accounts | Bank account metadata linked to a unique asset ledger account |
| bank_statement_lines | Imported bank statement rows and match state |
| bank_reconciliations | Reconciliation report, matched items and outstanding items |
| bank_match_index | Server-only one-to-one index preventing reuse of journal lines |
| accounting_periods | Open, closing and closed period state and audit metadata |
| audit_logs | Append-only activity records |
| audit_reports | Dated automated audit results |
| production_records | Block production batches and costs |
| deliveries | Dispatch and delivery records |
| uploaded_files | Drive file metadata and ownership |
| settings | Business and integration configuration |
| notifications | User-targeted notifications |
| backups | Backup metadata and verification |

Financial and inventory events should be immutable after posting. Corrections should use reversals and adjustments. Never trust browser-supplied totals, prices, role names or approval states.

Automatic ledger posting status is stored on supported source records as `ledgerStatus`, `ledgerJournalId`, `ledgerPeriod`, and `ledgerError`. Only trusted backend code can create journal entries. See `ACCOUNTING_AND_BANK_RECONCILIATION.md` for the required transaction fields and posting rules.
