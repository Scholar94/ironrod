const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('../ledger-core');
test('sale journals balance paid and credit portions plus VAT and COGS',()=>{
 const j=L.buildSale({total:1150,subtotal:1000,taxAmount:150,paidAmount:500,paymentMethod:'bank',costOfGoodsSold:600});
 assert.equal(j.totalDebit,j.totalCredit);assert.equal(j.totalDebit,1750);
 assert.deepEqual(j.lines.map(x=>x.accountCode),['1010','1100','4000','2100','5000','1200']);
});
test('purchase journals balance paid and supplier credit',()=>{
 const j=L.buildPurchase({total:575,subtotal:500,taxAmount:75,paidAmount:200,paymentMethod:'cash'});
 assert.equal(j.totalDebit,j.totalCredit);assert.equal(j.totalDebit,575);
});
test('expense journals balance including accrued balance',()=>{
 const j=L.buildExpense({total:230,subtotal:200,taxAmount:30,paidAmount:100,paymentMethod:'cash'});
 assert.equal(j.totalDebit,j.totalCredit);assert.equal(j.totalDebit,230);
});
test('unpaid expenses remain payable unless a paid amount is supplied',()=>{
 const j=L.buildExpense({total:100,subtotal:100});
 assert.equal(j.lines.find(x=>x.accountCode==='2000').credit,100);
});
test('customer receipt and supplier payment use opposite control accounts',()=>{
 assert.equal(L.buildPayment({amount:100,direction:'received',paymentMethod:'cash'}).lines[1].accountCode,'1100');
 assert.equal(L.buildPayment({amount:100,direction:'paid',paymentMethod:'cash'}).lines[0].accountCode,'2000');
});
test('bank transfer can target a specific bank sub-account',()=>{
 const sale=L.buildSale({total:100,subtotal:100,paidAmount:100,costOfGoodsSold:0,paymentMethod:'bank',bankLedgerAccountCode:'1011'});
 assert.equal(sale.lines[0].accountCode,'1011');
 const purchase=L.buildPurchase({total:100,subtotal:100,paidAmount:100,paymentMethod:'bank',bankLedgerAccountCode:'1012'});
 assert.equal(purchase.lines.find(x=>x.accountCode==='1012').accountCode,'1012');
 const payment=L.buildPayment({amount:100,direction:'received',paymentMethod:'bank',bankLedgerAccountCode:'1013'});
 assert.equal(payment.lines[0].accountCode,'1013');
});
test('bank transfer and POS settlement methods use the bank account',()=>{
 const transfer=L.buildSale({total:100,subtotal:100,paidAmount:100,costOfGoodsSold:0,paymentMethod:'bank_transfer'});
 const pos=L.buildSale({total:100,subtotal:100,paidAmount:100,costOfGoodsSold:0,paymentMethod:'POS'});
 assert.equal(transfer.lines[0].accountCode,'1010');assert.equal(pos.lines[0].accountCode,'1010');
});
test('rejects unsupported payment methods rather than posting to the wrong account',()=>{
 assert.throws(()=>L.buildSale({total:100,subtotal:100,paidAmount:100,paymentMethod:'unknown'}),/Unsupported payment method/);
});
test('supplier returns reduce payables, inventory and input VAT',()=>{
 const j=L.buildSupplierReturn({total:115,subtotal:100,taxAmount:15});
 assert.equal(j.totalDebit,115);assert.equal(j.totalCredit,115);
 assert.deepEqual(j.lines.map(x=>x.accountCode),['2000','1200','1300']);
});
test('refunds reverse revenue, VAT and COGS',()=>{
 const j=L.buildRefund({total:115,subtotal:100,taxAmount:15,costOfGoodsReversed:60,refundMethod:'cash'});
 assert.equal(j.totalDebit,j.totalCredit);
});
test('stock movement and production journals balance',()=>{
 assert.equal(L.buildStockMovement({valuation:50,movementType:'write_off'}).totalDebit,50);
 assert.equal(L.buildProduction({materialCost:50,labourCost:20,overheadCost:10}).totalDebit,80);
});
test('requires explicit cost and payment fields for inventory sales and refunds',()=>{
 assert.throws(()=>L.buildSale({total:100,subtotal:100,paidAmount:0}),/Cost of goods sold must be supplied/);
 assert.throws(()=>L.buildRefund({total:100,subtotal:100,costOfGoodsReversed:0}),/Payment method is required/);
});
test('rejects imbalanced invoices and unsupported movement codes',()=>{
 assert.throws(()=>L.buildSale({total:100,subtotal:90,taxAmount:5}),/must equal total/);
 assert.throws(()=>L.buildStockMovement({valuation:10,movementType:'mystery'}),/supported movementType/);
});
