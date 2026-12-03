import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore, collection, addDoc, getDocs, doc, getDoc, updateDoc, setDoc, query, limit, serverTimestamp, runTransaction } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// Replace these values with the Firebase web-app configuration for this business.
const firebaseConfig = { apiKey: 'REPLACE_WITH_FIREBASE_API_KEY', authDomain: 'REPLACE_WITH_PROJECT.firebaseapp.com', projectId: 'REPLACE_WITH_PROJECT_ID', appId: 'REPLACE_WITH_APP_ID' };
const configured = !Object.values(firebaseConfig).some(v => String(v).includes('REPLACE_WITH'));

let auth, db, currentUser = null, currentRole = 'customer', currentPage = 'overview', guestMode = false, uiBound = false, deferredInstallPrompt = null;
let cache = {};
let storeCart = JSON.parse(localStorage.getItem('segunSuccessCart') || '[]');
let activeSubTab = {};

const $ = s => document.querySelector(s);
const money = n => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 2 }).format(Number(n) || 0);
const num2 = n => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const dateVal = v => {
  if (!v) return null;
  const d = v?.toDate ? v.toDate() : new Date(v);
  return Number.isFinite(d.getTime()) ? d : null;
};
const date = v => {
  const d = dateVal(v);
  return d ? d.toLocaleDateString('en-GB') : '—';
};
const isoDate = (v = new Date()) => {
  const d = dateVal(v) || new Date();
  return d.toISOString().slice(0, 10);
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const labels = {
  overview: 'Overview',
  store: 'Online Store & Orders',
  products: 'Products & Inventory',
  sales: 'Sales & POS',
  purchases: 'Purchases & Suppliers',
  customers: 'Customers',
  production: 'Block Production',
  deliveries: 'Deliveries',
  accounting: 'Accounting',
  expenses: 'Expenses',
  audit: 'Account Audit',
  reports: 'Reports',
  staff: 'Staff & Access',
  files: 'Documents & Drive',
  settings: 'Settings'
};

const ROLE_ALIASES = {
  super_admin: 'owner',
  owner: 'owner',
  general_manager: 'manager',
  manager: 'manager',
  accountant: 'accountant',
  sales_manager: 'sales',
  sales_attendant: 'sales',
  sales: 'sales',
  cashier: 'cashier',
  inventory_manager: 'inventory',
  inventory: 'inventory',
  storekeeper: 'storekeeper',
  customer: 'customer',
  guest: 'guest'
};

function normRole(r) { return ROLE_ALIASES[String(r || 'customer').toLowerCase()] || 'customer'; }
function isOwner() { return currentRole === 'owner'; }
function isManager() { return ['owner', 'manager'].includes(currentRole); }
function isAccountant() { return ['owner', 'manager', 'accountant'].includes(currentRole); }
function isSales() { return ['owner', 'manager', 'sales', 'cashier'].includes(currentRole); }
function isInventory() { return ['owner', 'manager', 'inventory', 'storekeeper'].includes(currentRole); }
function isStaff() { return currentUser && !guestMode && currentRole !== 'customer'; }

const PAGE_ACCESS = {
  overview: () => true,
  store: () => true,
  products: () => isInventory() || isSales() || isAccountant(),
  sales: () => isSales() || isAccountant(),
  purchases: () => isInventory() || isAccountant(),
  customers: () => isSales() || isAccountant(),
  production: () => isInventory() || isAccountant(),
  deliveries: () => isSales() || isManager() || currentRole === 'customer',
  accounting: () => isAccountant(),
  expenses: () => isAccountant(),
  audit: () => isAccountant(),
  reports: () => isAccountant(),
  staff: () => isManager(),
  files: () => isStaff(),
  settings: () => isManager()
};

const modules = {
  products: {
    col: 'products',
    title: 'Products & Inventory',
    fields: [
      ['name', 'Product name', 'text', true],
      ['sku', 'SKU / product code', 'text', true],
      ['category', 'Category', 'select: Cement|Concrete blocks|Iron rods|Binding wires|Granite|Sharp sand|Plaster sand|Building accessories|Other', true],
      ['unit', 'Unit of measure', 'select: Bags|Pieces|Tonnes|Trips|Loads|Units', true],
      ['buyingPrice', 'Buying price (₦)', 'number', true],
      ['sellingPrice', 'Retail selling price (₦)', 'number', true],
      ['wholesalePrice', 'Wholesale price (₦)', 'number', false],
      ['bulkMinQty', 'Bulk discount min qty', 'number', false],
      ['bulkPrice', 'Bulk unit price (₦)', 'number', false],
      ['quantity', 'Current quantity', 'number', true],
      ['minStock', 'Minimum stock alert', 'number', false],
      ['status', 'Product status', 'select: Active|Inactive', true],
      ['supplier', 'Primary supplier', 'text', false],
      ['description', 'Description', 'textarea', false]
    ]
  },
  customers: {
    col: 'customers',
    title: 'Customers',
    fields: [
      ['name', 'Customer name', 'text', true],
      ['phone', 'Phone number', 'tel', true],
      ['email', 'Email', 'email', false],
      ['category', 'Customer segment', 'select: Retail|Contractor|Wholesale|Distributor', true],
      ['address', 'Address', 'text', false],
      ['creditLimit', 'Credit limit (₦)', 'number', false],
      ['notes', 'Notes', 'textarea', false]
    ]
  },
  suppliers: {
    col: 'suppliers',
    title: 'Suppliers',
    fields: [
      ['name', 'Supplier / company name', 'text', true],
      ['phone', 'Phone number', 'tel', true],
      ['email', 'Email', 'email', false],
      ['productsSupplied', 'Products supplied', 'text', false],
      ['address', 'Address', 'text', false],
      ['notes', 'Notes', 'textarea', false]
    ]
  },
  expenses: {
    col: 'expenses',
    title: 'Expenses',
    fields: [
      ['description', 'Expense description', 'text', true],
      ['category', 'Category', 'select: Transport|Salaries|Rent|Electricity|Repairs|Fuel|Loading|Administration|Other', true],
      ['subtotal', 'Subtotal (₦)', 'number', true],
      ['taxAmount', 'VAT / Tax (₦)', 'number', false],
      ['paidAmount', 'Amount paid (₦)', 'number', true],
      ['paymentMethod', 'Payment method', 'select: cash|bank_transfer|pos|other', true],
      ['paidTo', 'Recipient / Paid to', 'text', false],
      ['date', 'Expense date', 'date', true],
      ['receiptNote', 'Receipt / reference', 'text', false]
    ]
  },
  production: {
    col: 'production_records',
    title: 'Block Production',
    fields: [
      ['blockType', 'Block type / size', 'select: 9-inch Hollow|6-inch Hollow|9-inch Solid|6-inch Solid|4-inch Solid|Interlocking Paver|Custom', true],
      ['quantity', 'Total blocks produced', 'number', true],
      ['damagedQuantity', 'Damaged / rejected blocks', 'number', false],
      ['cementBags', 'Cement used (bags)', 'number', false],
      ['sandTrips', 'Sand used (trips)', 'number', false],
      ['materialCost', 'Total raw material cost (₦)', 'number', true],
      ['labourCost', 'Labour cost (₦)', 'number', false],
      ['overheadCost', 'Overhead / other cost (₦)', 'number', false],
      ['finishedGoodsValue', 'Finished goods value (₦)', 'number', false],
      ['date', 'Production date', 'date', true],
      ['notes', 'Notes', 'textarea', false]
    ]
  },
  deliveries: {
    col: 'deliveries',
    title: 'Deliveries',
    fields: [
      ['customer', 'Customer', 'text', true],
      ['phone', 'Customer phone', 'tel', false],
      ['address', 'Delivery address', 'text', true],
      ['items', 'Items / quantities', 'textarea', true],
      ['driver', 'Driver', 'text', false],
      ['vehicle', 'Vehicle / plate no.', 'text', false],
      ['fee', 'Delivery fee (₦)', 'number', false],
      ['dispatchDate', 'Dispatch date', 'date', false],
      ['status', 'Status', 'select: Pending|Assigned|Loaded|Dispatched|Delivered|Failed|Returned', true]
    ]
  },
  purchases: {
    col: 'purchases',
    title: 'Purchases & Suppliers',
    fields: [
      ['supplier', 'Supplier', 'text', true],
      ['invoiceNo', 'Supplier invoice number', 'text', false],
      ['description', 'Goods purchased', 'textarea', true],
      ['quantity', 'Quantity received', 'number', true],
      ['unitCost', 'Unit cost (₦)', 'number', true],
      ['taxAmount', 'Input VAT (₦)', 'number', false],
      ['paidAmount', 'Amount paid (₦)', 'number', true],
      ['paymentMethod', 'Payment method', 'select: cash|bank_transfer|pos|other', true],
      ['date', 'Purchase date', 'date', true],
      ['status', 'Status', 'select: Draft|Received|Approved|Paid', true]
    ]
  },
  staff: {
    col: 'users',
    title: 'Staff & Access',
    fields: [
      ['displayName', 'Full name', 'text', true],
      ['email', 'Email address', 'email', true],
      ['role', 'Role', 'select: owner|manager|accountant|sales|inventory|storekeeper|cashier|customer', true],
      ['phone', 'Phone number', 'tel', false],
      ['active', 'Account active', 'select: true|false', true]
    ]
  }
};

function toast(msg, error = false) {
  const n = document.createElement('div');
  n.className = 'toast' + (error ? ' error' : '');
  n.textContent = msg;
  $('#toast-region').append(n);
  setTimeout(() => n.remove(), 4000);
}

function fmtDate() {
  $('#today-label').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function saveCart() {
  localStorage.setItem('segunSuccessCart', JSON.stringify(storeCart));
}

async function logAudit(action, targetId, details = {}) {
  if (!db || !currentUser || guestMode) return;
  try {
    await addDoc(collection(db, 'audit_logs'), {
      actorUid: currentUser.uid,
      actorEmail: currentUser.email || '',
      actorRole: currentRole,
      action,
      targetId: String(targetId || ''),
      details,
      createdAt: serverTimestamp()
    });
    delete cache.audit_logs;
  } catch (e) {
    console.warn('Audit log skipped:', e.message);
  }
}

async function getSettings() {
  if (cache.settingsDoc) return cache.settingsDoc;
  try {
    const snap = await getDoc(doc(db, 'settings', 'integrations'));
    cache.settingsDoc = snap.exists() ? snap.data() : {};
  } catch {
    cache.settingsDoc = {};
  }
  return cache.settingsDoc;
}

async function getAppsScriptUrl() {
  const s = await getSettings();
  const url = String(s.appsScriptUrl || localStorage.getItem('segunSuccessAppsScriptUrl') || '').trim();
  if (url) localStorage.setItem('segunSuccessAppsScriptUrl', url);
  return url;
}

async function callAppsScript(action, payload = {}) {
  const url = await getAppsScriptUrl();
  if (!url) throw new Error('Set the Google Apps Script Web App URL in Business Settings first.');
  const idToken = await currentUser.getIdToken(true);
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload, idToken })
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Apps Script returned an unexpected response. Verify the /exec URL.'); }
  if (!res.ok || !json.success) throw new Error(json.error || 'Apps Script request failed.');
  return json.data;
}

function applyRoleNav() {
  document.querySelectorAll('#main-nav .nav-item').forEach(btn => {
    const page = btn.dataset.page;
    const allowed = PAGE_ACCESS[page] ? PAGE_ACCESS[page]() : false;
    btn.classList.toggle('hidden', !allowed);
  });
  const finLink = $('#finance-link');
  if (finLink) finLink.classList.toggle('hidden', !isAccountant());
  const notifBtn = $('#notif-toggle');
  if (notifBtn) notifBtn.classList.toggle('hidden', guestMode);
}

function showPage(page) {
  const allowed = PAGE_ACCESS[page] ? PAGE_ACCESS[page]() : false;
  currentPage = allowed ? page : (guestMode ? 'store' : 'overview');
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === currentPage));
  $('#page-title').textContent = labels[currentPage] || currentPage;
  $('#page-eyebrow').textContent = guestMode ? 'SEGUN SUCCESS • ONLINE STOREFRONT' : 'SEGUN SUCCESS • BUSINESS WORKSPACE';
  $('#sidebar').classList.remove('open');
  renderPage();
}

async function rows(col, max = 500) {
  if (cache[col]) return cache[col];
  try {
    const snap = await getDocs(query(collection(db, col), limit(max)));
    cache[col] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    return cache[col];
  } catch (e) {
    console.error(e);
    toast(`Unable to load ${col}: ${e.message}`, true);
    return [];
  }
}

async function saveRecord(col, data, id = null) {
  const payload = { ...data, updatedAt: serverTimestamp(), updatedBy: currentUser.uid };
  if (id) {
    await updateDoc(doc(db, col, id), payload);
    return id;
  }
  const ref = await addDoc(collection(db, col), { ...payload, createdAt: serverTimestamp(), createdBy: currentUser.uid });
  return ref.id;
}

function pageHeading(title, sub, buttons = '') {
  return `<div class="page-heading"><div><h2>${title}</h2><p>${sub}</p></div><div class="actions">${buttons}</div></div>`;
}

function stat(label, value, note, icon = '▦') {
  return `<div class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></div>`;
}

function table(title, heads, body, action = '') {
  return `<div class="table-panel"><div class="table-head"><h3>${title}</h3>${action}</div><div class="table-wrap"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${heads.length}" class="empty">No records yet. Add your first record to get started.</td></tr>`}</tbody></table></div></div>`;
}

function statusBadge(s) {
  const v = String(s || 'Pending');
  const low = v.toLowerCase();
  const cls = ['paid', 'completed', 'delivered', 'approved', 'posted', 'received', 'active', 'resolved', 'true', 'balanced'].includes(low)
    ? ''
    : ['failed', 'cancelled', 'unpaid', 'rejected', 'false', 'unbalanced'].includes(low)
      ? 'bad'
      : 'warn';
  return `<span class="badge ${cls}">${esc(v)}</span>`;
}

function openPrintModal(title, htmlContent) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal wide';
  dlg.innerHTML = `<form method="dialog"><h2 class="no-print">${esc(title)}</h2><div class="print-doc">${htmlContent}</div><div class="modal-actions no-print"><button type="button" class="btn" id="close-print">Close</button><button type="button" class="btn primary" id="do-print">Print / Save PDF</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#close-print').onclick = () => dlg.close();
  dlg.querySelector('#do-print').onclick = () => window.print();
  dlg.addEventListener('close', () => dlg.remove());
}

