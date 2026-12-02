const {onDocumentWritten}=require('firebase-functions/v2/firestore');
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore,FieldValue,Timestamp}=require('firebase-admin/firestore');
const crypto=require('node:crypto');
const L=require('./ledger-core');
initializeApp();
const db=getFirestore();
const REGION='europe-west1';
const ROLE_ALLOW=['owner','manager','accountant'];
const SOURCE_BUILDERS={
 sales:L.buildSale,purchases:L.buildPurchase,expenses:L.buildExpense,
 payments:L.buildPayment,refunds:L.buildRefund,supplier_returns:L.buildSupplierReturn,stock_movements:L.buildStockMovement,
 production_records:L.buildProduction
};
function fail(code,message){throw new HttpsError(code,message);}
async function actor(request,roles=ROLE_ALLOW){
 if(!request.auth) fail('unauthenticated','Sign in is required.');
 const snap=await db.doc('users/'+request.auth.uid).get();
 if(!snap.exists||snap.get('active')===false||!roles.includes(snap.get('role'))) fail('permission-denied','An active authorised finance user is required.');
 return {uid:request.auth.uid,role:snap.get('role'),email:request.auth.token.email||''};
}
function dateOf(d){
 const raw=d.date||d.transactionDate||d.createdAt||d.postedAt||Timestamp.now();
 const dt=raw&&typeof raw.toDate==='function'?raw.toDate():new Date(raw);
 if(!Number.isFinite(dt.getTime())) throw new Error('Transaction date is invalid.');
 return dt;
}
function periodKey(dt){return dt.getUTCFullYear()+'-'+String(dt.getUTCMonth()+1).padStart(2,'0');}
function settlementLedgerCode(data){const method=String(data.refundMethod||data.paymentMethod||'cash').toLowerCase().trim();const bankMethods=['bank','transfer','bank_transfer','bank transfer','bank-transfer','pos','card','online','cheque','mobile_money','mobile money'];return String(data.refundBankLedgerAccountCode||data.bankLedgerAccountCode||(bankMethods.includes(method)?L.ACCOUNT.BANK:L.ACCOUNT.CASH));}
function asTimestamp(dt){return Timestamp.fromDate(dt);}
async function assertOpenPeriod(dt){
 const key=periodKey(dt);const p=await db.doc('accounting_periods/'+key).get();
 if(p.exists&&p.get('status')!=='open') throw new Error('Accounting period '+key+' is '+p.get('status')+'. Reopen it with an authorised reason before posting.');
 return key;
}
async function getAccounts(){
 const snap=await db.collection('chart_of_accounts').get();
 const map=new Map(L.DEFAULT_ACCOUNTS.map(a=>[a[0],{code:a[0],name:a[1],type:a[2],normalBalance:a[3],active:true}]));
 snap.forEach(d=>map.set(d.id,{code:d.id,...d.data()}));
 return map;
}
async function postSource(collection,id,data){
 const builder=SOURCE_BUILDERS[collection];if(!builder) return;
 if(data.status!=='Posted'||data.ledgerStatus==='posted'||(data.ledgerStatus==='error'&&!data.retryLedger)) return;
 const ref=db.doc(collection+'/'+id),journalRef=db.doc('journal_entries/src_'+collection+'_'+id);
 let dt,period,posting;
 try{
  dt=dateOf(data);period=periodKey(dt);
  posting=builder(data);
  const accounts=await getAccounts();
  posting=L.normaliseLines(posting.lines);
  for(const line of posting.lines){
   const a=accounts.get(line.accountCode);
   if(!a||a.active===false||!['asset','liability','equity','income','contra_income','expense'].includes(a.type)||!['debit','credit'].includes(a.normalBalance)) throw new Error('Account '+line.accountCode+' is missing, inactive or has an invalid account type.');
  }
  if(collection==='expenses'){const expense=accounts.get(String(data.expenseAccountCode||L.ACCOUNT.OPERATING_EXPENSE));if(!expense||expense.type!=='expense'||expense.active===false)throw new Error('Expense account must be an active expense account.');}
  const inventoryCode=String(data.inventoryAccountCode||(collection==='refunds'?L.ACCOUNT.FINISHED_GOODS:L.ACCOUNT.RAW_MATERIALS));
  if(['sales','purchases','refunds','supplier_returns','stock_movements'].includes(collection)){const inventory=accounts.get(inventoryCode);if(!inventory||inventory.type!=='asset'||inventory.active===false)throw new Error('Inventory account must be an active asset account.');}
  if(collection==='production_records'){for(const code of [L.ACCOUNT.RAW_MATERIALS,L.ACCOUNT.FINISHED_GOODS]){const inventory=accounts.get(code);if(!inventory||inventory.type!=='asset'||inventory.active===false)throw new Error('Production inventory accounts must be active assets.');}}
  if(['sales','purchases','expenses','payments','refunds'].includes(collection)){const bank=accounts.get(settlementLedgerCode(data));if(!bank||bank.type!=='asset'||bank.active===false)throw new Error('Cash/bank settlement account must be an active asset account.');}
  if(collection==='payments'){const direction=String(data.direction||data.type||'received').toLowerCase();const outgoing=['paid','payment','supplier_payment','out'].includes(direction);const counter=accounts.get(String(data.counterAccountCode||(outgoing?L.ACCOUNT.PAYABLES:L.ACCOUNT.RECEIVABLES)));if(!counter||counter.active===false)throw new Error('Payment counter account is missing or inactive.');}
  await assertOpenPeriod(dt);
 }catch(e){
  const errorDoc={ledgerStatus:'error',ledgerError:String(e.message||e),retryLedger:FieldValue.delete(),ledgerCheckedAt:FieldValue.serverTimestamp()};
  if(period)errorDoc.ledgerPeriod=period;
  await ref.set(errorDoc,{merge:true});
  return;
 }
 try{
  await db.runTransaction(async tx=>{
   const [src,journal,periodDoc]=await Promise.all([tx.get(ref),tx.get(journalRef),tx.get(db.doc('accounting_periods/'+period))]);
   if(!src.exists||src.get('status')!=='Posted') return;
   if(periodDoc.exists&&periodDoc.get('status')!=='open') throw new Error('Accounting period '+period+' is not open.');
   if(journal.exists){tx.update(ref,{ledgerStatus:'posted',ledgerJournalId:journalRef.id,ledgerPeriod:period,ledgerError:FieldValue.delete(),retryLedger:FieldValue.delete()});return;}
   const current=src.data();if(current.ledgerStatus==='posted') return;
   tx.create(journalRef,{sourceCollection:collection,sourceId:id,sourceType:collection,sourceReference:String(data.invoiceNumber||data.reference||id),date:asTimestamp(dt),period,postedAt:FieldValue.serverTimestamp(),postedBy:'system-trigger',createdBy:data.createdBy||data.userId||'system',memo:String(data.description||data.notes||collection+' '+id),lines:posting.lines,totalDebit:posting.totalDebit,totalCredit:posting.totalCredit,status:'Posted',reversal:false,currency:'NGN',version:1});
   tx.update(ref,{ledgerStatus:'posted',ledgerJournalId:journalRef.id,ledgerError:FieldValue.delete(),ledgerPeriod:period,retryLedger:FieldValue.delete(),ledgerPostedAt:FieldValue.serverTimestamp()});
  });
 }catch(e){
  await ref.set({ledgerStatus:'error',ledgerPeriod:period,ledgerError:String(e.message||e),retryLedger:FieldValue.delete(),ledgerCheckedAt:FieldValue.serverTimestamp()},{merge:true});
 }
}
function sourceTrigger(collection){
 return onDocumentWritten({document:collection+'/{id}',region:REGION},async event=>{
  const after=event.data&&event.data.after;if(!after||!after.exists)return;
  await postSource(collection,event.params.id,after.data());
 });
}
exports.postSalesToLedger=sourceTrigger('sales');
exports.postPurchasesToLedger=sourceTrigger('purchases');
exports.postExpensesToLedger=sourceTrigger('expenses');
exports.postPaymentsToLedger=sourceTrigger('payments');
exports.postRefundsToLedger=sourceTrigger('refunds');
exports.postSupplierReturnsToLedger=sourceTrigger('supplier_returns');
exports.postStockMovementsToLedger=sourceTrigger('stock_movements');
exports.postProductionToLedger=sourceTrigger('production_records');

