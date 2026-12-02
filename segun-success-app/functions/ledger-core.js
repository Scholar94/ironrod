const ACCOUNT = Object.freeze({
  CASH:'1000', BANK:'1010', RECEIVABLES:'1100', RAW_MATERIALS:'1200',
  FINISHED_GOODS:'1210', INPUT_VAT:'1300', PAYABLES:'2000', OUTPUT_VAT:'2100',
  WAGES_PAYABLE:'2200', SALES:'4000', OTHER_INCOME:'4100', SALES_RETURNS:'4050',
  COGS:'5000', OPERATING_EXPENSE:'6000', STOCK_LOSS:'6100',
  STOCK_GAIN:'4200', PRODUCTION_VARIANCE:'6200', MANUFACTURING_OVERHEAD:'2300'
});
const DEFAULT_ACCOUNTS = Object.freeze([
  ['1000','Cash on hand','asset','debit'],['1010','Bank','asset','debit'],
  ['1100','Trade receivables','asset','debit'],['1200','Raw materials inventory','asset','debit'],
  ['1210','Finished goods inventory','asset','debit'],['1300','Input VAT recoverable','asset','debit'],
  ['2000','Trade payables','liability','credit'],['2100','Output VAT payable','liability','credit'],
  ['2200','Wages payable','liability','credit'],['2300','Manufacturing overhead clearing','liability','credit'],
  ['3000','Owner capital','equity','credit'],['3100','Retained earnings','equity','credit'],
  ['4000','Sales revenue','income','credit'],['4050','Sales returns and allowances','contra_income','debit'],
  ['4100','Other income','income','credit'],['5000','Cost of goods sold','expense','debit'],
  ['6000','Operating expenses','expense','debit'],['6100','Stock losses','expense','debit'],
  ['6200','Production variance','expense','debit']
]);
function money(value, field) {
  const n=Number(value ?? 0);
  if(!Number.isFinite(n)||n<0) throw new Error((field||'Amount')+' must be a non-negative number.');
  return Math.round((n+Number.EPSILON)*100)/100;
}
function line(accountCode,debit,credit,memo) {
  return {accountCode,debit:money(debit),credit:money(credit),memo:memo||''};
}
function normaliseLines(lines) {
  const result=lines.filter(x=>x.debit||x.credit);
  if(!result.length) throw new Error('A journal must contain at least two non-zero lines.');
  const debit=money(result.reduce((s,x)=>s+x.debit,0));
  const credit=money(result.reduce((s,x)=>s+x.credit,0));
  if(result.length<2||Math.abs(debit-credit)>0.009) throw new Error('Journal is not balanced.');
  return {lines:result,totalDebit:debit,totalCredit:credit};
}
function accountForSettlement(method, bankLedgerAccountCode) {
  if(!method)throw new Error('Payment method is required when a cash or bank movement is recorded.');
  const value=String(method).toLowerCase().trim();
  if(['bank','transfer','bank_transfer','bank transfer','bank-transfer','pos','card','online','cheque','mobile_money','mobile money'].includes(value)) return String(bankLedgerAccountCode||ACCOUNT.BANK);
  if(['cash','cash_on_hand','cash on hand'].includes(value)) return ACCOUNT.CASH;
  throw new Error('Unsupported payment method: '+value+'. Use cash or a recognised bank settlement method.');
}
function buildSale(doc) {
  const total=money(doc.total??doc.grandTotal??doc.amount,'Sale total');
  const tax=money(doc.taxAmount??doc.vatAmount??0,'Sale tax');
  const net=money(doc.subtotal??(total-tax),'Sale subtotal');
  if(Math.abs(net+tax-total)>0.01) throw new Error('Sale subtotal plus tax must equal total.');
  const paid=money(doc.paidAmount??(doc.paymentStatus==='Paid'?total:0),'Sale paid amount');
  if(paid>total) throw new Error('Sale paid amount cannot exceed invoice total.');
  const lines=[];
  if(paid) lines.push(line(accountForSettlement(doc.paymentMethod,doc.bankLedgerAccountCode),paid,0,'Sale receipt'));
  if(total-paid) lines.push(line(ACCOUNT.RECEIVABLES,total-paid,0,'Customer balance'));
  lines.push(line(ACCOUNT.SALES,0,net,'Sales revenue'));
  if(tax) lines.push(line(ACCOUNT.OUTPUT_VAT,0,tax,'Output VAT'));
  if(doc.costOfGoodsSold===undefined&&doc.cogs===undefined)throw new Error('Cost of goods sold must be supplied, including an explicit zero for non-inventory sales.');
  const cogs=money(doc.costOfGoodsSold??doc.cogs,'Cost of goods sold');
  if(cogs) { lines.push(line(ACCOUNT.COGS,cogs,0,'Cost of goods sold')); lines.push(line(String(doc.inventoryAccountCode||ACCOUNT.RAW_MATERIALS),0,cogs,'Inventory issued')); }
  return normaliseLines(lines);
}
function buildPurchase(doc) {
  const total=money(doc.total??doc.grandTotal??doc.amount,'Purchase total');
  const tax=money(doc.taxAmount??doc.vatAmount??0,'Purchase tax');
  const net=money(doc.subtotal??(total-tax),'Purchase subtotal');
  if(Math.abs(net+tax-total)>0.01) throw new Error('Purchase subtotal plus tax must equal total.');
  const paid=money(doc.paidAmount??0,'Purchase paid amount');
  if(paid>total) throw new Error('Purchase paid amount cannot exceed total.');
  const lines=[line(String(doc.inventoryAccountCode||ACCOUNT.RAW_MATERIALS),net,0,'Materials purchased')];
  if(tax) lines.push(line(ACCOUNT.INPUT_VAT,tax,0,'Input VAT'));
  if(paid) lines.push(line(accountForSettlement(doc.paymentMethod,doc.bankLedgerAccountCode),0,paid,'Supplier payment'));
  if(total-paid) lines.push(line(ACCOUNT.PAYABLES,0,total-paid,'Supplier balance'));
  return normaliseLines(lines);
}
function buildExpense(doc) {
  const total=money(doc.total??doc.amount,'Expense total');
  const tax=money(doc.taxAmount??0,'Expense tax');
  const net=money(doc.subtotal??(total-tax),'Expense net');
  if(Math.abs(net+tax-total)>0.01) throw new Error('Expense net plus tax must equal total.');
  const paid=money(doc.paidAmount??0,'Expense paid amount');
  if(paid>total) throw new Error('Expense paid amount cannot exceed total.');
  const code=String(doc.expenseAccountCode||ACCOUNT.OPERATING_EXPENSE);
  const lines=[line(code,net,0,'Business expense')];
  if(tax) lines.push(line(ACCOUNT.INPUT_VAT,tax,0,'Input VAT'));
  if(paid) lines.push(line(accountForSettlement(doc.paymentMethod,doc.bankLedgerAccountCode),0,paid,'Expense paid'));
  if(total-paid) lines.push(line(ACCOUNT.PAYABLES,0,total-paid,'Expense payable'));
  return normaliseLines(lines);
}
function buildPayment(doc) {
  const amount=money(doc.amount??doc.total,'Payment amount');
  const direction=String(doc.direction||doc.type||'received').toLowerCase();
  const bank=accountForSettlement(doc.paymentMethod,doc.bankLedgerAccountCode);
  if(['received','receipt','customer_receipt','in'].includes(direction)) return normaliseLines([
    line(bank,amount,0,'Payment received'),line(String(doc.counterAccountCode||ACCOUNT.RECEIVABLES),0,amount,'Receivable or other source settled')
  ]);
  if(['paid','payment','supplier_payment','out'].includes(direction)) return normaliseLines([
    line(String(doc.counterAccountCode||ACCOUNT.PAYABLES),amount,0,'Payable or expense settled'),line(bank,0,amount,'Bank/cash paid')
  ]);
  throw new Error('Payment direction must be received or paid.');
}
function buildSupplierReturn(doc) {
  const total=money(doc.total??doc.amount,'Supplier return total');
  const tax=money(doc.taxAmount??0,'Supplier return tax');
  const net=money(doc.subtotal??(total-tax),'Supplier return subtotal');
  if(Math.abs(net+tax-total)>0.01) throw new Error('Supplier return subtotal plus tax must equal total.');
  const lines=[line(ACCOUNT.PAYABLES,total,0,'Supplier credit note / return')];
  lines.push(line(String(doc.inventoryAccountCode||ACCOUNT.RAW_MATERIALS),0,net,'Inventory returned to supplier'));
  if(tax)lines.push(line(ACCOUNT.INPUT_VAT,0,tax,'Reverse input VAT on supplier return'));
  return normaliseLines(lines);
}
function buildRefund(doc) {
  const total=money(doc.total??doc.amount,'Refund total');
  const tax=money(doc.taxAmount??0,'Refund tax');
  const net=money(doc.subtotal??(total-tax),'Refund net');
  if(Math.abs(net+tax-total)>0.01) throw new Error('Refund net plus tax must equal total.');
  if(doc.costOfGoodsReversed===undefined&&doc.cogsReversal===undefined)throw new Error('Cost of goods reversed must be supplied, including an explicit zero for non-inventory refunds.');
  const cogs=money(doc.costOfGoodsReversed??doc.cogsReversal,'Refunded cost');
  const lines=[line(ACCOUNT.SALES_RETURNS,net,0,'Sales refund')];
  if(tax) lines.push(line(ACCOUNT.OUTPUT_VAT, tax,0,'Output VAT reversal'));
  lines.push(line(accountForSettlement(doc.refundMethod||doc.paymentMethod,doc.refundBankLedgerAccountCode||doc.bankLedgerAccountCode),0,total,'Refund paid'));
  if(cogs){lines.push(line(String(doc.inventoryAccountCode||ACCOUNT.FINISHED_GOODS),cogs,0,'Returned inventory'));lines.push(line(ACCOUNT.COGS,0,cogs,'Reverse cost of goods sold'));}
  return normaliseLines(lines);
}
function buildStockMovement(doc) {
  const value=money(doc.valuation??doc.totalValue??doc.amount,'Stock movement value');
  const kind=String(doc.movementType||doc.type||'').toLowerCase();
  if(!value) throw new Error('Stock movement requires a positive valuation.');
  if(['in','adjustment_in','found'].includes(kind)) return normaliseLines([
    line(String(doc.inventoryAccountCode||ACCOUNT.RAW_MATERIALS),value,0,'Stock received/adjusted in'),line(ACCOUNT.STOCK_GAIN,0,value,'Stock gain/adjustment')
  ]);
  if(['out','adjustment_out','write_off','damage','loss'].includes(kind)) return normaliseLines([
    line(ACCOUNT.STOCK_LOSS,value,0,'Stock loss/adjustment out'),line(String(doc.inventoryAccountCode||ACCOUNT.RAW_MATERIALS),0,value,'Stock issued/lost')
  ]);
  throw new Error('Stock movement requires a supported movementType and valuation.');
}
function buildProduction(doc) {
  const materials=money(doc.materialCost??0,'Material cost');
  const labour=money(doc.labourCost??0,'Labour cost');
  const overhead=money(doc.overheadCost??0,'Overhead cost');
  const output=money(doc.finishedGoodsValue??doc.outputValue??(materials+labour+overhead),'Finished goods value');
  if(!(materials+labour+overhead+output)) throw new Error('Production record has no cost values.');
  const lines=[];
  if(output) lines.push(line(ACCOUNT.FINISHED_GOODS,output,0,'Finished production transferred to inventory'));
  if(materials) lines.push(line(ACCOUNT.RAW_MATERIALS,0,materials,'Raw materials consumed'));
  if(labour) lines.push(line(ACCOUNT.WAGES_PAYABLE,0,labour,'Production labour accrued'));
  if(overhead) lines.push(line(ACCOUNT.MANUFACTURING_OVERHEAD,0,overhead,'Production overhead applied'));
  const input=money(materials+labour+overhead);
  if(input>output) lines.push(line(ACCOUNT.PRODUCTION_VARIANCE,input-output,0,'Unabsorbed production cost'));
  if(output>input) lines.push(line(ACCOUNT.PRODUCTION_VARIANCE,0,output-input,'Production cost variance'));
  return normaliseLines(lines);
}
module.exports={ACCOUNT,DEFAULT_ACCOUNTS,money,line,normaliseLines,buildSale,buildPurchase,buildExpense,buildPayment,buildRefund,buildSupplierReturn,buildStockMovement,buildProduction};
