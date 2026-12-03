"use strict";

/* CityParcel web client.
 * Served by the Nginx gateway on the same origin as the API, so every call
 * goes through the load balancer to api1 / api2 exactly like the scripts do. */

const DEMO_PASSWORD = "CityParcel-demo1";
const DEMO_EMAIL = (handle) => handle + "@cityparcel.example";
const STEPS = ["CREATED", "ASSIGNED", "PICKED_UP", "DELIVERED"];
const LABEL = {
  CREATED: "Waiting for courier",
  ASSIGNED: "Courier assigned",
  PICKED_UP: "Picked up",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
const ACTIONS = {
  claim: { label: "Claim order", done: "Order claimed — it is yours now.", style: "primary" },
  pickup: { label: "Mark picked up", done: "Parcel marked as picked up.", style: "primary" },
  complete: { label: "Mark delivered", done: "Delivery completed.", style: "go" },
  cancel: { label: "Cancel delivery", done: "Delivery cancelled.", style: "danger" },
};
const PAGE = 20;

const state = {
  token: sessionStorage.getItem("cp.token"),
  user: null,
  tab: null,
  keys: {},           // pending Idempotency-Keys, reused until the request succeeds
  addresses: new Map(), // delivery id -> {pickup, dropoff}; addresses never change
  senderOffset: 0,
};

/* ---------------- helpers ---------------- */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function newKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/* One key per (operation, payload). If a request fails (e.g. 503 while the
 * standby is down), pressing the button again resends the SAME key and
 * payload, so the server can replay the stored result instead of duplicating. */
function keyFor(op, payload) {
  const id = op + "|" + JSON.stringify(payload);
  return (state.keys[id] ||= newKey());
}
function forgetKey(op, payload) {
  delete state.keys[op + "|" + JSON.stringify(payload)];
}

const short = (id) => String(id).slice(0, 8);
const when = (iso) => new Date(iso).toLocaleString();
function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return when(iso);
}
const badge = (status) => `<span class="badge s-${esc(status)}">${esc(LABEL[status] || status)}</span>`;

function toast(message, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = message;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), kind === "bad" ? 6000 : 3500);
}

async function busy(button, work) {
  const old = button.textContent;
  button.disabled = true;
  button.textContent = "Please wait…";
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.textContent = old;
  }
}

/* ---------------- API ---------------- */

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function describe(status, data) {
  let detail = data && data.detail;
  if (Array.isArray(detail)) {
    detail = detail.map((e) => {
      const field = (e.loc || []).slice(-1)[0];
      return (field && field !== "body" ? field + ": " : "") + e.msg;
    }).join("; ");
  }
  const fallback = {
    401: "Please sign in again.",
    403: "Your role is not allowed to do this.",
    404: "Delivery not found.",
    409: "Conflict: the delivery was changed by someone else.",
    422: "Some input is invalid.",
    502: "The gateway could not reach an API replica. Try again.",
    503: "Storage is temporarily unavailable. Try again — the same request will be replayed safely.",
    504: "The server took too long to answer. Try again — the request will be replayed safely.",
  };
  if (status === 503 && detail) detail += ". Press the button again to retry safely.";
  return detail || fallback[status] || "Request failed (HTTP " + status + ")";
}

async function api(path, { method = "GET", body, key, token = state.token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  if (key) headers["Idempotency-Key"] = key;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Is the Docker stack running?");
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON gateway page */ }
  if (!res.ok) {
    if (res.status === 401 && token && token === state.token) {
      signOut("Your session has expired. Please sign in again.");
    }
    throw new ApiError(res.status, describe(res.status, data));
  }
  return data;
}

async function login(email, password) {
  const out = await api("/auth/login", { method: "POST", body: { email, password }, token: null });
  return out.access_token;
}

/* ---------------- health ---------------- */

async function checkHealth() {
  const box = $("#health");
  try {
    const h = await api("/health", { token: null });
    box.className = "health up";
    $("#health-text").textContent = "Online · answered by " + h.replica;
  } catch {
    box.className = "health down";
    $("#health-text").textContent = "Server unavailable";
  }
}

/* ---------------- sign in / out ---------------- */

let registering = false;

function showLogin() {
  state.user = null;
  $("#app-view").hidden = true;
  $("#user-box").hidden = true;
  $("#login-view").hidden = false;
}