exports.initialiseAccounting=onCall({region:REGION},async request=>{
 const who=await actor(request,['owner']);
 await db.runTransaction(async tx=>{
  const refs=L.DEFAULT_ACCOUNTS.map(a=>db.doc('chart_of_accounts/'+a[0]));
  const snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
  snaps.forEach((snap,i)=>{
   if(!snap.exists){
    const [code,name,type,normalBalance]=L.DEFAULT_ACCOUNTS[i];
    tx.create(refs[i],{code,name,type,normalBalance,active:true,systemAccount:true,createdAt:FieldValue.serverTimestamp()});
   }
  });
  tx.set(db.doc('settings/accounting'),{currency:'NGN',baseCurrency:'NGN',method:'accrual',initialisedAt:FieldValue.serverTimestamp(),initialisedBy:who.uid},{merge:true});
 });
 return {success:true,accounts:L.DEFAULT_ACCOUNTS.length,currency:'NGN'};
});

exports.createChartAccount=onCall({region:REGION},async request=>{
 const who=await actor(request,['owner']);
 const {code,name,type,normalBalance}=request.data||{};
 const allowed=['asset','liability','equity','income','contra_income','expense'];
 const expected={asset:'debit',expense:'debit',contra_income:'debit',liability:'credit',equity:'credit',income:'credit'};
 const accountCode=String(code||'').trim(),accountName=String(name||'').trim();
 if(!/^[0-9A-Z_-]{4,16}$/.test(accountCode)||accountName.length<2||accountName.length>100||!allowed.includes(type)||normalBalance!==expected[type])fail('invalid-argument','Provide a unique 4–16 character account code, account name, account type and its correct normal balance.');
 const ref=db.doc('chart_of_accounts/'+accountCode);
 await db.runTransaction(async tx=>{
  const old=await tx.get(ref);
  if(old.exists)fail('already-exists','That chart-of-accounts code already exists.');
  tx.create(ref,{code:accountCode,name:accountName,type,normalBalance,active:true,systemAccount:false,createdBy:who.uid,createdAt:FieldValue.serverTimestamp()});
 });
 return {success:true,code:accountCode,name:accountName,type,normalBalance};
});

