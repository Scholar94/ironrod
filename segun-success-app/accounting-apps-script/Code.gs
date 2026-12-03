/**
 * SEGUN SUCCESS — Apps Script accounting gateway
 * Deploy as Web App: Execute as owner; access Anyone.
 * Script Properties: FIREBASE_PROJECT_ID, FIREBASE_WEB_API_KEY.
 * Requires scopes: script.external_request, datastore, userinfo.email, drive.
 */
const CFG = {
 REGION:'',
 COLLECTIONS:['sales','purchases','expenses','payments','refunds','supplier_returns','stock_movements','production_records'],
 BACKUP_COLLECTIONS:['users','products','stock_movements','customers','suppliers','sales','orders','purchases','expenses','payments','journal_entries','audit_logs','audit_reports','production_records','deliveries','uploaded_files','settings','refunds','supplier_returns','chart_of_accounts','bank_accounts','bank_statement_lines','bank_reconciliations','accounting_periods','bank_match_index','notifications','backups','backup_restore_tests']
};
const A = {CASH:'1000',BANK:'1010',AR:'1100',RAW:'1200',FINISHED:'1210',INPUT_VAT:'1300',AP:'2000',OUTPUT_VAT:'2100',WAGES:'2200',OVERHEAD:'2300',CAPITAL:'3000',RETAINED:'3100',SALES:'4000',RETURNS:'4050',COGS:'5000',OPEX:'6000',STOCK_LOSS:'6100',STOCK_GAIN:'4200',VARIANCE:'6200'};
const ACCOUNTS = [
 ['1000','Cash on hand','asset','debit'],['1010','Bank','asset','debit'],['1100','Trade receivables','asset','debit'],['1200','Raw materials inventory','asset','debit'],['1210','Finished goods inventory','asset','debit'],['1300','Input VAT recoverable','asset','debit'],['2000','Trade payables','liability','credit'],['2100','Output VAT payable','liability','credit'],['2200','Wages payable','liability','credit'],['2300','Manufacturing overhead clearing','liability','credit'],['3000','Owner capital','equity','credit'],['3100','Retained earnings','equity','credit'],['4000','Sales revenue','income','credit'],['4050','Sales returns and allowances','contra_income','debit'],['4100','Other income','income','credit'],['4200','Stock gains and adjustments','income','credit'],['5000','Cost of goods sold','expense','debit'],['6000','Operating expenses','expense','debit'],['6100','Stock losses','expense','debit'],['6200','Production variance','expense','debit']
];
function doGet(){return out({ok:true,service:'SEGUN SUCCESS accounting gateway',version:'1.0.0',message:'POST an authenticated accounting action.'});}
function doPost(e){
 try{
  const body=JSON.parse(e.postData.contents||'{}'), user=authorise_(body.idToken);
  const p=body.payload||body;
  const result=dispatch_(String(body.action||''),p,user);
  return out({success:true,data:result});
 }catch(err){return out({success:false,error:String(err.message||err)});}
}
function out(o){return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);}
function prop_(k){const v=PropertiesService.getScriptProperties().getProperty(k);if(!v)throw new Error('Apps Script setup is incomplete: set Script Property '+k+'.');return v;}
function authorise_(idToken){
 if(!idToken)throw new Error('Sign in again. Firebase ID token is missing.');
 const key=prop_('FIREBASE_WEB_API_KEY');
 const r=UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(key),{method:'post',contentType:'application/json',payload:JSON.stringify({idToken}),muteHttpExceptions:true});
 const j=JSON.parse(r.getContentText());if(r.getResponseCode()!==200||!j.users||!j.users.length)throw new Error('Your sign-in session is invalid or expired.');
 const u=j.users[0];if(u.disabled)throw new Error('This user account is disabled.');
 const profile=fsGet_('users/'+u.localId);if(!profile||profile.active===false||!['owner','manager','accountant'].includes(profile.role))throw new Error('An active owner, manager or accountant account is required.');
 return {uid:u.localId,email:u.email||'',role:profile.role};
}
function project_(){return prop_('FIREBASE_PROJECT_ID');}
function base_(){return 'https://firestore.googleapis.com/v1/projects/'+project_()+'/databases/(default)/documents';}
function fsGet_(path){const r=UrlFetchApp.fetch(base_()+'/'+path.split('/').map(encodeURIComponent).join('/'),{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});if(r.getResponseCode()===404)return null;if(r.getResponseCode()>=300)throw new Error('Firestore read failed: '+r.getContentText());return decodeDoc_(JSON.parse(r.getContentText()));}
function fsList_(collection){
 let token='',all=[];
 do{let url=base_()+'/'+collection+'?pageSize=500';if(token)url+='&pageToken='+encodeURIComponent(token);const r=UrlFetchApp.fetch(url,{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});if(r.getResponseCode()>=300)throw new Error('Firestore list failed: '+r.getContentText());const j=JSON.parse(r.getContentText());(j.documents||[]).forEach(d=>all.push({id:d.name.split('/').pop(),data:decodeDoc_(d)}));token=j.nextPageToken||'';}while(token&&all.length<10000);
 return all;
}
function fsWrite_(path,data,merge){
 const url=base_()+'/'+path.split('/').map(encodeURIComponent).join('/');
 const fields=encodeFields_(data),method=merge?'PATCH':'PATCH';
 const mask=merge?'?updateMask.fieldPaths='+Object.keys(data).map(encodeURIComponent).join('&updateMask.fieldPaths='):'';
 const r=UrlFetchApp.fetch(url+mask,{method,contentType:'application/json',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},payload:JSON.stringify({fields}),muteHttpExceptions:true});
 if(r.getResponseCode()===404){fsCreate_(path,data);return fsGet_(path);}if(r.getResponseCode()>=300)throw new Error('Firestore write failed: '+r.getContentText());return decodeDoc_(JSON.parse(r.getContentText()));
}
function fsCreate_(path,data){
 const parts=path.split('/'),col=parts.shift(),id=parts.join('/'),url=base_()+'/'+col+'?documentId='+encodeURIComponent(id);
 const r=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},payload:JSON.stringify({fields:encodeFields_(data)}),muteHttpExceptions:true});
 if(r.getResponseCode()>=300){if(r.getResponseCode()===409)return false;throw new Error('Firestore create failed: '+r.getContentText());}return true;
}
function fsDeleteField_(){return null;}
function encodeFields_(o){const x={};Object.keys(o).forEach(k=>{if(o[k]!==undefined)x[k]=encodeValue_(o[k]);});return x;}
function encodeValue_(v){
 if(v===null)return {nullValue:null};if(v instanceof Date)return {timestampValue:v.toISOString()};
 if(typeof v==='boolean')return {booleanValue:v};if(typeof v==='number')return Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
 if(typeof v==='string')return {stringValue:v};if(Array.isArray(v))return {arrayValue:{values:v.map(encodeValue_)}};
 if(typeof v==='object'){const f={};Object.keys(v).forEach(k=>{f[k]=encodeValue_(v[k]);});return {mapValue:{fields:f}};}
 return {nullValue:null};
}
function decodeDoc_(d){return decodeFields_(d.fields||{});}
function decodeFields_(f){const o={};Object.keys(f).forEach(k=>o[k]=decodeValue_(f[k]));return o;}
function decodeValue_(v){if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return v.doubleValue;if('booleanValue'in v)return v.booleanValue;if('nullValue'in v)return null;if('timestampValue'in v)return new Date(v.timestampValue);if('arrayValue'in v)return (v.arrayValue.values||[]).map(decodeValue_);if('mapValue'in v)return decodeFields_(v.mapValue.fields||{});return null;}
function withScriptLock_(work){
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(30000))throw new Error('Another financial operation is being processed. Please wait briefly and try again.');
 try{return work();}finally{lock.releaseLock();}
}
function dispatch_(a,p,u){
 switch(a){
 case 'initialiseAccounting':return initAccounts_(u);
 case 'createChartAccount':return createAccount_(p,u);
 case 'postFinancialDocument':return withScriptLock_(()=>postSource_(p,u));
 case 'retryLedgerPosting':return withScriptLock_(()=>retry_(p,u));
 case 'createOpeningBalanceJournal':return withScriptLock_(()=>opening_(p,u));
 case 'reverseJournalEntry':return withScriptLock_(()=>reverse_(p,u));
 case 'getFinancialStatements':return statements_(p);
 case 'importBankStatementLines':return withScriptLock_(()=>importBank_(p,u));
 case 'reconcileBankAccount':return withScriptLock_(()=>reconcile_(p,u));
 case 'confirmBankMatch':return withScriptLock_(()=>manualMatch_(p,u));
 case 'finaliseBankReconciliation':return withScriptLock_(()=>finalise_(p,u));
 case 'closeAccountingPeriod':return withScriptLock_(()=>closePeriod_(p,u));
 case 'reopenAccountingPeriod':return withScriptLock_(()=>reopenPeriod_(p,u));
 case 'installScheduledTasks':return installScheduledTasks_(u);
 case 'driveStatus':return driveStatus_(u);
 case 'upload':return uploadDriveFile_(p,u);
 case 'createDriveBackup':return createDriveBackup_(u);
 case 'listDriveBackups':return listDriveBackups_(u);
 case 'restoreDriveBackup':return withScriptLock_(()=>restoreDriveBackup_(p,u));
 case 'backupRestoreTest':return withScriptLock_(()=>backupRestoreTest_(u));
 case 'auditBackupCollections':return auditBackupCollections_(u);
 default:throw new Error('Unsupported accounting action: '+a);
 }
}
function initAccounts_(u){if(u.role!=='owner')throw new Error('Only the owner can initialise the chart.');let n=0;ACCOUNTS.forEach(a=>{if(!fsGet_('chart_of_accounts/'+a[0])){fsCreate_('chart_of_accounts/'+a[0],{code:a[0],name:a[1],type:a[2],normalBalance:a[3],active:true,systemAccount:true,createdAt:new Date()});n++;}});fsWrite_('settings/accounting',{currency:'NGN',baseCurrency:'NGN',method:'accrual',initialisedAt:new Date(),initialisedBy:u.uid},true);return {accounts:ACCOUNTS.length,created:n,currency:'NGN'};}
function createAccount_(p,u){if(u.role!=='owner')throw new Error('Only the owner can add chart accounts.');const expected={asset:'debit',expense:'debit',contra_income:'debit',liability:'credit',equity:'credit',income:'credit'};if(!/^[0-9A-Z_-]{4,16}$/.test(p.code||'')||String(p.name||'').trim().length<2||expected[p.type]!==p.normalBalance)throw new Error('Invalid account code, name, type or normal balance.');if(fsGet_('chart_of_accounts/'+p.code))throw new Error('That account code already exists.');fsCreate_('chart_of_accounts/'+p.code,{code:p.code,name:p.name,type:p.type,normalBalance:p.normalBalance,active:true,systemAccount:false,createdBy:u.uid,createdAt:new Date()});return {code:p.code};}
function money_(v,label){const n=Number(v==null?0:v);if(!isFinite(n)||n<0)throw new Error((label||'Amount')+' must be a non-negative number.');return Math.round((n+Number.EPSILON)*100)/100;}
function ln_(code,d,c,m){return {accountCode:String(code),debit:money_(d),credit:money_(c),memo:m||''};}
function norm_(lines){lines=lines.filter(x=>x.debit||x.credit);const d=money_(lines.reduce((s,x)=>s+x.debit,0)),c=money_(lines.reduce((s,x)=>s+x.credit,0));if(lines.length<2||Math.abs(d-c)>.009)throw new Error('Journal is not balanced.');return {lines,totalDebit:d,totalCredit:c};}
function settle_(method,bank){const m=String(method||'').toLowerCase().trim();if(['bank','transfer','bank_transfer','bank transfer','bank-transfer','pos','card','online','cheque','mobile_money','mobile money'].includes(m))return bank||A.BANK;if(['cash','cash_on_hand','cash on hand'].includes(m))return A.CASH;throw new Error('A valid cash or bank payment method is required.');}
function build_(c,d){
 const total=money_(d.total!=null?d.total:(d.grandTotal!=null?d.grandTotal:d.amount),'Total'),tax=money_(d.taxAmount!=null?d.taxAmount:(d.vatAmount||0),'Tax'),net=money_(d.subtotal!=null?d.subtotal:total-tax,'Net');if(Math.abs(net+tax-total)>.01)throw new Error('Subtotal plus tax must equal total.');
 const lines=[];
 if(c==='sales'){const paid=money_(d.paidAmount!=null?d.paidAmount:(d.paymentStatus==='Paid'?total:0));if(paid>total)throw new Error('Paid amount exceeds total.');if(paid)lines.push(ln_(settle_(d.paymentMethod,d.bankLedgerAccountCode),paid,0,'Sale receipt'));if(total-paid)lines.push(ln_(A.AR,total-paid,0,'Customer balance'));lines.push(ln_(A.SALES,0,net,'Sales revenue'));if(tax)lines.push(ln_(A.OUTPUT_VAT,0,tax,'Output VAT'));if(d.costOfGoodsSold===undefined&&d.cogs===undefined)throw new Error('Cost of goods sold must be supplied, including zero for non-inventory sales.');const cost=money_(d.costOfGoodsSold!=null?d.costOfGoodsSold:d.cogs);if(cost){lines.push(ln_(A.COGS,cost,0,'Cost of goods sold'),ln_(d.inventoryAccountCode||A.RAW,0,cost,'Inventory issued'));}}
 else if(c==='purchases'){const paid=money_(d.paidAmount||0);if(paid>total)throw new Error('Paid amount exceeds total.');lines.push(ln_(d.inventoryAccountCode||A.RAW,net,0,'Materials purchased'));if(tax)lines.push(ln_(A.INPUT_VAT,tax,0,'Input VAT'));if(paid)lines.push(ln_(settle_(d.paymentMethod,d.bankLedgerAccountCode),0,paid,'Supplier payment'));if(total-paid)lines.push(ln_(A.AP,0,total-paid,'Supplier balance'));}
 else if(c==='expenses'){const paid=money_(d.paidAmount||0);if(paid>total)throw new Error('Paid amount exceeds total.');lines.push(ln_(d.expenseAccountCode||A.OPEX,net,0,'Business expense'));if(tax)lines.push(ln_(A.INPUT_VAT,tax,0,'Input VAT'));if(paid)lines.push(ln_(settle_(d.paymentMethod,d.bankLedgerAccountCode),0,paid,'Expense paid'));if(total-paid)lines.push(ln_(A.AP,0,total-paid,'Expense payable'));}
 else if(c==='payments'){const amount=money_(d.amount||d.total),bank=settle_(d.paymentMethod,d.bankLedgerAccountCode),dir=String(d.direction||d.type||'received').toLowerCase();if(['received','receipt','customer_receipt','in'].includes(dir))return norm_([ln_(bank,amount,0,'Payment received'),ln_(d.counterAccountCode||A.AR,0,amount,'Receivable settled')]);if(['paid','payment','supplier_payment','out'].includes(dir))return norm_([ln_(d.counterAccountCode||A.AP,amount,0,'Payable settled'),ln_(bank,0,amount,'Payment made')]);throw new Error('Payment direction must be received or paid.');}
 else if(c==='refunds'){if(d.costOfGoodsReversed===undefined&&d.cogsReversal===undefined)throw new Error('Cost of goods reversed must be supplied, including zero.');const cost=money_(d.costOfGoodsReversed!=null?d.costOfGoodsReversed:d.cogsReversal);lines.push(ln_(A.RETURNS,net,0,'Sales refund'));if(tax)lines.push(ln_(A.OUTPUT_VAT,tax,0,'Output VAT reversal'));lines.push(ln_(settle_(d.refundMethod||d.paymentMethod,d.refundBankLedgerAccountCode||d.bankLedgerAccountCode),0,total,'Refund paid'));if(cost){lines.push(ln_(d.inventoryAccountCode||A.FINISHED,cost,0,'Returned inventory'),ln_(A.COGS,0,cost,'Reverse cost of sales'));}}
 else if(c==='supplier_returns'){lines.push(ln_(A.AP,total,0,'Supplier return'));lines.push(ln_(d.inventoryAccountCode||A.RAW,0,net,'Inventory returned'));if(tax)lines.push(ln_(A.INPUT_VAT,0,tax,'Reverse input VAT'));}
 else if(c==='stock_movements'){const v=money_(d.valuation!=null?d.valuation:(d.totalValue||d.amount)),k=String(d.movementType||d.type||'').toLowerCase();if(['in','adjustment_in','found'].includes(k))return norm_([ln_(d.inventoryAccountCode||A.RAW,v,0,'Stock received'),ln_(A.STOCK_GAIN,0,v,'Stock gain')]);if(['out','adjustment_out','write_off','damage','loss'].includes(k))return norm_([ln_(A.STOCK_LOSS,v,0,'Stock loss'),ln_(d.inventoryAccountCode||A.RAW,0,v,'Stock issued')]);throw new Error('Unsupported stock movement type.');}
 else if(c==='production_records'){const m=money_(d.materialCost||0),l=money_(d.labourCost||0),o=money_(d.overheadCost||0),v=money_(d.finishedGoodsValue!=null?d.finishedGoodsValue:(d.outputValue!=null?d.outputValue:m+l+o));if(!(m+l+o+v))throw new Error('Production has no cost values.');if(v)lines.push(ln_(A.FINISHED,v,0,'Finished goods'));if(m)lines.push(ln_(A.RAW,0,m,'Raw materials consumed'));if(l)lines.push(ln_(A.WAGES,0,l,'Labour accrued'));if(o)lines.push(ln_(A.OVERHEAD,0,o,'Overhead applied'));if(m+l+o>v)lines.push(ln_(A.VARIANCE,m+l+o-v,0,'Production variance'));if(v>m+l+o)lines.push(ln_(A.VARIANCE,0,v-m-l-o,'Production variance'));}
 return norm_(lines);
}
function date_(d){const x=new Date(d.date||d.transactionDate||d.createdAt||d.postedAt||new Date());if(!isFinite(x.getTime()))throw new Error('Invalid transaction date.');return x;}
function period_(d){return d.getUTCFullYear()+'-'+('0'+(d.getUTCMonth()+1)).slice(-2);}
function assertPeriod_(dt){const p=fsGet_('accounting_periods/'+period_(dt));if(p&&p.status!=='open')throw new Error('Accounting period '+period_(dt)+' is '+p.status+'.');}
function accounts_(){const m={};ACCOUNTS.forEach(a=>m[a[0]]={code:a[0],name:a[1],type:a[2],normalBalance:a[3],active:true});fsList_('chart_of_accounts').forEach(x=>m[x.id]=x.data);return m;}
function postSource_(p,u){
 const c=p.collection,id=String(p.id||'').trim();if(!CFG.COLLECTIONS.includes(c)||!id)throw new Error('Choose a supported source collection and document ID.');
 const d=fsGet_(c+'/'+id);if(!d)throw new Error('Source transaction not found.');const allowed={sales:['completed','paid','approved','posted'],purchases:['received','completed','approved','paid','posted'],expenses:['approved','completed','paid','posted'],payments:['received','completed','paid','approved','posted'],refunds:['approved','completed','paid','refunded','posted'],supplier_returns:['approved','received','completed','posted'],stock_movements:['approved','completed','adjusted','posted'],production_records:['completed','approved','produced','posted']};
 if(String(d.status||'').toLowerCase()==='posted'&&d.ledgerStatus==='posted')return {message:'Already posted.',journalId:d.ledgerJournalId};
 if(!allowed[c].includes(String(d.status||'').toLowerCase()))throw new Error('Transaction is not approved/completed. Current status: '+(d.status||'missing'));
 const permitted=['costOfGoodsSold','costOfGoodsReversed','inventoryAccountCode','expenseAccountCode','bankLedgerAccountCode','refundBankLedgerAccountCode','counterAccountCode','paidAmount','paymentMethod','refundMethod'];const patch={};permitted.forEach(k=>{if(p.overrides&&p.overrides[k]!==undefined&&p.overrides[k]!==''&&p.overrides[k]!==null)patch[k]=p.overrides[k];});
 const doc=Object.assign({},d,patch),dt=date_(doc),per=period_(dt);assertPeriod_(dt);
 const journalId='src_'+c+'_'+id,old=fsGet_('journal_entries/'+journalId);if(old){fsWrite_(c+'/'+id,{ledgerStatus:'posted',ledgerJournalId:journalId,ledgerPeriod:per},true);return {message:'Existing journal linked.',journalId};}
 const posting=build_(c,doc),ac=accounts_();posting.lines.forEach(x=>{const a=ac[x.accountCode];if(!a||a.active===false||!['asset','liability','equity','income','contra_income','expense'].includes(a.type))throw new Error('Missing or inactive account '+x.accountCode);});
 if(['sales','purchases','refunds','supplier_returns','stock_movements'].includes(c)){const inv=ac[doc.inventoryAccountCode||(c==='refunds'?A.FINISHED:A.RAW)];if(!inv||inv.type!=='asset'||inv.active===false)throw new Error('Inventory account must be active asset.');}
 if(['sales','purchases','expenses','payments','refunds'].includes(c)){const code=doc.refundBankLedgerAccountCode||doc.bankLedgerAccountCode||((['bank','transfer','bank_transfer','bank transfer','bank-transfer','pos','card','online','cheque','mobile_money','mobile money'].includes(String(doc.refundMethod||doc.paymentMethod||'cash').toLowerCase()))?A.BANK:A.CASH);const bank=ac[code];if(!bank||bank.type!=='asset'||bank.active===false)throw new Error('Settlement account must be active asset.');}
 const journal={sourceCollection:c,sourceId:id,sourceType:c,sourceReference:String(doc.invoiceNumber||doc.reference||id),date:dt,period:per,postedAt:new Date(),postedBy:u.uid,createdBy:doc.createdBy||doc.userId||u.uid,memo:String(doc.description||doc.notes||c+' '+id),lines:posting.lines,totalDebit:posting.totalDebit,totalCredit:posting.totalCredit,status:'Posted',reversal:false,currency:'NGN',version:1};
 if(!fsCreate_('journal_entries/'+journalId,journal)){if(!fsGet_('journal_entries/'+journalId))throw new Error('Journal creation failed.');}
 fsWrite_(c+'/'+id,Object.assign({},patch,{previousOperationalStatus:d.status,status:'Posted',ledgerStatus:'posted',ledgerJournalId:journalId,ledgerPeriod:per,postedAt:new Date(),postedBy:u.uid,ledgerError:null}),true);
 audit_(u,'ledger_journal_posted',journalId,{collection:c,sourceId:id,total:posting.totalDebit});return {message:'Transaction posted successfully.',journalId,total:posting.totalDebit};
}
function retry_(p,u){const c=p.collection,id=p.id;if(!CFG.COLLECTIONS.includes(c))throw new Error('Unsupported source collection.');const d=fsGet_(c+'/'+id);if(!d||d.status!=='Posted')throw new Error('Posted source transaction not found.');if(d.ledgerStatus==='posted')return {message:'Already posted.',journalId:d.ledgerJournalId};return postSource_({collection:c,id,overrides:{}},u);}
function opening_(p,u){const dt=new Date(p.date);if(!isFinite(dt.getTime())||!Array.isArray(p.lines)||p.lines.length<2)throw new Error('Provide a valid date and at least two opening lines.');assertPeriod_(dt);const norm=norm_(p.lines.map(x=>ln_(x.accountCode,x.debit,x.credit,x.memo)));const id='opening_'+period_(dt);if(fsGet_('journal_entries/'+id))throw new Error('Opening journal already exists for this period.');const ac=accounts_();norm.lines.forEach(x=>{if(!ac[x.accountCode]||ac[x.accountCode].active===false)throw new Error('Unknown/inactive account '+x.accountCode);});fsCreate_('journal_entries/'+id,{sourceCollection:'opening_balances',sourceId:period_(dt),sourceType:'opening_balance',date:dt,period:period_(dt),postedAt:new Date(),postedBy:u.uid,createdBy:u.uid,memo:p.memo||'Opening balances',lines:norm.lines,totalDebit:norm.totalDebit,totalCredit:norm.totalCredit,status:'Posted',reversal:false,currency:'NGN',version:1});audit_(u,'opening_balance_posted',id,{});return {journalId:id,total:norm.totalDebit};}
function reverse_(p,u){if(String(p.reason||'').trim().length<8)throw new Error('Provide a clear reversal reason (at least 8 characters).');const o=fsGet_('journal_entries/'+p.journalId);if(!o||o.status!=='Posted'||o.reversal||o.reversedBy)throw new Error('Journal cannot be reversed.');const dt=new Date(p.date||new Date());assertPeriod_(dt);const id='reversal_'+p.journalId;if(fsGet_('journal_entries/'+id))throw new Error('Reversal already exists.');const n=norm_(o.lines.map(x=>ln_(x.accountCode,x.credit,x.debit,'Reversal: '+x.memo)));fsCreate_('journal_entries/'+id,{sourceCollection:'reversals',sourceId:p.journalId,sourceType:'reversal',date:dt.toISOString(),period:period_(dt),postedAt:new Date(),postedBy:u.uid,createdBy:u.uid,memo:'Reversal of '+p.journalId+': '+p.reason,lines:n.lines,totalDebit:n.totalDebit,totalCredit:n.totalCredit,status:'Posted',reversal:true,reversalOf:p.journalId,currency:'NGN',version:1});fsWrite_('journal_entries/'+p.journalId,{reversedBy:id,reversalReason:p.reason,reversedAt:new Date()},true);audit_(u,'journal_reversed',id,{original:p.journalId,reason:p.reason});return {reversalId:id};}
function statements_(p){const start=new Date(p.startDate||'2000-01-01'),end=new Date((p.endDate||new Date().toISOString().slice(0,10))+'T23:59:59.999Z');if(!isFinite(start.getTime())||!isFinite(end.getTime())||start>end)throw new Error('Invalid report date range.');const journals=fsList_('journal_entries').filter(x=>x.data.status==='Posted'&&new Date(x.data.date)<=end),period=journals.filter(x=>new Date(x.data.date)>=start);const ac=accounts_();function totals(rows){const m={};rows.forEach(j=>(j.data.lines||[]).forEach(l=>{m[l.accountCode]=m[l.accountCode]||{debit:0,credit:0};m[l.accountCode].debit+=Number(l.debit||0);m[l.accountCode].credit+=Number(l.credit||0);}));return Object.keys(m).sort().map(code=>{const a=ac[code]||{name:'Unmapped '+code,type:'unmapped',normalBalance:'debit'},t=m[code];return {accountCode:code,name:a.name,type:a.type,debit:+t.debit.toFixed(2),credit:+t.credit.toFixed(2),balance:+(a.normalBalance==='credit'?t.credit-t.debit:t.debit-t.credit).toFixed(2)};});}const tb=totals(journals),ir=totals(period),income=ir.filter(x=>['income','contra_income','expense'].includes(x.type)),bs=tb.filter(x=>['asset','liability','equity'].includes(x.type));const profit=rows=>+(rows.filter(x=>x.type==='income').reduce((s,x)=>s+x.balance,0)-rows.filter(x=>['contra_income','expense'].includes(x.type)).reduce((s,x)=>s+x.balance,0)).toFixed(2);const bankCodes=fsList_('bank_accounts').filter(x=>x.data.active!==false).map(x=>String(x.data.ledgerAccountCode||''));const cashCodes=[A.CASH,A.BANK].concat(bankCodes);const cash=ir.filter(x=>cashCodes.includes(x.accountCode));const cashIn=+cash.reduce((s,x)=>s+x.debit,0).toFixed(2),cashOut=+cash.reduce((s,x)=>s+x.credit,0).toFixed(2);return {currency:'NGN',journalCount:period.length,trialBalance:tb,incomeStatement:income,balanceSheet:bs,netProfit:profit(ir),cumulativeProfit:profit(tb),cashMovementSummary:{cashIn,cashOut,netMovement:+(cashIn-cashOut).toFixed(2)},trialBalanceBalanced:Math.abs(tb.reduce((s,x)=>s+x.debit,0)-tb.reduce((s,x)=>s+x.credit,0))<.01};}
function importBank_(p,u){if(!p.bankAccountId||!Array.isArray(p.lines)||!p.lines.length||p.lines.length>2000)throw new Error('Select a bank account and import 1–2,000 rows.');const b=fsGet_('bank_accounts/'+p.bankAccountId);if(!b||b.active===false)throw new Error('Bank account is unavailable.');let created=0,duplicates=0;p.lines.forEach(x=>{const dt=new Date(x.date),amt=Number(x.amount);if(!isFinite(dt.getTime())||!isFinite(amt)||!amt)throw new Error('Invalid statement date or amount.');const ref=String(x.reference||'').trim(),finger=[p.bankAccountId,dt.toISOString().slice(0,10),amt.toFixed(2),ref,String(x.description||''),ref?'':'_'+Utilities.getUuid()].join('|'),id=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,finger).map(v=>('0'+(v&255).toString(16)).slice(-2)).join('');if(fsGet_('bank_statement_lines/'+id)){duplicates++;return;}fsCreate_('bank_statement_lines/'+id,{bankAccountId:p.bankAccountId,bankName:b.bankName||'',date:dt,amount:+amt.toFixed(2),reference:ref,description:String(x.description||''),status:'unmatched',importedBy:u.uid,importedAt:new Date(),sourceHash:id});created++;});audit_(u,'bank_statement_imported',p.bankAccountId,{created,duplicates});return {created,duplicates};}
function reconcile_(p,u){const b=fsGet_('bank_accounts/'+p.bankAccountId);if(!b||b.active===false)throw new Error('Active bank account not found.');const code=b.ledgerAccountCode,ac=fsGet_('chart_of_accounts/'+code);if(!ac||ac.type!=='asset'||ac.active===false)throw new Error('Bank must map to an active asset account.');const start=new Date(p.startDate),end=new Date(p.endDate+'T23:59:59.999Z');if(!isFinite(start.getTime())||!isFinite(end.getTime())||start>end)throw new Error('Invalid reconciliation period.');if(p.statementOpeningBalance==null||p.statementClosingBalance==null)throw new Error('Statement opening and closing balances are required.');const lines=fsList_('bank_statement_lines').filter(x=>x.data.bankAccountId===p.bankAccountId&&new Date(x.data.date)>=start&&new Date(x.data.date)<=end&&!x.data.reconciliationId),journals=fsList_('journal_entries').filter(x=>x.data.status==='Posted'&&new Date(x.data.date)<=end);const books=[];let opening=0;journals.forEach(j=>{(j.data.lines||[]).forEach((l,i)=>{if(l.accountCode===code){const x={journalId:j.id,lineIndex:i,date:new Date(j.data.date),amount:+(Number(l.debit||0)-Number(l.credit||0)).toFixed(2),reference:j.data.sourceReference||j.data.sourceId||'',memo:j.data.memo||''};if(x.date<start)opening+=x.amount;else if(!fsGet_('bank_match_index/'+x.journalId+'_'+x.lineIndex))books.push(x);}});});const used={},matched=[],unmatchedStatement=[],unmatchedBooks=[];lines.forEach(x=>{const d=x.data,dt=new Date(d.date),candidates=books.filter(v=>!used[v.journalId+':'+v.lineIndex]&&Math.abs(v.amount-d.amount)<.01&&Math.abs(v.date-dt)<=259200000);const ref=String(d.reference||'').toLowerCase(),exact=ref?candidates.filter(v=>String(v.reference).toLowerCase()===ref):[];const chosen=exact.length===1?exact[0]:(exact.length===0&&candidates.length===1?candidates[0]:null);if(chosen){used[chosen.journalId+':'+chosen.lineIndex]=true;matched.push({statementLineId:x.id,journalId:chosen.journalId,lineIndex:chosen.lineIndex,amount:d.amount});}else unmatchedStatement.push({statementLineId:x.id,amount:d.amount,date:d.date,reason:candidates.length?'ambiguous_candidates':'no_unique_match'});});books.forEach(x=>{if(!used[x.journalId+':'+x.lineIndex]&&!fsGet_('bank_match_index/'+x.journalId+'_'+x.lineIndex))unmatchedBooks.push(x);});const net=+lines.reduce((s,x)=>s+Number(x.data.amount),0).toFixed(2),bookNet=+books.reduce((s,x)=>s+x.amount,0).toFixed(2),ledgerClosing=+(opening+bookNet).toFixed(2),openingDiff=+(Number(p.statementOpeningBalance)-opening).toFixed(2),closingDiff=+(Number(p.statementClosingBalance)-ledgerClosing).toFixed(2),variance=+(Number(p.statementClosingBalance)-Number(p.statementOpeningBalance)-net).toFixed(2),id='recon_'+Utilities.getUuid().replace(/-/g,'');matched.forEach(m=>{fsWrite_('bank_statement_lines/'+m.statementLineId,{status:'matched',matchedJournalId:m.journalId,matchedLineIndex:m.lineIndex,reconciliationId:id,matchedAt:new Date()},true);fsCreate_('bank_match_index/'+m.journalId+'_'+m.lineIndex,{journalId:m.journalId,lineIndex:m.lineIndex,statementLineId:m.statementLineId,bankAccountId:p.bankAccountId,reconciliationId:id,matchedBy:'automatic',createdAt:new Date()});});unmatchedStatement.forEach(m=>fsWrite_('bank_statement_lines/'+m.statementLineId,{reconciliationId:id},true));fsCreate_('bank_reconciliations/'+id,{bankAccountId:p.bankAccountId,bankName:b.bankName||'',startDate:start,endDate:end,statementOpeningBalance:Number(p.statementOpeningBalance),statementClosingBalance:Number(p.statementClosingBalance),ledgerOpeningBalance:+opening.toFixed(2),ledgerClosingBalance:ledgerClosing,openingBalanceDifference:openingDiff,closingBalanceDifference:closingDiff,statementNet:net,ledgerNet:bookNet,bookToStatementNetDifference:+(bookNet-net).toFixed(2),statementBalanceVariance:variance,matchedCount:matched.length,unmatchedStatement,unmatchedBooks,matched,status:'review_required',createdBy:u.uid,createdAt:new Date(),reviewNote:'Review unmatched items and differences. No automatic adjustment was posted.'});audit_(u,'bank_reconciliation_created',id,{matched:matched.length});return {reconciliationId:id,matchedCount:matched.length,unmatchedStatementCount:unmatchedStatement.length,unmatchedBookCount:unmatchedBooks.length,statementNet:net,ledgerNet:bookNet,ledgerOpeningBalance:+opening.toFixed(2),ledgerClosingBalance:ledgerClosing,openingBalanceDifference:openingDiff,closingBalanceDifference:closingDiff,statementBalanceVariance:variance,status:'review_required'};}
function manualMatch_(p,u){if(String(p.reason||'').trim().length<10)throw new Error('Manual match reason must be at least 10 characters.');const s=fsGet_('bank_statement_lines/'+p.statementLineId),j=fsGet_('journal_entries/'+p.journalId);if(!s||!j||j.status!=='Posted'||s.status==='matched')throw new Error('Statement or journal line is unavailable/already matched.');const b=fsGet_('bank_accounts/'+s.bankAccountId),l=(j.lines||[])[Number(p.lineIndex)];if(!b||!l||l.accountCode!==b.ledgerAccountCode||Math.abs(Number(l.debit||0)-Number(l.credit||0)-Number(s.amount))>.009)throw new Error('Selected ledger line does not match the statement amount and bank account.');const idx=p.journalId+'_'+p.lineIndex;if(fsGet_('bank_match_index/'+idx))throw new Error('Ledger line already matched.');fsCreate_('bank_match_index/'+idx,{journalId:p.journalId,lineIndex:Number(p.lineIndex),statementLineId:p.statementLineId,bankAccountId:s.bankAccountId,reconciliationId:s.reconciliationId||null,matchedBy:'manual',reason:p.reason,matchedByUid:u.uid,createdAt:new Date()});fsWrite_('bank_statement_lines/'+p.statementLineId,{status:'matched',matchedJournalId:p.journalId,matchedLineIndex:Number(p.lineIndex),manuallyMatched:true,manualMatchReason:p.reason,matchedBy:u.uid,matchedAt:new Date()},true);if(s.reconciliationId){const report=fsGet_('bank_reconciliations/'+s.reconciliationId);if(report){fsWrite_('bank_reconciliations/'+s.reconciliationId,{unmatchedStatement:(report.unmatchedStatement||[]).filter(x=>x.statementLineId!==p.statementLineId),manualMatches:(report.manualMatches||[]).concat([{statementLineId:p.statementLineId,journalId:p.journalId,lineIndex:Number(p.lineIndex),amount:s.amount,reason:p.reason}]),matchedCount:Number(report.matchedCount||0)+1,updatedAt:new Date()},true);}}audit_(u,'bank_match_confirmed',p.statementLineId,{journalId:p.journalId,lineIndex:p.lineIndex,reason:p.reason});return {statementLineId:p.statementLineId};}
function finalise_(p,u){const r=fsGet_('bank_reconciliations/'+p.reconciliationId);if(!r||r.status!=='review_required')throw new Error('Reconciliation is missing or already reviewed.');if(String(p.reviewNote||'').trim().length<20)throw new Error('Review note must contain at least 20 characters.');const diff=(r.unmatchedStatement||[]).length||(r.unmatchedBooks||[]).length||Math.abs(r.statementBalanceVariance||0)>.01||Math.abs(r.bookToStatementNetDifference||0)>.01||Math.abs(r.openingBalanceDifference||0)>.01||Math.abs(r.closingBalanceDifference||0)>.01;const status=diff?'reviewed_with_outstanding_items':'reviewed';fsWrite_('bank_reconciliations/'+p.reconciliationId,{status,reviewedBy:u.uid,reviewedAt:new Date(),reviewNote:p.reviewNote},true);audit_(u,'bank_reconciliation_reviewed',p.reconciliationId,{status,reviewNote:p.reviewNote});return {status};}
function closePeriod_(p,u){if(!['owner','manager'].includes(u.role))throw new Error('Only owner or manager can close a period.');if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.period||''))throw new Error('Period must be YYYY-MM.');const pending=[],eligible={sales:['completed','paid','approved','posted'],purchases:['received','completed','approved','paid','posted'],expenses:['approved','completed','paid','posted'],payments:['received','completed','paid','approved','posted'],refunds:['approved','completed','paid','refunded','posted'],supplier_returns:['approved','received','completed','posted'],stock_movements:['approved','completed','adjusted','posted'],production_records:['completed','approved','produced','posted']};CFG.COLLECTIONS.forEach(c=>fsList_(c).forEach(x=>{const d=x.data;if((eligible[c]||[]).includes(String(d.status||'').toLowerCase())&&period_(date_(d))===p.period&&d.ledgerStatus!=='posted')pending.push(c+'/'+x.id);}));if(pending.length)throw new Error('Cannot close period: '+pending.length+' source records are not posted.');const journals=fsList_('journal_entries').filter(x=>x.data.period===p.period&&x.data.status==='Posted');let debit=0,credit=0,bad=[];journals.forEach(x=>{const d=Number(x.data.totalDebit||0),c=Number(x.data.totalCredit||0);debit+=d;credit+=c;if(!isFinite(d)||!isFinite(c)||Math.abs(d-c)>.01)bad.push(x.id);});if(bad.length||Math.abs(debit-credit)>.01)throw new Error('Period journals are not balanced.');const banks=fsList_('bank_accounts').filter(x=>x.data.active!==false);const reports=fsList_('bank_reconciliations');const missing=banks.filter(b=>!reports.some(r=>r.data.bankAccountId===b.id&&period_(new Date(r.data.endDate))===p.period&&['reviewed','reviewed_with_outstanding_items'].includes(r.data.status)));if(missing.length)throw new Error('Every active bank account must have a reviewed reconciliation: '+missing.map(x=>x.data.bankName||x.id).join(', '));fsWrite_('accounting_periods/'+p.period,{period:p.period,status:'closed',closedBy:u.uid,closedAt:new Date(),journalCount:journals.length,totalDebit:+debit.toFixed(2),totalCredit:+credit.toFixed(2)},true);audit_(u,'accounting_period_closed',p.period,{journalCount:journals.length});return {period:p.period,journalCount:journals.length,totalDebit:+debit.toFixed(2)};}
function reopenPeriod_(p,u){if(u.role!=='owner'||String(p.reason||'').trim().length<10)throw new Error('Only owner can reopen a period with a reason of at least 10 characters.');const d=fsGet_('accounting_periods/'+p.period);if(!d||d.status!=='closed')throw new Error('Only a closed period can be reopened.');fsWrite_('accounting_periods/'+p.period,{status:'open',reopenedBy:u.uid,reopenedAt:new Date(),reopenReason:p.reason},true);audit_(u,'accounting_period_reopened',p.period,{reason:p.reason});return {period:p.period,status:'open'};}

