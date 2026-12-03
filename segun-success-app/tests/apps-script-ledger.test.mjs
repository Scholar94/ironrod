import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../accounting-apps-script/Code.gs', import.meta.url), 'utf8');
const context = vm.createContext({});
function run(expression) {
  return vm.runInContext(source + '\n' + expression, context);
}
function balanced(journal) {
  assert.equal(journal.totalDebit, journal.totalCredit);
  assert.ok(journal.lines.length >= 2);
}

test('Apps Script sale posting balances paid, credit, VAT and cost of sales', () => {
  const j = run(`build_('sales',{total:1150,subtotal:1000,taxAmount:150,paidAmount:500,paymentMethod:'bank',costOfGoodsSold:600})`);
  balanced(j);
  assert.deepEqual(Array.from(j.lines, x => x.accountCode), ['1010','1100','4000','2100','5000','1200']);
});

test('Apps Script purchase and expense posting balance paid and unpaid portions', () => {
  const p = run(`build_('purchases',{total:575,subtotal:500,taxAmount:75,paidAmount:200,paymentMethod:'cash'})`);
  const e = run(`build_('expenses',{total:230,subtotal:200,taxAmount:30,paidAmount:100,paymentMethod:'cash'})`);
  balanced(p); balanced(e);
  assert.equal(p.lines.find(x => x.accountCode === '2000').credit, 375);
  assert.equal(e.lines.find(x => x.accountCode === '2000').credit, 130);
});

test('Apps Script receipts and payments use opposite control accounts', () => {
  const r = run(`build_('payments',{amount:100,direction:'received',paymentMethod:'cash'})`);
  const p = run(`build_('payments',{amount:100,direction:'paid',paymentMethod:'cash'})`);
  balanced(r); balanced(p);
  assert.equal(r.lines[1].accountCode, '1100');
  assert.equal(p.lines[0].accountCode, '2000');
});

test('Apps Script refunds and supplier returns reverse the correct balances', () => {
  const r = run(`build_('refunds',{total:115,subtotal:100,taxAmount:15,costOfGoodsReversed:60,refundMethod:'cash'})`);
  const s = run(`build_('supplier_returns',{total:115,subtotal:100,taxAmount:15})`);
  balanced(r); balanced(s);
  assert.equal(r.lines[0].accountCode, '4050');
  assert.equal(s.lines[0].accountCode, '2000');
});

test('Apps Script stock adjustments and production variance balance', () => {
  const incoming = run(`build_('stock_movements',{valuation:50,movementType:'in'})`);
  const loss = run(`build_('stock_movements',{valuation:25,movementType:'write_off'})`);
  const production = run(`build_('production_records',{materialCost:50,labourCost:20,overheadCost:10,finishedGoodsValue:70})`);
  balanced(incoming); balanced(loss); balanced(production);
  assert.equal(incoming.lines[1].accountCode, '4200');
  assert.equal(loss.lines[0].accountCode, '6100');
  assert.equal(production.lines.find(x => x.accountCode === '6200').debit, 10);
});

test('Apps Script posting rejects missing costs, invalid settlement and unbalanced totals', () => {
  assert.throws(() => run(`build_('sales',{total:100,subtotal:100,paidAmount:0})`), /Cost of goods sold must be supplied/);
  assert.throws(() => run(`build_('sales',{total:100,subtotal:100,paidAmount:100,paymentMethod:'unknown',costOfGoodsSold:0})`), /valid cash or bank payment method/);
  assert.throws(() => run(`build_('sales',{total:100,subtotal:90,taxAmount:5,paidAmount:0,costOfGoodsSold:0})`), /Subtotal plus tax must equal total/);
});

test('standard Apps Script chart includes the stock-gain account used by stock receipts', () => {
  const exists = run(`ACCOUNTS.some(a => a[0] === '4200' && a[2] === 'income' && a[3] === 'credit')`);
  assert.equal(exists, true);
});
