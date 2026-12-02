/**
 * SEGUN SUCCESS Firestore backup and conservative restore utility.
 * Configure Script Properties:
 * FIREBASE_PROJECT_ID, DRIVE_ROOT_FOLDER_ID, BACKUP_OWNER_EMAIL.
 *
 * Run installDailyBackupTrigger() once from the Apps Script editor.
 * Restore is intentionally manual and create-only: it never overwrites live documents.
 * Limit access to this Apps Script project to the business owner and trusted administrators.
 */
const BACKUP_COLLECTIONS = [
  'users','products','stock_movements','customers','suppliers','sales','orders',
  'purchases','expenses','payments','journal_entries','audit_logs','audit_reports',
  'production_records','deliveries','uploaded_files','settings','notifications','backups'
];
const BACKUP_PAGE_SIZE = 300;

function backupConfig_() {
  const p=PropertiesService.getScriptProperties();
  const project=p.getProperty('FIREBASE_PROJECT_ID');
  const folder=p.getProperty('DRIVE_ROOT_FOLDER_ID');
  const owner=(p.getProperty('BACKUP_OWNER_EMAIL')||'').toLowerCase();
  if(!project||!folder||!owner) throw new Error('Set FIREBASE_PROJECT_ID, DRIVE_ROOT_FOLDER_ID and BACKUP_OWNER_EMAIL.');
  return {project,folder,owner};
}
function assertBackupOwner_() {
  const c=backupConfig_();
  const email=(Session.getEffectiveUser().getEmail()||'').toLowerCase();
  if(!email||email!==c.owner) throw new Error('Only the configured backup owner may run backup or restore operations.');
  return c;
}
function firestoreUrl_(project,collection,token) {
  return 'https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/databases/(default)/documents/'+encodeURIComponent(collection)+(token?'?pageSize='+BACKUP_PAGE_SIZE+'&pageToken='+encodeURIComponent(token):'?pageSize='+BACKUP_PAGE_SIZE);
}
function listCollection_(project,collection) {
  const docs=[];let token='';
  do {
    const res=UrlFetchApp.fetch(firestoreUrl_(project,collection,token),{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
    if(res.getResponseCode()!==200) throw new Error('Firestore backup failed for '+collection+': '+res.getContentText().slice(0,500));
    const data=JSON.parse(res.getContentText()||'{}');
    (data.documents||[]).forEach(d=>docs.push({name:d.name,fields:d.fields||{},createTime:d.createTime||null,updateTime:d.updateTime||null}));
    token=data.nextPageToken||'';
  } while(token);
  return docs;
}
function createBackupNow() {
  const c=assertBackupOwner_();
  const collections={};let count=0;
  BACKUP_COLLECTIONS.forEach(name=>{const docs=listCollection_(c.project,name);collections[name]=docs;count+=docs.length;});
  const payload={format:'segun-success-firestore-backup-v1',projectId:c.project,createdAt:new Date().toISOString(),collectionNames:BACKUP_COLLECTIONS,documentCount:count,collections:collections};
  const body=JSON.stringify(payload);
  const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,body).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');
  const folder=DriveApp.getFolderById(c.folder);
  const backups=getOrCreateFolder_(folder,'Backups');
  const file=backups.createFile('SEGUN_SUCCESS_BACKUP_'+Utilities.formatDate(new Date(),'UTC','yyyyMMdd_HHmmss')+'.json',body,MimeType.PLAIN_TEXT);
  file.setDescription('Private Firestore backup. SHA-256: '+digest+'; documents: '+count);
  Logger.log(JSON.stringify({fileId:file.getId(),fileName:file.getName(),documentCount:count,sha256:digest}));
  return {fileId:file.getId(),fileName:file.getName(),documentCount:count,sha256:digest};
}
function installDailyBackupTrigger() {
  assertBackupOwner_();
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='createBackupNow').forEach(t=>ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('createBackupNow').timeBased().everyDays(1).atHour(2).create();
  Logger.log('Daily backup trigger installed. Google schedules it within the selected hour.');
}
function restoreBackupCreateOnly(fileId) {
  const c=assertBackupOwner_();
  if(!fileId) throw new Error('Provide the Drive file ID of the backup to restore.');
  const file=DriveApp.getFileById(fileId);
  const payload=JSON.parse(file.getBlob().getDataAsString('UTF-8'));
  if(payload.format!=='segun-success-firestore-backup-v1'||payload.projectId!==c.project||!payload.collections) throw new Error('Backup format or Firebase project does not match.');
  let created=0,skipped=0;
  Object.keys(payload.collections).forEach(collection=>{
    if(BACKUP_COLLECTIONS.indexOf(collection)<0) throw new Error('Backup contains an unapproved collection: '+collection);
    payload.collections[collection].forEach(doc=>{
      const prefix='projects/'+c.project+'/databases/(default)/documents/'+collection+'/';
      if(!doc.name||doc.name.indexOf(prefix)!==0) throw new Error('Invalid document path in backup.');
      const url='https://firestore.googleapis.com/v1/'+doc.name+'?currentDocument.exists=false';
      const res=UrlFetchApp.fetch(url,{method:'patch',contentType:'application/json',payload:JSON.stringify({fields:doc.fields||{}}),headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
      if(res.getResponseCode()>=200&&res.getResponseCode()<300) created++;
      else if(res.getResponseCode()===409||res.getResponseCode()===400) skipped++;
      else throw new Error('Restore stopped at '+doc.name+': '+res.getContentText().slice(0,400));
    });
  });
  Logger.log(JSON.stringify({created:created,skipped:skipped,source:fileId}));
  return {created:created,skipped:skipped};
}

function restoreBackupPrompt() {
  assertBackupOwner_();
  const ui=SpreadsheetApp.getUi();
  const answer=ui.prompt('Restore SEGUN SUCCESS backup','Paste the private Drive backup file ID. This is create-only and will not overwrite existing documents.',ui.ButtonSet.OK_CANCEL);
  if(answer.getSelectedButton()!==ui.Button.OK) return;
  const result=restoreBackupCreateOnly(answer.getResponseText().trim());
  ui.alert('Restore finished. Created: '+result.created+'; skipped: '+result.skipped+'. Reconcile balances before reopening the system.');
}