exports.createOpeningBalanceJournal=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {date,lines,memo}=request.data||{};
 if(!date||!Array.isArray(lines)||lines.length<2||lines.length>100) fail('invalid-argument','Provide a date and 2–100 balanced opening-balance lines.');
 const dt=new Date(date);if(!Number.isFinite(dt.getTime()))fail('invalid-argument','Opening balance date is invalid.');
 const key=periodKey(dt);await assertOpenPeriod(dt);
 const normal=L.normaliseLines(lines.map(x=>L.line(String(x.accountCode),x.debit,x.credit,String(x.memo||''))));
 const accounts=await getAccounts();
 for(const line of normal.lines)if(!accounts.has(line.accountCode)||accounts.get(line.accountCode).active===false)fail('failed-precondition','Unknown or inactive account: '+line.accountCode);
 const id='opening_'+key;
 const ref=db.doc('journal_entries/'+id);
 await db.runTransaction(async tx=>{
  const [old,periodDoc]=await Promise.all([tx.get(ref),tx.get(db.doc('accounting_periods/'+key))]);
  if(periodDoc.exists&&periodDoc.get('status')!=='open')fail('failed-precondition','Accounting period '+key+' is not open.');
  if(old.exists)fail('already-exists','An opening balance journal already exists for '+key+'.');
  tx.create(ref,{sourceCollection:'opening_balances',sourceId:key,sourceType:'opening_balance',date:asTimestamp(dt),period:key,postedAt:FieldValue.serverTimestamp(),postedBy:who.uid,createdBy:who.uid,memo:String(memo||'Opening balances'),lines:normal.lines,totalDebit:normal.totalDebit,totalCredit:normal.totalCredit,status:'Posted',reversal:false,currency:'NGN',version:1});
 });
 return {success:true,journalId:id,total:normal.totalDebit};
});

exports.reverseJournalEntry=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {journalId,reason,date}=request.data||{};
 if(!journalId||!reason||String(reason).trim().length<8)fail('invalid-argument','Provide a journal ID and a clear reversal reason (at least 8 characters).');
 const originalRef=db.doc('journal_entries/'+journalId);const original=await originalRef.get();
 if(!original.exists||original.get('status')!=='Posted'||original.get('reversal'))fail('not-found','Posted original journal was not found or cannot be reversed.');
 if(original.get('reversedBy'))fail('already-exists','This journal has already been reversed.');
 const dt=date?new Date(date):new Date();if(!Number.isFinite(dt.getTime()))fail('invalid-argument','Reversal date is invalid.');
 const period=periodKey(dt);await assertOpenPeriod(dt);
 const reverseId='reversal_'+journalId;
 await db.runTransaction(async tx=>{
  const [o,r,periodDoc]=await Promise.all([tx.get(originalRef),tx.get(db.doc('journal_entries/'+reverseId)),tx.get(db.doc('accounting_periods/'+period))]);
  if(periodDoc.exists&&periodDoc.get('status')!=='open')fail('failed-precondition','Accounting period '+period+' is not open.');
  if(r.exists||o.get('reversedBy'))fail('already-exists','A reversal already exists.');
  const lines=(o.get('lines')||[]).map(x=>({accountCode:x.accountCode,debit:x.credit,credit:x.debit,memo:'Reversal: '+(x.memo||'')}));
  const totals=L.normaliseLines(lines);
  tx.create(db.doc('journal_entries/'+reverseId),{sourceCollection:'reversals',sourceId:journalId,sourceType:'reversal',date:asTimestamp(dt),period,postedAt:FieldValue.serverTimestamp(),postedBy:who.uid,createdBy:who.uid,memo:'Reversal of '+journalId+': '+String(reason),lines:totals.lines,totalDebit:totals.totalDebit,totalCredit:totals.totalCredit,status:'Posted',reversal:true,reversalOf:journalId,currency:'NGN',version:1});
  tx.update(originalRef,{reversedBy:reverseId,reversalReason:String(reason),reversedAt:FieldValue.serverTimestamp()});
 });
 return {success:true,reversalId:reverseId};
});

exports.getFinancialStatements=onCall({region:REGION},async request=>{
 await actor(request);
 const {startDate,endDate}=request.data||{};
 const start=startDate?new Date(startDate):new Date('2000-01-01T00:00:00Z');
 const end=endDate?new Date(endDate+'T23:59:59.999Z'):new Date();
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||start>end)fail('invalid-argument','Provide a valid report date range.');
 const [periodSnap,cumulativeSnap]=await Promise.all([
  db.collection('journal_entries').where('status','==','Posted').where('date','>=',asTimestamp(start)).where('date','<=',asTimestamp(end)).limit(5000).get(),
  db.collection('journal_entries').where('status','==','Posted').where('date','<=',asTimestamp(end)).limit(5000).get()
 ]);
 if(periodSnap.size===5000||cumulativeSnap.size===5000)fail('resource-exhausted','Report range exceeds 5,000 journal entries. Narrow the date range.');
 const accounts=await getAccounts(),periodTotals=new Map(),cumulativeTotals=new Map();
 const collect=(snap,map)=>snap.forEach(d=>(d.get('lines')||[]).forEach(line=>{
  const t=map.get(line.accountCode)||{debit:0,credit:0};
  t.debit+=Number(line.debit||0);t.credit+=Number(line.credit||0);map.set(line.accountCode,t);
 }));
 collect(periodSnap,periodTotals);collect(cumulativeSnap,cumulativeTotals);
 const rowsFor=(totals)=>{
  const rows=[];
  for(const [code,t] of totals){
   const a=accounts.get(code)||{code,name:'Unmapped account '+code,type:'unmapped',normalBalance:'debit'};
   const debit=Number(t.debit.toFixed(2)),credit=Number(t.credit.toFixed(2));
   const balance=Number((a.normalBalance==='credit'?credit-debit:debit-credit).toFixed(2));
   rows.push({accountCode:code,name:a.name,type:a.type,debit,credit,balance});
  }
  return rows.sort((a,b)=>a.accountCode.localeCompare(b.accountCode));
 };
 const trialBalance=rowsFor(cumulativeTotals);
 const periodRows=rowsFor(periodTotals);
 const incomeStatement=periodRows.filter(r=>['income','contra_income','expense'].includes(r.type));
 const balanceSheet=trialBalance.filter(r=>['asset','liability','equity'].includes(r.type));
 const netFor=rows=>Number((rows.filter(r=>r.type==='income').reduce((s,r)=>s+r.balance,0)-rows.filter(r=>r.type==='contra_income'||r.type==='expense').reduce((s,r)=>s+r.balance,0)).toFixed(2));
 const netProfit=netFor(periodRows),cumulativeProfit=netFor(trialBalance);
 const cashRows=periodRows.filter(r=>r.accountCode===L.ACCOUNT.CASH||r.accountCode===L.ACCOUNT.BANK);
 const cashIn=Number(cashRows.reduce((s,r)=>s+r.debit,0).toFixed(2)),cashOut=Number(cashRows.reduce((s,r)=>s+r.credit,0).toFixed(2));
 const cashMovementSummary={cashIn,cashOut,netMovement:Number((cashIn-cashOut).toFixed(2))};
 if(Math.abs(cumulativeProfit)>0.009)balanceSheet.push({accountCode:'CURRENT_EARNINGS',name:'Accumulated current earnings',type:'equity',debit:0,credit:0,balance:cumulativeProfit});
 return {success:true,currency:'NGN',startDate:start.toISOString(),endDate:end.toISOString(),journalCount:periodSnap.size,cumulativeJournalCount:cumulativeSnap.size,trialBalance,incomeStatement,balanceSheet,netProfit,cumulativeProfit,cashMovementSummary,trialBalanceBalanced:Math.abs(trialBalance.reduce((s,r)=>s+r.debit,0)-trialBalance.reduce((s,r)=>s+r.credit,0))<0.01};
});