function openForm(moduleKey, id = null) {
  const m = modules[moduleKey];
  const existing = (cache[m.col] || []).find(x => x.id === id) || {};
  const fields = m.fields.map(([key, label, type, required]) => {
    let val = existing[key] ?? '';
    if (key === 'active' && typeof val === 'boolean') val = String(val);
    if (key === 'subtotal' && val === '' && existing.amount != null) val = existing.amount;
    if (key === 'paidAmount' && val === '' && existing.amount != null) val = existing.amount;
    if (key === 'date' && !val) val = isoDate();
    if (type.startsWith('select:')) {
      return `<label>${label}<select class="field" name="${key}" ${required ? 'required' : ''}>${type.slice(7).split('|').map(o => `<option value="${esc(o)}" ${String(o) === String(val) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    }
    if (type === 'textarea') {
      return `<label class="span-2">${label}<textarea class="field" name="${key}" rows="3" ${required ? 'required' : ''}>${esc(val)}</textarea></label>`;
    }
    return `<label>${label}<input class="field" name="${key}" type="${type}" value="${esc(val)}" ${required ? 'required' : ''} ${type === 'number' ? 'min="0" step="any"' : ''}></label>`;
  }).join('');

  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="record-form"><h2>${id ? 'Edit' : 'Add'} ${m.title}</h2><div class="form-grid">${fields}</div><div class="modal-actions"><button type="button" class="btn" id="cancel-form">Cancel</button><button class="btn primary" type="submit">Save record</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-form').onclick = () => dlg.close();

  dlg.querySelector('#record-form').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {};
    m.fields.forEach(([k, , t]) => {
      const v = fd.get(k);
      data[k] = t === 'number' ? num2(v) : v;
    });

    try {
      if (moduleKey === 'staff') {
        if (!id) {
          toast('Use "+ Onboard staff UID" to link a Firebase Authentication UID.', true);
          return;
        }
        data.active = data.active === 'true';
        await updateDoc(doc(db, 'users', id), {
          displayName: data.displayName,
          email: data.email,
          role: data.role,
          phone: data.phone || '',
          active: data.active,
          updatedAt: serverTimestamp(),
          updatedBy: currentUser.uid
        });
        delete cache.users;
        await logAudit('staff_updated', id, { role: data.role, active: data.active });
        dlg.close();
        toast('Staff profile updated.');
        renderPage();
        return;
      }

      if (moduleKey === 'products') {
        if (id && Number(existing.sellingPrice) !== Number(data.sellingPrice)) {
          const hist = Array.isArray(existing.priceHistory) ? existing.priceHistory.slice(-19) : [];
          hist.push({ oldPrice: Number(existing.sellingPrice || 0), newPrice: data.sellingPrice, changedAt: new Date().toISOString(), changedBy: currentUser.email || currentUser.uid });
          data.priceHistory = hist;
        }
      }

      if (moduleKey === 'expenses') {
        data.taxAmount = num2(data.taxAmount);
        data.total = num2(data.subtotal + data.taxAmount);
        data.amount = data.total;
        if (data.paidAmount > data.total) {
          toast('Paid amount cannot exceed total expense.', true);
          return;
        }
        if (!id) data.status = 'Pending Approval';
      }

      if (moduleKey === 'purchases') {
        data.subtotal = num2(data.quantity * data.unitCost);
        data.taxAmount = num2(data.taxAmount);
        data.total = num2(data.subtotal + data.taxAmount);
        if (data.paidAmount > data.total) {
          toast('Paid amount cannot exceed total purchase.', true);
          return;
        }
      }

      if (moduleKey === 'production') {
        const goodQty = Math.max(0, Number(data.quantity || 0) - Number(data.damagedQuantity || 0));
        const totalCost = num2(data.materialCost + data.labourCost + data.overheadCost);
        data.goodQuantity = goodQty;
        data.totalCost = totalCost;
        data.costPerBlock = goodQty > 0 ? num2(totalCost / goodQty) : 0;
        if (!data.finishedGoodsValue) data.finishedGoodsValue = totalCost;
        if (!id) data.status = 'Produced';
      }

      const savedId = await saveRecord(m.col, data, id);
      delete cache[m.col];

      if (moduleKey === 'products' && !id && Number(data.quantity || 0) > 0) {
        await addDoc(collection(db, 'stock_movements'), {
          productId: savedId,
          productName: data.name,
          sku: data.sku,
          type: 'opening',
          movementType: 'in',
          quantity: Number(data.quantity),
          valuation: num2(Number(data.quantity) * Number(data.buyingPrice || 0)),
          date: isoDate(),
          status: 'Approved',
          reference: 'OPENING-' + data.sku,
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
        delete cache.stock_movements;
      }

      await logAudit(`${moduleKey}_${id ? 'updated' : 'created'}`, savedId, { label: data.name || data.description || data.blockType || data.supplier || savedId });
      dlg.close();
      toast('Record saved successfully.');
      renderPage();
    } catch (err) {
      toast(err.message, true);
    }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

function renderGeneric(key) {
  const m = modules[key];
  const list = cache[m.col] || [];
  const heads = [...m.fields.slice(0, 5).map(x => x[1]), 'Updated', 'Action'];
  const body = list.map(r => `<tr>${m.fields.slice(0, 5).map(([k, , t]) => `<td>${t === 'number' && /price|cost|amount|total|limit|fee/i.test(k) ? money(r[k]) : esc(r[k] ?? '—')}</td>`).join('')}<td>${date(r.updatedAt || r.createdAt)}</td><td><button class="btn small" data-edit="${r.id}" data-module="${key}">Edit</button></td></tr>`).join('');
  $('#page-content').innerHTML = pageHeading(m.title, `Manage ${m.title.toLowerCase()} records and keep business information up to date.`, `<button class="btn primary" data-add="${key}">+ Add record</button>`) + `<div class="toolbar"><input id="table-search" placeholder="Search records…"><button class="btn" id="refresh-data">Refresh</button></div>` + table(m.title, heads, body);
  $('#table-search').oninput = e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('tbody tr').forEach(tr => tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none');
  };
}

function salesBars(sales) {
  const last = sales.slice(-7);
  const max = Math.max(1, ...last.map(s => Number(s.total || 0)));
  return `<div class="chart">${(last.length ? last : [{ total: 0, createdAt: null }]).map(s => `<div class="bar-col"><div class="bar" style="height:${Math.max(3, Number(s.total || 0) / max * 80)}%"></div><small>${date(s.date || s.createdAt)}</small></div>`).join('')}</div>`;
}

async function dashboard() {
  if (guestMode || currentRole === 'customer') {
    const products = await rows('products');
    const orders = currentUser ? (await rows('orders')).filter(o => o.createdBy === currentUser.uid) : [];
    const activeOrders = orders.filter(o => !['Completed', 'Cancelled', 'Refunded'].includes(o.status));
    $('#page-content').innerHTML = pageHeading('Customer Portal', 'Browse building materials, place orders and track deliveries.', `<button class="btn primary" data-page-link="store">Open Online Store</button>`) +
      `<div class="grid stats-grid">${stat('Available Products', products.filter(p => Number(p.quantity || 0) > 0).length, 'Ready to order')}${stat('My Orders', orders.length, 'Total placed orders')}${stat('Active Orders', activeOrders.length, 'In progress')}${stat('Order Total', money(orders.reduce((a, o) => a + Number(o.total || 0), 0)), 'All placed orders')}</div>` +
      table('Recent Orders', ['Reference', 'Items', 'Total', 'Status', 'Date'], orders.slice(-8).reverse().map(o => `<tr><td>${esc(o.reference || o.id)}</td><td>${(o.items || []).length} items</td><td>${money(o.total)}</td><td>${statusBadge(o.status || 'Pending')}</td><td>${date(o.createdAt)}</td></tr>`).join(''));
    return;
  }

  const canFinance = isAccountant();
  const canSales = isSales();
  const canInv = isInventory();
  const [products, sales, expenses, orders, purchases, customers] = await Promise.all([
    rows('products'),
    canSales || canFinance ? rows('sales') : Promise.resolve([]),
    canFinance ? rows('expenses') : Promise.resolve([]),
    canSales || canInv || canFinance ? rows('orders') : Promise.resolve([]),
    canInv || canFinance ? rows('purchases') : Promise.resolve([]),
    canSales || canFinance ? rows('customers') : Promise.resolve([])
  ]);

  const totalSales = sales.reduce((a, x) => a + Number(x.total || 0), 0);
  const totalExpenses = expenses.reduce((a, x) => a + Number(x.total ?? x.amount ?? 0), 0);
  const low = products.filter(p => Number(p.quantity || 0) <= Number(p.minStock || 0)).length;
  const unpaid = sales.reduce((a, s) => a + Math.max(0, Number(s.total || 0) - Number(s.paidAmount ?? s.paid ?? 0)), 0);
  const recent = sales.slice(-6).reverse().map(s => `<tr><td>${esc(s.reference || s.id.slice(0, 8))}</td><td>${esc(s.customer || 'Walk-in customer')}</td><td>${money(s.total)}</td><td>${statusBadge(s.paymentStatus || s.status || 'Pending')}</td></tr>`).join('');

  $('#page-content').innerHTML = pageHeading('Business overview', 'A live snapshot of your operations and financial position.', `${canFinance ? '<button class="btn" data-page-link="reports">View reports</button>' : ''}${canSales ? '<button class="btn primary" data-page-link="sales">+ New sale</button>' : ''}`) +
    `<div class="grid stats-grid">${stat('Total recorded sales', canSales || canFinance ? money(totalSales) : 'Restricted', `${sales.length} sales recorded`, '₦')}${stat('Recorded expenses', canFinance ? money(totalExpenses) : 'Restricted', `${expenses.length} expense records`, '↘')}${stat('Products in catalogue', products.length, `${low} products at or below reorder level`, '▤')}${stat('Unpaid sales balance', canSales || canFinance ? money(unpaid) : 'Restricted', `${customers.length} registered customers`, '◷')}</div>` +
    `<div class="grid two-col"><section class="panel"><h3>Sales activity</h3><p class="panel-sub">Recorded sales by recent entries</p>${salesBars(sales)}</section><section class="panel"><h3>Business alerts</h3><div class="audit-item"><span>Low-stock products</span><strong>${low}</strong></div><div class="audit-item"><span>Unpaid sales balance</span><strong>${canSales || canFinance ? money(unpaid) : '—'}</strong></div><div class="audit-item"><span>Orders awaiting action</span><strong>${orders.filter(o => !['Completed', 'Cancelled', 'Refunded'].includes(o.status)).length}</strong></div><div class="audit-item"><span>Purchase records</span><strong>${purchases.length}</strong></div><div class="callout" style="margin-top:15px">Financial summaries use live Firestore records. Post approved transactions through the Accounting Control Centre for balanced general ledger statements.</div></section></div>` +
    `<div style="height:16px"></div>${canSales || canFinance ? table('Recent sales', ['Reference', 'Customer', 'Amount', 'Status'], recent, `<button class="btn small" data-page-link="sales">All sales</button>`) : ''}` +
    `<div style="height:18px"></div><div class="grid quick-grid">${[
      ['Products & stock', 'Add products and monitor stock', 'products', PAGE_ACCESS.products()],
      ['Record a sale', 'Create POS invoice and collect payment', 'sales', PAGE_ACCESS.sales()],
      ['Account audit', 'Run financial integrity checks', 'audit', PAGE_ACCESS.audit()],
      ['Financial reports', 'Review business performance', 'reports', PAGE_ACCESS.reports()]
    ].filter(x => x[3]).map(([a, b, c]) => `<button class="quick-link" data-page-link="${c}">◈<strong>${a}</strong><small>${b}</small></button>`).join('')}</div>`;
}

/* ---------------- PRODUCTS & INVENTORY ---------------- */
async function renderProducts() {
  const products = await rows('products');
  const catFilter = activeSubTab.prodCat || 'All';
  const stockFilter = activeSubTab.prodStock || 'All';
  const cats = ['All', ...new Set(products.map(p => p.category).filter(Boolean))];
  const filtered = products.filter(p => {
    if (catFilter !== 'All' && p.category !== catFilter) return false;
    const qty = Number(p.quantity || 0);
    const min = Number(p.minStock || 0);
    if (stockFilter === 'Low' && qty > min) return false;
    if (stockFilter === 'Out' && qty > 0) return false;
    return true;
  });
  const totalVal = products.reduce((a, p) => a + Number(p.buyingPrice || 0) * Number(p.quantity || 0), 0);
  const lowCount = products.filter(p => Number(p.quantity || 0) <= Number(p.minStock || 0)).length;

  const body = filtered.map(p => {
    const qty = Number(p.quantity || 0), min = Number(p.minStock || 0);
    const badge = qty <= 0 ? '<span class="badge bad">Out of stock</span>' : qty <= min ? '<span class="badge warn">Low stock</span>' : '<span class="badge">In stock</span>';
    return `<tr><td><strong>${esc(p.name)}</strong><br><small class="muted">${esc(p.sku || '')}</small></td><td>${esc(p.category || '—')}</td><td>${money(p.buyingPrice)}</td><td>${money(p.sellingPrice)}${p.wholesalePrice ? `<br><small class="muted">Wholesale: ${money(p.wholesalePrice)}</small>` : ''}</td><td>${qty} ${esc(p.unit || 'Units')} ${badge}</td><td>${isInventory() ? `<button class="btn small" data-adjust="${p.id}">Adjust stock</button> <button class="btn small" data-edit="${p.id}" data-module="products">Edit</button>` : 'View only'}</td></tr>`;
  }).join('');

  $('#page-content').innerHTML = pageHeading('Products & Inventory', 'Manage stock catalogue, wholesale tiers, adjustments and valuation.', `${isInventory() ? '<button class="btn" id="view-movements">Stock movements</button><button class="btn primary" data-add="products">+ Add product</button>' : ''}`) +
    `<div class="grid stats-grid">${stat('Catalogue items', products.length, 'Registered SKUs')}${stat('Stock cost value', money(totalVal), 'Buying price × quantity')}${stat('Low / out of stock', lowCount, 'At or below reorder level')}${stat('Active items', products.filter(p => p.status !== 'Inactive').length, 'Available for sale')}</div>` +
    `<div class="toolbar"><input id="table-search" placeholder="Search product or SKU…"><select id="prod-cat-filter">${cats.map(c => `<option ${c === catFilter ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><select id="prod-stock-filter"><option value="All" ${stockFilter === 'All' ? 'selected' : ''}>All stock levels</option><option value="Low" ${stockFilter === 'Low' ? 'selected' : ''}>Low stock only</option><option value="Out" ${stockFilter === 'Out' ? 'selected' : ''}>Out of stock only</option></select><button class="btn" id="refresh-data">Refresh</button></div>` +
    table('Inventory register', ['Product / SKU', 'Category', 'Buying price', 'Selling price', 'Stock & Status', 'Actions'], body);

  $('#prod-cat-filter').onchange = e => { activeSubTab.prodCat = e.target.value; renderProducts(); };
  $('#prod-stock-filter').onchange = e => { activeSubTab.prodStock = e.target.value; renderProducts(); };
  $('#table-search').oninput = e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('tbody tr').forEach(tr => tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none');
  };
  document.querySelectorAll('[data-adjust]').forEach(b => b.onclick = () => stockAdjustDialog(products.find(x => x.id === b.dataset.adjust)));
  const movBtn = $('#view-movements');
  if (movBtn) movBtn.onclick = showStockMovementsModal;
}

function stockAdjustDialog(product) {
  if (!product) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="adjust-form"><h2>Adjust Stock: ${esc(product.name)}</h2><div class="callout" style="margin-bottom:12px">Current stock: <strong>${Number(product.quantity || 0)} ${esc(product.unit || 'Units')}</strong> • Unit cost: ${money(product.buyingPrice)}</div><div class="form-grid"><label>Adjustment type<select class="field" name="movementType"><option value="adjustment_in">Stock received / found (+)</option><option value="adjustment_out">Stock issued / adjustment (-)</option><option value="damage">Damaged stock (-)</option><option value="write_off">Write-off / loss (-)</option></select></label><label>Quantity (${esc(product.unit || 'Units')})<input class="field" name="qty" type="number" min="0.01" step="any" required></label><label class="span-2">Reason / reference<input class="field" name="reason" minlength="4" required placeholder="Physical count variance, damaged bags, etc."></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-adj">Cancel</button><button class="btn primary" type="submit">Apply adjustment</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-adj').onclick = () => dlg.close();
  dlg.querySelector('#adjust-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const kind = f.get('movementType');
    const qty = Number(f.get('qty'));
    const reason = String(f.get('reason')).trim();
    const delta = kind === 'adjustment_in' ? qty : -qty;
    try {
      await runTransaction(db, async tx => {
        const ref = doc(db, 'products', product.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('Product no longer exists.');
        const cur = Number(snap.data().quantity || 0);
        const next = num2(cur + delta);
        if (next < 0) throw new Error('Adjustment would result in negative stock.');
        tx.update(ref, { quantity: next, updatedAt: serverTimestamp(), updatedBy: currentUser.uid });
        const mov = doc(collection(db, 'stock_movements'));
        tx.set(mov, {
          productId: product.id,
          productName: product.name,
          sku: product.sku || '',
          type: kind,
          movementType: kind,
          quantity: delta,
          valuation: num2(qty * Number(product.buyingPrice || 0)),
          date: isoDate(),
          status: 'Approved',
          reference: reason,
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
      });
      delete cache.products;
      delete cache.stock_movements;
      await logAudit('stock_adjusted', product.id, { kind, delta, reason });
      dlg.close();
      toast('Stock balance updated.');
      renderProducts();
    } catch (err) {
      toast(err.message, true);
    }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

async function showStockMovementsModal() {
  const movs = (await rows('stock_movements')).slice().reverse().slice(0, 100);
  const dlg = document.createElement('dialog');
  dlg.className = 'modal wide';
  dlg.innerHTML = `<form method="dialog"><h2>Recent Stock Movements</h2>${table('Last 100 movements', ['Product / SKU', 'Type', 'Qty', 'Valuation', 'Reference', 'Date'], movs.map(m => `<tr><td>${esc(m.productName || m.sku || m.productId || '—')}</td><td>${esc(m.movementType || m.type || '—')}</td><td>${Number(m.quantity || 0)}</td><td>${money(m.valuation || 0)}</td><td>${esc(m.reference || '—')}</td><td>${date(m.date || m.createdAt)}</td></tr>`).join(''))}<div class="modal-actions"><button type="button" class="btn primary" id="close-movs">Close</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#close-movs').onclick = () => dlg.close();
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- ONLINE STORE, CART, ORDERS & SUPPORT ---------------- */
async function renderStore() {
  const tab = activeSubTab.store || 'shop';
  const [products, settings] = await Promise.all([rows('products'), getSettings()]);
  let orders = [];
  if (currentUser && !guestMode) {
    const allOrders = await rows('orders');
    orders = isStaff() ? allOrders : allOrders.filter(o => o.createdBy === currentUser.uid);
  }

  let tabHtml = '';
  if (tab === 'shop') {
    const catFilter = activeSubTab.storeCat || 'All';
    const cats = ['All', ...new Set(products.map(p => p.category).filter(Boolean))];
    const activeProds = products.filter(p => p.status !== 'Inactive' && (catFilter === 'All' || p.category === catFilter));
    const cartSubtotal = storeCart.reduce((s, i) => s + num2(i.price * i.qty), 0);

    tabHtml = `<div class="toolbar"><input id="store-search" placeholder="Search cement, blocks, iron rods…"><select id="store-cat">${cats.map(c => `<option ${c === catFilter ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>` +
      `<div class="store-layout"><div class="store-grid" id="store-cards">${activeProds.map(p => {
        const q = Number(p.quantity || 0);
        return `<article class="product-card" data-name="${esc((p.name + ' ' + (p.category || '')).toLowerCase())}"><span class="cat">${esc(p.category || 'Material')}</span><h4>${esc(p.name)}</h4><div class="price">${money(p.sellingPrice)} <small class="muted" style="font-size:10px;font-weight:500">/ ${esc(p.unit || 'unit')}</small></div>${p.wholesalePrice ? `<div class="stock">Wholesale: ${money(p.wholesalePrice)}</div>` : ''}<div class="stock">${q > 0 ? `${q} ${esc(p.unit || 'units')} available` : '<span class="badge bad">Out of stock</span>'}</div><button class="btn primary small" data-add-cart="${p.id}" ${q <= 0 ? 'disabled' : ''}>+ Add to cart</button></article>`;
      }).join('') || '<div class="callout">No products published yet.</div>'}</div>` +
      `<aside class="panel"><h3>Shopping Cart (${storeCart.reduce((a, c) => a + c.qty, 0)})</h3><div id="cart-items">${storeCart.length ? storeCart.map((c, idx) => `<div class="cart-item"><div><strong>${esc(c.name)}</strong><br><small class="muted">${money(c.price)} × ${c.qty}</small></div><div class="qty-ctrl"><button type="button" data-cdec="${idx}">-</button><span>${c.qty}</span><button type="button" data-cinc="${idx}">+</button><button type="button" data-cdel="${idx}">×</button></div></div>`).join('') : '<p class="muted small">Your cart is empty. Add building materials to place an order.</p>'}</div><div class="audit-item"><strong>Order subtotal</strong><strong>${money(cartSubtotal)}</strong></div><form id="checkout-form" style="margin-top:12px;display:grid;gap:9px"><label class="small muted">Fulfilment<select class="field" name="deliveryOption"><option value="Delivery">Delivery to site/address</option><option value="Pickup">Self pickup at yard</option></select></label><label class="small muted">Customer / Contact name<input class="field" name="customer" required value="${esc(currentUser?.displayName || $('#user-name')?.textContent || '')}"></label><label class="small muted">Phone number<input class="field" name="phone" type="tel" required placeholder="080..."></label><label class="small muted">Delivery address<input class="field" name="deliveryAddress" required placeholder="Site or street address"></label><button class="btn primary full" type="submit" ${!storeCart.length ? 'disabled' : ''}>Submit Order</button><p class="muted small">Orders start as Pending and are confirmed by staff. Payment is verified before dispatch.</p></form></aside></div>`;
  } else if (tab === 'orders') {
    const body = orders.slice().reverse().map(o => `<tr><td>${esc(o.reference || o.id.slice(0, 8))}</td><td>${esc(o.customer || '—')}<br><small class="muted">${esc(o.phone || '')}</small></td><td>${(o.items || []).map(i => `${esc(i.name)} ×${i.quantity}`).join(', ')}</td><td>${money(o.total)}</td><td>${statusBadge(o.status || 'Pending')}</td><td>${date(o.createdAt)}</td><td><button class="btn small" data-order-print="${o.id}">Receipt</button>${isSales() || isManager() ? ` <button class="btn small" data-order-manage="${o.id}">Update</button>` : ''}</td></tr>`).join('');
    tabHtml = guestMode ? '<div class="callout">Sign in with your customer or staff account to view and track your orders. <button class="btn small primary" id="open-login-from-store">Sign in</button></div>' : table(isStaff() ? 'All Customer Orders' : 'My Orders', ['Order Ref', 'Customer', 'Items', 'Total', 'Status', 'Date', 'Actions'], body);
  } else {
    const enqs = currentUser && !guestMode ? await rows('enquiries') : [];
    const visEnqs = isStaff() ? enqs : enqs.filter(e => e.createdBy === currentUser?.uid);
    tabHtml = `<div class="grid two-col"><section class="panel"><h3>Contact &amp; Business Information</h3><div class="audit-item"><span>Business</span><strong>${esc(settings.businessName || 'SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS')}</strong></div><div class="audit-item"><span>Phone</span><strong>${esc(settings.phone || 'Configure in Settings')}</strong></div><div class="audit-item"><span>Email</span><strong>${esc(settings.email || 'Configure in Settings')}</strong></div><div class="audit-item"><span>Address</span><strong>${esc(settings.address || 'Configure in Settings')}</strong></div><h3 style="margin-top:18px">Frequently Asked Questions</h3><p class="muted small"><strong>How do deliveries work?</strong> Choose Delivery at checkout and our dispatch team confirms transport cost and vehicle schedule.<br><br><strong>Can I buy wholesale or bulk?</strong> Yes. Products with wholesale/bulk tiers apply discounted pricing at POS and for confirmed bulk orders.</p></section>` +
      `<section class="panel"><h3>Submit Enquiry or Complaint</h3><form id="enquiry-form" style="display:grid;gap:10px"><label class="small muted">Subject<select class="field" name="subject"><option>Order enquiry</option><option>Bulk pricing quote</option><option>Delivery follow-up</option><option>Complaint / feedback</option></select></label><label class="small muted">Message<textarea class="field" name="message" rows="4" required placeholder="Describe your enquiry or order reference…"></textarea></label><button class="btn primary" type="submit">Send enquiry</button></form></section></div><div style="height:15px"></div>` +
      table('Customer Enquiries', ['Subject', 'Message', 'Status', 'Date', 'Action'], visEnqs.slice().reverse().map(x => `<tr><td>${esc(x.subject)}</td><td>${esc(x.message)}</td><td>${statusBadge(x.status || 'Open')}</td><td>${date(x.createdAt)}</td><td>${isStaff() ? `<button class="btn small" data-enq-resolve="${x.id}">Mark Resolved</button>` : '—'}</td></tr>`).join(''));
  }

  $('#page-content').innerHTML = pageHeading('Online Store & Orders', 'Customer storefront, shopping cart, order tracking and support.', `<button class="btn" id="store-link">Copy store link</button>`) +
    `<div class="tabs"><button class="tab-btn ${tab === 'shop' ? 'active' : ''}" data-store-tab="shop">Storefront (${products.filter(p => p.status !== 'Inactive').length})</button><button class="tab-btn ${tab === 'orders' ? 'active' : ''}" data-store-tab="orders">Orders (${orders.length})</button><button class="tab-btn ${tab === 'support' ? 'active' : ''}" data-store-tab="support">Support &amp; Enquiries</button></div>` + tabHtml;

  document.querySelectorAll('[data-store-tab]').forEach(b => b.onclick = () => { activeSubTab.store = b.dataset.storeTab; renderStore(); });
  $('#store-link').onclick = () => navigator.clipboard?.writeText(location.href).then(() => toast('Store link copied.')).catch(() => toast('Copy unavailable.', true));

  if (tab === 'shop') {
    $('#store-cat').onchange = e => { activeSubTab.storeCat = e.target.value; renderStore(); };
    $('#store-search').oninput = e => {
      const q = e.target.value.toLowerCase();
      document.querySelectorAll('#store-cards .product-card').forEach(c => c.style.display = c.dataset.name.includes(q) ? '' : 'none');
    };
    document.querySelectorAll('[data-add-cart]').forEach(b => b.onclick = () => {
      const p = products.find(x => x.id === b.dataset.addCart);
      if (!p) return;
      const existing = storeCart.find(c => c.id === p.id);
      if (existing) {
        if (existing.qty + 1 > Number(p.quantity || 0)) { toast('Cannot exceed available stock.', true); return; }
        existing.qty += 1;
      } else {
        storeCart.push({ id: p.id, name: p.name, price: Number(p.sellingPrice || 0), unit: p.unit || 'unit', qty: 1 });
      }
      saveCart();
      renderStore();
    });
    document.querySelectorAll('[data-cdec]').forEach(b => b.onclick = () => { const i = Number(b.dataset.cdec); storeCart[i].qty -= 1; if (storeCart[i].qty <= 0) storeCart.splice(i, 1); saveCart(); renderStore(); });
    document.querySelectorAll('[data-cinc]').forEach(b => b.onclick = () => { const i = Number(b.dataset.cinc); storeCart[i].qty += 1; saveCart(); renderStore(); });
    document.querySelectorAll('[data-cdel]').forEach(b => b.onclick = () => { storeCart.splice(Number(b.dataset.cdel), 1); saveCart(); renderStore(); });
    $('#checkout-form').onsubmit = async e => {
      e.preventDefault();
      if (!currentUser || guestMode) {
        toast('Please sign in or register a customer account to submit your order.');
        $('#auth-dialog').showModal();
        return;
      }
      const f = new FormData(e.target);
      const subtotal = num2(storeCart.reduce((s, i) => s + i.price * i.qty, 0));
      const ref = 'ORD-' + Date.now();
      try {
        const orderRef = await addDoc(collection(db, 'orders'), {
          reference: ref,
          customer: String(f.get('customer')).trim(),
          phone: String(f.get('phone')).trim(),
          deliveryOption: f.get('deliveryOption'),
          deliveryAddress: String(f.get('deliveryAddress')).trim(),
          items: storeCart.map(c => ({ productId: c.id, name: c.name, quantity: c.qty, unitPrice: c.price, total: num2(c.price * c.qty) })),
          subtotal,
          total: subtotal,
          status: 'Pending',
          paymentStatus: 'pending',
          paidAmount: 0,
          paymentVerified: false,
          isPaid: false,
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
        storeCart = [];
        saveCart();
        delete cache.orders;
        await logAudit('order_created', orderRef.id, { ref, total: subtotal });
        toast(`Order ${ref} submitted!`);
        activeSubTab.store = 'orders';
        renderStore();
      } catch (err) {
        toast(err.message, true);
      }
    };
  } else if (tab === 'orders') {
    const loginBtn = $('#open-login-from-store');
    if (loginBtn) loginBtn.onclick = () => $('#auth-dialog').showModal();
    document.querySelectorAll('[data-order-print]').forEach(b => b.onclick = () => {
      const o = orders.find(x => x.id === b.dataset.orderPrint);
      if (!o) return;
      openPrintModal(`Order Receipt — ${o.reference || o.id}`, `<h3>${esc(settings.businessName || 'SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS')}</h3><p>${esc(settings.address || '')} • ${esc(settings.phone || '')}</p><hr><p><strong>Order Ref:</strong> ${esc(o.reference || o.id)} | <strong>Date:</strong> ${date(o.createdAt)} | <strong>Status:</strong> ${esc(o.status)}</p><p><strong>Customer:</strong> ${esc(o.customer)} (${esc(o.phone || '—')})<br><strong>Fulfilment:</strong> ${esc(o.deliveryOption || 'Delivery')} — ${esc(o.deliveryAddress || '—')}</p><table><thead><tr><th>Item</th><th>Qty</th><th>Unit Price</th><th>Line Total</th></tr></thead><tbody>${(o.items || []).map(i => `<tr><td>${esc(i.name)}</td><td>${i.quantity}</td><td>${money(i.unitPrice)}</td><td>${money(i.total)}</td></tr>`).join('')}</tbody></table><p style="text-align:right;font-size:13px"><strong>Order Total: ${money(o.total)}</strong></p>`);
    });
    document.querySelectorAll('[data-order-manage]').forEach(b => b.onclick = () => manageOrderDialog(orders.find(x => x.id === b.dataset.orderManage), products));
  } else {
    $('#enquiry-form').onsubmit = async e => {
      e.preventDefault();
      if (!currentUser || guestMode) { toast('Sign in to submit an enquiry.', true); $('#auth-dialog').showModal(); return; }
      const f = new FormData(e.target);
      try {
        await addDoc(collection(db, 'enquiries'), {
          subject: f.get('subject'),
          message: String(f.get('message')).trim(),
          customerEmail: currentUser.email || '',
          status: 'Open',
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
        delete cache.enquiries;
        toast('Enquiry submitted.');
        renderStore();
      } catch (err) { toast(err.message, true); }
    };
    document.querySelectorAll('[data-enq-resolve]').forEach(b => b.onclick = async () => {
      await updateDoc(doc(db, 'enquiries', b.dataset.enqResolve), { status: 'Resolved', updatedAt: serverTimestamp() });
      delete cache.enquiries;
      toast('Enquiry marked resolved.');
      renderStore();
    });
  }
}

function manageOrderDialog(order, products) {
  if (!order) return;
  const statuses = ['Pending', 'Confirmed', 'Awaiting Payment', 'Processing', 'Ready for Collection', 'Out for Delivery', 'Completed', 'Cancelled'];
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="order-mgr-form"><h2>Manage Order ${esc(order.reference || order.id)}</h2><div class="callout" style="margin-bottom:12px">Customer: ${esc(order.customer)} • Total: ${money(order.total)} • Stock reserved: ${order.stockReserved ? 'Yes' : 'No'}</div><label>Order Status<select class="field" name="status">${statuses.map(s => `<option ${s === order.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label><div class="modal-actions"><button type="button" class="btn" id="cancel-om">Cancel</button>${!order.convertedToDelivery ? '<button type="button" class="btn" id="make-delivery">Create Delivery</button>' : ''}<button class="btn primary" type="submit">Update Status</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-om').onclick = () => dlg.close();
  const delBtn = dlg.querySelector('#make-delivery');
  if (delBtn) {
    delBtn.onclick = async () => {
      try {
        await addDoc(collection(db, 'deliveries'), {
          customer: order.customer,
          phone: order.phone || '',
          address: order.deliveryAddress || 'Customer pickup',
          items: (order.items || []).map(i => `${i.name} × ${i.quantity}`).join(', '),
          status: 'Pending',
          orderReference: order.reference || order.id,
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
        await updateDoc(doc(db, 'orders', order.id), { convertedToDelivery: true, updatedAt: serverTimestamp() });
        delete cache.deliveries;
        delete cache.orders;
        toast('Delivery record created from order.');
        dlg.close();
        renderStore();
      } catch (err) { toast(err.message, true); }
    };
  }
  dlg.querySelector('#order-mgr-form').onsubmit = async e => {
    e.preventDefault();
    const nextStatus = new FormData(e.target).get('status');
    try {
      await runTransaction(db, async tx => {
        const oRef = doc(db, 'orders', order.id);
        const shouldReserve = ['Confirmed', 'Awaiting Payment', 'Processing', 'Ready for Collection', 'Out for Delivery', 'Completed'].includes(nextStatus);
        if (shouldReserve && !order.stockReserved) {
          for (const item of (order.items || [])) {
            if (!item.productId) continue;
            const pRef = doc(db, 'products', item.productId);
            const pSnap = await tx.get(pRef);
            if (!pSnap.exists()) continue;
            const cur = Number(pSnap.data().quantity || 0);
            if (cur < item.quantity) throw new Error(`Insufficient stock for ${item.name} to confirm order.`);
            tx.update(pRef, { quantity: num2(cur - item.quantity), updatedAt: serverTimestamp(), updatedBy: currentUser.uid });
          }
          tx.update(oRef, { status: nextStatus, stockReserved: true, updatedAt: serverTimestamp() });
        } else if (nextStatus === 'Cancelled' && order.stockReserved) {
          for (const item of (order.items || [])) {
            if (!item.productId) continue;
            const pRef = doc(db, 'products', item.productId);
            const pSnap = await tx.get(pRef);
            if (pSnap.exists()) {
              tx.update(pRef, { quantity: num2(Number(pSnap.data().quantity || 0) + Number(item.quantity || 0)), updatedAt: serverTimestamp(), updatedBy: currentUser.uid });
            }
          }
          tx.update(oRef, { status: nextStatus, stockReserved: false, updatedAt: serverTimestamp() });
        } else {
          tx.update(oRef, { status: nextStatus, updatedAt: serverTimestamp() });
        }
      });
      delete cache.orders;
      delete cache.products;
      await logAudit('order_status_updated', order.id, { from: order.status, to: nextStatus });
      dlg.close();
      toast('Order updated.');
      renderStore();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- SALES & POS ---------------- */
async function renderSales() {
  const [products, sales, customers, settings] = await Promise.all([rows('products'), rows('sales'), rows('customers'), getSettings()]);
  const body = sales.slice().reverse().map(s => {
    const paid = Number(s.paidAmount ?? s.paid ?? 0);
    const bal = Math.max(0, num2(Number(s.total || 0) - paid));
    return `<tr><td><strong>${esc(s.reference || s.id.slice(0, 8))}</strong></td><td>${esc(s.customer || 'Walk-in')}</td><td>${money(s.total)}</td><td>${money(paid)}${bal > 0 ? `<br><small class="muted">Due: ${money(bal)}</small>` : ''}</td><td>${statusBadge(s.paymentStatus || s.status || 'Pending')}</td><td>${date(s.date || s.createdAt)}</td><td><button class="btn small" data-inv-print="${s.id}">Invoice</button>${bal > 0 ? ` <button class="btn small" data-collect="${s.id}">Collect</button>` : ''}${isManager() && s.status !== 'Refunded' ? ` <button class="btn small" data-refund="${s.id}">Refund</button>` : ''}</td></tr>`;
  }).join('');

  $('#page-content').innerHTML = pageHeading('Sales & point of sale', 'Multi-item POS invoices, payments, receipts, debt collection and refunds.', `<button class="btn primary" id="new-sale">+ New POS sale</button>`) +
    `<div class="grid stats-grid">${stat('Sales transactions', sales.length, 'All recorded sales')}${stat('Sales value', money(sales.reduce((a, s) => a + Number(s.total || 0), 0)), 'Recorded gross sales')}${stat('Collected', money(sales.reduce((a, s) => a + Number(s.paidAmount ?? s.paid ?? 0), 0)), 'Initial + collected')}${stat('Customers', customers.length, 'Registered customers')}</div>` +
    table('Sales register', ['Reference', 'Customer', 'Total', 'Paid / Due', 'Status', 'Date', 'Actions'], body);

  $('#new-sale').onclick = () => saleDialog(products, customers, settings);
  document.querySelectorAll('[data-inv-print]').forEach(b => b.onclick = () => printSaleInvoice(sales.find(x => x.id === b.dataset.invPrint), settings));
  document.querySelectorAll('[data-collect]').forEach(b => b.onclick = () => collectPaymentDialog(sales.find(x => x.id === b.dataset.collect)));
  document.querySelectorAll('[data-refund]').forEach(b => b.onclick = () => refundDialog(sales.find(x => x.id === b.dataset.refund)));
}

function printSaleInvoice(sale, settings) {
  if (!sale) return;
  const paid = Number(sale.paidAmount ?? sale.paid ?? 0);
  const due = Math.max(0, num2(Number(sale.total || 0) - paid));
  openPrintModal(`Invoice ${sale.reference || sale.id}`, `
    <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
      <div><h3>${esc(settings.businessName || 'SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS')}</h3><p>${esc(settings.address || '')}<br>${esc(settings.phone || '')} ${esc(settings.email || '')}</p></div>
      <div style="text-align:right"><strong>INVOICE / RECEIPT</strong><br>Ref: ${esc(sale.reference || sale.id)}<br>Date: ${date(sale.date || sale.createdAt)}</div>
    </div><hr>
    <p><strong>Customer:</strong> ${esc(sale.customer || 'Walk-in customer')} | <strong>Method:</strong> ${esc(sale.paymentMethod || '—')}</p>
    <table><thead><tr><th>Item</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr></thead><tbody>${(sale.items || []).map(i => `<tr><td>${esc(i.name)}</td><td>${i.quantity}</td><td>${money(i.unitPrice)}</td><td>${money(i.total)}</td></tr>`).join('')}</tbody></table>
    <div style="margin-top:12px;text-align:right">
      <div>Subtotal: ${money(sale.subtotal ?? sale.total)}</div>
      ${sale.discount ? `<div>Discount: -${money(sale.discount)}</div>` : ''}
      ${sale.taxAmount ? `<div>VAT: ${money(sale.taxAmount)}</div>` : ''}
      ${sale.deliveryFee ? `<div>Delivery: ${money(sale.deliveryFee)}</div>` : ''}
      <div style="font-size:14px;margin-top:4px"><strong>Grand Total: ${money(sale.total)}</strong></div>
      <div>Amount Paid: ${money(paid)} | <strong>Balance Due: ${money(due)}</strong></div>
    </div>
    <p style="margin-top:20px;border-top:1px dashed #ccc;padding-top:8px">Authorised signature: ________________________ &nbsp;&nbsp;&nbsp; Customer signature: ________________________</p>
  `);
}

function saleDialog(products, customers, settings) {
  const activeProducts = products.filter(p => p.status !== 'Inactive');
  if (!activeProducts.length) { toast('Add at least one product before creating a sale.', true); return; }
  const cart = [];
  const defaultVat = Number(settings.taxRate || 0);
  const dlg = document.createElement('dialog');
  dlg.className = 'modal wide';
  dlg.innerHTML = `<form id="sale-form"><h2>Point-of-Sale Invoice</h2>
    <div class="form-grid">
      <label>Customer<select class="field" name="customer"><option value="">Walk-in customer</option>${customers.map(c => `<option value="${esc(c.id)}" data-name="${esc(c.name)}">${esc(c.name)} (${esc(c.category || 'Retail')})</option>`).join('')}</select></label>
      <label>Invoice Date<input class="field" name="date" type="date" value="${isoDate()}" required></label>
      <label>Add Product<select class="field" id="pos-prod">${activeProducts.map(p => `<option value="${p.id}">${esc(p.name)} — ${money(p.sellingPrice)} (${Number(p.quantity || 0)} ${esc(p.unit || 'units')})</option>`).join('')}</select></label>
      <div style="display:flex;gap:8px;align-items:end"><label style="flex:1">Qty<input class="field" id="pos-qty" type="number" min="1" step="any" value="1"></label><button type="button" class="btn primary" id="pos-add-item">+ Add item</button></div>
    </div>
    <div id="pos-cart-table" style="margin:12px 0"></div>
    <div class="form-grid">
      <label>Discount (₦)<input class="field" name="discount" type="number" min="0" step="0.01" value="0"></label>
      <label>VAT %<input class="field" name="vatRate" type="number" min="0" max="50" step="0.1" value="${defaultVat}"></label>
      <label>Delivery fee (₦)<input class="field" name="deliveryFee" type="number" min="0" step="0.01" value="0"></label>
      <label>Payment method<select class="field" name="method"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="pos">POS</option><option value="credit">Credit (Unpaid)</option></select></label>
      <label>Amount paid now (₦)<input class="field" name="paid" type="number" min="0" step="0.01" value="0" required></label>
      <label>Bank ledger code (if bank/POS)<input class="field" name="bankCode" placeholder="1010 (default)"></label>
    </div>
    <div class="callout" id="sale-summary" style="margin-top:12px">Add items to calculate total.</div>
    <div class="modal-actions"><button type="button" class="btn" id="cancel-sale">Cancel</button><button class="btn primary" type="submit">Complete Sale</button></div>
  </form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-sale').onclick = () => dlg.close();

  const f = dlg.querySelector('#sale-form');
  const recalc = () => {
    const rawSub = num2(cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0));
    const disc = num2(f.discount.value);
    const afterDisc = Math.max(0, num2(rawSub - disc));
    const vat = num2(afterDisc * (Number(f.vatRate.value || 0) / 100));
    const deliv = num2(f.deliveryFee.value);
    const total = num2(afterDisc + vat + deliv);
    if (f.method.value !== 'credit' && !f.paid.dataset.touched) f.paid.value = total;
    if (f.method.value === 'credit') f.paid.value = 0;
    $('#pos-cart-table').innerHTML = cart.length
      ? table('Invoice items', ['Product', 'Qty', 'Unit Price', 'Line Total', ''], cart.map((c, i) => `<tr><td>${esc(c.name)}</td><td>${c.quantity}</td><td>${money(c.unitPrice)}</td><td>${money(c.unitPrice * c.quantity)}</td><td><button type="button" class="btn small" data-rm-pos="${i}">Remove</button></td></tr>`).join(''))
      : '<p class="muted small">No items in POS cart yet.</p>';
    document.querySelectorAll('[data-rm-pos]').forEach(b => b.onclick = () => { cart.splice(Number(b.dataset.rmPos), 1); recalc(); });
    $('#sale-summary').innerHTML = `Subtotal: ${money(afterDisc)} • VAT: ${money(vat)} • Delivery: ${money(deliv)} • <strong>Grand Total: ${money(total)}</strong>`;
    return { subtotal: num2(afterDisc + deliv), taxAmount: vat, total, disc };
  };

  f.paid.oninput = () => { f.paid.dataset.touched = '1'; };
  f.discount.oninput = recalc;
  f.vatRate.oninput = recalc;
  f.deliveryFee.oninput = recalc;
  f.method.onchange = recalc;
  $('#pos-add-item').onclick = () => {
    const p = activeProducts.find(x => x.id === $('#pos-prod').value);
    const qty = Number($('#pos-qty').value);
    if (!p || !(qty > 0)) return;
    const existing = cart.find(x => x.productId === p.id);
    const nextQty = (existing ? existing.quantity : 0) + qty;
    if (nextQty > Number(p.quantity || 0)) { toast(`Only ${p.quantity || 0} ${p.unit || 'units'} available.`, true); return; }
    let unitPrice = Number(p.sellingPrice || 0);
    if (p.bulkMinQty && p.bulkPrice && nextQty >= Number(p.bulkMinQty)) unitPrice = Number(p.bulkPrice);
    if (existing) { existing.quantity = nextQty; existing.unitPrice = unitPrice; }
    else cart.push({ productId: p.id, sku: p.sku || '', name: p.name, quantity: qty, unitPrice, buyingPrice: Number(p.buyingPrice || 0) });
    recalc();
  };
  recalc();

  f.onsubmit = async e => {
    e.preventDefault();
    if (!cart.length) { toast('Add at least one item to the invoice.', true); return; }
    const { subtotal, taxAmount, total, disc } = recalc();
    const paid = num2(f.paid.value);
    if (paid > total) { toast('Amount paid cannot exceed invoice total.', true); return; }
    if (paid > 0 && f.method.value === 'credit') { toast('Select Cash, Bank transfer, or POS when recording payment.', true); return; }
    const custOpt = f.customer.selectedOptions[0];
    const customerId = f.customer.value || null;
    const customerName = customerId ? custOpt.dataset.name : 'Walk-in customer';
    const prefix = settings.invoicePrefix || 'SS-';
    const ref = prefix + Date.now();
    const cogs = num2(cart.reduce((s, i) => s + i.buyingPrice * i.quantity, 0));
    const paymentStatus = paid >= total ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid';

    try {
      let saleId = '';
      await runTransaction(db, async tx => {
        const snaps = [];
        for (const item of cart) {
          const pr = doc(db, 'products', item.productId);
          const snap = await tx.get(pr);
          if (!snap.exists() || Number(snap.data().quantity || 0) < item.quantity) {
            throw new Error(`Insufficient stock for ${item.name}.`);
          }
          snaps.push({ ref: pr, cur: Number(snap.data().quantity || 0), item });
        }
        for (const { ref: pr, cur, item } of snaps) {
          tx.update(pr, { quantity: num2(cur - item.quantity), updatedAt: serverTimestamp(), updatedBy: currentUser.uid });
          tx.set(doc(collection(db, 'stock_movements')), {
            productId: item.productId,
            productName: item.name,
            sku: item.sku,
            type: 'sale',
            movementType: 'out',
            quantity: -item.quantity,
            valuation: num2(item.buyingPrice * item.quantity),
            date: f.date.value,
            reference: ref,
            createdAt: serverTimestamp(),
            createdBy: currentUser.uid
          });
        }
        const saleDoc = doc(collection(db, 'sales'));
        saleId = saleDoc.id;
        tx.set(saleDoc, {
          reference: ref,
          invoiceNumber: ref,
          date: f.date.value,
          customerId,
          customer: customerName,
          items: cart.map(i => ({ productId: i.productId, name: i.name, quantity: i.quantity, unitPrice: i.unitPrice, total: num2(i.unitPrice * i.quantity) })),
          discount: disc,
          deliveryFee: num2(f.deliveryFee.value),
          subtotal,
          taxAmount,
          total,
          paid,
          paidAmount: paid,
          costOfGoodsSold: cogs,
          paymentMethod: f.method.value,
          bankLedgerAccountCode: f.bankCode.value.trim() || null,
          paymentStatus,
          status: 'Completed',
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
      });
      delete cache.products; delete cache.sales; delete cache.stock_movements;
      await logAudit('sale_created', saleId, { ref, total, paid });
      dlg.close();
      toast(`Sale ${ref} completed.`);
      renderSales();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

function collectPaymentDialog(sale) {
  if (!sale) return;
  const due = Math.max(0, num2(Number(sale.total || 0) - Number(sale.paidAmount ?? sale.paid ?? 0)));
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="collect-form"><h2>Collect Customer Payment</h2><div class="callout" style="margin-bottom:12px">Invoice: <strong>${esc(sale.reference || sale.id)}</strong> • Customer: ${esc(sale.customer)} • Balance due: <strong>${money(due)}</strong></div><div class="form-grid"><label>Amount received (₦)<input class="field" name="amount" type="number" min="0.01" max="${due}" step="0.01" value="${due}" required></label><label>Payment method<select class="field" name="paymentMethod"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="pos">POS</option></select></label><label>Date<input class="field" name="date" type="date" value="${isoDate()}" required></label><label>Bank ledger code (optional)<input class="field" name="bankCode" placeholder="1010"></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-col">Cancel</button><button class="btn primary" type="submit">Record Receipt</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-col').onclick = () => dlg.close();
  dlg.querySelector('#collect-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const amount = num2(f.get('amount'));
    if (!(amount > 0) || amount > due + 0.001) { toast('Enter a valid amount within balance due.', true); return; }
    try {
      const ref = 'PAY-' + Date.now();
      await addDoc(collection(db, 'payments'), {
        reference: ref,
        saleId: sale.id,
        saleReference: sale.reference || sale.id,
        customer: sale.customer,
        customerId: sale.customerId || null,
        amount,
        direction: 'received',
        type: 'customer_receipt',
        paymentMethod: f.get('paymentMethod'),
        bankLedgerAccountCode: String(f.get('bankCode') || '').trim() || null,
        date: f.get('date'),
        status: 'Received',
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });
      if (sale.status !== 'Posted' && isManager()) {
        const nextPaid = num2(Number(sale.paidAmount ?? sale.paid ?? 0) + amount);
        await updateDoc(doc(db, 'sales', sale.id), {
          paid: nextPaid,
          paidAmount: nextPaid,
          paymentStatus: nextPaid >= Number(sale.total || 0) ? 'Paid' : 'Partially Paid',
          updatedAt: serverTimestamp()
        });
      }
      delete cache.payments; delete cache.sales;
      await logAudit('customer_payment_collected', sale.id, { ref, amount });
      dlg.close();
      toast(`Receipt ${ref} recorded.`);
      renderSales();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

function refundDialog(sale) {
  if (!sale) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="refund-form"><h2>Approve Sales Refund</h2><div class="callout" style="margin-bottom:12px">Original Sale: <strong>${esc(sale.reference || sale.id)}</strong> • Total: ${money(sale.total)}</div><div class="form-grid"><label>Refund total (₦)<input class="field" name="total" type="number" min="0.01" max="${Number(sale.total || 0)}" step="0.01" value="${Number(sale.total || 0)}" required></label><label>COGS reversed (₦)<input class="field" name="cogs" type="number" min="0" step="0.01" value="${Number(sale.costOfGoodsSold || 0)}" required></label><label>Refund method<select class="field" name="refundMethod"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option></select></label><label>Date<input class="field" name="date" type="date" value="${isoDate()}" required></label><label class="span-2">Reason for refund<input class="field" name="reason" minlength="6" required></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-ref">Cancel</button><button class="btn primary" type="submit">Issue Refund</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-ref').onclick = () => dlg.close();
  dlg.querySelector('#refund-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const total = num2(f.get('total'));
    const cogs = num2(f.get('cogs'));
    try {
      const ref = 'REF-' + Date.now();
      await addDoc(collection(db, 'refunds'), {
        reference: ref,
        saleId: sale.id,
        saleReference: sale.reference || sale.id,
        subtotal: total,
        taxAmount: 0,
        total,
        costOfGoodsReversed: cogs,
        refundMethod: f.get('refundMethod'),
        reason: String(f.get('reason')).trim(),
        date: f.get('date'),
        status: 'Approved',
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });
      if (sale.status !== 'Posted') {
        await updateDoc(doc(db, 'sales', sale.id), { status: 'Refunded', updatedAt: serverTimestamp() });
      }
      delete cache.refunds; delete cache.sales;
      await logAudit('sale_refunded', sale.id, { ref, total });
      dlg.close();
      toast(`Refund ${ref} approved.`);
      renderSales();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- PURCHASES, SUPPLIERS & GRN ---------------- */
async function renderPurchases() {
  const tab = activeSubTab.purchases || 'purchases';
  const [purchases, suppliers, products, returns] = await Promise.all([rows('purchases'), rows('suppliers'), rows('products'), rows('supplier_returns')]);

  let content = '';
  if (tab === 'purchases') {
    const body = purchases.slice().reverse().map(p => {
      const due = Math.max(0, num2(Number(p.total || 0) - Number(p.paidAmount || 0)));
      return `<tr><td>${esc(p.supplier || '—')}</td><td>${esc(p.invoiceNo || p.id.slice(0, 8))}</td><td>${esc(p.description || '—')}</td><td>${money(p.total)}${due > 0 ? `<br><small class="muted">Due: ${money(due)}</small>` : ''}</td><td>${statusBadge(p.status || 'Draft')}</td><td>${date(p.date || p.createdAt)}</td><td>${p.status === 'Draft' ? `<button class="btn small" data-grn="${p.id}">Receive GRN</button> ` : ''}${due > 0 ? `<button class="btn small" data-pay-sup="${p.id}">Pay</button> ` : ''}<button class="btn small" data-edit="${p.id}" data-module="purchases">Edit</button></td></tr>`;
    }).join('');
    content = table('Purchase orders & GRN', ['Supplier', 'Invoice No', 'Goods', 'Total / Due', 'Status', 'Date', 'Actions'], body);
  } else if (tab === 'suppliers') {
    const body = suppliers.map(s => {
      const supPurchases = purchases.filter(p => p.supplier === s.name);
      const totalBought = supPurchases.reduce((a, p) => a + Number(p.total || 0), 0);
      const totalPaid = supPurchases.reduce((a, p) => a + Number(p.paidAmount || 0), 0);
      const due = Math.max(0, num2(totalBought - totalPaid));
      return `<tr><td><strong>${esc(s.name)}</strong></td><td>${esc(s.phone || '—')}</td><td>${esc(s.productsSupplied || '—')}</td><td>${money(totalBought)}</td><td>${money(due)}</td><td><button class="btn small" data-sup-stmt="${s.id}">Statement</button> <button class="btn small" data-edit="${s.id}" data-module="suppliers">Edit</button></td></tr>`;
    }).join('');
    content = table('Supplier directory', ['Supplier', 'Phone', 'Products', 'Total Purchases', 'Outstanding', 'Actions'], body);
  } else {
    content = table('Supplier returns', ['Supplier', 'Reason / Items', 'Amount', 'Status', 'Date'], returns.slice().reverse().map(r => `<tr><td>${esc(r.supplier)}</td><td>${esc(r.description || '—')}</td><td>${money(r.total)}</td><td>${statusBadge(r.status)}</td><td>${date(r.date || r.createdAt)}</td></tr>`).join(''));
  }

  $('#page-content').innerHTML = pageHeading('Purchases & Suppliers', 'Manage supplier directory, goods received notes, supplier payments and returns.', `${tab === 'suppliers' ? '<button class="btn primary" data-add="suppliers">+ Add supplier</button>' : tab === 'returns' ? '<button class="btn primary" id="add-sup-return">+ Record return</button>' : '<button class="btn primary" data-add="purchases">+ New purchase</button>'}`) +
    `<div class="tabs"><button class="tab-btn ${tab === 'purchases' ? 'active' : ''}" data-pur-tab="purchases">Purchases (${purchases.length})</button><button class="tab-btn ${tab === 'suppliers' ? 'active' : ''}" data-pur-tab="suppliers">Suppliers (${suppliers.length})</button><button class="tab-btn ${tab === 'returns' ? 'active' : ''}" data-pur-tab="returns">Supplier Returns (${returns.length})</button></div>` + content;

  document.querySelectorAll('[data-pur-tab]').forEach(b => b.onclick = () => { activeSubTab.purchases = b.dataset.purTab; renderPurchases(); });
  document.querySelectorAll('[data-grn]').forEach(b => b.onclick = () => receivePurchaseModal(purchases.find(x => x.id === b.dataset.grn), products));
  document.querySelectorAll('[data-pay-sup]').forEach(b => b.onclick = () => paySupplierModal(purchases.find(x => x.id === b.dataset.paySup)));
  document.querySelectorAll('[data-sup-stmt]').forEach(b => b.onclick = () => {
    const sup = suppliers.find(x => x.id === b.dataset.supStmt);
    const list = purchases.filter(p => p.supplier === sup?.name);
    openPrintModal(`Supplier Statement — ${sup.name}`, `<h3>${esc(sup.name)}</h3><p>${esc(sup.phone || '')} • ${esc(sup.address || '')}</p><table><thead><tr><th>Invoice</th><th>Date</th><th>Goods</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>${list.map(p => `<tr><td>${esc(p.invoiceNo || p.id)}</td><td>${date(p.date || p.createdAt)}</td><td>${esc(p.description)}</td><td>${money(p.total)}</td><td>${money(p.paidAmount)}</td><td>${esc(p.status)}</td></tr>`).join('')}</tbody></table>`);
  });
  const retBtn = $('#add-sup-return');
  if (retBtn) retBtn.onclick = () => supplierReturnModal(suppliers, products);
}

function receivePurchaseModal(purchase, products) {
  if (!purchase) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="grn-form"><h2>Receive Goods into Inventory (GRN)</h2><div class="callout" style="margin-bottom:12px">Supplier: <strong>${esc(purchase.supplier)}</strong> • Qty: ${purchase.quantity} • Total: ${money(purchase.total)}</div><label>Link to Product (updates stock automatically)<select class="field" name="productId"><option value="">No product link (record GRN only)</option>${products.map(p => `<option value="${p.id}">${esc(p.name)} (current: ${p.quantity || 0} ${esc(p.unit || '')})</option>`).join('')}</select></label><div class="modal-actions"><button type="button" class="btn" id="cancel-grn">Cancel</button><button class="btn primary" type="submit">Approve &amp; Receive Stock</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-grn').onclick = () => dlg.close();
  dlg.querySelector('#grn-form').onsubmit = async e => {
    e.preventDefault();
    const pid = new FormData(e.target).get('productId');
    try {
      await runTransaction(db, async tx => {
        const purRef = doc(db, 'purchases', purchase.id);
        if (pid) {
          const prodRef = doc(db, 'products', pid);
          const pSnap = await tx.get(prodRef);
          if (pSnap.exists()) {
            const cur = Number(pSnap.data().quantity || 0);
            tx.update(prodRef, { quantity: num2(cur + Number(purchase.quantity || 0)), buyingPrice: Number(purchase.unitCost || pSnap.data().buyingPrice || 0), updatedAt: serverTimestamp(), updatedBy: currentUser.uid });
            tx.set(doc(collection(db, 'stock_movements')), {
              productId: pid,
              productName: pSnap.data().name,
              sku: pSnap.data().sku || '',
              type: 'purchase',
              movementType: 'in',
              quantity: Number(purchase.quantity || 0),
              valuation: Number(purchase.total || 0),
              date: purchase.date || isoDate(),
              reference: purchase.invoiceNo || purchase.id,
              createdAt: serverTimestamp(),
              createdBy: currentUser.uid
            });
          }
        }
        tx.update(purRef, { status: 'Received', updatedAt: serverTimestamp(), updatedBy: currentUser.uid });
      });
      delete cache.purchases; delete cache.products; delete cache.stock_movements;
      await logAudit('purchase_received', purchase.id, { pid });
      dlg.close();
      toast('Goods received and inventory updated.');
      renderPurchases();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

function paySupplierModal(purchase) {
  if (!purchase) return;
  const due = Math.max(0, num2(Number(purchase.total || 0) - Number(purchase.paidAmount || 0)));
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="sup-pay-form"><h2>Record Supplier Payment</h2><div class="callout" style="margin-bottom:12px">Supplier: <strong>${esc(purchase.supplier)}</strong> • Balance due: <strong>${money(due)}</strong></div><div class="form-grid"><label>Amount paid (₦)<input class="field" name="amount" type="number" min="0.01" max="${due}" step="0.01" value="${due}" required></label><label>Payment method<select class="field" name="paymentMethod"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label><label>Date<input class="field" name="date" type="date" value="${isoDate()}" required></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-sp">Cancel</button><button class="btn primary" type="submit">Save Payment</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-sp').onclick = () => dlg.close();
  dlg.querySelector('#sup-pay-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const amount = num2(f.get('amount'));
    try {
      const ref = 'SUPPAY-' + Date.now();
      await addDoc(collection(db, 'payments'), {
        reference: ref,
        purchaseId: purchase.id,
        supplier: purchase.supplier,
        amount,
        direction: 'paid',
        type: 'supplier_payment',
        paymentMethod: f.get('paymentMethod'),
        date: f.get('date'),
        status: 'Paid',
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });
      if (purchase.status !== 'Posted' && isManager()) {
        const nextPaid = num2(Number(purchase.paidAmount || 0) + amount);
        await updateDoc(doc(db, 'purchases', purchase.id), { paidAmount: nextPaid, updatedAt: serverTimestamp() });
      }
      delete cache.payments; delete cache.purchases;
      await logAudit('supplier_payment_recorded', purchase.id, { ref, amount });
      dlg.close();
      toast('Supplier payment recorded.');
      renderPurchases();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

function supplierReturnModal(suppliers, products) {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="sup-ret-form"><h2>Record Supplier Return</h2><div class="form-grid"><label>Supplier<select class="field" name="supplier">${suppliers.map(s => `<option>${esc(s.name)}</option>`).join('')}<option>Other</option></select></label><label>Date<input class="field" name="date" type="date" value="${isoDate()}" required></label><label>Product (optional stock deduction)<select class="field" name="productId"><option value="">None</option>${products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label>Quantity returned<input class="field" name="qty" type="number" min="1" step="any" value="1"></label><label>Total credit value (₦)<input class="field" name="total" type="number" min="0.01" step="0.01" required></label><label class="span-2">Reason / description<input class="field" name="description" required></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-sret">Cancel</button><button class="btn primary" type="submit">Submit Return</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-sret').onclick = () => dlg.close();
  dlg.querySelector('#sup-ret-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const total = num2(f.get('total'));
    const pid = f.get('productId');
    const qty = Number(f.get('qty') || 0);
    try {
      await runTransaction(db, async tx => {
        if (pid && qty > 0) {
          const pRef = doc(db, 'products', pid);
          const pSnap = await tx.get(pRef);
          if (pSnap.exists()) {
            const cur = Number(pSnap.data().quantity || 0);
            if (cur < qty) throw new Error('Insufficient stock for return.');
            tx.update(pRef, { quantity: num2(cur - qty), updatedAt: serverTimestamp() });
          }
        }
        tx.set(doc(collection(db, 'supplier_returns')), {
          supplier: f.get('supplier'),
          description: String(f.get('description')).trim(),
          subtotal: total,
          taxAmount: 0,
          total,
          date: f.get('date'),
          status: 'Approved',
          createdAt: serverTimestamp(),
          createdBy: currentUser.uid
        });
      });
      delete cache.supplier_returns; delete cache.products;
      dlg.close();
      toast('Supplier return recorded.');
      renderPurchases();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- CUSTOMERS CRM ---------------- */
async function renderCustomers() {
  const [customers, sales, payments] = await Promise.all([rows('customers'), rows('sales'), rows('payments')]);
  const body = customers.map(c => {
    const custSales = sales.filter(s => s.customerId === c.id || s.customer === c.name);
    const totalSales = custSales.reduce((a, s) => a + Number(s.total || 0), 0);
    const totalPaidOnSales = custSales.reduce((a, s) => a + Number(s.paidAmount ?? s.paid ?? 0), 0);
    const extraPays = payments.filter(p => p.customerId === c.id && p.direction === 'received' && !custSales.some(s => s.id === p.saleId && s.status !== 'Posted')).reduce((a, p) => a + Number(p.amount || 0), 0);
    const bal = Math.max(0, num2(totalSales - totalPaidOnSales - extraPays));
    return `<tr><td><strong>${esc(c.name)}</strong><br><small class="muted">${esc(c.category || 'Retail')}</small></td><td>${esc(c.phone || '—')}</td><td>${money(totalSales)}</td><td>${money(bal)}</td><td>${money(c.creditLimit || 0)}</td><td><button class="btn small" data-cust-stmt="${c.id}">Statement</button> <button class="btn small" data-edit="${c.id}" data-module="customers">Edit</button></td></tr>`;
  }).join('');
  $('#page-content').innerHTML = pageHeading('Customers (CRM)', 'Track customer balances, credit limits, purchases and account statements.', `<button class="btn primary" data-add="customers">+ Add customer</button>`) +
    `<div class="toolbar"><input id="table-search" placeholder="Search customers…"><button class="btn" id="refresh-data">Refresh</button></div>` +
    table('Customer directory', ['Customer', 'Phone', 'Total Purchases', 'Outstanding', 'Credit Limit', 'Actions'], body);

  $('#table-search').oninput = e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('tbody tr').forEach(tr => tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none');
  };
  document.querySelectorAll('[data-cust-stmt]').forEach(b => b.onclick = () => {
    const c = customers.find(x => x.id === b.dataset.custStmt);
    const cs = sales.filter(s => s.customerId === c.id || s.customer === c.name);
    openPrintModal(`Customer Statement — ${c.name}`, `<h3>${esc(c.name)}</h3><p>${esc(c.phone || '')} • ${esc(c.address || '')}</p><table><thead><tr><th>Ref</th><th>Date</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>${cs.map(s => `<tr><td>${esc(s.reference || s.id)}</td><td>${date(s.date || s.createdAt)}</td><td>${money(s.total)}</td><td>${money(s.paidAmount ?? s.paid ?? 0)}</td><td>${esc(s.paymentStatus || s.status)}</td></tr>`).join('')}</tbody></table>`);
  });
}

/* ---------------- EXPENSES ---------------- */
async function renderExpenses() {
  const expenses = await rows('expenses');
  const body = expenses.slice().reverse().map(x => {
    const amt = Number(x.total ?? x.amount ?? 0);
    const canApprove = isManager() && x.status === 'Pending Approval' && (x.createdBy !== currentUser.uid || isOwner());
    return `<tr><td>${esc(x.description)}</td><td>${esc(x.category)}</td><td>${money(amt)}</td><td>${esc(x.paymentMethod || '—')}</td><td>${statusBadge(x.status || 'Pending Approval')}</td><td>${date(x.date || x.createdAt)}</td><td>${canApprove ? `<button class="btn small primary" data-exp-approve="${x.id}">Approve</button> ` : ''}<button class="btn small" data-edit="${x.id}" data-module="expenses">Edit</button></td></tr>`;
  }).join('');
  $('#page-content').innerHTML = pageHeading('Expenses', 'Record operating expenses with approval workflows and accounting integration.', `<button class="btn primary" data-add="expenses">+ Record expense</button>`) +
    `<div class="grid stats-grid">${stat('Total expenses', money(expenses.reduce((a, x) => a + Number(x.total ?? x.amount ?? 0), 0)), `${expenses.length} records`)}${stat('Awaiting approval', expenses.filter(x => x.status === 'Pending Approval').length, 'Needs manager/owner review')}${stat('Approved / Posted', expenses.filter(x => ['Approved', 'Posted', 'Paid'].includes(x.status)).length, 'Ready for or posted to ledger')}${stat('Cash & bank paid', money(expenses.reduce((a, x) => a + Number(x.paidAmount ?? x.amount ?? 0), 0)), 'Disbursed')}</div>` +
    table('Expense register', ['Description', 'Category', 'Amount', 'Method', 'Status', 'Date', 'Actions'], body);

  document.querySelectorAll('[data-exp-approve]').forEach(b => b.onclick = async () => {
    const exp = expenses.find(x => x.id === b.dataset.expApprove);
    if (exp.createdBy === currentUser.uid && !isOwner()) { toast('Separation of duties: only Owner can approve your own expense.', true); return; }
    try {
      await updateDoc(doc(db, 'expenses', exp.id), { status: 'Approved', approvedBy: currentUser.uid, approvedAt: serverTimestamp(), updatedAt: serverTimestamp() });
      delete cache.expenses;
      await logAudit('expense_approved', exp.id, { total: exp.total ?? exp.amount });
      toast('Expense approved.');
      renderExpenses();
    } catch (err) { toast(err.message, true); }
  });
}

/* ---------------- BLOCK PRODUCTION ---------------- */
async function renderProduction() {
  const recs = await rows('production_records');
  const body = recs.slice().reverse().map(r => {
    const good = Number(r.goodQuantity ?? (Number(r.quantity || 0) - Number(r.damagedQuantity || 0)));
    const cost = Number(r.totalCost ?? (Number(r.materialCost || 0) + Number(r.labourCost || 0) + Number(r.overheadCost || 0)));
    return `<tr><td><strong>${esc(r.blockType)}</strong></td><td>${good} good / ${Number(r.damagedQuantity || 0)} damaged</td><td>${money(cost)}</td><td>${good > 0 ? money(cost / good) : '—'}</td><td>${statusBadge(r.status || 'Produced')}</td><td>${date(r.date || r.createdAt)}</td><td><button class="btn small" data-edit="${r.id}" data-module="production">Edit</button></td></tr>`;
  }).join('');
  $('#page-content').innerHTML = pageHeading('Block Production', 'Track concrete block batches, raw material consumption, damaged blocks and unit cost.', `<button class="btn primary" data-add="production">+ Record batch</button>`) +
    `<div class="grid stats-grid">${stat('Batches', recs.length, 'Recorded production runs')}${stat('Good blocks', recs.reduce((a, r) => a + Number(r.goodQuantity ?? r.quantity ?? 0), 0), 'Saleable output')}${stat('Damaged / rejected', recs.reduce((a, r) => a + Number(r.damagedQuantity || 0), 0), 'Production wastage')}${stat('Total production cost', money(recs.reduce((a, r) => a + Number(r.totalCost ?? (Number(r.materialCost || 0) + Number(r.labourCost || 0) + Number(r.overheadCost || 0))), 0)), 'Materials + labour + overhead')}</div>` +
    table('Production register', ['Block Type', 'Output', 'Total Cost', 'Cost / Block', 'Status', 'Date', 'Action'], body);
}

/* ---------------- DELIVERIES ---------------- */
async function renderDeliveries() {
  const all = await rows('deliveries');
  const list = isStaff() ? all : all.filter(d => d.createdBy === currentUser?.uid);
  const body = list.slice().reverse().map(d => `<tr><td><strong>${esc(d.customer)}</strong><br><small class="muted">${esc(d.phone || '')}</small></td><td>${esc(d.address)}</td><td>${esc(d.items)}</td><td>${esc(d.driver || '—')} ${d.vehicle ? `(${esc(d.vehicle)})` : ''}</td><td>${statusBadge(d.status || 'Pending')}</td><td><button class="btn small" data-del-print="${d.id}">Delivery Note</button>${isSales() || isManager() ? ` <button class="btn small" data-edit="${d.id}" data-module="deliveries">Update</button>` : ''}</td></tr>`).join('');
  $('#page-content').innerHTML = pageHeading('Deliveries & Transport', 'Dispatch scheduling, driver tracking and printable delivery notes.', `${isSales() || isManager() ? '<button class="btn primary" data-add="deliveries">+ Schedule delivery</button>' : ''}`) +
    table('Delivery register', ['Customer', 'Address', 'Items', 'Driver / Vehicle', 'Status', 'Actions'], body);

  document.querySelectorAll('[data-del-print]').forEach(b => b.onclick = async () => {
    const d = list.find(x => x.id === b.dataset.delPrint);
    const s = await getSettings();
    openPrintModal('Delivery Note', `<h3>${esc(s.businessName || 'SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS')}</h3><p>DELIVERY NOTE • Date: ${date(d.dispatchDate || d.createdAt)}</p><hr><p><strong>Customer:</strong> ${esc(d.customer)} (${esc(d.phone || '—')})<br><strong>Address:</strong> ${esc(d.address)}<br><strong>Driver / Vehicle:</strong> ${esc(d.driver || '—')} / ${esc(d.vehicle || '—')}<br><strong>Status:</strong> ${esc(d.status)}</p><div class="callout">${esc(d.items)}</div><p style="margin-top:24px">Dispatched by: ____________________ &nbsp;&nbsp;&nbsp; Received in good condition by: ____________________</p>`);
  });
}

/* ---------------- ACCOUNTING & LEDGER ---------------- */
async function renderAccounting() {
  const tab = activeSubTab.accounting || 'journals';
  const [journals, chart, sales, expenses] = await Promise.all([rows('journal_entries'), rows('chart_of_accounts'), rows('sales'), rows('expenses')]);
  const debit = journals.reduce((a, j) => a + Number(j.totalDebit || 0), 0);
  const credit = journals.reduce((a, j) => a + Number(j.totalCredit || 0), 0);

  let bodyHtml = '';
  if (tab === 'journals') {
    bodyHtml = table('General Ledger Journals', ['Reference', 'Source', 'Date', 'Lines', 'Debit', 'Credit', 'Status'], journals.slice().reverse().map(j => `<tr><td>${esc(j.reference || j.id)}</td><td>${esc(j.sourceCollection || j.sourceType || '—')}</td><td>${date(j.date || j.createdAt)}</td><td>${(j.lines || []).map(l => `${esc(l.accountCode || l.account)} (D${l.debit || 0}/C${l.credit || 0})`).join(', ')}</td><td>${money(j.totalDebit)}</td><td>${money(j.totalCredit)}</td><td>${statusBadge(Math.abs(Number(j.totalDebit || 0) - Number(j.totalCredit || 0)) < 0.005 ? 'Balanced' : 'Unbalanced')}</td></tr>`).join(''));
  } else if (tab === 'chart') {
    bodyHtml = table('Chart of Accounts', ['Code', 'Account Name', 'Type', 'Normal Balance', 'Status'], chart.sort((a, b) => String(a.code).localeCompare(String(b.code))).map(a => `<tr><td><strong>${esc(a.code)}</strong></td><td>${esc(a.name)}</td><td>${esc(a.type)}</td><td>${esc(a.normalBalance)}</td><td>${statusBadge(a.active === false ? 'Inactive' : 'Active')}</td></tr>`).join(''));
  } else {
    const cashRows = [];
    journals.forEach(j => (j.lines || []).forEach(l => {
      const code = String(l.accountCode || l.account || '');
      if (code === '1000' || code.startsWith('101')) {
        cashRows.push({ date: j.date || j.createdAt, ref: j.sourceReference || j.reference || j.id, code, memo: l.memo || j.memo || '—', inAmt: Number(l.debit || 0), outAmt: Number(l.credit || 0) });
      }
    }));
    bodyHtml = table('Cashbook (Cash & Bank Ledger Lines)', ['Date', 'Reference', 'Account', 'Memo', 'Cash In (Dr)', 'Cash Out (Cr)'], cashRows.slice().reverse().map(r => `<tr><td>${date(r.date)}</td><td>${esc(r.ref)}</td><td>${esc(r.code)}</td><td>${esc(r.memo)}</td><td>${money(r.inAmt)}</td><td>${money(r.outAmt)}</td></tr>`).join(''));
  }

  $('#page-content').innerHTML = pageHeading('Accounting & general ledger', 'Server-authoritative double-entry ledger, chart of accounts and cashbook.', `<a class="btn primary" href="finance.html">Open Accounting Control Centre →</a><button class="btn" id="trial-balance">Export Trial Balance CSV</button>`) +
    `<div class="grid stats-grid">${stat('Journal debits', money(debit), 'Posted ledger debits')}${stat('Journal credits', money(credit), 'Posted ledger credits')}${stat('Recorded sales', money(sales.reduce((a, s) => a + Number(s.total || 0), 0)), 'Operational register')}${stat('Recorded expenses', money(expenses.reduce((a, e) => a + Number(e.total ?? e.amount ?? 0), 0)), 'Operational register')}</div>` +
    `<div class="callout" style="margin-bottom:15px">Ledger journal entries are protected by Firestore security rules and written only by the owner-deployed Google Apps Script gateway. Use the <strong>Accounting Control Centre</strong> to post approved records, manage bank reconciliations, close periods and generate official statements.</div>` +
    `<div class="tabs"><button class="tab-btn ${tab === 'journals' ? 'active' : ''}" data-acc-tab="journals">Journal Register (${journals.length})</button><button class="tab-btn ${tab === 'chart' ? 'active' : ''}" data-acc-tab="chart">Chart of Accounts (${chart.length})</button><button class="tab-btn ${tab === 'cashbook' ? 'active' : ''}" data-acc-tab="cashbook">Cashbook</button></div>` + bodyHtml;

  document.querySelectorAll('[data-acc-tab]').forEach(b => b.onclick = () => { activeSubTab.accounting = b.dataset.accTab; renderAccounting(); });
  $('#trial-balance').onclick = () => {
    const accounts = {};
    journals.forEach(j => (j.lines || []).forEach(l => {
      const code = l.accountCode || l.account || 'UNMAPPED';
      accounts[code] = accounts[code] || { debit: 0, credit: 0 };
      accounts[code].debit += Number(l.debit || 0);
      accounts[code].credit += Number(l.credit || 0);
    }));
    downloadCsv('segun-success-trial-balance.csv', [['Account Code', 'Debit', 'Credit', 'Net Balance'], ...Object.entries(accounts).sort().map(([a, v]) => [a, num2(v.debit), num2(v.credit), num2(v.debit - v.credit)])]);
  };
}

/* ---------------- AUTOMATED ACCOUNT AUDIT ---------------- */
async function renderAudit() {
  const [sales, expenses, purchases, products, movements, payments, journals, refunds] = await Promise.all(['sales', 'expenses', 'purchases', 'products', 'stock_movements', 'payments', 'journal_entries', 'refunds'].map(c => rows(c)));
  const issues = [];
  let passedChecks = 0;
  const totalChecks = 10;

  // 1. Missing references
  const missingRefSales = sales.filter(s => !s.reference);
  missingRefSales.forEach(s => issues.push(['Sales', 'Sale missing transaction reference', 'Warning', s.id]));
  if (!missingRefSales.length) passedChecks++;

  // 2. Duplicate references
  const refs = sales.map(s => s.reference).filter(Boolean);
  const dup = [...new Set(refs.filter((r, i) => refs.indexOf(r) !== i))];
  dup.forEach(r => issues.push(['Sales', 'Duplicate sale reference', 'Failed', r]));
  if (!dup.length) passedChecks++;

  // 3. Overpayments & missing items
  let saleErr = false;
  for (const s of sales) {
    const paid = Number(s.paidAmount ?? s.paid ?? 0);
    if (paid > Number(s.total || 0)) { issues.push(['Payments', 'Payment exceeds sale total', 'Failed', s.reference || s.id]); saleErr = true; }
    if (!s.items?.length) { issues.push(['Sales', 'Sale has no item detail', 'Needs Review', s.reference || s.id]); saleErr = true; }
  }
  if (!saleErr) passedChecks++;

  // 4. Negative stock
  const negProd = products.filter(p => Number(p.quantity || 0) < 0);
  negProd.forEach(p => issues.push(['Inventory', 'Negative stock balance', 'Failed', p.sku || p.name]));
  if (!negProd.length) passedChecks++;

  // 5. Low stock
  const lowProd = products.filter(p => Number(p.quantity || 0) <= Number(p.minStock || 0));
  lowProd.forEach(p => issues.push(['Inventory', 'Stock at/below reorder level', 'Warning', p.sku || p.name]));
  if (!lowProd.length) passedChecks++;

  // 6. Unbalanced journals
  const badJournals = journals.filter(j => Math.abs(Number(j.totalDebit || 0) - Number(j.totalCredit || 0)) > 0.005);
  badJournals.forEach(j => issues.push(['Accounting', 'Unbalanced journal entry', 'Failed', j.reference || j.id]));
  if (!badJournals.length) passedChecks++;

  // 7. Self-approved or unapproved expenses
  const unappExp = expenses.filter(e => e.status === 'Pending Approval');
  unappExp.forEach(e => issues.push(['Expenses', 'Expense awaiting approval', 'Warning', e.description || e.id]));
  if (!unappExp.length) passedChecks++;

  // 8. Unposted approved source records
  const unpostedSales = sales.filter(s => ['Completed', 'Paid', 'Approved'].includes(s.status) && s.ledgerStatus !== 'posted');
  if (unpostedSales.length) issues.push(['Accounting', `${unpostedSales.length} completed sale(s) not yet posted to ledger`, 'Needs Review', unpostedSales.slice(0, 3).map(x => x.reference || x.id).join(', ')]);
  else passedChecks++;

  // 9. Ledger errors
  const errDocs = [...sales, ...purchases, ...expenses].filter(x => x.ledgerStatus === 'error');
  errDocs.forEach(x => issues.push(['Accounting', `Posting error: ${x.ledgerError || 'Check fields'}`, 'Failed', x.reference || x.id]));
  if (!errDocs.length) passedChecks++;

  // 10. Refunds missing original reference
  const badRefs = refunds.filter(r => !r.saleReference && !r.saleId);
  badRefs.forEach(r => issues.push(['Refunds', 'Refund missing original sale reference', 'Needs Review', r.reference || r.id]));
  if (!badRefs.length) passedChecks++;

  const scorePct = Math.round((passedChecks / totalChecks) * 100);
  const unpaid = sales.reduce((a, s) => a + Math.max(0, Number(s.total || 0) - Number(s.paidAmount ?? s.paid ?? 0)), 0);

  $('#page-content').innerHTML = pageHeading('Automated account audit', 'Internal integrity checks across sales, stock, expenses, refunds and ledger journals.', `<button class="btn" id="print-audit">Print / PDF</button><button class="btn" id="export-audit">Export CSV</button><button class="btn primary" id="run-audit">Run checks again</button>`) +
    `<div class="grid stats-grid">${stat('Audit score', `${scorePct}%`, `${passedChecks} of ${totalChecks} checks clean`)}${stat('Records reviewed', sales.length + expenses.length + purchases.length + products.length + journals.length + movements.length, 'Across all operational collections')}${stat('Exceptions found', issues.length, 'Warnings and failed checks')}${stat('Outstanding sales', money(unpaid), `${payments.length} payment receipts`)}</div>` +
    `<div class="callout" style="margin-bottom:15px">This is an automated internal control review, not an independent statutory audit. Corrections must preserve original records using reversals or adjustments.</div>` +
    table('Audit findings', ['Area', 'Finding', 'Severity', 'Reference'], issues.map(i => `<tr><td>${esc(i[0])}</td><td>${esc(i[1])}</td><td>${statusBadge(i[2])}</td><td>${esc(i[3])}</td></tr>`).join(''));

  $('#run-audit').onclick = () => { ['sales', 'products', 'expenses', 'purchases', 'journal_entries', 'stock_movements', 'refunds'].forEach(k => delete cache[k]); renderAudit(); };
  $('#export-audit').onclick = () => downloadCsv('segun-success-audit.csv', [['Area', 'Finding', 'Severity', 'Reference'], ...issues]);
  $('#print-audit').onclick = () => openPrintModal('Automated Internal Audit Report', `<h3>SEGUN SUCCESS — Automated Internal Audit Report</h3><p>Generated: ${new Date().toLocaleString('en-GB')} • Score: ${scorePct}% (${passedChecks}/${totalChecks} clean)</p><table><thead><tr><th>Area</th><th>Finding</th><th>Severity</th><th>Reference</th></tr></thead><tbody>${issues.map(i => `<tr><td>${esc(i[0])}</td><td>${esc(i[1])}</td><td>${esc(i[2])}</td><td>${esc(i[3])}</td></tr>`).join('') || '<tr><td colspan="4">All automated checks passed with zero exceptions.</td></tr>'}</tbody></table>`);
}

/* ---------------- REPORTS ---------------- */
async function renderReports() {
  const [sales, expenses, purchases, products, customers, suppliers, movements] = await Promise.all(['sales', 'expenses', 'purchases', 'products', 'customers', 'suppliers', 'stock_movements'].map(c => rows(c)));
  const startStr = activeSubTab.repStart || '';
  const endStr = activeSubTab.repEnd || '';
  const inRange = item => {
    const d = dateVal(item.date || item.createdAt);
    if (!d) return true;
    const iso = d.toISOString().slice(0, 10);
    if (startStr && iso < startStr) return false;
    if (endStr && iso > endStr) return false;
    return true;
  };
  const fSales = sales.filter(inRange);
  const fExpenses = expenses.filter(inRange);
  const fPurchases = purchases.filter(inRange);

  const totalSales = fSales.reduce((a, s) => a + Number(s.total || 0), 0);
  const totalCogs = fSales.reduce((a, s) => a + Number(s.costOfGoodsSold || 0), 0);
  const grossProfit = num2(totalSales - totalCogs);
  const totalExpenses = fExpenses.reduce((a, x) => a + Number(x.total ?? x.amount ?? 0), 0);
  const netSnap = num2(grossProfit - totalExpenses);
  const stockCost = products.reduce((a, p) => a + Number(p.buyingPrice || 0) * Number(p.quantity || 0), 0);
  const receivables = sales.reduce((a, s) => a + Math.max(0, Number(s.total || 0) - Number(s.paidAmount ?? s.paid ?? 0)), 0);
  const payables = purchases.reduce((a, p) => a + Math.max(0, Number(p.total || 0) - Number(p.paidAmount || 0)), 0);

  $('#page-content').innerHTML = pageHeading('Business reports', 'Filter management reports by date, print PDF summaries or export CSV registers.', `<button class="btn" id="print-rep">Print / PDF</button><button class="btn primary" id="export-sales">Export sales CSV</button><button class="btn" id="export-products">Export stock CSV</button>`) +
    `<div class="toolbar"><label class="small muted">From <input type="date" id="rep-start" value="${esc(startStr)}"></label><label class="small muted">To <input type="date" id="rep-end" value="${esc(endStr)}"></label><button class="btn" id="rep-apply">Apply filter</button><button class="btn" id="rep-clear">All time</button></div>` +
    `<div class="grid stats-grid">${stat('Sales revenue', money(totalSales), `${fSales.length} sales in range`)}${stat('Gross profit (indicative)', money(grossProfit), `COGS: ${money(totalCogs)}`)}${stat('Operating expenses', money(totalExpenses), `${fExpenses.length} expense records`)}${stat('Stock cost valuation', money(stockCost), `${products.length} products in stock`)}</div>` +
    `<div class="grid two-col"><section class="panel"><h3>Operational Profit &amp; Loss Snapshot</h3><div class="audit-item"><span>Sales revenue</span><strong>${money(totalSales)}</strong></div><div class="audit-item"><span>Cost of goods sold (POS)</span><strong>${money(totalCogs)}</strong></div><div class="audit-item"><span>Gross profit</span><strong>${money(grossProfit)}</strong></div><div class="audit-item"><span>Operating expenses</span><strong>${money(totalExpenses)}</strong></div><div class="audit-item"><span>Net indicative surplus</span><strong>${money(netSnap)}</strong></div><div class="audit-item"><span>Accounts receivable (unpaid sales)</span><strong>${money(receivables)}</strong></div><div class="audit-item"><span>Accounts payable (unpaid purchases)</span><strong>${money(payables)}</strong></div><p class="muted small" style="margin-top:10px">For formal double-entry financial statements (Trial Balance, Income Statement, Balance Sheet), use the <a href="finance.html">Accounting Control Centre</a>.</p></section><section class="panel"><h3>Available CSV Exports</h3><div class="audit-item"><span>Sales register</span><button class="btn small" id="exp-sales">Download</button></div><div class="audit-item"><span>Expenses register</span><button class="btn small" id="exp-expenses">Download</button></div><div class="audit-item"><span>Inventory valuation</span><button class="btn small" id="exp-stock">Download</button></div><div class="audit-item"><span>Purchases register</span><button class="btn small" id="exp-purchases">Download</button></div><div class="audit-item"><span>Customers directory</span><button class="btn small" id="exp-cust">Download</button></div><div class="audit-item"><span>Suppliers directory</span><button class="btn small" id="exp-sup">Download</button></div><div class="audit-item"><span>Stock movement ledger</span><button class="btn small" id="exp-mov">Download</button></div></section></div>`;

  $('#rep-apply').onclick = () => { activeSubTab.repStart = $('#rep-start').value; activeSubTab.repEnd = $('#rep-end').value; renderReports(); };
  $('#rep-clear').onclick = () => { activeSubTab.repStart = ''; activeSubTab.repEnd = ''; renderReports(); };
  $('#print-rep').onclick = () => openPrintModal('Business Management Report', `<h3>SEGUN SUCCESS — Management Summary</h3><p>Period: ${startStr || 'Inception'} to ${endStr || 'Today'}</p><div class="audit-item"><span>Sales revenue</span><strong>${money(totalSales)}</strong></div><div class="audit-item"><span>Cost of goods sold</span><strong>${money(totalCogs)}</strong></div><div class="audit-item"><span>Gross profit</span><strong>${money(grossProfit)}</strong></div><div class="audit-item"><span>Expenses</span><strong>${money(totalExpenses)}</strong></div><div class="audit-item"><span>Net indicative surplus</span><strong>${money(netSnap)}</strong></div><div class="audit-item"><span>Inventory cost valuation</span><strong>${money(stockCost)}</strong></div><div class="audit-item"><span>Receivables / Payables</span><strong>${money(receivables)} / ${money(payables)}</strong></div>`);
  $('#export-sales').onclick = $('#exp-sales').onclick = () => downloadCsv('sales.csv', [['Reference', 'Customer', 'Subtotal', 'VAT', 'Total', 'Paid', 'COGS', 'Status', 'Date'], ...fSales.map(s => [s.reference, s.customer, s.subtotal, s.taxAmount, s.total, s.paidAmount ?? s.paid, s.costOfGoodsSold, s.paymentStatus || s.status, date(s.date || s.createdAt)])]);
  $('#export-products').onclick = $('#exp-stock').onclick = () => downloadCsv('inventory.csv', [['SKU', 'Product', 'Category', 'Quantity', 'Unit', 'Buying price', 'Selling price', 'Valuation'], ...products.map(p => [p.sku, p.name, p.category, p.quantity, p.unit, p.buyingPrice, p.sellingPrice, num2(Number(p.buyingPrice || 0) * Number(p.quantity || 0))])]);
  $('#exp-expenses').onclick = () => downloadCsv('expenses.csv', [['Description', 'Category', 'Total', 'Paid', 'Status', 'Paid to', 'Date'], ...fExpenses.map(x => [x.description, x.category, x.total ?? x.amount, x.paidAmount, x.status, x.paidTo, date(x.date || x.createdAt)])]);
  $('#exp-purchases').onclick = () => downloadCsv('purchases.csv', [['Supplier', 'Invoice', 'Description', 'Quantity', 'Unit cost', 'Total', 'Paid', 'Status', 'Date'], ...fPurchases.map(x => [x.supplier, x.invoiceNo, x.description, x.quantity, x.unitCost, x.total, x.paidAmount, x.status, date(x.date || x.createdAt)])]);
  $('#exp-cust').onclick = () => downloadCsv('customers.csv', [['Name', 'Phone', 'Email', 'Category', 'Credit limit'], ...customers.map(c => [c.name, c.phone, c.email, c.category, c.creditLimit])]);
  $('#exp-sup').onclick = () => downloadCsv('suppliers.csv', [['Name', 'Phone', 'Email', 'Products', 'Address'], ...suppliers.map(s => [s.name, s.phone, s.email, s.productsSupplied, s.address])]);
  $('#exp-mov').onclick = () => downloadCsv('stock-movements.csv', [['Product', 'SKU', 'Type', 'Quantity', 'Valuation', 'Reference', 'Date'], ...movements.map(m => [m.productName, m.sku, m.movementType || m.type, m.quantity, m.valuation, m.reference, date(m.date || m.createdAt)])]);
}

/* ---------------- STAFF, ACCESS, HR & AUDIT LOGS ---------------- */
async function renderStaff() {
  const tab = activeSubTab.staff || 'users';
  const [users, logs, hr] = await Promise.all([rows('users'), rows('audit_logs'), rows('staff_records')]);
  let content = '';
  if (tab === 'users') {
    content = table('Staff & User Accounts', ['Name', 'Email', 'Role', 'Active', 'Updated', 'Action'], users.map(u => `<tr><td><strong>${esc(u.displayName || '—')}</strong><br><small class="muted">${esc(u.id)}</small></td><td>${esc(u.email || '—')}</td><td>${esc(u.role || '—')}</td><td>${statusBadge(u.active === true ? 'true' : 'false')}</td><td>${date(u.updatedAt || u.createdAt)}</td><td><button class="btn small" data-edit="${u.id}" data-module="staff">Edit</button></td></tr>`).join(''));
  } else if (tab === 'hr') {
    content = table('Payroll, Attendance & Leave Records', ['Employee', 'Type', 'Department / Role', 'Amount / Days', 'Date', 'Notes'], hr.slice().reverse().map(r => `<tr><td>${esc(r.employeeName)}</td><td>${esc(r.recordType)}</td><td>${esc(r.department || '—')}</td><td>${r.amount ? money(r.amount) : esc(r.days || '—')}</td><td>${date(r.date || r.createdAt)}</td><td>${esc(r.notes || '—')}</td></tr>`).join(''));
  } else {
    content = table('System Activity Audit Log', ['Actor', 'Role', 'Action', 'Target', 'Date'], logs.slice().reverse().slice(0, 120).map(l => `<tr><td>${esc(l.actorEmail || l.actorUid)}</td><td>${esc(l.actorRole || '—')}</td><td>${esc(l.action)}</td><td>${esc(l.targetId || '—')}</td><td>${date(l.createdAt)}</td></tr>`).join(''));
  }

  $('#page-content').innerHTML = pageHeading('Staff & Access Control', 'Manage staff roles, Firebase UID onboarding, attendance/payroll records and activity logs.', `${isOwner() && tab === 'users' ? '<button class="btn primary" id="onboard-staff">+ Onboard staff UID</button>' : ''}${tab === 'hr' ? '<button class="btn primary" id="add-hr">+ Add HR record</button>' : ''}`) +
    `<div class="tabs"><button class="tab-btn ${tab === 'users' ? 'active' : ''}" data-stf-tab="users">Users (${users.length})</button><button class="tab-btn ${tab === 'hr' ? 'active' : ''}" data-stf-tab="hr">Payroll &amp; Attendance (${hr.length})</button><button class="tab-btn ${tab === 'logs' ? 'active' : ''}" data-stf-tab="logs">Activity Logs (${logs.length})</button></div>` + content;

  document.querySelectorAll('[data-stf-tab]').forEach(b => b.onclick = () => { activeSubTab.staff = b.dataset.stfTab; renderStaff(); });
  const obBtn = $('#onboard-staff');
  if (obBtn) obBtn.onclick = onboardStaffDialog;
  const hrBtn = $('#add-hr');
  if (hrBtn) hrBtn.onclick = addHrRecordDialog;
}

function onboardStaffDialog() {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="onboard-form"><h2>Onboard Staff Profile by Auth UID</h2><div class="callout" style="margin-bottom:12px">First create the user in Firebase Console → Authentication, copy their <strong>User UID</strong>, then assign their role below.</div><div class="form-grid"><label class="span-2">Firebase Auth UID<input class="field" name="uid" required placeholder="Paste exact Firebase Auth UID"></label><label>Full name<input class="field" name="displayName" required></label><label>Email<input class="field" name="email" type="email" required></label><label>Role<select class="field" name="role"><option value="manager">manager</option><option value="accountant">accountant</option><option value="sales">sales</option><option value="cashier">cashier</option><option value="inventory">inventory</option><option value="storekeeper">storekeeper</option><option value="owner">owner</option></select></label><label>Phone<input class="field" name="phone" type="tel"></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-ob">Cancel</button><button class="btn primary" type="submit">Create Profile</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-ob').onclick = () => dlg.close();
  dlg.querySelector('#onboard-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const uid = String(f.get('uid')).trim();
    try {
      await setDoc(doc(db, 'users', uid), {
        displayName: String(f.get('displayName')).trim(),
        email: String(f.get('email')).trim(),
        role: f.get('role'),
        phone: String(f.get('phone') || '').trim(),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: currentUser.uid
      }, { merge: true });
      delete cache.users;
      await logAudit('staff_onboarded', uid, { role: f.get('role') });
      dlg.close();
      toast('Staff profile activated.');
      renderStaff();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

function addHrRecordDialog() {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="hr-form"><h2>Record Staff Payroll / Attendance / Leave</h2><div class="form-grid"><label>Employee Name<input class="field" name="employeeName" required></label><label>Record Type<select class="field" name="recordType"><option>Salary</option><option>Attendance</option><option>Leave</option><option>Performance</option></select></label><label>Department<input class="field" name="department" placeholder="Sales / Yard / Admin"></label><label>Salary / Allowance (₦)<input class="field" name="amount" type="number" min="0" step="0.01" value="0"></label><label>Days / Hours<input class="field" name="days" placeholder="e.g. 22 days"></label><label>Date<input class="field" name="date" type="date" value="${isoDate()}" required></label><label class="span-2">Notes<input class="field" name="notes"></label></div><div class="modal-actions"><button type="button" class="btn" id="cancel-hr">Cancel</button><button class="btn primary" type="submit">Save Record</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-hr').onclick = () => dlg.close();
  dlg.querySelector('#hr-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await addDoc(collection(db, 'staff_records'), {
        employeeName: String(f.get('employeeName')).trim(),
        recordType: f.get('recordType'),
        department: String(f.get('department') || '').trim(),
        amount: num2(f.get('amount')),
        days: String(f.get('days') || '').trim(),
        date: f.get('date'),
        notes: String(f.get('notes') || '').trim(),
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });
      delete cache.staff_records;
      dlg.close();
      toast('HR record saved.');
      renderStaff();
    } catch (err) { toast(err.message, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- DOCUMENTS & GOOGLE DRIVE ---------------- */
async function renderFiles() {
  const files = await rows('uploaded_files');
  $('#page-content').innerHTML = pageHeading('Documents & Google Drive', 'Upload business files directly to the owner Google Drive without Google sign-in.', `<button class="btn primary" id="upload-file">+ Upload document</button>`) +
    `<div class="callout" style="margin-bottom:15px">Uploads use the configured Google Apps Script Web App URL and verify your Firebase session token before saving files into the owner's private Google Drive folders.</div>` +
    table('Uploaded files', ['File name', 'Category', 'Uploaded by', 'Date', 'Drive ID'], files.slice().reverse().map(f => `<tr><td>${esc(f.name)}</td><td>${esc(f.category || 'General')}</td><td>${esc(f.uploadedBy || '—')}</td><td>${date(f.createdAt)}</td><td>${esc(f.driveFileId || '—')}</td></tr>`).join(''));
  $('#upload-file').onclick = uploadDialog;
}

function uploadDialog() {
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form id="upload-form"><h2>Upload to business Google Drive</h2><label>Document category<select class="field" name="category"><option>Product Images</option><option>Customer Documents</option><option>Supplier Documents</option><option>Sales Receipts</option><option>Purchase Invoices</option><option>Expense Receipts</option><option>Payment Evidence</option><option>Delivery Documents</option><option>Staff Documents</option><option>Reports</option><option>Other</option></select></label><label>Choose file<input class="field" type="file" name="file" required></label><p class="muted small">Maximum file size is 8 MB. Allowed: JPG, PNG, WEBP, PDF, TXT, CSV, DOCX, XLSX, PPTX.</p><div class="modal-actions"><button type="button" class="btn" id="cancel-upload">Cancel</button><button class="btn primary">Upload file</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#cancel-upload').onclick = () => dlg.close();
  dlg.querySelector('#upload-form').onsubmit = async e => {
    e.preventDefault();
    const file = e.target.file.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast('File exceeds the 8 MB limit.', true); return; }
    const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
    try {
      const result = await callAppsScript('upload', { fileName: file.name, mimeType: file.type || 'application/octet-stream', category: e.target.category.value, data: b64 });
      await addDoc(collection(db, 'uploaded_files'), { name: file.name, category: e.target.category.value, driveFileId: result.fileId, uploadedBy: currentUser.email, createdAt: serverTimestamp(), createdBy: currentUser.uid });
      delete cache.uploaded_files;
      await logAudit('drive_file_uploaded', result.fileId, { name: file.name, category: e.target.category.value });
      dlg.close();
      toast('File uploaded to Google Drive.');
      renderFiles();
    } catch (err) { toast(`Upload failed: ${err.message}`, true); }
  };
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- SETTINGS ---------------- */
async function renderSettings() {
  const s = await getSettings();
  $('#page-content').innerHTML = pageHeading('Business settings', 'Configure business identity, tax, numbering and Apps Script integrations.') +
    `<section class="panel"><h3>Business profile &amp; integrations</h3><form id="settings-form" class="form-grid"><label>Business name<input class="field" name="businessName" value="${esc(s.businessName || 'SEGUN SUCCESS BLOCK AND CEMENT AND IRON RODS')}"></label><label>Currency<input class="field" name="currency" value="${esc(s.currency || 'NGN')}"></label><label>Business phone<input class="field" name="phone" value="${esc(s.phone || '')}"></label><label>Business email<input class="field" name="email" value="${esc(s.email || '')}"></label><label class="span-2">Business address<input class="field" name="address" value="${esc(s.address || '')}"></label><label>Default VAT / Tax %<input class="field" name="taxRate" type="number" min="0" max="50" step="0.1" value="${esc(s.taxRate ?? 0)}"></label><label>Invoice number prefix<input class="field" name="invoicePrefix" value="${esc(s.invoicePrefix || 'SS-')}"></label><label>Financial year start (MM-DD)<input class="field" name="financialYearStart" value="${esc(s.financialYearStart || '01-01')}"></label><label>Apps Script Web App URL<input class="field" name="appsScriptUrl" type="url" value="${esc(s.appsScriptUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec"></label><label class="span-2">Invoice terms &amp; conditions<textarea class="field" name="terms" rows="2">${esc(s.terms || '')}</textarea></label><div class="span-2"><button class="btn primary" ${!isOwner() ? 'disabled' : ''}>Save settings</button>${!isOwner() ? ' <small class="muted">Only the business owner can modify settings.</small>' : ''}</div></form></section><div style="height:15px"></div><section class="panel"><h3>Application setup status</h3><div class="audit-item"><span>Firebase configuration</span><strong>${configured ? 'Configured' : 'Needs credentials'}</strong></div><div class="audit-item"><span>Authentication</span><strong>${currentUser ? 'Signed in' : 'Not signed in'}</strong></div><div class="audit-item"><span>Google Apps Script endpoint</span><strong>${s.appsScriptUrl ? 'Configured' : 'Not configured'}</strong></div><div class="audit-item"><span>Currency &amp; VAT</span><strong>${esc(s.currency || 'NGN')} (${esc(s.taxRate ?? 0)}%)</strong></div></section>`;

  $('#settings-form').onsubmit = async e => {
    e.preventDefault();
    if (!isOwner()) { toast('Only the business owner can save settings.', true); return; }
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.taxRate = Number(payload.taxRate || 0);
    await setDoc(doc(db, 'settings', 'integrations'), payload, { merge: true });
    if (payload.appsScriptUrl) localStorage.setItem('segunSuccessAppsScriptUrl', payload.appsScriptUrl.trim());
    cache.settingsDoc = { ...s, ...payload };
    await logAudit('settings_updated', 'integrations', {});
    toast('Settings saved.');
  };
}

/* ---------------- NOTIFICATIONS CENTRE ---------------- */
async function computeAlerts() {
  if (!currentUser || guestMode) return [];
  const alerts = [];
  try {
    const prods = await rows('products');
    const low = prods.filter(p => Number(p.quantity || 0) <= Number(p.minStock || 0));
    if (low.length) alerts.push({ title: 'Low or Out-of-Stock Products', body: `${low.length} product(s) at or below reorder threshold.`, page: 'products' });
    if (isSales() || isAccountant()) {
      const orders = await rows('orders');
      const pend = orders.filter(o => o.status === 'Pending');
      if (pend.length) alerts.push({ title: 'Pending Online Orders', body: `${pend.length} order(s) awaiting confirmation.`, page: 'store' });
      const sales = await rows('sales');
      const unpaid = sales.filter(s => Number(s.total || 0) - Number(s.paidAmount ?? s.paid ?? 0) > 0.01);
      if (unpaid.length) alerts.push({ title: 'Unpaid Customer Balances', body: `${unpaid.length} invoice(s) have outstanding balances.`, page: 'sales' });
    }
    if (isAccountant()) {
      const exps = await rows('expenses');
      const waitExp = exps.filter(x => x.status === 'Pending Approval');
      if (waitExp.length) alerts.push({ title: 'Expenses Awaiting Approval', body: `${waitExp.length} expense(s) require approval.`, page: 'expenses' });
    }
  } catch {}
  const badge = $('#notif-count');
  if (badge) {
    badge.textContent = String(alerts.length);
    badge.classList.toggle('hidden', alerts.length === 0);
  }
  return alerts;
}

async function openNotificationsDialog() {
  const alerts = await computeAlerts();
  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.innerHTML = `<form method="dialog"><h2>Notifications &amp; Alerts</h2>${alerts.length ? alerts.map(a => `<div class="audit-item"><div><strong>${esc(a.title)}</strong><br><small class="muted">${esc(a.body)}</small></div><button type="button" class="btn small" data-go-page="${a.page}">View</button></div>`).join('') : '<p class="muted">No active operational alerts.</p>'}<div class="modal-actions">${'Notification' in window && Notification.permission === 'default' ? '<button type="button" class="btn" id="enable-browser-notif">Enable Browser Alerts</button>' : ''}<button type="button" class="btn primary" id="close-notif">Close</button></div></form>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#close-notif').onclick = () => dlg.close();
  const bn = dlg.querySelector('#enable-browser-notif');
  if (bn) bn.onclick = async () => { const p = await Notification.requestPermission(); toast('Browser notification permission: ' + p); };
  dlg.querySelectorAll('[data-go-page]').forEach(b => b.onclick = () => { dlg.close(); showPage(b.dataset.goPage); });
  dlg.addEventListener('close', () => dlg.remove());
}

/* ---------------- PAGE ROUTER & STARTUP ---------------- */
async function renderPage() {
  if (!db) return;
  $('#page-content').innerHTML = '<div class="panel">Loading business records…</div>';
  try {
    if (currentPage === 'overview') return await dashboard();
    if (currentPage === 'products') return await renderProducts();
    if (currentPage === 'store') return await renderStore();
    if (currentPage === 'sales') return await renderSales();
    if (currentPage === 'purchases') return await renderPurchases();
    if (currentPage === 'customers') return await renderCustomers();
    if (currentPage === 'expenses') return await renderExpenses();
    if (currentPage === 'production') return await renderProduction();
    if (currentPage === 'deliveries') return await renderDeliveries();
    if (currentPage === 'accounting') return await renderAccounting();
    if (currentPage === 'audit') return await renderAudit();
    if (currentPage === 'reports') return await renderReports();
    if (currentPage === 'staff') return await renderStaff();
    if (currentPage === 'files') return await renderFiles();
    if (currentPage === 'settings') return await renderSettings();
    if (modules[currentPage]) {
      await rows(modules[currentPage].col);
      return renderGeneric(currentPage);
    }
  } catch (e) {
    console.error(e);
    $('#page-content').innerHTML = `<div class="callout">Unable to render this section: ${esc(e.message)}</div>`;
  }
}

function bindUI() {
  if (uiBound) return;
  uiBound = true;

  document.querySelectorAll('.nav-item').forEach(b => b.onclick = () => showPage(b.dataset.page));
  $('#page-content').addEventListener('click', e => {
    const p = e.target.closest('[data-page-link]');
    const a = e.target.closest('[data-add]');
    const ed = e.target.closest('[data-edit]');
    if (p) showPage(p.dataset.pageLink);
    if (a) rows(modules[a.dataset.add].col).then(() => openForm(a.dataset.add));
    if (ed) openForm(ed.dataset.module, ed.dataset.edit);
    if (e.target.id === 'refresh-data') {
      delete cache[modules[currentPage]?.col];
      renderPage();
    }
  });

  $('#menu-toggle').onclick = () => $('#sidebar').classList.toggle('open');
  $('#theme-toggle').onclick = () => document.body.classList.toggle('dark');
  const notifToggle = $('#notif-toggle');
  if (notifToggle) notifToggle.onclick = openNotificationsDialog;
  $('#logout-btn').onclick = () => {
    if (guestMode) { guestMode = false; $('#auth-dialog').showModal(); return; }
    if (auth) signOut(auth);
  };

  let authMode = 'login';
  document.querySelectorAll('.auth-tab').forEach(tab => {
    tab.onclick = () => {
      authMode = tab.dataset.authMode;
      document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t === tab));
      const isReg = authMode === 'register';
      $('#auth-name-wrap').classList.toggle('hidden', !isReg);
      $('#reg-name').required = isReg;
      $('#auth-heading').textContent = isReg ? 'Create Customer Account' : 'Welcome back';
      $('#auth-subtext').textContent = isReg ? 'Register to place orders, track deliveries and view receipts.' : 'Sign in to manage your business workspace or track orders.';
      $('#auth-submit-btn').textContent = isReg ? 'Create Account' : 'Sign in';
    };
  });

  $('#forgot-password-btn').onclick = async () => {
    const email = $('#login-email').value.trim();
    if (!email) { $('#auth-message').textContent = 'Enter your email address above first, then click Forgot password.'; return; }
    try {
      await sendPasswordResetEmail(auth, email);
      $('#auth-message').textContent = 'Password reset link sent to ' + email;
    } catch (err) { $('#auth-message').textContent = err.message; }
  };

  $('#browse-store-btn').onclick = () => {
    guestMode = true;
    currentRole = 'guest';
    $('#auth-dialog').close();
    $('#user-name').textContent = 'Guest Shopper';
    $('#user-role').textContent = 'Online Store';
    $('#logout-btn').textContent = 'Sign in';
    applyRoleNav();
    showPage('store');
  };

  $('#login-form').onsubmit = async e => {
    e.preventDefault();
    const email = $('#login-email').value.trim();
    const pass = $('#login-password').value;
    try {
      if (authMode === 'register') {
        const name = $('#reg-name').value.trim();
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        await setDoc(doc(db, 'users', cred.user.uid), {
          displayName: name,
          email,
          role: 'customer',
          active: true,
          createdAt: serverTimestamp()
        });
        toast('Customer account created.');
      } else {
        await signInWithEmailAndPassword(auth, email, pass);
      }
    } catch (err) {
      $('#auth-message').textContent = err.message;
    }
  };
}

async function initialiseUser(user) {
  guestMode = false;
  currentUser = user;
  cache = {};
  const profile = await getDoc(doc(db, 'users', user.uid)).catch(() => null);
  if (!profile || !profile.exists() || profile.data().active === false) {
    currentRole = 'customer';
    $('#user-name').textContent = user.email || 'User';
    $('#user-role').textContent = 'Inactive / Unassigned';
    $('#auth-dialog').close();
    $('#logout-btn').textContent = 'Sign out';
    applyRoleNav();
    showPage('store');
    toast('Your account has no active staff profile yet. Contact the administrator.', true);
    return;
  }
  currentRole = normRole(profile.data().role || 'customer');
  const displayName = profile.data().displayName || user.email || 'User';
  $('#user-name').textContent = displayName;
  $('#user-role').textContent = profile.data().role || currentRole;
  const av = $('#user-avatar');
  if (av) av.textContent = displayName.slice(0, 2).toUpperCase();
  $('#logout-btn').textContent = 'Sign out';
  $('#auth-dialog').close();
  $('#connection-label').textContent = navigator.onLine ? 'Connected' : 'Offline';
  applyRoleNav();
  showPage(currentRole === 'customer' ? 'store' : 'overview');
  computeAlerts();
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (nw) nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('A new version of the app is ready. Refresh to update.');
        });
      });
    }).catch(console.warn);
  });
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = $('#install-pwa-btn');
  if (btn) {
    btn.classList.remove('hidden');
    btn.onclick = async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      btn.classList.add('hidden');
    };
  }
});

window.addEventListener('online', () => $('#connection-label').textContent = 'Connected');
window.addEventListener('offline', () => $('#connection-label').textContent = 'Offline');
fmtDate();
bindUI();

if (!configured) {
  $('#auth-dialog').showModal();
  $('#auth-message').textContent = 'Setup required: create a Firebase project on the free Spark plan, add a Web App, then configure src/firebase-config.js.';
  $('#login-form').onsubmit = e => { e.preventDefault(); toast('Configure Firebase before signing in.', true); };
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  onAuthStateChanged(auth, user => {
    if (user) initialiseUser(user);
    else if (!guestMode) $('#auth-dialog').showModal();
  });
}
