const path = require("path");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;

// change these before you put the site online
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const SESSION_SECRET = process.env.SESSION_SECRET || "asil-secret-change-me";
const isOnline = process.env.NODE_ENV === "production";

// do not let the site go online with the default passwords
if (isOnline && (!process.env.ADMIN_PASSWORD || !process.env.SESSION_SECRET)) {
  console.error("Set ADMIN_PASSWORD and SESSION_SECRET before running in production.");
  process.exit(1);
}

const SIZES = ["S", "M", "L", "XL", "XXL"];
const PAYMENTS = ["Cash on Delivery", "Bank Transfer"];
const STATUSES = ["Received", "Packing", "On the way", "Delivered", "Cancelled"];

// hosts put the site behind a proxy, this lets the login cookie work over https
if (isOnline) app.set("trust proxy", 1);

app.use(express.json());
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000, // stay logged in for 7 days
    httpOnly: true,
    sameSite: "lax",
    secure: isOnline
  }
}));
app.use(express.static(path.join(__dirname, "public")));


// ---------- helpers ----------

function cleanPhone(phone) {
  return String(phone || "").replace(/[\s-]/g, "");
}

function requireLogin(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Please log in first." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.get("x-admin-password") !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Wrong admin password." });
  }
  next();
}

// adds the list of items to each order
function addItems(orders) {
  const getItems = db.prepare("SELECT name, size, price FROM order_items WHERE order_id = ?");
  orders.forEach(function (order) {
    order.items = getItems.all(order.id);
  });
  return orders;
}


// ---------- accounts ----------

app.post("/api/register", function (req, res) {
  const firstName = String(req.body.firstName || "").trim();
  const lastName = String(req.body.lastName || "").trim();
  const phone = cleanPhone(req.body.phone);
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  if (!firstName || !lastName || !phone || !email || !password) {
    return res.status(400).json({ error: "Please fill in every field." });
  }
  if (!/^[^\s@]+@gmail\.com$/.test(email)) {
    return res.status(400).json({ error: "Please enter a valid Gmail address (@gmail.com)." });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }

  const taken = db.prepare("SELECT id FROM users WHERE email = ? OR phone = ?").get(email, phone);
  if (taken) {
    return res.status(400).json({ error: "This Gmail or phone number is already registered. Please log in." });
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare(
    "INSERT INTO users (first_name, last_name, phone, email, password) VALUES (?, ?, ?, ?, ?)"
  ).run(firstName, lastName, phone, email, hash);

  req.session.userId = Number(result.lastInsertRowid);
  res.json({ firstName: firstName });
});

app.post("/api/login", function (req, res) {
  const who = String(req.body.identifier || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  const user = db.prepare("SELECT * FROM users WHERE email = ? OR phone = ?").get(who, cleanPhone(who));
  if (!user) {
    return res.status(400).json({ error: "Account not found. Check your Gmail or phone number, or register." });
  }
  if (!bcrypt.compareSync(password, user.password)) {
    return res.status(400).json({ error: "Wrong password. Please try again." });
  }

  req.session.userId = user.id;
  res.json({ firstName: user.first_name });
});

app.post("/api/logout", function (req, res) {
  req.session.destroy(function () {
    res.json({ ok: true });
  });
});

// the front end calls this to find out who is logged in
app.get("/api/me", requireLogin, function (req, res) {
  const user = db.prepare(
    "SELECT id, first_name AS firstName, last_name AS lastName, phone, email FROM users WHERE id = ?"
  ).get(req.session.userId);

  if (!user) {
    return res.status(401).json({ error: "Please log in first." });
  }
  res.json(user);
});


// ---------- products ----------

app.get("/api/products", function (req, res) {
  res.json(db.prepare("SELECT id, name, type, price, image FROM products WHERE active = 1 ORDER BY id").all());
});


// ---------- orders ----------

app.post("/api/orders", requireLogin, function (req, res) {
  const name = String(req.body.name || "").trim();
  const phone = String(req.body.phone || "").trim();
  const address = String(req.body.address || "").trim();
  const payment = req.body.payment;
  const items = req.body.items;

  if (!name || !phone || !address) {
    return res.status(400).json({ error: "Please fill in your name, phone and address." });
  }
  if (!PAYMENTS.includes(payment)) {
    return res.status(400).json({ error: "Please choose a payment method." });
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    return res.status(400).json({ error: "Your pocket is empty." });
  }

  // look every product up in the database, so the price always comes from the server
  const findProduct = db.prepare("SELECT * FROM products WHERE id = ? AND active = 1");
  const lines = [];
  let total = 0;

  for (const item of items) {
    const product = item ? findProduct.get(Number(item.productId)) : null;
    if (!product || !SIZES.includes(item.size)) {
      return res.status(400).json({ error: "An item in your pocket is not valid. Please remove it and try again." });
    }
    lines.push({ product: product, size: item.size });
    total += product.price;
  }

  const code = "ASIL-" + Date.now();

  // save the order and its items together, or not at all
  try {
    db.exec("BEGIN");

    const result = db.prepare(
      "INSERT INTO orders (code, user_id, customer_name, phone, address, payment, total) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(code, req.session.userId, name, phone, address, payment, total);

    const addItem = db.prepare(
      "INSERT INTO order_items (order_id, product_id, name, size, price) VALUES (?, ?, ?, ?, ?)"
    );
    lines.forEach(function (line) {
      addItem.run(Number(result.lastInsertRowid), line.product.id, line.product.name, line.size, line.product.price);
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  res.json({ code: code, total: total });
});

app.get("/api/orders", requireLogin, function (req, res) {
  const orders = db.prepare(
    `SELECT id, code, customer_name AS customerName, phone, address, payment, total, status, created_at AS createdAt
     FROM orders WHERE user_id = ? ORDER BY id DESC`
  ).all(req.session.userId);

  res.json(addItems(orders));
});


// ---------- admin ----------

app.get("/api/admin/orders", requireAdmin, function (req, res) {
  const orders = db.prepare(
    `SELECT o.id, o.code, o.customer_name AS customerName, o.phone, o.address, o.payment, o.total,
            o.status, o.created_at AS createdAt, u.email
     FROM orders o JOIN users u ON u.id = o.user_id
     ORDER BY o.id DESC`
  ).all();

  res.json(addItems(orders));
});

app.get("/api/admin/customers", requireAdmin, function (req, res) {
  res.json(db.prepare(
    `SELECT id, first_name AS firstName, last_name AS lastName, phone, email, created_at AS createdAt
     FROM users ORDER BY id DESC`
  ).all());
});

app.put("/api/admin/orders/:id/status", requireAdmin, function (req, res) {
  if (!STATUSES.includes(req.body.status)) {
    return res.status(400).json({ error: "Unknown status." });
  }
  db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(req.body.status, req.params.id);
  res.json({ ok: true });
});

app.get("/api/admin/statuses", requireAdmin, function (req, res) {
  res.json(STATUSES);
});


// ---------- errors ----------

app.use(function (err, req, res, next) {
  console.error(err);
  res.status(err.status || 500).json({ error: "Something went wrong on the server." });
});

app.listen(PORT, function () {
  console.log("ASIL store is running at http://localhost:" + PORT);
});
