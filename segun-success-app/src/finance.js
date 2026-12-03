import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import './firebase-config.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {getFirestore,collection,addDoc,getDocs,doc,getDoc,setDoc,query,orderBy,limit,where,serverTimestamp} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

const $=s=>document.querySelector(s);
let app,auth,db,currentUser,bankAccounts=[],appsScriptUrl='';
const configPanel=$('#config-panel'),loginPanel=$('#login-panel'),appPanel=$('#app-panel');

function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),4200);}
function escapeHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function fmtDateVal(v){if(!v)return '—';const d=v?.toDate?v.toDate():new Date(v);return Number.isFinite(d.getTime())?d.toLocaleDateString('en-NG'):'—';}
function downloadCsv(name,rows){const csv=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=name;a.click();URL.revokeObjectURL(a.href);}

async function callable(name,data={}){
 if(!appsScriptUrl)throw new Error('Set the Google Apps Script Web App URL in the project connection settings.');
 const idToken=await currentUser.getIdToken(true);
 const response=await fetch(appsScriptUrl,{method:'POST',redirect:'follow',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:name,payload:data,idToken})});
 const raw=await response.text();
 let result;
 try{result=JSON.parse(raw);}catch{throw new Error('Accounting gateway returned an unexpected non-JSON response. Verify the /exec URL and deployment access ("Anyone").');}
 if(!response.ok||!result.success)throw new Error(result.error||'Accounting service request failed.');
 return result.data;
}