exports.importBankStatementLines=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {bankAccountId,lines}=request.data||{};
 if(!bankAccountId||!Array.isArray(lines)||!lines.length||lines.length>2000)fail('invalid-argument','Select a bank account and provide 1–2,000 statement rows.');
 const account=await db.doc('bank_accounts/'+bankAccountId).get();
 if(!account.exists||account.get('active')===false||!account.get('ledgerAccountCode'))fail('failed-precondition','Bank account is missing, inactive or has no linked ledger account.');
 const bankLedgerAccount=await db.doc('chart_of_accounts/'+account.get('ledgerAccountCode')).get();
 if(!bankLedgerAccount.exists||bankLedgerAccount.get('type')!=='asset'||bankLedgerAccount.get('active')===false)fail('failed-precondition','Bank account must be linked to an active asset ledger account.');
 let created=0,duplicates=0;
 for(let offset=0;offset<lines.length;offset+=400){
  const batch=db.batch();
  const seenInBatch=new Set();
  for(const row of lines.slice(offset,offset+400)){
   const dt=new Date(row.date),amount=Number(row.amount);
   if(!Number.isFinite(dt.getTime())||!Number.isFinite(amount)||amount===0)fail('invalid-argument','Every statement row requires a valid date and non-zero signed amount.');
   const reference=String(row.reference||'').trim().slice(0,120),description=String(row.description||'').trim().slice(0,300);
   const fingerprint=reference?[bankAccountId,dt.toISOString().slice(0,10),amount.toFixed(2),reference,description].join('|'):[bankAccountId,dt.toISOString().slice(0,10),amount.toFixed(2),description,Utilities.getUuid()].join('|');
   const key=crypto.createHash('sha256').update(fingerprint).digest('hex');
   if(seenInBatch.has(key)){duplicates++;continue;}seenInBatch.add(key);
   const ref=db.doc('bank_statement_lines/'+key);
   const old=await ref.get();
   if(old.exists){duplicates++;continue;}
   batch.create(ref,{bankAccountId,bankName:account.get('bankName')||'',date:asTimestamp(dt),amount:Number(amount.toFixed(2)),reference,description,status:'unmatched',importedBy:who.uid,importedAt:FieldValue.serverTimestamp(),sourceHash:key});
   created++;
  }
  await batch.commit();
 }
 return {success:true,created,duplicates};
});