function signOut(message) {
  state.token = null;
  state.user = null;
  sessionStorage.removeItem("cp.token");
  closeModal();
  showLogin();
  if (message) toast(message, "bad");
}

async function startSession(token) {
  state.token = token;
  sessionStorage.setItem("cp.token", token);
  state.user = await api("/accounts/me");
  showApp();
}

function setAuthMode(register) {
  registering = register;
  $("#auth-title").textContent = register ? "Create a sender account" : "Sign in";
  $("#auth-subtitle").textContent = register
    ? "Senders can create and track deliveries."
    : "Use your CityParcel account.";
  $("#auth-submit").textContent = register ? "Create account" : "Sign in";
  $("#auth-switch-text").textContent = register ? "Already have an account?" : "New sender?";
  $("#auth-switch").textContent = register ? "Sign in" : "Create an account";
  $("#auth-password").autocomplete = register ? "new-password" : "current-password";
}

$("#auth-switch").addEventListener("click", (e) => {
  e.preventDefault();
  setAuthMode(!registering);
});

$("#auth-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  busy($("#auth-submit"), async () => {
    try {
      if (registering) {
        const body = { email, password };
        await api("/accounts", { method: "POST", body, key: keyFor("register", body), token: null });
        forgetKey("register", body);
        toast("Account created. Welcome!", "ok");
      }
      await startSession(await login(email, password));
      $("#auth-form").reset();
      setAuthMode(false);
    } catch (err) {
      toast(err.message, "bad");
    }
  });
});

$$(".demo-btn").forEach((btn) => btn.addEventListener("click", async () => {
  const handle = btn.dataset.demo;
  $$(".demo-btn").forEach((b) => (b.disabled = true));
  try {
    await startSession(await login(DEMO_EMAIL(handle), DEMO_PASSWORD));
  } catch (err) {
    toast(err.message, "bad");
  } finally {
    $$(".demo-btn").forEach((b) => (b.disabled = false));
  }
}));

$("#logout").addEventListener("click", () => signOut());

/* ---------------- app shell & tabs ---------------- */

const TABS = {
  sender: [["sender", "My deliveries"], ["demo", "Distributed demo"]],
  courier: [["courier", "Courier work"], ["demo", "Distributed demo"]],
  admin: [["admin", "Administration"], ["demo", "Distributed demo"]],
};

function showApp() {
  const { role, email } = state.user;
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $("#user-box").hidden = false;
  $("#user-role").className = "role " + role;
  $("#user-role").textContent = role;
  $("#user-email").textContent = email;
  const tabs = $("#tabs");
  tabs.innerHTML = TABS[role].map(([id, title]) => `<button type="button" data-tab="${id}">${esc(title)}</button>`).join("");
  tabs.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab)));
  openTab(TABS[role][0][0]);
}

function openTab(id) {
  state.tab = id;
  $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === id));
  $$(".panel").forEach((p) => (p.hidden = p.dataset.panel !== id));
  refresh();
}

async function refresh(silent = false) {
  try {
    if (state.tab === "sender") await loadSender();
    if (state.tab === "courier") await Promise.all([loadQueue(), loadJobs()]);
  } catch (err) {
    if (!silent) toast(err.message, "bad");
  }
}

$$("[data-refresh]").forEach((b) => b.addEventListener("click", () => busy(b, () => refresh())));

/* ---------------- shared delivery helpers ---------------- */

async function addressesOf(id) {
  if (!state.addresses.has(id)) {
    const d = await api("/deliveries/" + id);
    state.addresses.set(id, { pickup: d.pickup, dropoff: d.dropoff });
  }
  return state.addresses.get(id);
}

async function transition(id, action) {
  const payload = { id };
  const out = await api(`/deliveries/${id}/${action}`, { method: "POST", body: {}, key: keyFor(action, payload) });
  forgetKey(action, payload);
  return out;
}

async function runAction(button, id, action) {
  await busy(button, async () => {
    try {
      await transition(id, action);
      if (action === "claim") rememberJob(id);
      toast(ACTIONS[action].done, "ok");
    } catch (err) {
      if (err.status === 409 && action === "claim") toast("Too late — another courier already claimed this order.", "bad");
      else toast(err.message, "bad");
    }
  });
  await refresh(true);
  if (!$("#modal").hidden) openDelivery(id);
}

function actionButton(id, action, size = "small") {
  const a = ACTIONS[action];
  return `<button type="button" class="btn ${a.style} ${size}" data-action="${action}" data-id="${esc(id)}">${esc(a.label)}</button>`;
}