/* Google Drive connection, private backups and create-only restore. */
function requireOwner_(u){if(!u||u.role!=='owner')throw new Error('Only the active business owner can manage Drive backups and restore data.');}
function driveFolder_(){
 const props=PropertiesService.getScriptProperties(),saved=props.getProperty('DRIVE_BACKUP_FOLDER_ID');
 if(saved){try{return DriveApp.getFolderById(saved);}catch(e){props.deleteProperty('DRIVE_BACKUP_FOLDER_ID');}}
 const folder=DriveApp.createFolder('SEGUN SUCCESS — Private Business Files and Backups');
 folder.setDescription('Private business uploads and Firestore JSON backups for Firebase project '+project_()+'.');
 props.setProperty('DRIVE_BACKUP_FOLDER_ID',folder.getId());
 return folder;
}
function driveStatus_(u){requireOwner_(u);const f=driveFolder_();return {connected:true,folderId:f.getId(),folderName:f.getName(),folderUrl:f.getUrl(),projectId:project_()};}
function uploadDriveFile_(p,u){
 if(!['owner','manager','accountant'].includes(u.role))throw new Error('Your role cannot upload business documents.');
 const name=String(p.fileName||'').replaceAll('\\','_').replaceAll('/','_').replaceAll(':','_').replaceAll('*','_').replaceAll('?','_').replaceAll('"','_').replaceAll('<','_').replaceAll('>','_').replaceAll('|','_').trim().slice(0,180),mime=String(p.mimeType||'').split(';')[0].trim().toLowerCase(),data=String(p.data||'');
 const allowed=['image/jpeg','image/png','image/webp','application/pdf','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation'];
 if(!name||!data)throw new Error('Choose a file to upload.');
 if(!allowed.includes(mime))throw new Error('This file type is not permitted. Upload a PDF, approved image, text/CSV, DOCX, XLSX or PPTX file.');
 if(data.length>11200000||!/^[A-Za-z0-9+/]*={0,2}$/.test(data)||data.length%4!==0)throw new Error('File data is invalid or exceeds the 8 MB upload limit.');
 let bytes;try{bytes=Utilities.base64Decode(data);}catch(e){throw new Error('The uploaded file data is not valid base64.');}
 if(!bytes.length||bytes.length>8*1024*1024)throw new Error('File exceeds the 8 MB upload limit or is empty.');
 const blob=Utilities.newBlob(bytes,mime,name),root=driveFolder_();
 const category=String(p.category||'Other').replace(/[^a-zA-Z0-9 _-]/g,'').slice(0,60)||'Other';
 const folders=root.getFoldersByName(category),folder=folders.hasNext()?folders.next():root.createFolder(category);
 const file=folder.createFile(blob);file.setDescription('Uploaded by '+u.email+' ('+u.uid+'); category: '+category);
 return {fileId:file.getId(),fileName:file.getName(),url:file.getUrl(),category,folderId:folder.getId()};
}
function serialiseBackupValue_(v){
 if(v instanceof Date)return {$firestoreTimestamp:v.toISOString()};
 if(Array.isArray(v))return v.map(serialiseBackupValue_);
 if(v&&typeof v==='object'){const o={};Object.keys(v).forEach(k=>o[k]=serialiseBackupValue_(v[k]));return o;}
 return v;
}
function deserialiseBackupValue_(v){
 if(Array.isArray(v))return v.map(deserialiseBackupValue_);
 if(v&&typeof v==='object'){
  const keys=Object.keys(v);
  if(keys.length===1&&keys[0]==='$firestoreTimestamp')return new Date(v.$firestoreTimestamp);
  const o={};keys.forEach(k=>o[k]=deserialiseBackupValue_(v[k]));return o;
 }
 return v;
}
function auditBackupCollections_(u){
 requireOwner_(u);
 const rows=CFG.BACKUP_COLLECTIONS.map(name=>({collection:name,count:fsList_(name).length}));
 const total=rows.reduce((n,x)=>n+x.count,0);
 const business=['products','customers','suppliers','sales','orders','purchases','expenses','payments','stock_movements','production_records','deliveries'];
 const emptyBusiness=rows.filter(x=>business.indexOf(x.collection)>=0&&x.count===0).map(x=>x.collection);
 return {projectId:project_(),checkedAt:new Date().toISOString(),collections:rows,totalDocuments:total,emptyBusinessCollections:emptyBusiness,warning:total<=1?'Only one or fewer documents were found. Confirm that the main app is writing to this same Firestore project and these exact top-level collection names.':emptyBusiness.length?'Some expected business collections are empty. Confirm whether the business has entered records in those modules.':'Counts returned for all configured collections.'};
}

