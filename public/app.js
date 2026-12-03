const API = '/api';
let currentUser = null;
let tables = [];
let products = [];
let inventory = [];
let selectedCategory = 'شاي وأعشاب';
let activeTable = null; // null = تيك أواي
let cart = [];

// ==========================================
// دوال مساعدة للاتصال بالسيرفر
// ==========================================
async function apiFetch(url, options = {}) {
  const res = await fetch(API + url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}

// ==========================================
// 1. تسجيل الدخول والخروج
// ==========================================
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value.trim();
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');

  try {
    currentUser = await apiFetch('/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');
    document.getElementById('user-badge').textContent = `${currentUser.name} (${currentUser.role === 'admin' ? 'مدير' : 'كاشير'})`;

    document.querySelectorAll('.admin-only').forEach((el) => {
      el.classList.toggle('hidden', currentUser.role !== 'admin');
    });

    await loadAllData();
    switchTab('tables');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('logout-btn').addEventListener('click', () => {
  currentUser = null;
  cart = [];
  activeTable = null;
  document.getElementById('login-username').value = '';
  document.getElementById('login-password').value = '';
  document.getElementById('app-screen').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
});

// التنقل بين التبويبات
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

async function switchTab(tabName) {
  document.querySelectorAll('.tab-section').forEach((s) => s.classList.add('hidden'));
  document.getElementById(`tab-${tabName}`).classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('tab-active', b.dataset.tab === tabName);
  });

  if (tabName === 'tables') await loadTables();
  if (tabName === 'pos') await loadProducts();
  if (tabName === 'orders') await loadOrders();
  if (tabName === 'inventory') await loadInventory();
  if (tabName === 'menu') {
    await loadInventory();
    await loadProducts();
  }
  if (tabName === 'reports') await loadReports();
  if (tabName === 'settings') await loadUsers();
}

async function loadAllData() {
  await Promise.all([loadTables(), loadProducts(), loadInventory()]);
}

// ==========================================
// 2. الترابيزات
// ==========================================
async function loadTables() {
  tables = await apiFetch('/tables');
  const grid = document.getElementById('tables-grid');
  if (tables.length === 0) {
    grid.innerHTML = `<p class="col-span-full text-slate-400 text-center py-8">لا توجد ترابيزات بعد. أضف ترابيزات من الأعلى.</p>`;
    return;
  }

  grid.innerHTML = tables
    .map((t) => {
      const occupied = t.status === 'occupied';
      const total = t.current_order.reduce((s, i) => s + i.price * i.qty, 0);
      return `
        <div class="relative bg-slate-900 border ${occupied ? 'border-amber-500' : 'border-slate-800'} rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div class="cursor-pointer" onclick="openTable(${t.id})">
            <div class="flex justify-between items-center">
              <span class="font-bold text-lg">${t.name}</span>
              <span class="w-3 h-3 rounded-full ${occupied ? 'bg-amber-400' : 'bg-emerald-500'}"></span>
            </div>
            <p class="text-xs mt-2 ${occupied ? 'text-amber-400 font-bold' : 'text-slate-400'}">
              ${occupied ? `مشغولة • ${total} ج.م` : 'متاحة'}
            </p>
          </div>
          ${
            currentUser?.role === 'admin' && !occupied
              ? `<button onclick="deleteTable(${t.id})" class="text-xs text-red-400 hover:underline self-end">حذف</button>`
              : ''
          }
        </div>
      `;
    })
    .join('');
}

async function addTable() {
  const input = document.getElementById('new-table-name');
  const name = input.value.trim();
  if (!name) return;
  await apiFetch('/tables', { method: 'POST', body: JSON.stringify({ name }) });
  input.value = '';
  await loadTables();
}

async function deleteTable(id) {
  if (!confirm('حذف هذه الترابيزة؟')) return;
  await apiFetch(`/tables/${id}`, { method: 'DELETE' });
  await loadTables();
}

function openTakeaway() {
  activeTable = null;
  cart = [];
  document.getElementById('cart-title').textContent = 'طلب تيك أواي';
  document.getElementById('save-table-btn').classList.add('hidden');
  renderCart();
  switchTab('pos');
}