function bindActions(root) {
  root.querySelectorAll("[data-action]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (b.dataset.action === "cancel" && !confirm("Cancel this delivery?")) return;
    runAction(b, b.dataset.id, b.dataset.action);
  }));
  root.querySelectorAll("[data-open]").forEach((el) => el.addEventListener("click", () => openDelivery(el.dataset.open)));
}

function availableActions(d) {
  const me = state.user;
  if (me.role === "sender" && d.status === "CREATED" && d.sender_id === me.id) return ["cancel"];
  if (me.role === "courier") {
    if (d.status === "CREATED") return ["claim"];
    if (d.courier_id === me.id && d.status === "ASSIGNED") return ["pickup"];
    if (d.courier_id === me.id && d.status === "PICKED_UP") return ["complete"];
  }
  return [];
}

/* ---------------- sender ---------------- */

async function loadSender(more = false) {
  const status = $("#status-filter").value;
  const offset = more ? state.senderOffset : 0;
  const query = new URLSearchParams({ limit: PAGE, offset });
  if (status) query.set("status", status);
  const rows = await api("/deliveries?" + query);
  const withAddr = await Promise.all(rows.map(async (d) => ({ ...d, ...(await addressesOf(d.id)) })));
  state.senderOffset = offset + rows.length;
  const list = $("#sender-list");
  const html = withAddr.map((d) => `
    <div class="item clickable" data-open="${esc(d.id)}">
      <div class="main">
        <div class="route">${esc(d.pickup)} → ${esc(d.dropoff)}</div>
        <div class="meta">#${esc(short(d.id))} · created ${esc(ago(d.created_at))}</div>
      </div>
      ${badge(d.status)}
      <div class="actions">${availableActions(d).map((a) => actionButton(d.id, a)).join("")}</div>
    </div>`).join("");
  if (more) list.insertAdjacentHTML("beforeend", html);
  else list.innerHTML = html || `<div class="empty">No deliveries yet. Create your first one with the form.</div>`;
  $("#sender-more").hidden = rows.length < PAGE;
  bindActions(list);
}

$("#status-filter").addEventListener("change", () => refresh());
$("#sender-more").addEventListener("click", (e) => busy(e.target, () => loadSender(true).catch((err) => toast(err.message, "bad"))));

$("#create-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const body = { pickup: $("#pickup").value.trim(), dropoff: $("#dropoff").value.trim() };
  busy(e.submitter || $("#create-form button"), async () => {
    try {
      const d = await api("/deliveries", { method: "POST", body, key: keyFor("create", body) });
      forgetKey("create", body);
      state.addresses.set(d.id, body);
      $("#create-form").reset();
      toast("Delivery created. Couriers can see it now.", "ok");
      $("#status-filter").value = "";
      await refresh(true);
    } catch (err) {
      toast(err.message, "bad");
    }
  });
});

/* ---------------- courier ---------------- */

const jobsKey = () => "cp.jobs." + state.user.id;
const getJobs = () => JSON.parse(localStorage.getItem(jobsKey()) || "[]");
const setJobs = (ids) => localStorage.setItem(jobsKey(), JSON.stringify(ids));
function rememberJob(id) {
  const ids = getJobs();
  if (!ids.includes(id)) setJobs([id, ...ids]);
}

async function loadQueue() {
  const rows = await api("/courier/queue?limit=" + PAGE);
  const list = $("#queue-list");
  list.innerHTML = rows.map((d) => `
    <div class="item">
      <div class="main">
        <div class="route">Order #${esc(short(d.id))}</div>
        <div class="meta">Created ${esc(ago(d.created_at))}</div>
      </div>
      <div class="actions">${actionButton(d.id, "claim")}</div>
    </div>`).join("") || `<div class="empty">No orders are waiting. New orders appear here automatically.</div>`;
  bindActions(list);
}

