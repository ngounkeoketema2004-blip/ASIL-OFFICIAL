// ASIL store - front end
// Accounts, products and orders are saved in the database (see server.js).
// Only the pocket (cart) is saved in the browser.

const page = location.pathname.split("/").pop() || "index.html";
let user = null;

// ----- small helpers -----

// send a request to the server and return its answer
async function api(url, method, body) {
  const options = { method: method || "GET", headers: { "Content-Type": "application/json" } };
  if (body) options.body = JSON.stringify(body);

  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// always use this before putting text from a user into innerHTML
function escapeHtml(text) {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(text).replace(/[&<>"']/g, (c) => map[c]);
}

function money(number) {
  return "$" + Number(number).toFixed(2);
}

function getCart() {
  try {
    return JSON.parse(localStorage.getItem("asilCart")) || [];
  } catch (err) {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem("asilCart", JSON.stringify(cart));
  const count = document.getElementById("cartCount");
  if (count.textContent != cart.length) {
    count.textContent = cart.length;
    count.classList.remove("bump");
    void count.offsetWidth;          // restart the animation
    count.classList.add("bump");
  }
}

function showMessage(text) {
  const toast = document.getElementById("toast");
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(showMessage.timer);
  showMessage.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

// the menu and footer are the same on every page, so they are made here
function drawLayout() {
  const links = [
    { file: "index.html", name: "Home" },
    { file: "my-pocket.html", name: "My Pocket" },
    { file: "my-ordered.html", name: "My Ordered" },
    { file: "about-us.html", name: "About Us" }
  ];

  let menu = "";
  links.forEach((link) => {
    const active = link.file === page ? ' class="active"' : "";
    const count = link.file === "my-pocket.html" ? ' (<span id="cartCount">0</span>)' : "";
    menu += `<a href="${link.file}"${active}>${link.name}${count}</a>`;
  });

  document.body.insertAdjacentHTML("afterbegin", `
    <nav class="nav">
      <div class="container">
        <a class="logo" href="index.html">ASIL</a>
        <div class="nav-links">${menu}</div>
        <button class="link-btn" id="logoutBtn">Log out</button>
      </div>
    </nav>`);

  document.body.insertAdjacentHTML("beforeend", `
    <footer class="footer">© 2026 ASIL · Cambodia</footer>
    <div class="toast" id="toast"></div>`);
}

// ----- animations (all pages) -----

// fade each element up when it scrolls into view
const revealer = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          revealer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" })
  : null;

function watchReveal(elements) {
  Array.from(elements).forEach((el, index) => {
    if (!revealer) return;
    el.classList.add("reveal");
    el.style.setProperty("--d", (index % 4) * 0.12 + "s");   // small delay one after another
    revealer.observe(el);
  });
}

function setupEffects() {
  // menu gets a shadow after scrolling
  const nav = document.querySelector(".nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 20);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // parts of the pages that are written in the HTML
  watchReveal(document.querySelectorAll(
    ".shop .tag, .shop h2, .details-heading, " +
    ".about-section-heading, .about-photo, .about-endline > *"
  ));

  // the 4 jersey detail photos come in from the right: the right one first, then to the left
  watchReveal(Array.from(document.querySelectorAll(".jersey-detail-card")).reverse());
}

// ----- start -----

async function start() {
  try {
    user = await api("/api/me");
  } catch (err) {
    user = null;
  }

  // only the home page can be opened without an account
  if (!user && page !== "index.html") {
    location.href = "index.html";
    return;
  }

  drawLayout();
  saveCart(getCart());
  setupEffects();

  document.getElementById("logoutBtn").onclick = async () => {
    await api("/api/logout", "POST");
    location.href = "index.html";
  };

  if (page === "index.html") {
    setupLogin();
    setupHome();
  }
  if (page === "my-pocket.html") setupPocket();
  if (page === "my-ordered.html") setupOrders();
}

// ----- home page: login, register and products -----

function setupLogin() {
  const loginBox = document.getElementById("loginBox");
  const registerBox = document.getElementById("registerBox");

  // show the login box only if nobody is logged in
  document.getElementById("authScreen").hidden = !!user;

  document.getElementById("showRegister").onclick = () => {
    loginBox.hidden = true;
    registerBox.hidden = false;
  };
  document.getElementById("showLogin").onclick = () => {
    registerBox.hidden = true;
    loginBox.hidden = false;
  };

  sendForm("loginForm", "/api/login", "loginError");
  sendForm("registerForm", "/api/register", "registerError");
}

// send all the fields of a form to the server, show the error if there is one
function sendForm(formId, url, errorId) {
  document.getElementById(formId).onsubmit = async (event) => {
    event.preventDefault();
    try {
      await api(url, "POST", Object.fromEntries(new FormData(event.target)));
      location.reload();
    } catch (err) {
      document.getElementById(errorId).textContent = err.message;
    }
  };
}

async function setupHome() {
  const box = document.getElementById("products");
  const products = await api("/api/products").catch(() => []);
  const sizes = ["S", "M", "L", "XL", "XXL"].map((s) => `<option>${s}</option>`).join("");

  // one card for each product in the database
  box.innerHTML = products.map((p) => `
    <article class="card">
      <div class="img-wrap"><img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}"></div>
      <div class="card-body">
        <div class="price-row"><b>${escapeHtml(p.name)}</b><span>${money(p.price)}</span></div>
        <select><option value="">Select size</option>${sizes}</select>
        <button class="btn" data-id="${p.id}">Add to pocket</button>
      </div>
    </article>`).join("");

  watchReveal(box.querySelectorAll(".card"));

  box.onclick = (event) => {
    if (!event.target.dataset.id) return;

    const size = event.target.closest(".card").querySelector("select").value;
    if (!size) {
      showMessage("Please select a size first.");
      return;
    }

    const product = products.find((p) => p.id === Number(event.target.dataset.id));
    const cart = getCart();
    cart.push({ productId: product.id, name: product.name, price: product.price, size: size });
    saveCart(cart);
    showMessage("Added to your pocket");
  };
}

// ----- my pocket page: items and checkout -----

function setupPocket() {
  const list = document.getElementById("pocketItems");
  const form = document.getElementById("checkoutForm");
  const button = form.querySelector("button");

  // fill in what we already know about the customer
  form.elements.name.value = user.firstName + " " + user.lastName;
  form.elements.phone.value = user.phone;

  function showItems() {
    const cart = getCart();
    let total = 0;
    let html = "";

    cart.forEach((item, index) => {
      total += Number(item.price);
      html += `
        <div class="item">
          <div>
            <b>${escapeHtml(item.name)}</b>
            <div class="muted">Size ${escapeHtml(item.size)}</div>
            <button class="remove" data-index="${index}">Remove</button>
          </div>
          <b>${money(item.price)}</b>
        </div>`;
    });

    if (cart.length === 0) {
      html = '<div class="empty">Your pocket is empty.<br><a href="index.html">Go shopping</a></div>';
    }
    list.innerHTML = html;
    document.getElementById("pocketTotal").textContent = money(total);
  }

  list.onclick = (event) => {
    if (event.target.dataset.index === undefined) return;

    const cart = getCart();
    cart.splice(Number(event.target.dataset.index), 1);
    saveCart(cart);
    showItems();
  };

  form.onsubmit = async (event) => {
    event.preventDefault();

    const cart = getCart();
    if (cart.length === 0) {
      showMessage("Your pocket is empty.");
      return;
    }

    button.disabled = true;
    try {
      // the form fields plus the items; only the product id and size are sent,
      // the server works out the price
      const order = Object.fromEntries(new FormData(form));
      order.items = cart.map((item) => ({ productId: item.productId, size: item.size }));
      await api("/api/orders", "POST", order);
      saveCart([]);
      location.href = "my-ordered.html";
    } catch (err) {
      showMessage(err.message);
      button.disabled = false;
    }
  };

  showItems();
}

// ----- my ordered page: order history -----

async function setupOrders() {
  const box = document.getElementById("ordersList");
  let orders = [];

  try {
    orders = await api("/api/orders");
  } catch (err) {
    box.innerHTML = `<div class="box empty">${escapeHtml(err.message)}</div>`;
    return;
  }

  if (orders.length === 0) {
    box.innerHTML = '<div class="box empty">You have no orders yet.<br><a href="index.html">Start shopping</a></div>';
    return;
  }

  box.innerHTML = orders.map((order) => {
    const items = order.items.map((i) => `${escapeHtml(i.name)} (${escapeHtml(i.size)})`).join(", ");
    // the database saves the time in UTC, so change it to local time
    const date = new Date(order.createdAt.replace(" ", "T") + "Z").toLocaleDateString();

    return `
      <article class="box order">
        <div class="order-top"><b>${escapeHtml(order.code)}</b><span class="badge">${escapeHtml(order.status)}</span></div>
        <p>${items}</p>
        <p class="muted">${date} · ${escapeHtml(order.payment)} · ${escapeHtml(order.address)}</p>
        <p><b>${money(order.total)}</b></p>
      </article>`;
  }).join("");
}


start();