function backupSnapshot_(collections){
 const snapshot={format:'segun-success-firestore-backup',version:1,projectId:project_(),createdAt:new Date().toISOString(),collections:{}},counts={};
 collections.forEach(col=>{
  const docs=fsList_(col);if(docs.length>=10000)throw new Error('Backup stopped safely: collection '+col+' reached the 10,000-document export cap. Split or export that collection separately before relying on a complete backup.');
  snapshot.collections[col]=docs.map(x=>({id:x.id,data:serialiseBackupValue_(x.data)}));
  counts[col]=docs.length;
 });
 snapshot.collectionCounts=counts;
 return snapshot;
}
function sha256Hex_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,Utilities.newBlob(value,'text/plain').getBytes()).map(v=>('0'+(v&255).toString(16)).slice(-2)).join('');}
function createDriveBackupCore_(u,kind){
 const folder=driveFolder_(),snapshot=backupSnapshot_(CFG.BACKUP_COLLECTIONS);
 snapshot.backupKind=kind||'manual';
 const stamp=Utilities.formatDate(new Date(),Session.getScriptTimeZone()||'Africa/Lagos','yyyyMMdd-HHmmss');
 const name='SEGUN-SUCCESS-FIRESTORE-'+stamp+'.json';
 const unsignedJson=JSON.stringify(snapshot);snapshot.integrity={algorithm:'SHA-256',digest:sha256Hex_(unsignedJson)};
 const json=JSON.stringify(snapshot),byteCount=Utilities.newBlob(json).getBytes().length;
 if(byteCount>45*1024*1024)throw new Error('Backup exceeds the safe 45 MB Apps Script file limit. Export/archive large collections separately before retrying.');
 const file=folder.createFile(Utilities.newBlob(json,'application/json',name));
 file.setDescription('Private Firestore backup for '+project_()+'. Includes '+Object.keys(snapshot.collections).length+' collections. SHA-256: '+snapshot.integrity.digest);
 const total=Object.keys(snapshot.collectionCounts).reduce((n,k)=>n+snapshot.collectionCounts[k],0);
 const meta={fileId:file.getId(),fileName:name,driveUrl:file.getUrl(),projectId:project_(),createdAt:new Date(),createdBy:u.uid,createdByEmail:u.email||'',kind:kind||'manual',collectionCounts:snapshot.collectionCounts,totalDocuments:total,integrityAlgorithm:'SHA-256',integrityDigest:snapshot.integrity.digest,status:'completed'};
 fsCreate_('backups/'+file.getId(),meta);
 return {fileId:file.getId(),fileName:name,driveUrl:file.getUrl(),folderUrl:folder.getUrl(),totalDocuments:total,collectionCounts:snapshot.collectionCounts,createdAt:snapshot.createdAt,integrityAlgorithm:'SHA-256',integrityDigest:snapshot.integrity.digest};
}
function createDriveBackup_(u){requireOwner_(u);return withScriptLock_(()=>{const result=createDriveBackupCore_(u,'manual');audit_(u,'drive_backup_created',result.fileId,{totalDocuments:result.totalDocuments});return result;});}
function installScheduledTasks_(u){
 requireOwner_(u);
 installAccountingTrigger();
 installDailyBackupTrigger();
 const triggers=ScriptApp.getProjectTriggers().map(t=>({handler:t.getHandlerFunction(),eventType:String(t.getEventType())}));
 return {message:'Accounting posting and daily Drive backup triggers are installed.',triggers};
}
function createDailyDriveBackup(){return withScriptLock_(()=>{const u={uid:'apps-script-daily-backup',email:'scheduled-backup',role:'owner'};const r=createDriveBackupCore_(u,'scheduled_daily');audit_(u,'drive_backup_created',r.fileId,{kind:'scheduled_daily',totalDocuments:r.totalDocuments});return r;});}
function installDailyBackupTrigger(){
 const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='createDailyDriveBackup');
 if(!existing.length)ScriptApp.newTrigger('createDailyDriveBackup').timeBased().everyDays(1).atHour(2).create();
 return 'Daily private Drive backup trigger installed for approximately 2:00 AM Africa/Lagos.';
}
function listDriveBackups_(u){
 requireOwner_(u);const files=driveFolder_().getFiles(),items=[];
 while(files.hasNext()){const f=files.next();if(f.getName().endsWith('.json')&&f.getName().startsWith('SEGUN-SUCCESS-FIRESTORE-'))items.push({fileId:f.getId(),fileName:f.getName(),url:f.getUrl(),createdAt:f.getDateCreated().toISOString(),sizeBytes:f.getSize()});}
 items.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));return {items:items.slice(0,50),folderUrl:driveFolder_().getUrl()};
}
function readBackupFile_(fileId){
 const f=DriveApp.getFileById(String(fileId||'')),root=driveFolder_(),parents=f.getParents();let inside=false;
 while(parents.hasNext())if(parents.next().getId()===root.getId())inside=true;
 if(!inside)throw new Error('The selected file is not inside the configured SEGUN SUCCESS Drive folder.');
 if(f.getSize()>50*1024*1024)throw new Error('Backup is larger than the 50 MB safe restore limit.');
 const data=JSON.parse(f.getBlob().getDataAsString('UTF-8'));
 if(data.format!=='segun-success-firestore-backup'||data.version!==1||data.projectId!==project_()||!data.collections)throw new Error('Backup format or Firebase project does not match this application.');
 if(data.integrity){if(data.integrity.algorithm!=='SHA-256'||typeof data.integrity.digest!=='string')throw new Error('Backup integrity metadata is invalid.');const supplied=data.integrity.digest;delete data.integrity;if(sha256Hex_(JSON.stringify(data))!==supplied)throw new Error('Backup integrity check failed. The file may be damaged or altered. Do not restore it.');data.integrityVerified=true;}else data.integrityVerified=false;
 return data;
}
function restoreSnapshotCreateOnly_(snapshot,allowedCollections){
 const report={created:0,skippedExisting:0,errors:[],collections:{}};
 Object.keys(snapshot.collections||{}).forEach(col=>{
  if(allowedCollections&&allowedCollections.indexOf(col)<0){report.errors.push(col+': collection is not permitted for restore');return;}
  const docs=snapshot.collections[col]||[];let made=0,skipped=0;
  docs.forEach(item=>{
   if(!item||!item.id||!item.data){report.errors.push(col+': invalid document entry');return;}
   try{if(fsGet_(col+'/'+item.id)){skipped++;report.skippedExisting++;}else if(fsCreate_(col+'/'+item.id,deserialiseBackupValue_(item.data))){made++;report.created++;}else{skipped++;report.skippedExisting++;}}
   catch(e){report.errors.push(col+'/'+item.id+': '+String(e.message||e));}
  });
  report.collections[col]={created:made,skippedExisting:skipped,backupDocuments:docs.length};
 });
 return report;
}
function restoreDriveBackup_(p,u){
 requireOwner_(u);
 if(String(p.confirmation||'')!=='RESTORE CREATE-ONLY')throw new Error('Type RESTORE CREATE-ONLY to confirm. Existing documents will never be overwritten or deleted.');
 const snapshot=readBackupFile_(p.fileId),result=restoreSnapshotCreateOnly_(snapshot,CFG.BACKUP_COLLECTIONS);
 const status=result.errors.length?'completed_with_errors':'completed';
 fsCreate_('backups/restore_'+Utilities.getUuid().replace(/-/g,''),{fileId:p.fileId,projectId:project_(),createdAt:new Date(),restoredBy:u.uid,status,created:result.created,skippedExisting:result.skippedExisting,errors:result.errors.slice(0,100)});
 audit_(u,'drive_backup_restored',p.fileId,{status,created:result.created,skippedExisting:result.skippedExisting,errorCount:result.errors.length});
 return {status,created:result.created,skippedExisting:result.skippedExisting,errors:result.errors.slice(0,100),collections:result.collections};
}
function deleteDocument_(path){
 const url=base_()+'/'+path.split('/').map(encodeURIComponent).join('/');
 const r=UrlFetchApp.fetch(url,{method:'delete',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
 if(r.getResponseCode()>=300&&r.getResponseCode()!==404)throw new Error('Firestore test cleanup failed: '+r.getContentText());
}
function backupRestoreTest_(u){
 requireOwner_(u);
 const id='roundtrip_'+Utilities.getUuid().replace(/-/g,''),path='backup_restore_tests/'+id;
 const expected={testId:id,projectId:project_(),marker:'SEGUN_SUCCESS_BACKUP_RESTORE_OK',amount:12345.67,createdAt:new Date(),nested:{verified:true,stage:'before-backup'}};
 if(!fsCreate_(path,expected))throw new Error('Could not create isolated backup/restore test record.');
 let file=null;
 try{
  const snap={format:'segun-success-firestore-backup',version:1,projectId:project_(),createdAt:new Date().toISOString(),backupKind:'restore_test',collections:{backup_restore_tests:[{id,data:serialiseBackupValue_(expected)}]},collectionCounts:{backup_restore_tests:1}};
  const root=driveFolder_(),name='SEGUN-SUCCESS-RESTORE-TEST-'+id+'.json';
  file=root.createFile(Utilities.newBlob(JSON.stringify(snap),'application/json',name));
  deleteDocument_(path);
  if(fsGet_(path))throw new Error('Test setup failed: isolated record was not deleted before restore.');
  const reread=readBackupFile_(file.getId());
  const result=restoreSnapshotCreateOnly_(reread,['backup_restore_tests']);
  const restored=fsGet_(path);
  if(result.created!==1||!restored||restored.marker!==expected.marker||Number(restored.amount)!==expected.amount||!restored.nested||restored.nested.verified!==true)throw new Error('Restore verification failed. Check the test backup file and Firestore permissions.');
  deleteDocument_(path);
  const test={fileId:file.getId(),fileName:file.getName(),driveUrl:file.getUrl(),testedAt:new Date(),testedBy:u.uid,status:'passed',documentsCreated:result.created,documentsVerified:1,cleanup:'isolated test document removed'};
  fsCreate_('backups/restore_test_'+id,test);
  audit_(u,'drive_backup_restore_test_passed',file.getId(),{testId:id});
  return test;
 }catch(e){try{deleteDocument_(path);}catch(cleanupError){}throw e;}
}

function audit_(u,action,target,details){fsCreate_('audit_logs/audit_'+Utilities.getUuid().replace(/-/g,''),Object.assign({actorUid:u.uid,action,targetId:target,createdAt:new Date()},details||{}));}
/** Install once from the Apps Script editor. Reconciles pending source documents every 5 minutes. */
function installAccountingTrigger(){const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='processPendingLedger');if(!existing.length)ScriptApp.newTrigger('processPendingLedger').timeBased().everyMinutes(5).create();return 'Accounting posting trigger installed.';}
function processPendingLedger(){return withScriptLock_(()=>{const sys={uid:'apps-script-scheduler',role:'owner'};const approved={sales:['completed','paid','approved','posted'],purchases:['received','completed','approved','paid','posted'],expenses:['approved','completed','paid','posted'],payments:['received','completed','paid','approved','posted'],refunds:['approved','completed','paid','refunded','posted'],supplier_returns:['approved','received','completed','posted'],stock_movements:['approved','completed','adjusted','posted'],production_records:['completed','approved','produced','posted']};CFG.COLLECTIONS.forEach(c=>{fsList_(c).filter(x=>approved[c].includes(String(x.data.status||'').toLowerCase())&&x.data.ledgerStatus!=='posted'&&x.data.ledgerStatus!=='error').slice(0,100).forEach(x=>{try{postSource_({collection:c,id:x.id,overrides:{}},sys);}catch(err){fsWrite_(c+'/'+x.id,{ledgerStatus:'error',ledgerError:String(err.message||err),ledgerCheckedAt:new Date()},true);}});});});}