async function loadJobs() {
  const ids = getJobs();
  const results = await Promise.allSettled(ids.map((id) => api("/deliveries/" + id)));
  const jobs = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") jobs.push(r.value);
    else if (r.reason.status === 404 || r.reason.status === 403) setJobs(getJobs().filter((x) => x !== ids[i]));
  });
  const list = $("#jobs-list");
  list.innerHTML = jobs.map((d) => `
    <div class="item clickable" data-open="${esc(d.id)}">
      <div class="main">
        <div class="route">${esc(d.pickup)} → ${esc(d.dropoff)}</div>
        <div class="meta">#${esc(short(d.id))} · created ${esc(ago(d.created_at))}</div>
      </div>
      ${badge(d.status)}
      <div class="actions">${availableActions(d).map((a) => actionButton(d.id, a)).join("")}</div>
    </div>`).join("") || `<div class="empty">You have no jobs yet. Claim an order from the available orders.</div>`;
  bindActions(list);
  $("#clear-done").dataset.finished = JSON.stringify(jobs.filter((d) => d.status === "DELIVERED" || d.status === "CANCELLED").map((d) => d.id));
}

$("#clear-done").addEventListener("click", () => {
  const finished = JSON.parse($("#clear-done").dataset.finished || "[]");
  setJobs(getJobs().filter((id) => !finished.includes(id)));
  loadJobs().catch((err) => toast(err.message, "bad"));
});

/* ---------------- admin ---------------- */

$("#courier-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const body = {
    email: $("#c-email").value.trim(),
    password: $("#c-password").value,
    display_name: $("#c-name").value.trim(),
  };
  busy(e.submitter || $("#courier-form button"), async () => {
    try {
      const acc = await api("/admin/couriers", { method: "POST", body, key: keyFor("courier", body) });
      forgetKey("courier", body);
      $("#courier-form").reset();
      $("#courier-created").innerHTML = `<div class="verdict ok">Courier ${esc(acc.email)} created. They can sign in now.</div>`;
      toast("Courier account created.", "ok");
    } catch (err) {
      toast(err.message, "bad");
    }
  });
});

$("#find-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = $("#find-id").value.trim();
  if (!/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(id)) {
    toast("Please enter a full delivery ID (UUID).", "bad");
    return;
  }
  openDelivery(id);
});

/* ---------------- delivery details dialog ---------------- */

function closeModal() {
  $("#modal").hidden = true;
}
$("#modal-close").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

function who(actorId, d) {
  if (actorId === state.user.id) return "you";
  if (actorId === d.sender_id) return "the sender";
  if (actorId === d.courier_id) return "the courier";
  return "user #" + short(actorId);
}

async function openDelivery(id) {
  let d, events;
  try {
    [d, events] = await Promise.all([api("/deliveries/" + id), api(`/deliveries/${id}/history`)]);
  } catch (err) {
    toast(err.message, "bad");
    return;
  }
  const reached = d.status === "CANCELLED" ? 0 : STEPS.indexOf(d.status);
  const steps = STEPS.map((s, i) => `<div class="step ${i <= reached ? "done" : ""}">${esc(LABEL[s])}</div>`).join("");
  $("#modal-body").innerHTML = `
    <div class="detail-head"><h2 id="modal-title">Delivery #${esc(short(d.id))}</h2>${badge(d.status)}</div>
    <div class="steps ${d.status === "CANCELLED" ? "cancelled" : ""}">${steps}</div>
    <dl class="facts">
      <dt>Pickup</dt><dd>${esc(d.pickup)}</dd>
      <dt>Drop-off</dt><dd>${esc(d.dropoff)}</dd>
      <dt>Created</dt><dd>${esc(when(d.created_at))}</dd>
      <dt>Courier</dt><dd>${d.courier_id ? (d.courier_id === state.user.id ? "You" : "#" + esc(short(d.courier_id))) : "Not assigned yet"}</dd>
      <dt>Delivery ID</dt><dd class="mono">${esc(d.id)}</dd>
    </dl>
    <h3>History</h3>
    <ul class="timeline">
      ${events.map((ev) => `<li><strong>${esc(LABEL[ev.status])}</strong> by ${esc(who(ev.actor_id, d))}<div class="when">${esc(when(ev.occurred_at))}</div></li>`).join("")}
    </ul>
    <div class="modal-actions">${availableActions(d).map((a) => actionButton(d.id, a, "")).join("")}</div>`;
  bindActions($("#modal-body"));
  $("#modal").hidden = false;
}

/* ---------------- distributed systems demo ---------------- */

const demoTokens = {};
async function demoToken(handle) {
  const cached = demoTokens[handle];
  if (cached && Date.now() - cached.at < 50 * 60 * 1000) return cached.token;
  const token = await login(DEMO_EMAIL(handle), DEMO_PASSWORD);
  demoTokens[handle] = { token, at: Date.now() };
  return token;
}

