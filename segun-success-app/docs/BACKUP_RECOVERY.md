# Backup, restore and recovery runbook

## What is included

- `backend/Backup.gs` snapshots the configured top-level Firestore collections to a private JSON file in the business owner's Drive.
- A daily Apps Script trigger can run the backup automatically. The active Finance Control Centre gateway stores snapshots in the configured private Drive folder and serializes backup/restore work with its Apps Script script lock.
- Each backup records its project ID, timestamp, document count and SHA-256 digest in the Drive file description/log.
- The active gateway's `restoreDriveBackup` is a deliberately conservative restore. It creates documents only when the document ID does not already exist. It never overwrites a current record. New snapshots include a SHA-256 integrity digest, which is verified before restore. Older version-1 snapshots without a digest remain identifiable as legacy and do not have cryptographic integrity verification.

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
3. In Script Properties, set `RESTORE_BACKUP_FILE_ID` to the chosen Drive file ID. In the Apps Script editor, run `restoreBackupFromConfiguredFile()`.
4. Review the execution log for created and skipped document counts.
5. Reconcile key balances, inventory quantities, outstanding customer/supplier balances and recent transactions before reopening the system.

The create-only restore does not replace changed documents or delete records created after the backup. It is intended for recovering missing documents without silently overwriting newer data. A full point-in-time rollback requires a separately planned maintenance window and an independently reviewed restore process.

## Important coverage and free-tier limitations

- Only the explicit top-level collections listed in `BACKUP_COLLECTIONS` are included. Firestore subcollections are not recursively exported by this script. Firebase Authentication users/passwords and Drive binary file contents are not included; uploaded-file metadata may be backed up, but the actual files remain in Drive.
- This is a logical JSON snapshot, not a managed Firestore export or a transactional point-in-time snapshot. The script lock serializes operations that use this gateway's lock, but does not stop direct client Firestore writes or other external services. Writes occurring during a backup can make the snapshot span slightly different moments.
- Google Apps Script and Firestore quotas apply. Large databases may exceed Apps Script execution time or URL-fetch limits. Run a small test first and monitor execution history.
- Drive backups are private by default. Do not share the Backups folder publicly.
- Keep at least one separate copy of important backups in a second secure location.
- A successful trigger installation is not proof that a backup completed. Review the Drive folder and Apps Script execution history regularly.
- New uploads are restricted to an allow-list of image, PDF, text/CSV, DOCX, XLSX and PPTX MIME types. The gateway validates base64 input and enforces an actual decoded size limit of 8 MB. Drive files are stored in the owner's Drive and are not automatically public.
- No SMS, WhatsApp or paid cloud service is required by this backup utility. Provider quotas and policies may change.
