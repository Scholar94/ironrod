/** SEGUN SUCCESS Drive upload gateway. Deploy as Web App: Execute as Me.
 * Script Properties: FIREBASE_WEB_API_KEY, DRIVE_ROOT_FOLDER_ID.
 */
const MAX_BYTES=8*1024*1024;
const ALLOWED_MIME=new Set(['image/jpeg','image/png','image/webp','application/pdf','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const FOLDERS=['Product Images','Customer Documents','Supplier Documents','Sales Receipts','Purchase Invoices','Expense Receipts','Payment Evidence','Delivery Documents','Staff Documents','Reports','Backups','Other'];
function json_(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
function doGet(){return json_({service:'SEGUN SUCCESS Drive Gateway',status:'ready'});}
function doPost(e){try{
 const b=JSON.parse(e.postData.contents||'{}');if(b.action!=='upload')throw new Error('Unsupported action.');
 const identity=verifyFirebaseToken_(b.idToken);
 const name=String(b.fileName||'upload').replace(/[\\/:*?"<>|\r\n]/g,'_').slice(0,120);
 const mime=String(b.mimeType||'application/octet-stream');const category=FOLDERS.includes(b.category)?b.category:'Other';
 if(!ALLOWED_MIME.has(mime))throw new Error('File type is not permitted.');
 if(!b.data||typeof b.data!=='string')throw new Error('File data is missing.');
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
function getOrCreateFolder_(root,name){const it=root.getFoldersByName(name);return it.hasNext()?it.next():root.createFolder(name);}
function initialiseDriveFolders(){const id=PropertiesService.getScriptProperties().getProperty('DRIVE_ROOT_FOLDER_ID');if(!id)throw new Error('Set DRIVE_ROOT_FOLDER_ID first.');const root=DriveApp.getFolderById(id);FOLDERS.forEach(n=>getOrCreateFolder_(root,n));Logger.log('Drive folders ready: '+FOLDERS.length);}