function logger(out) {
  out.innerHTML = `<ul class="log"></ul>`;
  const ul = out.querySelector("ul");
  return {
    line(text, kind = "") {
      const li = document.createElement("li");
      li.className = kind;
      li.textContent = text;
      ul.append(li);
    },
    verdict(text, ok) {
      out.insertAdjacentHTML("beforeend", `<div class="verdict ${ok ? "ok" : "bad"}">${esc(text)}</div>`);
    },
  };
}

$("#run-balance").addEventListener("click", (e) => busy(e.target, async () => {
  const out = $("#out-balance");
  const counts = {};
  try {
    for (let i = 0; i < 10; i++) {
      const h = await api("/health", { token: null });
      counts[h.replica] = (counts[h.replica] || 0) + 1;
      const bars = Object.keys(counts).sort().map((r) => `
        <div class="bar-row"><span class="mono">${esc(r)}</span>
        <div class="bar"><span style="width:${counts[r] * 10}%"></span></div><strong>${counts[r]}</strong></div>`).join("");
      out.innerHTML = bars;
    }
    const n = Object.keys(counts).length;
    out.insertAdjacentHTML("beforeend", n > 1
      ? `<div class="verdict ok">Requests were shared by ${n} replicas.</div>`
      : `<div class="verdict bad">Only one replica answered — the other may be stopped.</div>`);
  } catch (err) {
    out.innerHTML = `<div class="verdict bad">${esc(err.message)}</div>`;
  }
}));

$("#run-idem").addEventListener("click", (e) => busy(e.target, async () => {
  const log = logger($("#out-idem"));
  try {
    const token = await demoToken("sender");
    const key = newKey();
    const order = { pickup: "Oak Street 12", dropoff: "Main Avenue 3" };
    log.line("Idempotency-Key: " + key);
    const first = await api("/deliveries", { method: "POST", body: order, key, token });
    log.line("1st request → delivery #" + short(first.id));
    const second = await api("/deliveries", { method: "POST", body: order, key, token });
    log.line("2nd request, same key → delivery #" + short(second.id), first.id === second.id ? "ok" : "bad");
    try {
      await api("/deliveries", { method: "POST", body: { ...order, dropoff: "Different Street 9" }, key, token });
      log.line("Same key with a different payload was accepted", "bad");
    } catch (err) {
      log.line(`Same key, different payload → HTTP ${err.status}: ${err.message}`, err.status === 409 ? "ok" : "bad");
    }
    log.verdict(first.id === second.id
      ? "One delivery created. The retry returned the stored response."
      : "The retry created a duplicate!", first.id === second.id);
  } catch (err) {
    log.line(err.message, "bad");
  }
}));

$("#run-race").addEventListener("click", (e) => busy(e.target, async () => {
  const log = logger($("#out-race"));
  try {
    const [sender, c1, c2] = await Promise.all(["sender", "courier1", "courier2"].map(demoToken));
    const order = await api("/deliveries", {
      method: "POST", body: { pickup: "Race Street 1", dropoff: "Finish Avenue 2" }, key: newKey(), token: sender,
    });
    log.line("Sender created order #" + short(order.id));
    log.line("courier1 and courier2 claim it at the same time…");
    const claim = (token) => api(`/deliveries/${order.id}/claim`, { method: "POST", body: {}, key: newKey(), token });
    const results = await Promise.allSettled([claim(c1), claim(c2)]);
    let winners = 0;
    results.forEach((r, i) => {
      const name = "courier" + (i + 1);
      if (r.status === "fulfilled") {
        winners++;
        log.line(`${name} → HTTP 200, status ${r.value.status}`, "ok");
      } else {
        log.line(`${name} → HTTP ${r.reason.status}: ${r.reason.message}`, r.reason.status === 409 ? "ok" : "bad");
      }
    });
    log.verdict(winners === 1 ? "Exactly one courier won. No double assignment." : `${winners} winners — unexpected!`, winners === 1);
  } catch (err) {
    log.line(err.message, "bad");
  }
}));

/* ---------------- start ---------------- */

checkHealth();
setInterval(checkHealth, 15000);
setInterval(() => {
  if (state.user && document.visibilityState === "visible" && $("#modal").hidden) refresh(true);
}, 10000);

if (state.token) {
  startSession(state.token).catch(() => signOut());
} else {
  showLogin();
}