function showTable(headers,rows){
 if(!rows.length)return '<p class="muted">No records to display.</p>';
 return '<div class="table-wrap"><table><thead><tr>'+headers.map(x=>'<th>'+escapeHtml(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((x,i)=>'<td class="'+(i>0&&typeof x==='number'?'num':'')+'">'+escapeHtml(typeof x==='number'?x.toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2}):x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}

function showConfig(){configPanel.classList.remove('hidden');loginPanel.classList.add('hidden');appPanel.classList.add('hidden');}

function connect(firebaseConfig){
 if(!firebaseConfig||!firebaseConfig.apiKey||!firebaseConfig.projectId||!firebaseConfig.appId)throw new Error('The shared Firebase configuration is missing. Check src/firebase-config.js.');
 if(!app){
  app=initializeApp(firebaseConfig,'segun-success-finance-console');
  auth=getAuth(app);db=getFirestore(app);
  onAuthStateChanged(auth,async user=>{
   currentUser=user;
   if(user){
    $('#signed-user').textContent='Signed in as '+(user.email||user.uid);
    if(!appsScriptUrl){
     try{
      const snap=await getDoc(doc(db,'settings','integrations'));
      const saved=snap.exists()?String(snap.data().appsScriptUrl||'').trim():'';
      if(saved.startsWith('https://script.google.com/macros/s/')&&saved.endsWith('/exec')){
       appsScriptUrl=saved;
       localStorage.setItem('segunSuccessAppsScriptUrl',saved);
       $('#config-form').elements.appsScriptUrl.value=saved;
      }
     }catch{}
    }
    configPanel.classList.add('hidden');loginPanel.classList.add('hidden');appPanel.classList.remove('hidden');
    if(!appsScriptUrl){toast('Connected to Firebase. Save your Apps Script /exec URL above to enable ledger actions.');configPanel.classList.remove('hidden');}
    refreshBanks();refreshChart();refreshReconciliations();refreshJournals();
   }else{
    appPanel.classList.add('hidden');
    if(appsScriptUrl){configPanel.classList.add('hidden');loginPanel.classList.remove('hidden');}
    else{loginPanel.classList.remove('hidden');}
   }
  });
 }else{
  configPanel.classList.add('hidden');
  if(currentUser){appPanel.classList.remove('hidden');loginPanel.classList.add('hidden');}
  else{loginPanel.classList.remove('hidden');}
 }
}

const sharedFirebaseConfig=window.SEGUN_SUCCESS_FIREBASE_CONFIG;
const savedAppsScriptUrl=localStorage.getItem('segunSuccessAppsScriptUrl')||'';
if(savedAppsScriptUrl)$('#config-form').elements.appsScriptUrl.value=savedAppsScriptUrl;
if(sharedFirebaseConfig){
 if(savedAppsScriptUrl){appsScriptUrl=savedAppsScriptUrl;}
 connect(sharedFirebaseConfig);
}else{
 showConfig();
 $('#config-panel').querySelector('.muted').textContent='The shared Firebase configuration could not be loaded. Check src/firebase-config.js.';
}

$('#config-form').addEventListener('submit',async e=>{
 e.preventDefault();
 const url=new FormData(e.currentTarget).get('appsScriptUrl').trim();
 try{
  if(!url.startsWith('https://script.google.com/macros/s/')||!url.endsWith('/exec'))throw new Error('Paste the deployed Google Apps Script Web App URL ending in /exec.');
  localStorage.setItem('segunSuccessAppsScriptUrl',url);
  appsScriptUrl=url;
  if(currentUser&&db){try{await setDoc(doc(db,'settings','integrations'),{appsScriptUrl:url},{merge:true});}catch{}}
  toast('Accounting gateway URL saved.');
  connect(sharedFirebaseConfig);
 }catch(err){toast(err.message);}
});
$('#forget-config').addEventListener('click',()=>{localStorage.removeItem('segunSuccessAppsScriptUrl');location.reload();});
$('#change-config').addEventListener('click',()=>{configPanel.classList.remove('hidden');});
$('#login-form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await signInWithEmailAndPassword(auth,f.get('email'),f.get('password'));$('#login-error').textContent='';}catch(err){$('#login-error').textContent=err.message;}});
$('#logout').addEventListener('click',()=>signOut(auth));

$('#post-source-form').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.currentTarget,f=new FormData(form),out=$('#post-source-result'),overrides={};
 for(const key of ['costOfGoodsSold','costOfGoodsReversed','paidAmount'])if(f.get(key)!=='')overrides[key]=Number(f.get(key));
 for(const key of ['paymentMethod','refundMethod','inventoryAccountCode','bankLedgerAccountCode','refundBankLedgerAccountCode','expenseAccountCode','counterAccountCode'])if(f.get(key))overrides[key]=f.get(key).trim();
 try{const r=await callable('postFinancialDocument',{collection:f.get('collection'),id:f.get('id').trim(),overrides});out.textContent=r.message;toast(r.message);await refreshJournals();}
 catch(err){out.textContent=err.message;}
});

$('#init-accounts').addEventListener('click',async()=>{
 try{const r=await callable('initialiseAccounting');$('#init-result').textContent='Chart initialised. '+r.accounts+' standard accounts are available.';toast('Chart of accounts initialised.');await refreshChart();}
 catch(e){$('#init-result').textContent=e.message;}
});

$('#reports-form').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);const out=$('#report-output');out.textContent='Generating statements…';
 try{
  const startDate=f.get('startDate'),endDate=f.get('endDate');
  const r=await callable('getFinancialStatements',{startDate,endDate});
  out.innerHTML='<div class="result-card"><h3>Financial summary ('+escapeHtml(startDate)+' to '+escapeHtml(endDate)+')</h3><p>Period net profit: <strong>₦'+Number(r.netProfit).toLocaleString('en-NG',{minimumFractionDigits:2})+'</strong></p><p>Cumulative earnings: ₦'+Number(r.cumulativeProfit).toLocaleString('en-NG',{minimumFractionDigits:2})+'</p><p>Cash and bank movement: In ₦'+Number(r.cashMovementSummary.cashIn).toLocaleString('en-NG',{minimumFractionDigits:2})+' | Out ₦'+Number(r.cashMovementSummary.cashOut).toLocaleString('en-NG',{minimumFractionDigits:2})+' | Net ₦'+Number(r.cashMovementSummary.netMovement).toLocaleString('en-NG',{minimumFractionDigits:2})+'</p><p>Posted journals in period: '+r.journalCount+' | Trial balance: '+(r.trialBalanceBalanced?'Balanced':'NOT BALANCED')+'</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="quiet" id="dl-tb">Export Trial Balance CSV</button><button type="button" class="quiet" id="dl-is">Export Income Statement CSV</button><button type="button" class="quiet" id="dl-bs">Export Balance Sheet CSV</button><button type="button" class="quiet" id="print-stmts">Print / PDF</button></div></div><h3>Trial balance (cumulative to period end)</h3>'+showTable(['Code','Account','Type','Debit','Credit','Balance'],r.trialBalance.map(x=>[x.accountCode,x.name,x.type,x.debit,x.credit,x.balance]))+'<h3>Income statement (selected period)</h3>'+showTable(['Code','Account','Type','Debit','Credit','Balance'],r.incomeStatement.map(x=>[x.accountCode,x.name,x.type,x.debit,x.credit,x.balance]))+'<h3>Balance sheet (cumulative to period end)</h3>'+showTable(['Code','Account','Type','Balance'],r.balanceSheet.map(x=>[x.accountCode,x.name,x.type,x.balance]));
  $('#dl-tb').onclick=()=>downloadCsv(`trial-balance-${endDate}.csv`,[['Code','Account','Type','Debit','Credit','Balance'],...r.trialBalance.map(x=>[x.accountCode,x.name,x.type,x.debit,x.credit,x.balance])]);
  $('#dl-is').onclick=()=>downloadCsv(`income-statement-${startDate}-to-${endDate}.csv`,[['Code','Account','Type','Debit','Credit','Balance'],...r.incomeStatement.map(x=>[x.accountCode,x.name,x.type,x.debit,x.credit,x.balance])]);
  $('#dl-bs').onclick=()=>downloadCsv(`balance-sheet-${endDate}.csv`,[['Code','Account','Type','Balance'],...r.balanceSheet.map(x=>[x.accountCode,x.name,x.type,x.balance])]);
  $('#print-stmts').onclick=()=>window.print();
 }catch(err){out.textContent=err.message;}
});