function openTable(tableId) {
  activeTable = tables.find((t) => t.id === tableId);
  cart = activeTable.current_order ? JSON.parse(JSON.stringify(activeTable.current_order)) : [];
  document.getElementById('cart-title').textContent = activeTable.name;
  document.getElementById('save-table-btn').classList.remove('hidden');
  renderCart();
  switchTab('pos');
}

// ==========================================
// 3. الكاشير (POS)
// ==========================================
async function loadProducts() {
  products = await apiFetch('/products');
  renderPOSCategories();
  renderPOSProducts();
  renderMenuTable();
}

function renderPOSCategories() {
  const priorityOrder = [
    'شاي وأعشاب',
    'قهوة ساخنة',
    'قهوة مثلجة',
    'سموثي',
    'فرابيه',
    'ميلك شيك',
    'عصائر فريش',
    'موهيتو وصودا',
    'حلويات ووافل',
    'إضافات',
  ];

  const existingCats = [...new Set(products.map((p) => p.category))];
  existingCats.sort((a, b) => {
    const idxA = priorityOrder.indexOf(a);
    const idxB = priorityOrder.indexOf(b);
    if (idxA === -1 && idxB === -1) return a.localeCompare(b, 'ar');
    if (idxA === -1) return 1;
    if (idxB === -1) return -1;
    return idxA - idxB;
  });

  const cats = [...existingCats, 'الكل'];
  if (!cats.includes(selectedCategory)) {
    selectedCategory = cats[0] || 'الكل';
  }

  document.getElementById('pos-categories').innerHTML = cats
    .map(
      (c) => `
      <button onclick="selectedCategory='${c}'; renderPOSCategories(); renderPOSProducts();"
        class="flex-1 text-center whitespace-nowrap px-1.5 py-1.5 rounded-lg text-[11px] transition ${
          selectedCategory === c
            ? 'bg-amber-500 text-slate-950 font-bold'
            : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
        }">
        ${c}
      </button>`
    )
    .join('');
}

function renderPOSProducts() {
  const search = document.getElementById('pos-search').value.trim().toLowerCase();
  const filtered = products.filter(
    (p) =>
      (selectedCategory === 'الكل' || p.category === selectedCategory) &&
      p.name.toLowerCase().includes(search)
  );

  const container = document.getElementById('pos-products');
  if (filtered.length === 0) {
    container.innerHTML = `<p class="col-span-full text-slate-400 text-center py-8">لا توجد أصناف.</p>`;
    return;
  }

  container.innerHTML = filtered
    .map(
      (p) => `
      <button onclick="addToCart(${p.id})"
        class="bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl p-3 text-right transition flex flex-col justify-between">
        <span class="font-bold text-sm">${p.name}</span>
        <span class="text-amber-400 font-extrabold text-sm mt-2">${p.price} ج.م</span>
      </button>`
    )
    .join('');
}

function addToCart(productId) {
  const prod = products.find((p) => p.id === productId);
  if (!prod) return;
  const existing = cart.find((i) => i.id === productId);
  if (existing) existing.qty += 1;
  else cart.push({ id: prod.id, name: prod.name, price: prod.price, qty: 1 });
  renderCart();
}

function changeQty(productId, delta) {
  const item = cart.find((i) => i.id === productId);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) cart = cart.filter((i) => i.id !== productId);
  renderCart();
}

function clearCart() {
  cart = [];
  renderCart();
}

function renderCart() {
  const container = document.getElementById('cart-items');
  if (cart.length === 0) {
    container.innerHTML = `<p class="text-slate-500 text-center py-6 text-sm">السلة فارغة</p>`;
  } else {
    container.innerHTML = cart
      .map(
        (i) => `
        <div class="flex justify-between items-center bg-slate-800/70 rounded-xl p-2 text-sm">
          <div>
            <p class="font-bold">${i.name}</p>
            <p class="text-xs text-slate-400">${i.price} × ${i.qty} = ${i.price * i.qty} ج.م</p>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="changeQty(${i.id}, -1)" class="w-7 h-7 bg-slate-700 rounded-lg font-bold">-</button>
            <span>${i.qty}</span>
            <button onclick="changeQty(${i.id}, 1)" class="w-7 h-7 bg-amber-500 text-slate-950 rounded-lg font-bold">+</button>
          </div>
        </div>`
      )
      .join('');
  }
  updateCartTotals();
}