exports.reconcileBankAccount=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {bankAccountId,startDate,endDate,statementOpeningBalance,statementClosingBalance}=request.data||{};
 if(!bankAccountId||!startDate||!endDate)fail('invalid-argument','Bank account and statement date range are required.');
 const start=new Date(startDate),end=new Date(endDate+'T23:59:59.999Z');
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||start>end)fail('invalid-argument','Invalid statement date range.');
 const account=await db.doc('bank_accounts/'+bankAccountId).get();
 if(!account.exists||account.get('active')===false)fail('failed-precondition','Bank account is unavailable.');
 const code=account.get('ledgerAccountCode'),linked=await db.doc('chart_of_accounts/'+code).get();
 if(!linked.exists||linked.get('type')!=='asset'||linked.get('active')===false)fail('failed-precondition','Bank account must link to an active asset account.');
 const linkedBanks=await db.collection('bank_accounts').where('ledgerAccountCode','==',code).where('active','==',true).get();
 if(linkedBanks.size!==1||linkedBanks.docs[0].id!==bankAccountId)fail('failed-precondition','Each active bank account must have its own unique ledger account code.');
 const [lineSnap,journalSnap,openingSnap]=await Promise.all([
  db.collection('bank_statement_lines').where('bankAccountId','==',bankAccountId).where('date','>=',asTimestamp(start)).where('date','<=',asTimestamp(end)).get(),
  db.collection('journal_entries').where('status','==','Posted').where('date','>=',asTimestamp(new Date(start.getTime()-3*86400000))).where('date','<=',asTimestamp(new Date(end.getTime()+3*86400000))).limit(5000).get(),
  db.collection('journal_entries').where('status','==','Posted').where('date','<',asTimestamp(start)).limit(5000).get()
 ]);
 if(journalSnap.size===5000||openingSnap.size===5000)fail('resource-exhausted','The bank reconciliation range or opening ledger history exceeds 5,000 journal entries. Reconcile a smaller period or archive reviewed history.');
 const books=[];
 journalSnap.forEach(d=>(d.get('lines')||[]).forEach((line,i)=>{
  if(line.accountCode===code)books.push({journalId:d.id,lineIndex:i,date:d.get('date').toDate(),amount:Number((Number(line.debit||0)-Number(line.credit||0)).toFixed(2)),reference:String(d.get('sourceReference')||d.get('sourceId')||''),memo:d.get('memo')||''});
 }));
 let ledgerOpeningBalance=0;
 openingSnap.forEach(d=>(d.get('lines')||[]).forEach(line=>{if(line.accountCode===code)ledgerOpeningBalance+=Number(line.debit||0)-Number(line.credit||0);}));
 ledgerOpeningBalance=Number(ledgerOpeningBalance.toFixed(2));
 const periodBooks=books.filter(x=>x.date>=start&&x.date<=end);
 const used=new Set(),matched=[],unmatchedStatement=[],unmatchedBooks=[];
 const indexRefs=books.map(x=>db.doc('bank_match_index/'+x.journalId+'_'+x.lineIndex));
 for(let i=0;i<indexRefs.length;i+=300){
  const existing=await db.getAll(...indexRefs.slice(i,i+300));
  existing.forEach(d=>{if(d.exists)used.add(d.get('journalId')+':'+d.get('lineIndex'));});
 }
 const rows=lineSnap.docs.filter(d=>!d.get('reconciliationId')&&d.get('status')!=='matched'&&d.get('status')!=='reconciled');
 for(const doc of rows){
  const row=doc.data(),dt=row.date.toDate();
  const candidates=books.filter(x=>!used.has(x.journalId+':'+x.lineIndex)&&Math.abs(x.amount-row.amount)<0.01&&Math.abs(x.date-dt)<=3*86400000);
  const reference=String(row.reference||'').trim().toLowerCase();
  const exact=reference?candidates.filter(x=>x.reference.trim().toLowerCase()===reference):[];
  const chosen=exact.length===1?exact[0]:(exact.length===0&&candidates.length===1?candidates[0]:null);
  if(chosen){
   used.add(chosen.journalId+':'+chosen.lineIndex);
   matched.push({statementLineId:doc.id,journalId:chosen.journalId,lineIndex:chosen.lineIndex,amount:row.amount,statementDate:dt.toISOString(),ledgerDate:chosen.date.toISOString()});
  }else unmatchedStatement.push({statementLineId:doc.id,amount:row.amount,date:dt.toISOString(),reason:candidates.length?'ambiguous_candidates':'no_unique_match'});
 }
 periodBooks.forEach(x=>{if(!used.has(x.journalId+':'+x.lineIndex))unmatchedBooks.push({journalId:x.journalId,lineIndex:x.lineIndex,amount:x.amount,date:x.date.toISOString(),memo:x.memo});});
 const statementNet=Number(lineSnap.docs.reduce((sum,d)=>sum+Number(d.get('amount')||0),0).toFixed(2));
 const ledgerNet=Number(periodBooks.reduce((sum,x)=>sum+x.amount,0).toFixed(2));
 const opening=statementOpeningBalance===undefined||statementOpeningBalance===null?null:Number(statementOpeningBalance);
 const closing=statementClosingBalance===undefined||statementClosingBalance===null?null:Number(statementClosingBalance);
 if(opening===null||closing===null||!Number.isFinite(opening)||!Number.isFinite(closing))fail('invalid-argument','Statement opening and closing balances are required and must be valid numbers.');
 const ledgerClosingBalance=Number((ledgerOpeningBalance+ledgerNet).toFixed(2));
 const statementBalanceVariance=Number((closing-opening-statementNet).toFixed(2));
 const openingBalanceDifference=Number((opening-ledgerOpeningBalance).toFixed(2));
 const closingBalanceDifference=Number((closing-ledgerClosingBalance).toFixed(2));
 const reportRef=db.collection('bank_reconciliations').doc(),batch=db.batch();
 matched.forEach(m=>{
  batch.update(db.doc('bank_statement_lines/'+m.statementLineId),{status:'matched',matchedJournalId:m.journalId,matchedLineIndex:m.lineIndex,reconciliationId:reportRef.id,matchedAt:FieldValue.serverTimestamp()});
  batch.create(db.doc('bank_match_index/'+m.journalId+'_'+m.lineIndex),{journalId:m.journalId,lineIndex:m.lineIndex,statementLineId:m.statementLineId,bankAccountId,reconciliationId:reportRef.id,matchedBy:'automatic',createdAt:FieldValue.serverTimestamp()});
 });
 unmatchedStatement.forEach(m=>batch.update(db.doc('bank_statement_lines/'+m.statementLineId),{status:'unmatched',reconciliationId:reportRef.id}));
 batch.create(reportRef,{bankAccountId,bankName:account.get('bankName')||'',startDate:asTimestamp(start),endDate:asTimestamp(end),statementOpeningBalance:opening,statementClosingBalance:closing,ledgerOpeningBalance,ledgerClosingBalance,openingBalanceDifference,closingBalanceDifference,statementNet,ledgerNet,bookToStatementNetDifference:Number((ledgerNet-statementNet).toFixed(2)),statementBalanceVariance,matchedCount:matched.length,unmatchedStatement,unmatchedBooks,matched,status:'review_required',createdBy:who.uid,createdAt:FieldValue.serverTimestamp(),reviewNote:'Review all unmatched and balance differences. No automatic adjustment journal was created.'});
 await batch.commit();
 await db.collection('audit_logs').add({actorUid:who.uid,action:'bank_reconciliation_created',targetId:reportRef.id,bankAccountId,matchedCount:matched.length,unmatchedStatementCount:unmatchedStatement.length,unmatchedBookCount:unmatchedBooks.length,createdAt:FieldValue.serverTimestamp()});
 return {success:true,reconciliationId:reportRef.id,matchedCount:matched.length,unmatchedStatementCount:unmatchedStatement.length,unmatchedBookCount:unmatchedBooks.length,statementNet,ledgerNet,ledgerOpeningBalance,ledgerClosingBalance,openingBalanceDifference,closingBalanceDifference,statementBalanceVariance,status:'review_required'};
});

