// opens the database file and makes the tables if they are not there yet
const path = require("path");
// node:sqlite comes with Node itself, so there is nothing extra to install or compile
const { DatabaseSync } = require("node:sqlite");

// on a host you set DB_PATH to a folder that is kept between restarts (see README)
const dbFile = process.env.DB_PATH || path.join(__dirname, "asil.db");
const db = new DatabaseSync(dbFile);
db.exec("PRAGMA foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name  TEXT NOT NULL,
    last_name   TEXT NOT NULL,
    phone       TEXT NOT NULL UNIQUE,
    email       TEXT NOT NULL UNIQUE,
    password    TEXT NOT NULL,
    created_at  TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS products (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    name   TEXT NOT NULL,
    type   TEXT NOT NULL,
    price  REAL NOT NULL,
    image  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    code           TEXT NOT NULL UNIQUE,
    user_id        INTEGER NOT NULL REFERENCES users(id),
    customer_name  TEXT NOT NULL,
    phone          TEXT NOT NULL,
    address        TEXT NOT NULL,
    payment        TEXT NOT NULL,
    total          REAL NOT NULL,
    status         TEXT NOT NULL DEFAULT 'Received',
    created_at     TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id    INTEGER NOT NULL REFERENCES orders(id),
    product_id  INTEGER NOT NULL REFERENCES products(id),
    name        TEXT NOT NULL,
    size        TEXT NOT NULL,
    price       REAL NOT NULL
  );
`);

// older databases do not have the "active" column yet: add it (1 = shown in the shop, 0 = hidden)
const productColumns = db.prepare("PRAGMA table_info(products)").all().map((c) => c.name);
if (!productColumns.includes("active")) {
  db.exec("ALTER TABLE products ADD COLUMN active INTEGER NOT NULL DEFAULT 1");
  // jersey 2 is removed from the shop; it is hidden (not deleted) so old orders still show it
  db.exec("UPDATE products SET active = 0 WHERE name = 'ASIL / 02'");
}

// put the jersey in the first time only
const row = db.prepare("SELECT COUNT(*) AS total FROM products").get();
if (row.total === 0) {
  const add = db.prepare("INSERT INTO products (name, type, price, image) VALUES (?, ?, ?, ?)");
  add.run("ASIL / 01", "SIGNATURE JERSEY", 35, "shirt1.jpg");
}

module.exports = db;