$('#opening-form').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);
 try{const lines=JSON.parse(f.get('lines'));const r=await callable('createOpeningBalanceJournal',{date:f.get('date'),memo:f.get('memo'),lines});$('#opening-result').textContent='Posted journal '+r.journalId+' for ₦'+Number(r.total).toLocaleString('en-NG',{minimumFractionDigits:2});toast('Opening balances posted.');await refreshJournals();}
 catch(err){$('#opening-result').textContent=err.message;}
});

async function refreshChart(){try{const snap=await getDocs(query(collection(db,'chart_of_accounts'),orderBy('code')));const rows=snap.docs.map(d=>({id:d.id,...d.data()}));$('#chart-list').innerHTML=showTable(['Code','Account','Type','Normal balance','Status'],rows.map(x=>[x.code,x.name,x.type,x.normalBalance,x.active===false?'Inactive':'Active']));}catch(e){$('#chart-list').textContent=e.message;}}
$('#chart-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);try{const r=await callable('createChartAccount',{code:f.get('code').trim().toUpperCase(),name:f.get('name').trim(),type:f.get('type'),normalBalance:f.get('normalBalance')});toast('Created account '+r.code);form.reset();await refreshChart();}catch(err){toast(err.message);}});

async function refreshBanks(){try{const snap=await getDocs(query(collection(db,'bank_accounts'),orderBy('bankName')));bankAccounts=snap.docs.map(d=>({id:d.id,...d.data()}));const opts=bankAccounts.map(b=>'<option value="'+escapeHtml(b.id)+'">'+escapeHtml(b.bankName+' — '+b.accountName+' ••••'+b.accountNumberMasked)+'</option>').join('');$('#import-bank').innerHTML=opts||'<option value="">Add a bank account first</option>';$('#reconcile-bank').innerHTML=opts||'<option value="">Add a bank account first</option>';$('#bank-list').innerHTML=showTable(['Bank','Account','Last 4','Ledger','Status'],bankAccounts.map(b=>[b.bankName,b.accountName,b.accountNumberMasked,b.ledgerAccountCode,b.active===false?'Inactive':'Active']));}catch(e){$('#bank-list').textContent=e.message;}}
$('#bank-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);try{const ledgerCode=f.get('ledgerAccountCode').trim().toUpperCase();const existing=await getDocs(query(collection(db,'bank_accounts'),where('ledgerAccountCode','==',ledgerCode),where('active','==',true),limit(1)));if(!existing.empty)throw new Error('That ledger account is already linked to another active bank account. Create a separate asset sub-account first.');await addDoc(collection(db,'bank_accounts'),{bankName:f.get('bankName').trim(),accountName:f.get('accountName').trim(),accountNumberMasked:f.get('accountNumberMasked'),ledgerAccountCode:ledgerCode,active:true,createdBy:currentUser.uid,createdAt:serverTimestamp()});form.reset();await refreshBanks();toast('Bank account added.');}catch(err){toast(err.message);}});

function parseCsv(text){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){
  const ch=text[i],code=text.charCodeAt(i);
  if(ch==='"'&&quoted&&text[i+1]==='"'){field+='"';i++;}
  else if(ch==='"'){quoted=!quoted;}
  else if(ch===','&&!quoted){row.push(field);field='';}
  else if((code===10||code===13)&&!quoted){if(code===13&&text.charCodeAt(i+1)===10)i++;row.push(field);if(row.some(x=>x.trim()))rows.push(row);row=[];field='';}
  else field+=ch;
 }
 row.push(field);if(row.some(x=>x.trim()))rows.push(row);
 if(rows.length<2)throw new Error('CSV needs a header and at least one data row.');
 const heads=rows.shift().map(x=>x.trim().toLowerCase().replace(/[ _-]/g,''));
 const find=(...names)=>heads.findIndex(x=>names.includes(x));
 const dateI=find('date','transactiondate','valuedate'),amountI=find('amount','signedamount'),debitI=find('debit','withdrawal'),creditI=find('credit','deposit'),refI=find('reference','ref','transactionreference'),descI=find('description','details','narration','memo');
 if(dateI<0||(amountI<0&&debitI<0&&creditI<0))throw new Error('CSV must contain date and amount columns, or date plus debit/credit columns.');
 const parseMoney=value=>{let raw=String(value||'').trim().replaceAll('₦','').replaceAll(',','').replaceAll(' ','');if(!raw)return 0;const negative=raw.startsWith('(')&&raw.endsWith(')');if(negative)raw=raw.slice(1,-1);const number=Number(raw);return negative?-number:number;};
 return rows.map(r=>{
  const rawDate=(r[dateI]||'').trim(),parts=rawDate.split('/');let date=rawDate;
  if(parts.length===3&&parts[0].length===2&&parts[1].length===2&&parts[2].length===4)date=parts[2]+'-'+parts[1]+'-'+parts[0];
  const amount=amountI>=0?parseMoney(r[amountI]):parseMoney(r[creditI])-parseMoney(r[debitI]);
  return {date,amount,reference:refI>=0?r[refI]||'':'',description:descI>=0?r[descI]||'':''};
 }).filter(x=>x.date&&Number.isFinite(x.amount)&&x.amount!==0);
}

$('#import-form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget),file=f.get('csv');try{const lines=parseCsv(await file.text());if(lines.length>2000)throw new Error('Import is limited to 2,000 rows per upload.');const r=await callable('importBankStatementLines',{bankAccountId:f.get('bankAccountId'),lines});$('#import-result').textContent='Imported '+r.created+' rows; skipped '+r.duplicates+' duplicates.';toast('Bank statement import completed.');}catch(err){$('#import-result').textContent=err.message;}});

$('#reconcile-form').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget),out=$('#reconcile-result');
 out.textContent='Matching statement to posted ledger entries…';
 try{
  const r=await callable('reconcileBankAccount',{bankAccountId:f.get('bankAccountId'),startDate:f.get('startDate'),endDate:f.get('endDate'),statementOpeningBalance:f.get('statementOpeningBalance')===''?null:Number(f.get('statementOpeningBalance')),statementClosingBalance:f.get('statementClosingBalance')===''?null:Number(f.get('statementClosingBalance'))});
  const variance=r.statementBalanceVariance===null?'not supplied':'₦'+Number(r.statementBalanceVariance).toLocaleString('en-NG',{minimumFractionDigits:2});
  out.innerHTML='<div class="result-card"><h3>Reconciliation '+escapeHtml(r.reconciliationId)+'</h3><p>Matched: '+r.matchedCount+' | Unmatched statement: '+r.unmatchedStatementCount+' | Unmatched book entries: '+r.unmatchedBookCount+'</p><p>Unmatched statement movement: ₦'+Number(r.statementNet).toLocaleString('en-NG',{minimumFractionDigits:2})+' | Outstanding book movement: ₦'+Number(r.ledgerNet).toLocaleString('en-NG',{minimumFractionDigits:2})+'</p><p>Statement opening/closing variance: '+variance+'</p><p>Status: <span class="pill">Review required — no automatic adjustment posted</span></p></div>';
  await refreshReconciliations();
 }catch(err){out.textContent=err.message;}
});