exports.finaliseBankReconciliation=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {reconciliationId,reviewNote}=request.data||{};
 if(!reconciliationId||String(reviewNote||'').trim().length<20)fail('invalid-argument','Provide a reconciliation ID and a review note of at least 20 characters.');
 const ref=db.doc('bank_reconciliations/'+reconciliationId),snap=await ref.get();
 if(!snap.exists)fail('not-found','Reconciliation report was not found.');
 if(snap.get('status')!=='review_required')fail('failed-precondition','This reconciliation has already been reviewed or signed off.');
 if(snap.get('statementOpeningBalance')===null||snap.get('statementOpeningBalance')===undefined||snap.get('statementClosingBalance')===null||snap.get('statementClosingBalance')===undefined)fail('failed-precondition','Statement opening and closing balances are required before reconciliation sign-off.');
 const unmatchedStatement=snap.get('unmatchedStatement')||[],unmatchedBooks=snap.get('unmatchedBooks')||[];
 const variance=snap.get('statementBalanceVariance'),netDifference=Number(snap.get('bookToStatementNetDifference')||0);
 const openingDiff=Number(snap.get('openingBalanceDifference')||0),closingDiff=Number(snap.get('closingBalanceDifference')||0);
 const hasDifferences=unmatchedStatement.length>0||unmatchedBooks.length>0||(variance!==null&&variance!==undefined&&Math.abs(Number(variance))>0.01)||Math.abs(netDifference)>0.01||Math.abs(openingDiff)>0.01||Math.abs(closingDiff)>0.01;
 const status=hasDifferences?'reviewed_with_outstanding_items':'reviewed';
 await ref.set({status,reviewedBy:who.uid,reviewedAt:FieldValue.serverTimestamp(),reviewNote:String(reviewNote).trim(),reviewedOutstandingStatementCount:unmatchedStatement.length,reviewedOutstandingBookCount:unmatchedBooks.length},{merge:true});
 await db.collection('audit_logs').add({actorUid:who.uid,action:'bank_reconciliation_reviewed',targetId:reconciliationId,status,reviewNote:String(reviewNote).trim(),createdAt:FieldValue.serverTimestamp()});
 return {success:true,reconciliationId,status,unmatchedStatementCount:unmatchedStatement.length,unmatchedBookCount:unmatchedBooks.length};
});

exports.confirmBankMatch=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {statementLineId,journalId,lineIndex,reason}=request.data||{};
 if(!statementLineId||!journalId||!Number.isInteger(lineIndex)||String(reason||'').trim().length<10)fail('invalid-argument','Provide statement line, journal line index and a reason of at least 10 characters.');
 const lineRef=db.doc('bank_statement_lines/'+statementLineId),journalRef=db.doc('journal_entries/'+journalId);
 const [statement,journal]=await Promise.all([lineRef.get(),journalRef.get()]);
 if(!statement.exists||!journal.exists||journal.get('status')!=='Posted')fail('not-found','Statement line or posted journal was not found.');
 if(statement.get('status')==='matched')fail('already-exists','Statement line has already been matched.');
 const bank=await db.doc('bank_accounts/'+statement.get('bankAccountId')).get();
 if(!bank.exists)fail('failed-precondition','Linked bank account is missing.');
 const journalLine=(journal.get('lines')||[])[lineIndex];
 if(!journalLine||journalLine.accountCode!==bank.get('ledgerAccountCode'))fail('failed-precondition','Selected journal line does not belong to this bank ledger account.');
 const amount=Number((Number(journalLine.debit||0)-Number(journalLine.credit||0)).toFixed(2));
 if(Math.abs(amount-Number(statement.get('amount')))>0.009)fail('failed-precondition','Statement amount and ledger line amount do not match.');
 if(Math.abs(journal.get('date').toDate()-statement.get('date').toDate())>10*86400000)fail('failed-precondition','Manual match dates are more than 10 days apart.');
 const id=journalId+'_'+lineIndex,indexRef=db.doc('bank_match_index/'+id);
 const reconciliationId=statement.get('reconciliationId')||null;
 const reportRef=reconciliationId?db.doc('bank_reconciliations/'+reconciliationId):null;
 await db.runTransaction(async tx=>{
  const [s,j,idx,report]=await Promise.all([tx.get(lineRef),tx.get(journalRef),tx.get(indexRef),reportRef?tx.get(reportRef):Promise.resolve(null)]);
  if(idx.exists||s.get('status')==='matched')fail('already-exists','This statement or ledger line is already matched.');
  tx.create(indexRef,{journalId,lineIndex,statementLineId,bankAccountId:statement.get('bankAccountId'),reconciliationId,matchedBy:'manual',reason:String(reason).trim(),matchedByUid:who.uid,createdAt:FieldValue.serverTimestamp()});
  tx.update(lineRef,{status:'matched',matchedJournalId:journalId,matchedLineIndex:lineIndex,manuallyMatched:true,manualMatchReason:String(reason).trim(),matchedBy:who.uid,matchedAt:FieldValue.serverTimestamp()});
  if(report&&report.exists){
   const unmatched=(report.get('unmatchedStatement')||[]).filter(x=>x.statementLineId!==statementLineId);
   const manual=[...(report.get('manualMatches')||[]),{statementLineId,journalId,lineIndex,amount:statement.get('amount'),reason:String(reason).trim()}];
   tx.update(reportRef,{unmatchedStatement:unmatched,manualMatches:manual,matchedCount:Number(report.get('matchedCount')||0)+1,updatedAt:FieldValue.serverTimestamp()});
  }
 });
 await db.collection('audit_logs').add({actorUid:who.uid,action:'bank_match_confirmed',targetId:statementLineId,journalId,lineIndex,reason:String(reason).trim(),createdAt:FieldValue.serverTimestamp()});
 return {success:true,statementLineId,journalId,lineIndex};
});