function updateCartTotals() {
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const discount = Number(document.getElementById('cart-discount').value) || 0;
  const service = Number(document.getElementById('cart-service').value) || 0;
  const total = Math.max(0, subtotal - discount + service);

  document.getElementById('cart-subtotal').textContent = `${subtotal} ج.م`;
  document.getElementById('cart-total').textContent = `${total} ج.م`;
  return { subtotal, discount, service, total };
}

async function saveTableOrder() {
  if (!activeTable) return;
  await apiFetch(`/tables/${activeTable.id}/order`, {
    method: 'PUT',
    body: JSON.stringify({ items: cart }),
  });
  alert('تم حفظ الطلب على الترابيزة');
  switchTab('tables');
}

async function checkoutOrder() {
  if (cart.length === 0) return alert('السلة فارغة!');
  const { subtotal, discount, service, total } = updateCartTotals();
  const payment_method = document.getElementById('cart-payment').value;

  const payload = {
    table_id: activeTable ? activeTable.id : null,
    order_type: activeTable ? activeTable.name : 'تيك أواي',
    cashier_name: currentUser.name,
    payment_method,
    subtotal,
    discount,
    service,
    total,
    items: cart,
  };

  const res = await apiFetch('/orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  printReceipt({ ...payload, id: res.id, created_at: new Date().toLocaleString('ar-EG') });

  cart = [];
  activeTable = null;
  document.getElementById('cart-discount').value = 0;
  document.getElementById('cart-service').value = 0;
  renderCart();
  switchTab('tables');
}

function printReceipt(order) {
  const div = document.getElementById('receipt-print');
  div.innerHTML = `
    <div style="text-align:center; border-bottom:1px dashed #000; padding-bottom:6px; margin-bottom:6px;">
      <h2 style="margin:0; font-size:16px;">☕ Rova Cafe</h2>
      <p style="margin:2px 0;">فاتورة #${order.id} | ${order.order_type}</p>
      <p style="margin:2px 0;">الكاشير: ${order.cashier_name}</p>
      <p style="margin:2px 0;">${order.created_at}</p>
    </div>
    <table style="width:100%; border-collapse:collapse; margin-bottom:6px;">
      <thead>
        <tr style="border-bottom:1px solid #000;">
          <th style="text-align:right;">الصنف</th>
          <th>العدد</th>
          <th style="text-align:left;">السعر</th>
        </tr>
      </thead>
      <tbody>
        ${order.items
          .map(
            (i) => `
          <tr>
            <td>${i.name}</td>
            <td style="text-align:center;">${i.qty}</td>
            <td style="text-align:left;">${i.price * i.qty}</td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
    <div style="border-top:1px dashed #000; padding-top:6px;">
      <div style="display:flex; justify-content:space-between;"><span>المجموع:</span><span>${order.subtotal} ج.م</span></div>
      ${order.discount > 0 ? `<div style="display:flex; justify-content:space-between;"><span>خصم:</span><span>-${order.discount} ج.م</span></div>` : ''}
      ${order.service > 0 ? `<div style="display:flex; justify-content:space-between;"><span>خدمة:</span><span>${order.service} ج.م</span></div>` : ''}
      <div style="display:flex; justify-content:space-between; font-weight:bold; font-size:14px; margin-top:4px;">
        <span>الإجمالي:</span><span>${order.total} ج.م</span>
      </div>
    </div>
    <p style="text-align:center; margin-top:10px;">شكراً لزيارتكم!</p>
  `;
  window.print();
}

// ==========================================
// 4. سجل الفواتير
// ==========================================
async function loadOrders() {
  const orders = await apiFetch('/orders');
  const tbody = document.getElementById('orders-tbody');
  tbody.innerHTML = orders
    .map(
      (o) => `
      <tr>
        <td class="p-3 font-bold">#${o.id}</td>
        <td class="p-3">${o.order_type}</td>
        <td class="p-3">${o.cashier_name}</td>
        <td class="p-3">${o.payment_method}</td>
        <td class="p-3 font-bold text-amber-400">${o.total} ج.م</td>
        <td class="p-3 text-xs text-slate-400">${o.created_at}</td>
        <td class="p-3">
          <button onclick='printReceipt(${JSON.stringify(o)})' class="text-xs bg-slate-800 hover:bg-slate-700 px-3 py-1 rounded-lg">طباعة</button>
        </td>
      </tr>`
    )
    .join('');
}

// ==========================================
// 5. المخزون والخامات
// ==========================================
async function loadInventory() {
  inventory = await apiFetch('/inventory');
  const tbody = document.getElementById('inventory-tbody');
  tbody.innerHTML = inventory
    .map((item) => {
      const low = item.stock <= item.min_alert;
      return `
        <tr>
          <td class="p-3 font-bold">${item.name}</td>
          <td class="p-3">${item.stock} ${item.unit}</td>
          <td class="p-3">${item.cost_per_unit} ج.م</td>
          <td class="p-3">${item.min_alert} ${item.unit}</td>
          <td class="p-3">
            <span class="px-2 py-1 rounded-lg text-xs ${low ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'}">
              ${low ? 'نقص مخزون' : 'متوفر'}
            </span>
          </td>
          <td class="p-3 flex gap-2">
            <button onclick="restockItem(${item.id}, '${item.name}')" class="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-1 rounded-lg">+ توريد</button>
            <button onclick="deleteInventory(${item.id})" class="text-xs text-red-400 hover:underline">حذف</button>
          </td>
        </tr>`;
    })
    .join('');

  const logs = await apiFetch('/inventory/logs');
  document.getElementById('inv-logs-tbody').innerHTML = logs
    .map(
      (l) => `
      <tr>
        <td class="p-2 font-bold">${l.inventory_name}</td>
        <td class="p-2 ${l.change_qty < 0 ? 'text-red-400' : 'text-emerald-400'} font-bold">${l.change_qty > 0 ? '+' : ''}${l.change_qty}</td>
        <td class="p-2">${l.reason}</td>
        <td class="p-2 text-slate-400">${l.created_at}</td>
      </tr>`
    )
    .join('');
}

document.getElementById('inv-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await apiFetch('/inventory', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('inv-name').value.trim(),
      unit: document.getElementById('inv-unit').value.trim(),
      stock: document.getElementById('inv-stock').value,
      cost_per_unit: document.getElementById('inv-cost').value,
      min_alert: document.getElementById('inv-min').value,
    }),
  });
  e.target.reset();
  await loadInventory();
});

async function restockItem(id, name) {
  const qty = prompt(`أدخل الكمية المضافة لـ (${name}):`);
  if (!qty || isNaN(qty)) return;
  await apiFetch(`/inventory/${id}/restock`, {
    method: 'POST',
    body: JSON.stringify({ qty: Number(qty), reason: 'توريد مخزون' }),
  });
  await loadInventory();
}

async function deleteInventory(id) {
  if (!confirm('حذف هذه الخامة؟')) return;
  await apiFetch(`/inventory/${id}`, { method: 'DELETE' });
  await loadInventory();
}

// ==========================================
// 6. المنيو والمقادير (BOM)
// ==========================================
function addRecipeRow() {
  const container = document.getElementById('recipe-rows');
  const options = inventory
    .map((i) => `<option value="${i.id}">${i.name} (${i.unit})</option>`)
    .join('');
  const row = document.createElement('div');
  row.className = 'recipe-row flex gap-2 items-center';
  row.innerHTML = `
    <select class="rec-inv flex-1 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-sm">${options}</select>
    <input type="number" step="any" placeholder="الكمية المستخدمة" class="rec-qty w-36 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-sm" />
    <button type="button" onclick="this.parentElement.remove()" class="text-red-400 text-xs px-2">✕</button>
  `;
  container.appendChild(row);
}

document.getElementById('prod-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const recipes = [];
  document.querySelectorAll('.recipe-row').forEach((row) => {
    const invId = row.querySelector('.rec-inv').value;
    const qty = Number(row.querySelector('.rec-qty').value);
    if (invId && qty > 0) recipes.push({ inventory_id: Number(invId), qty_used: qty });
  });

  await apiFetch('/products', {
    method: 'POST',
    body: JSON.stringify({
      name: document.getElementById('prod-name').value.trim(),
      category: document.getElementById('prod-cat').value.trim(),
      price: document.getElementById('prod-price').value,
      recipes,
    }),
  });
  e.target.reset();
  document.getElementById('recipe-rows').innerHTML = '';
  await loadProducts();
});

function renderMenuTable() {
  const tbody = document.getElementById('menu-tbody');
  tbody.innerHTML = products
    .map((p) => {
      const profit = (p.price - p.unit_cost).toFixed(2);
      const recText = p.recipes.map((r) => `${r.inventory_name}: ${r.qty_used} ${r.unit}`).join(' ، ') || '—';
      return `
        <tr>
          <td class="p-3 font-bold">${p.name}</td>
          <td class="p-3">${p.category}</td>
          <td class="p-3 text-amber-400 font-bold">${p.price} ج.م</td>
          <td class="p-3 text-orange-400">${p.unit_cost} ج.م</td>
          <td class="p-3 text-emerald-400 font-bold">${profit} ج.م</td>
          <td class="p-3 text-xs text-slate-400">${recText}</td>
          <td class="p-3"><button onclick="deleteProduct(${p.id})" class="text-xs text-red-400 hover:underline">حذف</button></td>
        </tr>`;
    })
    .join('');
}

async function deleteProduct(id) {
  if (!confirm('حذف هذا الصنف؟')) return;
  await apiFetch(`/products/${id}`, { method: 'DELETE' });
  await loadProducts();
}

// ==========================================
// 7. الأرباح والمصروفات
// ==========================================
async function loadReports() {
  const summary = await apiFetch('/reports/summary');
  document.getElementById('rep-orders').textContent = summary.orders_count;
  document.getElementById('rep-revenue').textContent = `${summary.total_revenue} ج.م`;
  document.getElementById('rep-cogs').textContent = `${summary.total_cogs} ج.م`;
  document.getElementById('rep-expenses').textContent = `${summary.total_expenses} ج.م`;
  document.getElementById('rep-profit').textContent = `${summary.net_profit} ج.م`;

  const expenses = await apiFetch('/expenses');
  document.getElementById('expenses-tbody').innerHTML = expenses
    .map(
      (ex) => `
      <tr>
        <td class="p-2 font-bold">${ex.title}</td>
        <td class="p-2 text-red-400 font-bold">${ex.amount} ج.م</td>
        <td class="p-2">${ex.created_by}</td>
        <td class="p-2 text-xs text-slate-400">${ex.created_at}</td>
        <td class="p-2"><button onclick="deleteExpense(${ex.id})" class="text-xs text-red-400 hover:underline">حذف</button></td>
      </tr>`
    )
    .join('');
}

document.getElementById('exp-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await apiFetch('/expenses', {
    method: 'POST',
    body: JSON.stringify({
      title: document.getElementById('exp-title').value.trim(),
      amount: document.getElementById('exp-amount').value,
      created_by: currentUser.name,
    }),
  });
  e.target.reset();
  await loadReports();
});

async function deleteExpense(id) {
  await apiFetch(`/expenses/${id}`, { method: 'DELETE' });
  await loadReports();
}

// ==========================================
// 8. الإعدادات (إدارة الحسابات)
// ==========================================
async function loadUsers() {
  const users = await apiFetch('/users');
  document.getElementById('users-list').innerHTML = users
    .map(
      (u) => `
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <p class="font-bold text-amber-400">${u.role === 'admin' ? 'حساب المدير' : 'حساب الكاشير'}</p>
        <input id="u-name-${u.id}" value="${u.name}" placeholder="الاسم" class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm" />
        <input id="u-user-${u.id}" value="${u.username}" placeholder="اسم المستخدم" class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm" />
        <input id="u-pass-${u.id}" type="password" placeholder="كلمة سر جديدة (اتركها فارغة لعدم التغيير)" class="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm" />
        <button onclick="updateUser(${u.id})" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2 rounded-xl text-sm">حفظ التعديل</button>
      </div>`
    )
    .join('');
}

async function updateUser(id) {
  await apiFetch(`/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: document.getElementById(`u-name-${id}`).value.trim(),
      username: document.getElementById(`u-user-${id}`).value.trim(),
      password: document.getElementById(`u-pass-${id}`).value.trim(),
    }),
  });
  alert('تم تحديث بيانات الحساب بنجاح');
}