// ============================================================
//  PharmTrack  —  Backend
//  Student : Atishay Jain  |  Roll No : 1024170358
//
//  Setup:
//    npm init -y
//    npm install express mysql2 cors
//    node server.js
//    → open http://localhost:3000
// ============================================================

const express = require('express');
const mysql   = require('mysql2');
const cors    = require('cors');

const app  = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));   // serves index.html from same folder

// ── MySQL connection ──────────────────────────────────────
const db = mysql.createConnection({
    host:     'localhost',
    user:     'root',       // ← change to your MySQL username
    password: '1234',           // ← change to your MySQL password
    database: 'pharmtrack_db'
});

db.connect(err => {
    if (err) { console.error('❌ MySQL error:', err.message); process.exit(1); }
    console.log('✅  MySQL connected  —  pharmtrack_db');
    console.log(`🚀  Server → http://localhost:${PORT}`);
});

// ── Invoice number generator ──────────────────────────────
function makeInvoiceNo() {
    const d    = new Date();
    const date = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `INV-${date}-${rand}`;
}

// ════════════════════════════════════════════════════════════
//  MEDICINES ROUTES
// ════════════════════════════════════════════════════════════

// GET /medicines  →  SELECT * FROM Medicines
app.get('/medicines', (req, res) => {
    const q = req.query.q ? `%${req.query.q}%` : '%';
    db.query(
        'SELECT * FROM Medicines WHERE name LIKE ? ORDER BY id DESC',
        [q],
        (err, rows) => err
            ? res.status(500).json({ error: err.message })
            : res.json(rows)
    );
});

// POST /medicines/add  →  INSERT INTO Medicines
app.post('/medicines/add', (req, res) => {
    const { name, category, price, stock } = req.body;
    if (!name || price == null || stock == null)
        return res.status(400).json({ error: 'name, price and stock are required.' });
    if (price < 0 || stock < 0)
        return res.status(400).json({ error: 'price and stock cannot be negative.' });

    db.query(
        'INSERT INTO Medicines (name, category, price, stock) VALUES (?, ?, ?, ?)',
        [name.trim(), category || 'General', parseFloat(price), parseInt(stock)],
        (err, result) => err
            ? res.status(500).json({ error: err.message })
            : res.json({ message: `"${name}" added.`, id: result.insertId })
    );
});

// PUT /medicines/restock/:id  →  UPDATE ... SET stock = stock + ?
app.put('/medicines/restock/:id', (req, res) => {
    const qty = parseInt(req.body.qty) || 10;
    db.query(
        'UPDATE Medicines SET stock = stock + ? WHERE id = ?',
        [qty, req.params.id],
        (err, result) => {
            if (err) return res.status(500).json({ error: err.message });
            if (!result.affectedRows) return res.status(404).json({ error: 'Not found.' });
            res.json({ message: `+${qty} units added.` });
        }
    );
});

// PUT /medicines/sell/:id  →  UPDATE ... SET stock = stock - 1
app.put('/medicines/sell/:id', (req, res) => {
    const qty = parseInt(req.body.qty) || 1;
    db.query(
        'UPDATE Medicines SET stock = stock - ? WHERE id = ? AND stock >= ?',
        [qty, req.params.id, qty],
        (err, result) => {
            if (err) return res.status(500).json({ error: err.message });
            if (!result.affectedRows) return res.status(400).json({ error: 'Out of stock or not found.' });
            res.json({ message: `Sold ${qty} unit(s).` });
        }
    );
});

// ════════════════════════════════════════════════════════════
//  BILLING ROUTES
// ════════════════════════════════════════════════════════════