exports.closeAccountingPeriod=onCall({region:REGION},async request=>{
 const who=await actor(request,['owner','manager']);
 const {period}=request.data||{};
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period||'')))fail('invalid-argument','Period must use YYYY-MM.');
 const periodRef=db.doc('accounting_periods/'+period);
 await db.runTransaction(async tx=>{
  const p=await tx.get(periodRef);
  if(p.exists&&p.get('status')!=='open')fail('failed-precondition','Period is already '+p.get('status')+'.');
  tx.set(periodRef,{period,status:'closing',closingBy:who.uid,closingStartedAt:FieldValue.serverTimestamp()},{merge:true});
 });
 try{
  const collections=['sales','purchases','expenses','payments','refunds','supplier_returns','stock_movements','production_records'];
  const snapshots=await Promise.all(collections.map(name=>db.collection(name).where('status','==','Posted').limit(5000).get()));
  if(snapshots.some(s=>s.size===5000))fail('resource-exhausted','A source collection has 5,000 or more posted records. Reconcile the source data before closing.');
  const pending=[];
  snapshots.forEach((snap,i)=>snap.forEach(d=>{
   let dt;try{dt=dateOf(d.data());}catch(_){pending.push({collection:collections[i],id:d.id,ledgerStatus:'invalid_date'});return;}
   if(periodKey(dt)===period&&d.get('ledgerStatus')!=='posted')pending.push({collection:collections[i],id:d.id,ledgerStatus:d.get('ledgerStatus')||'pending'});
  }));
  if(pending.length)fail('failed-precondition','Cannot close period: '+pending.length+' posted source transactions are missing ledger entries. Retry them, then close again.',{pending:pending.slice(0,100)});
  const bankAccounts=await db.collection('bank_accounts').where('active','==',true).get();
  const unreviewedBanks=[];
  for(const bank of bankAccounts.docs){
   const reports=await db.collection('bank_reconciliations').where('bankAccountId','==',bank.id).get();
   const periodReports=reports.docs.filter(r=>{const d=r.get('endDate');return d&&periodKey(d.toDate())===period;});
   if(!periodReports.length||!periodReports.every(r=>['reviewed','reviewed_with_outstanding_items'].includes(r.get('status'))))unreviewedBanks.push({bankAccountId:bank.id,bankName:bank.get('bankName')||''});
  }
  if(unreviewedBanks.length)fail('failed-precondition','Cannot close period until every active bank account has a reviewed reconciliation for the period.',{unreviewedBanks});
  const journals=await db.collection('journal_entries').where('period','==',period).where('status','==','Posted').get();
  let debit=0,credit=0,invalid=[];
  journals.forEach(d=>{
   const dTotal=Number(d.get('totalDebit')||0),cTotal=Number(d.get('totalCredit')||0);
   debit+=dTotal;credit+=cTotal;
   if(!Number.isFinite(dTotal)||!Number.isFinite(cTotal)||Math.abs(dTotal-cTotal)>0.01)invalid.push(d.id);
  });
  if(invalid.length||Math.abs(debit-credit)>0.01)fail('failed-precondition','The period contains unbalanced journal entries: '+invalid.slice(0,20).join(', '));
  await periodRef.set({period,status:'closed',closedBy:who.uid,closedAt:FieldValue.serverTimestamp(),journalCount:journals.size,totalDebit:Number(debit.toFixed(2)),totalCredit:Number(credit.toFixed(2))},{merge:true});
  return {success:true,period,journalCount:journals.size,totalDebit:Number(debit.toFixed(2))};
 }catch(e){
  const current=await periodRef.get();
  if(current.exists&&current.get('status')==='closing')await periodRef.set({status:'open',lastCloseError:String(e.message||e),lastCloseCheckedAt:FieldValue.serverTimestamp()},{merge:true});
  throw e;
 }
});