async function refreshReconciliations(){
 try{
  const snap=await getDocs(query(collection(db,'bank_reconciliations'),orderBy('createdAt','desc'),limit(20)));
  const reports=snap.docs.map(d=>({id:d.id,...d.data()}));
  $('#reconciliation-list').innerHTML=reports.map(r=>{
   const status=r.status||'unknown';
   const review=status==='review_required'
    ? '<form class="review-recon grid" data-report="'+escapeHtml(r.id)+'"><label>Accountant review note (explain all outstanding timing differences)<textarea name="reviewNote" minlength="20" required></textarea></label><button class="primary">Sign off reconciliation</button></form>'
    : '<p>Review status: <span class="pill">'+escapeHtml(status)+'</span> '+escapeHtml(r.reviewNote||'')+'</p>';
   const unmatched=(r.unmatchedStatement||[]).map(x=>'<form class="manual-match grid" data-line="'+escapeHtml(x.statementLineId)+'"><label>Statement line '+escapeHtml(x.statementLineId)+' — ₦'+Number(x.amount).toLocaleString('en-NG',{minimumFractionDigits:2})+'<input name="journalId" placeholder="Journal entry ID" required></label><label>Journal line index (starts at 0)<input name="lineIndex" type="number" min="0" step="1" required></label><label>Reason for manual match<input name="reason" minlength="10" required></label><button class="quiet">Confirm manual match</button></form>').join('');
   return '<div class="result-card"><h3>'+escapeHtml(r.bankName||r.bankAccountId)+' — '+escapeHtml(r.id)+'</h3><p>'+escapeHtml(fmtDateVal(r.startDate))+' to '+escapeHtml(fmtDateVal(r.endDate))+' | Matched '+r.matchedCount+' | Unmatched statement '+(r.unmatchedStatement||[]).length+' | Unmatched books '+(r.unmatchedBooks||[]).length+' | Net difference ₦'+Number(r.bookToStatementNetDifference||0).toLocaleString('en-NG',{minimumFractionDigits:2})+' | Statement balance variance '+(r.statementBalanceVariance===null?'not supplied':'₦'+Number(r.statementBalanceVariance).toLocaleString('en-NG',{minimumFractionDigits:2}))+'</p>'+review+unmatched+'</div>';
  }).join('')||'<p class="muted">No reconciliation reports yet.</p>';
  document.querySelectorAll('.manual-match').forEach(form=>form.addEventListener('submit',async e=>{
   e.preventDefault();const d=new FormData(form);
   try{await callable('confirmBankMatch',{statementLineId:form.dataset.line,journalId:d.get('journalId'),lineIndex:Number(d.get('lineIndex')),reason:d.get('reason')});toast('Manual match recorded with audit trail.');await refreshReconciliations();}
   catch(err){toast(err.message);}
  }));
  document.querySelectorAll('.review-recon').forEach(form=>form.addEventListener('submit',async e=>{
   e.preventDefault();const d=new FormData(form);
   try{const result=await callable('finaliseBankReconciliation',{reconciliationId:form.dataset.report,reviewNote:d.get('reviewNote')});toast('Reconciliation signed off: '+result.status);await refreshReconciliations();}
   catch(err){toast(err.message);}
  }));
 }catch(e){$('#reconciliation-list').textContent=e.message;}
}
$('#refresh-reconciliations').addEventListener('click',refreshReconciliations);