/*
  POST /billing/generate
  Body: {
    patient_name, patient_phone, payment_mode, discount_pct,
    items: [ { medicine_id, quantity } ]
  }

  Flow:
    1. Validate each item has enough stock
    2. INSERT into Sales  (header)
    3. INSERT each item into Sales_Items
       → TRIGGER fires: decrements stock automatically
    4. Return full invoice
*/
app.post('/billing/generate', (req, res) => {
    const {
        patient_name  = 'Walk-in',
        patient_phone = '',
        payment_mode  = 'CASH',
        discount_pct  = 0,
        items         = []
    } = req.body;

    if (!items.length)
        return res.status(400).json({ error: 'Cart is empty.' });

    // Step 1 — fetch medicines and validate stock
    const ids = items.map(i => i.medicine_id);
    db.query(
        'SELECT * FROM Medicines WHERE id IN (?)',
        [ids],
        (err, medicines) => {
            if (err) return res.status(500).json({ error: err.message });

            // Map by id for quick lookup
            const medMap = {};
            medicines.forEach(m => medMap[m.id] = m);

            // Validate
            for (const item of items) {
                const med = medMap[item.medicine_id];
                if (!med) return res.status(400).json({ error: `Medicine id ${item.medicine_id} not found.` });
                if (med.stock === 0) return res.status(422).json({ error: `"${med.name}" is out of stock.` });
                if (med.stock < item.quantity) return res.status(422).json({ error: `"${med.name}" only has ${med.stock} unit(s) left.` });
            }

            // Step 2 — calculate totals
            let subtotal = 0;
            const lineItems = items.map(item => {
                const med        = medMap[item.medicine_id];
                const line_total = parseFloat((med.price * item.quantity).toFixed(2));
                subtotal        += line_total;
                return { ...item, med, line_total };
            });
            const discount_amt = parseFloat((subtotal * (discount_pct / 100)).toFixed(2));
            const grand_total  = parseFloat((subtotal - discount_amt).toFixed(2));
            const invoice_no   = makeInvoiceNo();

            // Step 3 — INSERT Sales header
            db.query(
                `INSERT INTO Sales (invoice_no, patient_name, patient_phone, payment_mode,
                                    subtotal, discount_amt, grand_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [invoice_no, patient_name, patient_phone, payment_mode,
                 subtotal, discount_amt, grand_total],
                (err2, saleResult) => {
                    if (err2) return res.status(500).json({ error: err2.message });
                    const sale_id = saleResult.insertId;

                    // Step 4 — INSERT Sales_Items (trigger fires per row)
                    const rows = lineItems.map(i => [
                        sale_id, i.medicine_id, i.med.name,
                        i.med.price, i.quantity, i.line_total
                    ]);

                    db.query(
                        `INSERT INTO Sales_Items
                           (sale_id, medicine_id, medicine_name, unit_price, quantity, line_total)
                         VALUES ?`,
                        [rows],
                        (err3) => {
                            if (err3) return res.status(500).json({ error: err3.message });

                            // Return full invoice for receipt display
                            res.json({
                                message: 'Invoice generated.',
                                invoice: {
                                    id: sale_id, invoice_no, patient_name, patient_phone,
                                    payment_mode, subtotal, discount_amt, grand_total,
                                    sale_date: new Date().toLocaleString('en-IN'),
                                    items: lineItems.map(i => ({
                                        medicine_name: i.med.name,
                                        unit_price:    i.med.price,
                                        quantity:      i.quantity,
                                        line_total:    i.line_total
                                    }))
                                }
                            });
                        }
                    );
                }
            );
        }
    );
});

// GET /billing/invoices  →  list all invoices with item count
app.get('/billing/invoices', (req, res) => {
    db.query(
        `SELECT s.*, COUNT(si.id) AS item_count
           FROM Sales s
           LEFT JOIN Sales_Items si ON si.sale_id = s.id
          GROUP BY s.id
          ORDER BY s.id DESC
          LIMIT 50`,
        (err, rows) => err ? res.status(500).json({ error: err.message }) : res.json(rows)
    );
});

// GET /billing/invoices/:id  →  single invoice with all items
app.get('/billing/invoices/:id', (req, res) => {
    db.query('SELECT * FROM Sales WHERE id = ?', [req.params.id], (err, sales) => {
        if (err || !sales.length) return res.status(404).json({ error: 'Invoice not found.' });
        db.query(
            'SELECT * FROM Sales_Items WHERE sale_id = ?', [req.params.id],
            (err2, items) => err2
                ? res.status(500).json({ error: err2.message })
                : res.json({ ...sales[0], items })
        );
    });
});

app.listen(PORT);