exports.reopenAccountingPeriod=onCall({region:REGION},async request=>{
 const who=await actor(request,['owner']);
 const {period,reason}=request.data||{};
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period||''))||String(reason||'').trim().length<10)fail('invalid-argument','Provide a YYYY-MM period and a reason of at least 10 characters.');
 const ref=db.doc('accounting_periods/'+period),snap=await ref.get();
 if(!snap.exists||snap.get('status')!=='closed')fail('failed-precondition','Only a closed period can be reopened.');
 await ref.set({status:'open',reopenedBy:who.uid,reopenedAt:FieldValue.serverTimestamp(),reopenReason:String(reason).trim()},{merge:true});
 await db.collection('audit_logs').add({actorUid:who.uid,action:'accounting_period_reopened',targetId:period,reason:String(reason).trim(),createdAt:FieldValue.serverTimestamp()});
 return {success:true,period,status:'open'};
});

exports.postFinancialDocument=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {collection,id}=request.data||{};
 const overrides=(request.data&&request.data.overrides)||{};
 if(!SOURCE_BUILDERS[collection]||!id)fail('invalid-argument','Choose a supported source collection and transaction document ID.');
 const allowed={
  sales:['completed','paid','approved','posted'],
  purchases:['received','completed','approved','paid','posted'],
  expenses:['approved','completed','paid','posted'],
  payments:['received','completed','paid','approved','posted'],
  refunds:['approved','completed','paid','refunded','posted'],
  supplier_returns:['approved','received','completed','posted'],
  stock_movements:['approved','completed','adjusted','posted'],
  production_records:['completed','approved','produced','posted']
 };
 const ref=db.doc(collection+'/'+id),snap=await ref.get();
 if(!snap.exists)fail('not-found','Source transaction was not found.');
 const data=snap.data(),status=String(data.status||'').toLowerCase();
 if(status==='posted'&&data.ledgerStatus==='posted')return {success:true,message:'Already posted.',journalId:data.ledgerJournalId};
 if(!allowed[collection].includes(status))fail('failed-precondition','This transaction is not in an approved/completed state. Current status: '+(data.status||'missing')+'.');
 if(data.ledgerStatus==='posted')fail('already-exists','This transaction already has a journal entry.');
 const permitted=['costOfGoodsSold','costOfGoodsReversed','inventoryAccountCode','expenseAccountCode','bankLedgerAccountCode','refundBankLedgerAccountCode','counterAccountCode','paidAmount','paymentMethod','refundMethod'];
 const patch={};
 for(const key of permitted){
  if(overrides[key]===undefined||overrides[key]===null||overrides[key]==='')continue;
  if(['costOfGoodsSold','costOfGoodsReversed','paidAmount'].includes(key)){
   const value=Number(overrides[key]);if(!Number.isFinite(value)||value<0)fail('invalid-argument',key+' must be a non-negative number.');patch[key]=value;
  }else patch[key]=String(overrides[key]).trim();
 }
 const postData={...data,...patch};
 let dt,posting;
 try{
  dt=dateOf(postData);await assertOpenPeriod(dt);posting=SOURCE_BUILDERS[collection](postData);
  const accounts=await getAccounts();
  for(const line of posting.lines){const account=accounts.get(line.accountCode);if(!account||account.active===false||!['asset','liability','equity','income','contra_income','expense'].includes(account.type))throw new Error('Missing or inactive ledger account '+line.accountCode+'.');}
  if(['sales','purchases','refunds','supplier_returns','stock_movements'].includes(collection)){const code=String(postData.inventoryAccountCode||(collection==='refunds'?L.ACCOUNT.FINISHED_GOODS:L.ACCOUNT.RAW_MATERIALS));const account=accounts.get(code);if(!account||account.type!=='asset'||account.active===false)throw new Error('Inventory account must be an active asset account.');}
  if(['sales','purchases','expenses','payments','refunds'].includes(collection)){const account=accounts.get(settlementLedgerCode(postData));if(!account||account.type!=='asset'||account.active===false)throw new Error('Cash/bank settlement account must be an active asset account.');}
  if(collection==='expenses'){const account=accounts.get(String(postData.expenseAccountCode||L.ACCOUNT.OPERATING_EXPENSE));if(!account||account.type!=='expense'||account.active===false)throw new Error('Expense account must be an active expense account.');}
 }catch(e){fail('failed-precondition','Transaction cannot be posted: '+String(e.message||e));}
 await ref.set({...patch,previousOperationalStatus:data.status,status:'Posted',postedBy:who.uid,postedAt:FieldValue.serverTimestamp(),ledgerStatus:'pending',ledgerPeriod:periodKey(dt),ledgerRequestedBy:who.uid,ledgerRequestedAt:FieldValue.serverTimestamp()},{merge:true});
 return {success:true,message:'Posting requested. Refresh the journal list shortly to confirm the new journal.',sourceId:id};
});

exports.retryLedgerPosting=onCall({region:REGION},async request=>{
 const who=await actor(request);
 const {collection,id}=request.data||{};
 if(!SOURCE_BUILDERS[collection]||!id)fail('invalid-argument','Choose a supported source collection and document ID.');
 const ref=db.doc(collection+'/'+id),snap=await ref.get();
 if(!snap.exists||snap.get('status')!=='Posted')fail('not-found','Posted source transaction was not found.');
 if(snap.get('ledgerStatus')==='posted')return {success:true,message:'Already posted.',journalId:snap.get('ledgerJournalId')};
 await ref.set({ledgerStatus:'pending',retryLedger:true,ledgerRetryBy:who.uid,ledgerRetryAt:FieldValue.serverTimestamp()},{merge:true});
 return {success:true,message:'Ledger retry requested.'};
});
