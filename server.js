const express = require('express');
const cors = require('cors');
const path = require('path');
const { run, get, all, initDB } = require('./database');

const app = express();
const PORT = process.env.PORT || 4000;
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ==========================================
// 1. تسجيل الدخول وإدارة المستخدمين
// ==========================================
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await get(
      `SELECT id, name, username, role FROM users WHERE username = ? AND password = ?`,
      [username, password]
    );
    if (!user) {
      return res.status(401).json({ error: 'اسم المستخدم أو كلمة السر غير صحيحة' });
    }
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/users', async (req, res) => {
  try {
    const users = await all(`SELECT id, name, username, role FROM users`);
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:id', async (req, res) => {
  try {
    const { name, username, password } = req.body;
    if (password && password.trim() !== '') {
      await run(`UPDATE users SET name = ?, username = ?, password = ? WHERE id = ?`, [
        name,
        username,
        password,
        req.params.id,
      ]);
    } else {
      await run(`UPDATE users SET name = ?, username = ? WHERE id = ?`, [
        name,
        username,
        req.params.id,
      ]);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. إدارة الترابيزات
// ==========================================
app.get('/api/tables', async (req, res) => {
  try {
    const tables = await all(`SELECT * FROM tables ORDER BY id ASC`);
    const formatted = tables.map((t) => ({
      ...t,
      current_order: JSON.parse(t.current_order_json || '[]'),
    }));
    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tables', async (req, res) => {
  try {
    const { name } = req.body;
    const result = await run(`INSERT INTO tables (name) VALUES (?)`, [name]);
    res.json({ id: result.id, name, status: 'free', current_order: [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/tables/:id/order', async (req, res) => {
  try {
    const { items } = req.body;
    const isOccupied = items && items.length > 0;
    const status = isOccupied ? 'occupied' : 'free';
    const openedAt = isOccupied ? new Date().toISOString() : null;

    const existing = await get(`SELECT opened_at FROM tables WHERE id = ?`, [req.params.id]);
    const finalOpenedAt = isOccupied ? existing?.opened_at || openedAt : null;

    await run(
      `UPDATE tables SET status = ?, current_order_json = ?, opened_at = ? WHERE id = ?`,
      [status, JSON.stringify(items || []), finalOpenedAt, req.params.id]
    );
    res.json({ success: true, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/tables/:id', async (req, res) => {
  try {
    await run(`DELETE FROM tables WHERE id = ?`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. إدارة المخزون والخامات
// ==========================================
app.get('/api/inventory', async (req, res) => {
  try {
    const items = await all(`SELECT * FROM inventory ORDER BY name ASC`);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory', async (req, res) => {
  try {
    const { name, unit, stock, cost_per_unit, min_alert } = req.body;
    const result = await run(
      `INSERT INTO inventory (name, unit, stock, cost_per_unit, min_alert) VALUES (?, ?, ?, ?, ?)`,
      [name, unit, Number(stock) || 0, Number(cost_per_unit) || 0, Number(min_alert) || 0]
    );
    if (Number(stock) > 0) {
      await run(
        `INSERT INTO inventory_logs (inventory_id, inventory_name, change_qty, reason) VALUES (?, ?, ?, ?)`,
        [result.id, name, Number(stock), 'رصيد افتتاحي']
      );
    }
    res.json({ id: result.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/inventory/:id', async (req, res) => {
  try {
    const { name, unit, stock, cost_per_unit, min_alert } = req.body;
    await run(
      `UPDATE inventory SET name = ?, unit = ?, stock = ?, cost_per_unit = ?, min_alert = ? WHERE id = ?`,
      [name, unit, Number(stock), Number(cost_per_unit), Number(min_alert), req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/inventory/:id/restock', async (req, res) => {
  try {
    const { qty, reason } = req.body;
    const item = await get(`SELECT * FROM inventory WHERE id = ?`, [req.params.id]);
    if (!item) return res.status(404).json({ error: 'الخامة غير موجودة' });

    const newStock = Number(item.stock) + Number(qty);
    await run(`UPDATE inventory SET stock = ? WHERE id = ?`, [newStock, req.params.id]);
    await run(
      `INSERT INTO inventory_logs (inventory_id, inventory_name, change_qty, reason) VALUES (?, ?, ?, ?)`,
      [item.id, item.name, Number(qty), reason || 'توريد مخزون']
    );
    res.json({ success: true, stock: newStock });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/inventory/:id', async (req, res) => {
  try {
    await run(`DELETE FROM inventory WHERE id = ?`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/inventory/logs', async (req, res) => {
  try {
    const logs = await all(`SELECT * FROM inventory_logs ORDER BY id DESC LIMIT 100`);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 4. إدارة المنيو والمقادير (BOM)
// ==========================================
app.get('/api/products', async (req, res) => {
  try {
    const products = await all(`SELECT * FROM products ORDER BY category, name`);
    const recipes = await all(`
      SELECT r.product_id, r.inventory_id, r.qty_used, i.name as inventory_name, i.unit, i.cost_per_unit
      FROM recipes r
      JOIN inventory i ON r.inventory_id = i.id
    `);

    const formatted = products.map((p) => {
      const prodRecipes = recipes.filter((r) => r.product_id === p.id);
      const unit_cost = prodRecipes.reduce(
        (sum, r) => sum + Number(r.qty_used) * Number(r.cost_per_unit),
        0
      );
      return {
        ...p,
        recipes: prodRecipes,
        unit_cost: Number(unit_cost.toFixed(2)),
      };
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/products', async (req, res) => {
  try {
    const { name, category, price, recipes } = req.body;
    const result = await run(
      `INSERT INTO products (name, category, price) VALUES (?, ?, ?)`,
      [name, category, Number(price)]
    );

    if (Array.isArray(recipes)) {
      for (const r of recipes) {
        if (r.inventory_id && Number(r.qty_used) > 0) {
          await run(
            `INSERT INTO recipes (product_id, inventory_id, qty_used) VALUES (?, ?, ?)`,
            [result.id, r.inventory_id, Number(r.qty_used)]
          );
        }
      }
    }

    res.json({ id: result.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/products/:id', async (req, res) => {
  try {
    const { name, category, price, recipes } = req.body;
    await run(`UPDATE products SET name = ?, category = ?, price = ? WHERE id = ?`, [
      name,
      category,
      Number(price),
      req.params.id,
    ]);

    await run(`DELETE FROM recipes WHERE product_id = ?`, [req.params.id]);
    if (Array.isArray(recipes)) {
      for (const r of recipes) {
        if (r.inventory_id && Number(r.qty_used) > 0) {
          await run(
            `INSERT INTO recipes (product_id, inventory_id, qty_used) VALUES (?, ?, ?)`,
            [req.params.id, r.inventory_id, Number(r.qty_used)]
          );
        }
      }
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/products/:id', async (req, res) => {
  try {
    await run(`DELETE FROM products WHERE id = ?`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 5. الفواتير والبيع + السحب التلقائي من المخزون
// ==========================================
app.get('/api/orders', async (req, res) => {
  try {
    const orders = await all(`SELECT * FROM orders ORDER BY id DESC LIMIT 200`);
    const formatted = orders.map((o) => ({
      ...o,
      items: JSON.parse(o.items_json || '[]'),
    }));
    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const {
      table_id,
      order_type,
      cashier_name,
      payment_method,
      subtotal,
      discount,
      service,
      total,
      items,
    } = req.body;

    let totalCost = 0;
    const deductions = [];

    // حساب تكلفة الخامات وتجهيز السحب التلقائي
    for (const item of items) {
      const recipes = await all(
        `SELECT r.inventory_id, r.qty_used, i.name, i.cost_per_unit
         FROM recipes r
         JOIN inventory i ON r.inventory_id = i.id
         WHERE r.product_id = ?`,
        [item.id]
      );

      for (const r of recipes) {
        const usedQty = Number(r.qty_used) * Number(item.qty);
        totalCost += usedQty * Number(r.cost_per_unit);
        deductions.push({
          inventory_id: r.inventory_id,
          name: r.name,
          usedQty,
        });
      }
    }

    totalCost = Number(totalCost.toFixed(2));
    const netProfit = Number((Number(total) - totalCost).toFixed(2));

    // حفظ الفاتورة
    const orderResult = await run(
      `INSERT INTO orders (order_type, cashier_name, payment_method, subtotal, discount, service, total, total_cost, net_profit, items_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        order_type || 'تيك أواي',
        cashier_name || 'الكاشير',
        payment_method || 'cash',
        Number(subtotal),
        Number(discount) || 0,
        Number(service) || 0,
        Number(total),
        totalCost,
        netProfit,
        JSON.stringify(items),
      ]
    );

    const orderId = orderResult.id;

    // تنفيذ الخصم الفعلي من المخزون وتسجيل الحركة
    for (const d of deductions) {
      await run(`UPDATE inventory SET stock = stock - ? WHERE id = ?`, [
        d.usedQty,
        d.inventory_id,
      ]);
      await run(
        `INSERT INTO inventory_logs (inventory_id, inventory_name, change_qty, reason) VALUES (?, ?, ?, ?)`,
        [d.inventory_id, d.name, -d.usedQty, `فاتورة #${orderId}`]
      );
    }

    // لو الطلب كان على ترابيزة، نفضيها
    if (table_id) {
      await run(
        `UPDATE tables SET status = 'free', current_order_json = '[]', opened_at = NULL WHERE id = ?`,
        [table_id]
      );
    }

    res.json({ id: orderId, total, total_cost: totalCost, net_profit: netProfit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 6. المصروفات اليومية
// ==========================================
app.get('/api/expenses', async (req, res) => {
  try {
    const expenses = await all(`SELECT * FROM expenses ORDER BY id DESC`);
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/expenses', async (req, res) => {
  try {
    const { title, amount, created_by } = req.body;
    const result = await run(
      `INSERT INTO expenses (title, amount, created_by) VALUES (?, ?, ?)`,
      [title, Number(amount), created_by || 'المدير']
    );
    res.json({ id: result.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/expenses/:id', async (req, res) => {
  try {
    await run(`DELETE FROM expenses WHERE id = ?`, [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 7. ملخص الأرباح والتقارير
// ==========================================
app.get('/api/reports/summary', async (req, res) => {
  try {
    const sales = await get(`
      SELECT 
        COUNT(*) as orders_count,
        COALESCE(SUM(total), 0) as total_revenue,
        COALESCE(SUM(total_cost), 0) as total_cogs,
        COALESCE(SUM(net_profit), 0) as gross_profit
      FROM orders
    `);

    const exp = await get(`SELECT COALESCE(SUM(amount), 0) as total_expenses FROM expenses`);
    const lowStock = await all(`SELECT * FROM inventory WHERE stock <= min_alert`);

    const netProfitAfterExpenses = Number(
      (sales.gross_profit - exp.total_expenses).toFixed(2)
    );

    res.json({
      orders_count: sales.orders_count,
      total_revenue: Number(sales.total_revenue.toFixed(2)),
      total_cogs: Number(sales.total_cogs.toFixed(2)),
      total_expenses: Number(exp.total_expenses.toFixed(2)),
      net_profit: netProfitAfterExpenses,
      low_stock_count: lowStock.length,
      low_stock_items: lowStock,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// تشغيل السيرفر بعد تهيئة الداتابيز
initDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`🚀 السيرفر شغال على: http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ خطأ في تشغيل قاعدة البيانات:', err);
  });