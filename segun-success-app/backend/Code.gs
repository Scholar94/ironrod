/** SEGUN SUCCESS Drive upload gateway. Deploy as Web App: Execute as Me.
 * Script Properties: FIREBASE_WEB_API_KEY, FIREBASE_PROJECT_ID, DRIVE_ROOT_FOLDER_ID.
 * Uploads require a valid Firebase session AND an active staff/owner profile.
 */
const MAX_BYTES=8*1024*1024;
const ALLOWED_MIME=new Set(['image/jpeg','image/png','image/webp','application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const FOLDERS=['Product Images','Customer Documents','Supplier Documents','Sales Receipts','Purchase Invoices','Expense Receipts','Payment Evidence','Delivery Documents','Staff Documents','Reports','Backups','Other'];
const STAFF_ROLES=['owner','manager','accountant','sales','cashier','inventory','storekeeper'];
function json_(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
function doGet(){return json_({service:'SEGUN SUCCESS Drive Gateway',status:'ready'});}
function doPost(e){try{
 const b=JSON.parse(e.postData.contents||'{}');
 if(b.action!=='upload')throw new Error('Unsupported action.');
 const identity=verifyFirebaseToken_(b.idToken);
 requireStaff_(identity);
 const name=String(b.fileName||'upload').replace(/[\\/:*?"<>|\\r\\n]/g,'_').slice(0,120);
 const mime=String(b.mimeType||'application/octet-stream');const category=FOLDERS.includes(b.category)?b.category:'Other';
 if(!ALLOWED_MIME.has(mime))throw new Error('File type is not permitted.');
 if(!b.data||typeof b.data!=='string')throw new Error('File data is missing.');
 if(b.data.length>Math.ceil(MAX_BYTES*4/3)+8)throw new Error('File exceeds 8 MB limit.');
 const bytes=Utilities.base64Decode(b.data);if(bytes.length>MAX_BYTES)throw new Error('File exceeds 8 MB limit.');
 const rootId=PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');if(!rootId)throw new Error('Drive root folder is not configured.');
 const root=DriveApp.getFolderById(rootId);const folder=getOrCreateFolder_(root,category);const file=folder.createFile(Utilities.newBlob(bytes,mime,name));
 file.setDescription('SEGUN SUCCESS upload by '+identity.email+' ('+identity.localId+')');
 return json_({success:true,fileId:file.getId(),fileName:file.getName(),mimeType:mime,size:bytes.length,uploadedBy:identity.email});
 }catch(err){return json_({success:false,error:String(err.message||err)});}}
function verifyFirebaseToken_(token){
 if(!token)throw new Error('Authentication token required.');
 const key=PropertiesService.getScriptProperties().getProperty('FIREBASE_WEB_API_KEY');if(!key)throw new Error('Firebase API key is not configured.');
 const res=UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(key),{method:'post',contentType:'application/json',payload:JSON.stringify({idToken:token}),muteHttpExceptions:true});
 const data=JSON.parse(res.getContentText()||'{}');if(res.getResponseCode()!==200||!data.users||!data.users.length)throw new Error('Invalid or expired Firebase session.');
 const user=data.users[0];if(user.disabled)throw new Error('Account disabled.');return {localId:user.localId,email:user.email||'unknown'};
}
function requireStaff_(identity){
 const project=PropertiesService.getScriptProperties().getProperty('FIREBASE_PROJECT_ID');if(!project)throw new Error('Firebase project ID is not configured.');
 const url='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/databases/(default)/documents/users/'+encodeURIComponent(identity.localId);
 const res=UrlFetchApp.fetch(url,{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
 if(res.getResponseCode()!==200)throw new Error('No authorised staff profile exists for this account.');
 const doc=JSON.parse(res.getContentText()||'{}');const f=doc.fields||{};
 const role=f.role&&f.role.stringValue;const active=!(f.active&&f.active.booleanValue===false);
 if(!active||!STAFF_ROLES.includes(role))throw new Error('An active staff account is required for Drive uploads.');
}
function getOrCreateFolder_(root,name){const it=root.getFoldersByName(name);return it.hasNext()?it.next():root.createFolder(name);}
function initialiseDriveFolders(){const id=PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');if(!id)throw new Error('Set DRIVE_ROOT_FOLDER_ID first.');const root=DriveApp.getFolderById(id);FOLDERS.forEach(n=>getOrCreateFolder_(root,n));Logger.log('Drive folders ready: '+FOLDERS.length);}
