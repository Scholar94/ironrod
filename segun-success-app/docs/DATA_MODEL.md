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
| journal_entries | Double-entry journal headers and lines |
| audit_logs | Append-only activity records |
| audit_reports | Dated automated audit results |
| production_records | Block production batches and costs |
| deliveries | Dispatch and delivery records |
| uploaded_files | Drive file metadata and ownership |
| settings | Business and integration configuration |
| notifications | User-targeted notifications |
| backups | Backup metadata and verification |

Financial and inventory events should be immutable after posting. Corrections should use reversals and adjustments. Never trust browser-supplied totals, prices, role names or approval states.