async function refreshJournals(){
 try{
  const snap=await getDocs(query(collection(db,'journal_entries'),orderBy('date','desc'),limit(50)));
  const rows=snap.docs.map(d=>{
   const x=d.data();
   return [d.id,fmtDateVal(x.date),x.sourceCollection||x.sourceType||'',x.sourceReference||x.sourceId||'',(x.lines||[]).map((line,i)=>i+':'+(line.accountCode||line.account||'')+' D'+line.debit+' C'+line.credit).join(' | '),Number(x.totalDebit||0),x.reversal?'Reversal':x.status||''];
  });
  $('#journal-list').innerHTML=showTable(['Journal ID','Date','Source','Reference','Lines (index: account / debit / credit)','Debit (₦)','Status'],rows);
 }catch(e){$('#journal-list').textContent=e.message;}
}
$('#refresh-journals').addEventListener('click',refreshJournals);
$('#reverse-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);try{const r=await callable('reverseJournalEntry',{journalId:f.get('journalId').trim(),date:f.get('date')||null,reason:f.get('reason').trim()});$('#reverse-result').textContent='Reversal created: '+r.reversalId;form.reset();await refreshJournals();toast('Reversal journal created.');}catch(err){$('#reverse-result').textContent=err.message;}});
$('#close-period-form').addEventListener('submit',async e=>{e.preventDefault();try{const r=await callable('closeAccountingPeriod',{period:new FormData(e.currentTarget).get('period')});$('#period-result').textContent='Period '+r.period+' closed. Journals checked: '+r.journalCount+'.';}catch(err){$('#period-result').textContent=err.message;}});
$('#reopen-period-form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const r=await callable('reopenAccountingPeriod',{period:f.get('period'),reason:f.get('reason')});$('#period-result').textContent='Period '+r.period+' reopened. All subsequent changes must be reviewed.';}catch(err){$('#period-result').textContent=err.message;}});

async function refreshDriveBackups(){
 const out=$('#drive-backup-list');out.textContent='Loading private Drive backups…';
 try{const r=await callable('listDriveBackups');out.innerHTML='<p class="muted">Backup folder: <a href="'+escapeHtml(r.folderUrl)+'" target="_blank" rel="noopener">Open Google Drive folder</a></p>'+showTable(['Backup file','Created','Size (MB)','File ID'],r.items.map(x=>[x.fileName,new Date(x.createdAt).toLocaleString('en-NG'),(x.sizeBytes/1048576).toFixed(2),x.fileId]));}
 catch(e){out.textContent=e.message;}
}
$('#drive-connect').addEventListener('click',async()=>{const out=$('#drive-status');out.textContent='Connecting to Google Drive…';try{const r=await callable('driveStatus');out.innerHTML='Connected to private folder: <a href="'+escapeHtml(r.folderUrl)+'" target="_blank" rel="noopener">'+escapeHtml(r.folderName)+'</a> (project '+escapeHtml(r.projectId)+').';}catch(e){out.textContent=e.message;}});
$('#drive-install-triggers').addEventListener('click',async()=>{const out=$('#drive-status');out.textContent='Installing scheduled tasks…';try{const r=await callable('installScheduledTasks');out.textContent=r.message+' Daily Drive backups are scheduled for approximately 2:00 AM Africa/Lagos; pending accounting posting scan runs every 5 minutes.';}catch(e){out.textContent=e.message;}});
$('#drive-backup').addEventListener('click',async()=>{const out=$('#drive-status');out.textContent='Creating a Firestore backup in private Google Drive…';try{const r=await callable('createDriveBackup');out.innerHTML='Backup completed: <a href="'+escapeHtml(r.driveUrl)+'" target="_blank" rel="noopener">'+escapeHtml(r.fileName)+'</a>. '+r.totalDocuments+' documents saved across '+Object.keys(r.collectionCounts).length+' collections.';await refreshDriveBackups();}catch(e){out.textContent=e.message;}});
$('#drive-list-backups').addEventListener('click',refreshDriveBackups);
$('#drive-audit-collections').addEventListener('click',async()=>{const out=$('#drive-audit-results');out.textContent='Checking all configured Firestore collections…';try{const r=await callable('auditBackupCollections');const rows=r.collections.map(x=>[x.collection,x.count]);out.innerHTML='<div class="result-card"><h3>Firestore collection audit</h3><p>Project: '+escapeHtml(r.projectId)+' | Total documents: '+r.totalDocuments+'</p>'+showTable(['Collection','Documents'],rows)+'<p>'+escapeHtml(r.warning)+'</p>'+(r.emptyBusinessCollections.length?'<p>Empty business collections: '+r.emptyBusinessCollections.map(escapeHtml).join(', ')+'</p>':'')+'</div>';}catch(e){out.textContent=e.message;}});
$('#drive-restore-test').addEventListener('click',async()=>{const out=$('#drive-status');out.textContent='Running isolated backup → Drive file → delete test record → restore → verify…';try{const r=await callable('backupRestoreTest');out.innerHTML='Restore test '+escapeHtml(r.status)+'. Verified '+r.documentsVerified+' document. Evidence file: <a href="'+escapeHtml(r.driveUrl)+'" target="_blank" rel="noopener">'+escapeHtml(r.fileName)+'</a>.';await refreshDriveBackups();}catch(e){out.textContent='Restore test failed: '+e.message;}});

$('#drive-restore-form').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget),out=$('#drive-status');
 const fileId=f.get('fileId').trim(),confirmation=f.get('confirmation');
 if(confirmation!=='RESTORE CREATE-ONLY'){out.textContent='Confirmation text does not match. Nothing was restored.';return;}
 out.textContent='Restoring missing documents (existing records skipped)…';
 try{const r=await callable('restoreDriveBackup',{fileId,confirmation});out.textContent='Restore '+r.status+': '+r.created+' documents created; '+r.skippedExisting+' existing documents skipped; '+r.errors.length+' errors.';if(r.errors.length)console.warn('Restore errors',r.errors);await refreshDriveBackups();}
 catch(err){out.textContent='Restore failed: '+err.message;}
});
$('#retry-form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const r=await callable('retryLedgerPosting',{collection:f.get('collection'),id:f.get('id')});$('#retry-result').textContent=r.message;toast(r.message);}catch(err){$('#retry-result').textContent=err.message;}});
