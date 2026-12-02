# Backup, restore and recovery runbook

## What is included

- `backend/Backup.gs` snapshots the configured top-level Firestore collections to a private JSON file in the business owner's Drive.
- A daily Apps Script trigger can run the backup automatically.
- Each backup records its project ID, timestamp, document count and SHA-256 digest in the Drive file description/log.
- `restoreBackupCreateOnly(fileId)` is a deliberately conservative restore. It creates documents only when the document ID does not already exist. It never overwrites a current record.

## One-time configuration

1. Create/open a Google Apps Script project controlled by the business owner.
2. Add the contents of `backend/Code.gs` and `backend/Backup.gs` as script files. Add `appsscript.json` as the project manifest and enable display of the manifest in Project Settings.
3. In Project Settings → Script Properties, set:
   - `FIREBASE_PROJECT_ID`: exact Firebase project ID.
   - `FIREBASE_WEB_API_KEY`: Firebase Web API key (used only for Firebase ID-token lookup).
   - `DRIVE_ROOT_FOLDER_ID`: ID of the private SEGUN SUCCESS business Drive folder.
   - `BACKUP_OWNER_EMAIL`: Google account email of the person allowed to run backup/restore.
4. Enable the Cloud Firestore API for the Firebase project's linked Google Cloud project. Do not create or download a service-account private key.
5. Run `initialiseDriveFolders()` once and approve the requested scopes.
6. Run `createBackupNow()` manually. Confirm a JSON file appears inside the private `Backups` folder and check its document count.
7. Run `installDailyBackupTrigger()` once. Apps Script schedules it within the 2 AM hour in the `Africa/Lagos` time zone.
8. Restrict editor access to this Apps Script project. A trigger runs as the account that created it.

## Restore procedure

1. Stop staff from entering transactions and export a fresh backup of the current state.
2. Locate the chosen backup JSON in the private Drive `Backups` folder and copy its file ID.
3. In the Apps Script editor, select `restoreBackupCreateOnly`, provide the file ID when prompted by the function wrapper or call it from a trusted editor-only helper.
4. Review the execution log for created and skipped document counts.
5. Reconcile key balances, inventory quantities, outstanding customer/supplier balances and recent transactions before reopening the system.

The create-only restore does not replace changed documents or delete records created after the backup. It is intended for recovering missing documents without silently overwriting newer data. A full point-in-time rollback requires a separately planned maintenance window and an independently reviewed restore process.

## Important coverage and free-tier limitations

- Only the explicit top-level collections listed in `BACKUP_COLLECTIONS` are included. Firestore subcollections are not recursively exported by this script.
- This is a logical JSON snapshot, not a managed Firestore export or a transactional point-in-time snapshot. Writes occurring during a backup can make the snapshot span slightly different moments.
- Google Apps Script and Firestore quotas apply. Large databases may exceed Apps Script execution time or URL-fetch limits. Run a small test first and monitor execution history.
- Drive backups are private by default. Do not share the Backups folder publicly.
- Keep at least one separate copy of important backups in a second secure location.
- A successful trigger installation is not proof that a backup completed. Review the Drive folder and Apps Script execution history regularly.
- No SMS, WhatsApp or paid cloud service is required by this backup utility. Provider quotas and policies may change.
