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
const REQUEST_TIMEOUT = 12000;

const state = {
  token: null,
  user: null,
  tab: null,
  generation: 0,
  addresses: new Map(),
  senderOffset: 0,
  senderStatus: null,
  senderRequest: 0,
  senderMoreBusy: false,
  dialogRequest: 0,
  runningActions: new Set(),
  createBusy: false,
};
const storageFallback = { sessionStorage: new Map(), localStorage: new Map() };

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

function stored(kind, key) {
  if (storageFallback[kind].has(key)) return storageFallback[kind].get(key);
  try {
    return window[kind].getItem(key);
  } catch {
    return null;
  }
}
function store(kind, key, value) {
  try {
    if (value === null) window[kind].removeItem(key);
    else window[kind].setItem(key, value);
    storageFallback[kind].delete(key);
  } catch {
    storageFallback[kind].set(key, value);
  }
}
function storedJSON(kind, key) {
  try {
    return JSON.parse(stored(kind, key));
  } catch {
    return null;
  }
}

function session() {
  return { generation: state.generation, token: state.token, user: state.user };
}
function isCurrent(owner) {
  return owner.generation === state.generation && owner.token === state.token;
}

function pendingKey(owner) {
  return "cp.pending." + owner.user.id;
}
function pending(owner) {
  const saved = storedJSON("sessionStorage", pendingKey(owner));
  return {
    create: saved?.create ?? null,
    transitions: Array.isArray(saved?.transitions) ? saved.transitions : [],
  };
}
function editPending(owner, edit) {
  const operations = pending(owner);
  edit(operations);
  const value = operations.create || operations.transitions.length ? JSON.stringify(operations) : null;
  store("sessionStorage", pendingKey(owner), value);
}
function definitive(err) {
  return err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 408;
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
  const container = $("#modal")?.open ? $("#modal-toasts") || $("#toasts") : $("#toasts");
  container.append(el);
  setTimeout(() => el.remove(), kind === "bad" ? 6000 : 3500);
}

async function busy(button, work) {
  const owner = session();
  const old = button.textContent;
  button.dataset.busyLabel = old;
  button.disabled = true;
  button.textContent = "Please wait…";
  try {
    return await work();
  } finally {
    if (isCurrent(owner)) {
      button.disabled = false;
      button.textContent = old;
      delete button.dataset.busyLabel;
    }
  }
}

/* ---------------- API ---------------- */

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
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

async function api(path, { method = "GET", body, key, token = state.token, withStatus = false } = {}) {
  const generation = state.generation;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  if (key) headers["Idempotency-Key"] = key;
  try {
    const response = await fetch(path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store", signal: controller.signal,
    });
    if (response.status === 401 && generation === state.generation && token && token === state.token) {
      signOut("Your session has expired. Please sign in again.");
    }
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new ApiError(response.status, describe(response.status, data));
    }
    const data = await response.json();
    if (data === null || typeof data !== "object") {
      throw new ApiError(0, "The server did not return a readable response.");
    }
    return withStatus ? { data, status: response.status } : data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, controller.signal.aborted
      ? "The request timed out."
      : "The connection ended before a readable response was received.");
  } finally {
    clearTimeout(timeout);
  }
}

async function login(email, password) {
  const out = await api("/auth/login", { method: "POST", body: { email, password }, token: null });
  if (typeof out.access_token !== "string" || !out.access_token) {
    throw new ApiError(0, "The sign-in result was incomplete.");
  }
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
let authInFlight = false;
let registrationAttempt = null;
let courierAttempt = null;

function showLogin() {
  state.user = null;
  $("#app-view").hidden = true;
  $("#user-box").hidden = true;
  $("#login-view").hidden = false;
}

function signOut(message) {
  state.generation++;
  state.token = null;
  state.user = null;
  state.tab = null;
  state.senderOffset = 0;
  state.senderStatus = null;
  state.senderMoreBusy = false;
  state.createBusy = false;
  state.runningActions = new Set();
  state.addresses = new Map();
  registrationAttempt = null;
  courierAttempt = null;
  demoTokens.clear();
  store("sessionStorage", "cp.token", null);
  closeModal();
  $$("[data-busy-label]").forEach((button) => {
    button.disabled = false;
    button.textContent = button.dataset.busyLabel;
    delete button.dataset.busyLabel;
  });
  for (const id of [
    "modal-body", "modal-toasts", "sender-list", "queue-list", "jobs-list", "courier-created",
    "pending-transitions", "create-feedback", "out-balance", "out-idem", "out-race",
    "user-email", "user-role", "tabs", "toasts",
  ]) {
    $("#" + id)?.replaceChildren();
  }
  for (const id of ["auth-form", "create-form", "courier-form", "find-form"]) {
    $("#" + id).reset();
  }
  $("#status-filter").value = "";
  $("#clear-done").dataset.finished = "[]";
  $("#sender-more").hidden = true;
  $$(".panel").forEach((panel) => { panel.hidden = true; });
  $("#pickup").readOnly = false;
  $("#dropoff").readOnly = false;
  if ($("#create-feedback")) $("#create-feedback").hidden = true;
  if ($("#pending-transitions")) $("#pending-transitions").hidden = true;
  setAuthMode(false);
  showLogin();
  if (message) toast(message, "bad");
}

async function startSession(token, owner) {
  const user = await api("/accounts/me", { token });
  if (!isCurrent(owner)) return;
  if (typeof user.id !== "string" || typeof user.email !== "string" || !Object.hasOwn(TABS, user.role)) {
    throw new ApiError(0, "The account profile was incomplete.");
  }
  state.generation++;
  state.token = token;
  state.user = user;
  registrationAttempt = null;
  courierAttempt = null;
  store("sessionStorage", "cp.token", token);
  $("#auth-form").reset();
  setAuthMode(false);
  showApp();
}

function setAuthMode(register) {
  if (register !== registering) {
    registrationAttempt = null;
    $("#auth-password").value = "";
  }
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
  if (!authInFlight) setAuthMode(!registering);
});

$("#auth-form").addEventListener("input", () => { registrationAttempt = null; });
$("#courier-form").addEventListener("input", () => { courierAttempt = null; });

function credentialAttempt(previous, body) {
  if (previous && Object.keys(body).every((field) => previous.body[field] === body[field])) {
    return previous;
  }
  return { key: newKey(), body };
}

async function authenticate(work) {
  if (authInFlight) return;
  authInFlight = true;
  const controls = $$("#auth-form input, #auth-submit, .demo-btn");
  controls.forEach((control) => { control.disabled = true; });
  const owner = session();
  try {
    await work(owner);
  } catch (err) {
    if (isCurrent(owner)) toast(err.message, "bad");
  } finally {
    authInFlight = false;
    controls.forEach((control) => { control.disabled = false; });
  }
}

$("#auth-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  authenticate(async (owner) => {
    if (registering) {
      const attempt = credentialAttempt(registrationAttempt, { email, password });
      registrationAttempt = attempt;
      try {
        const account = await api("/accounts", { method: "POST", body: attempt.body, key: attempt.key, token: null });
        if (typeof account.id !== "string") throw new ApiError(0, "The account result was incomplete.");
      } catch (err) {
        if (isCurrent(owner) && definitive(err)) {
          registrationAttempt = null;
          $("#auth-password").value = "";
        }
        throw err;
      }
      if (!isCurrent(owner)) return;
      registrationAttempt = null;
      setAuthMode(false);
    }
    await startSession(await login(email, password), owner);
  });
});

$$(".demo-btn").forEach((btn) => btn.addEventListener("click", () => {
  const handle = btn.dataset.demo;
  registrationAttempt = null;
  $("#auth-password").value = "";
  authenticate(async (owner) => startSession(await login(DEMO_EMAIL(handle), DEMO_PASSWORD), owner));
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
  renderCreate(session());
  renderPendingActions(session());
  openTab(TABS[role][0][0]);
}

function openTab(id) {
  if (state.tab === "admin" && id !== "admin") {
    courierAttempt = null;
    $("#c-password").value = "";
  }
  state.tab = id;
  $$("#tabs button").forEach((button) => {
    const active = button.dataset.tab === id;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  $$(".panel").forEach((p) => (p.hidden = p.dataset.panel !== id));
  refresh();
}

async function refresh(silent = false) {
  const owner = session();
  try {
    if (state.tab === "sender") await loadSender(owner);
    if (state.tab === "courier") await Promise.all([loadQueue(owner), loadJobs(owner)]);
  } catch (err) {
    if (isCurrent(owner) && !silent) toast(err.message, "bad");
  }
}

$$("[data-refresh]").forEach((b) => b.addEventListener("click", () => busy(b, () => refresh())));

/* ---------------- shared delivery helpers ---------------- */

async function addressesOf(id, owner) {
  const cache = state.addresses;
  if (!cache.has(id)) {
    const d = await api("/deliveries/" + id, { token: owner.token });
    if (isCurrent(owner)) cache.set(id, { pickup: d.pickup, dropoff: d.dropoff });
  }
  return cache.get(id);
}

function pendingAction(owner, id, action) {
  const operations = pending(owner);
  const existing = operations.transitions.find((item) => item.id === id && item.action === action);
  if (existing) return existing;
  const next = { id, action, key: newKey() };
  editPending(owner, (saved) => saved.transitions.push(next));
  return next;
}

function clearPendingAction(owner, key) {
  editPending(owner, (saved) => {
    saved.transitions = saved.transitions.filter((item) => item.key !== key);
  });
}

function renderPendingActions(owner) {
  const list = $("#pending-transitions");
  if (!list || !isCurrent(owner)) return;
  const operations = pending(owner).transitions.filter((item) => Object.hasOwn(ACTIONS, item.action));
  const label = {
    claim: "Retry claim",
    pickup: "Retry pickup",
    complete: "Retry delivery completion",
    cancel: "Retry cancellation",
  };
  list.hidden = operations.length === 0;
  list.innerHTML = operations.map(({ id, action }) => `
    <div class="item">
      <div class="main">Result unconfirmed <span class="meta">Delivery #${esc(short(id))}</span></div>
      ${actionButton(id, action, "small", label[action])}
    </div>`).join("");
}

async function runAction(button, id, action) {
  const owner = session();
  if (!owner.user) return;
  const running = state.runningActions;
  const actionId = `${id}/${action}`;
  if (running.has(actionId)) return;
  running.add(actionId);
  const operation = pendingAction(owner, id, action);
  await busy(button, async () => {
    try {
      const delivery = await api(`/deliveries/${encodeURIComponent(id)}/${action}`, {
        method: "POST", body: {}, key: operation.key, token: owner.token,
      });
      if (!isCurrent(owner)) return;
      if (delivery.id !== id) throw new ApiError(0, "The delivery result was incomplete.");
      if (action === "claim") rememberJob(owner, id);
      clearPendingAction(owner, operation.key);
      toast(ACTIONS[action].done, "ok");
    } catch (err) {
      if (!isCurrent(owner)) return;
      if (definitive(err)) clearPendingAction(owner, operation.key);
      if (err.status === 409 && action === "claim") toast("Too late — another courier already claimed this order.", "bad");
      else toast(err.message, "bad");
    } finally {
      running.delete(actionId);
    }
  });
  if (!isCurrent(owner)) return;
  renderPendingActions(owner);
  await refresh(true);
  if (isCurrent(owner) && $("#modal").open && $("#modal").dataset.delivery === id) {
    openDelivery(id);
  }
}

function actionButton(id, action, size = "small", label) {
  const a = ACTIONS[action];
  return `<button type="button" class="btn ${a.style} ${size}" data-action="${action}" data-id="${esc(id)}">${esc(label || a.label)}</button>`;
}

function bindActions(root) {
  if (!root) return;
  root.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]");
    if (action) {
      if (action.dataset.action === "cancel" && root.id !== "pending-transitions" && !confirm("Cancel this delivery?")) return;
      runAction(action, action.dataset.id, action.dataset.action);
      return;
    }
    const detail = event.target.closest("[data-open]");
    if (detail) openDelivery(detail.dataset.open);
  });
}

["sender-list", "queue-list", "jobs-list", "modal-body", "pending-transitions"]
  .forEach((id) => bindActions($("#" + id)));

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

async function loadSender(owner, more = false) {
  const status = $("#status-filter").value;
  const sameFilter = state.senderStatus === status;
  if (more && !sameFilter) return;
  if (!more && sameFilter && state.senderMoreBusy) return;
  const offset = more ? state.senderOffset : 0;
  const visibleCount = sameFilter ? state.senderOffset : 0;
  const limit = more ? PAGE : Math.max(PAGE, visibleCount);
  const version = ++state.senderRequest;
  const nextPage = async (pageOffset, pageLimit) => {
    const query = new URLSearchParams({ limit: pageLimit, offset: pageOffset });
    if (status) query.set("status", status);
    return api("/deliveries?" + query, { token: owner.token });
  };
  const pages = [];
  for (let index = 0; index < limit; index += 100) {
    pages.push(nextPage(offset + index, Math.min(100, limit - index)));
  }
  const rows = (await Promise.all(pages)).flat();
  if (!isCurrent(owner) || version !== state.senderRequest || state.tab !== "sender") return;
  const withAddr = await Promise.all(rows.map(async (d) => ({ ...d, ...(await addressesOf(d.id, owner)) })));
  if (!isCurrent(owner) || version !== state.senderRequest || state.tab !== "sender") return;
  state.senderOffset = offset + rows.length;
  state.senderStatus = status;
  const list = $("#sender-list");
  const html = withAddr.map((d) => `
    <div class="item">
      <div class="main">
        <button class="detail-link route" type="button" data-open="${esc(d.id)}">${esc(d.pickup)} → ${esc(d.dropoff)}</button>
        <div class="meta">#${esc(short(d.id))} · created ${esc(ago(d.created_at))}</div>
      </div>
      ${badge(d.status)}
      <div class="actions">${availableActions(d).map((a) => actionButton(d.id, a)).join("")}</div>
    </div>`).join("");
  if (more) list.insertAdjacentHTML("beforeend", html);
  else list.innerHTML = html || `<div class="empty">No deliveries yet. Create your first one with the form.</div>`;
  $("#sender-more").hidden = rows.length < limit;
}

$("#status-filter").addEventListener("change", () => refresh());
$("#sender-more").addEventListener("click", async (e) => {
  const owner = session();
  if (state.senderMoreBusy) return;
  state.senderMoreBusy = true;
  await busy(e.currentTarget, () => loadSender(owner, true).catch((err) => {
    if (isCurrent(owner)) toast(err.message, "bad");
  }));
  if (isCurrent(owner)) state.senderMoreBusy = false;
});

function renderCreate(owner) {
  if (!isCurrent(owner) || owner.user?.role !== "sender") return;
  const operation = pending(owner).create;
  const pickup = $("#pickup");
  const dropoff = $("#dropoff");
  pickup.readOnly = dropoff.readOnly = Boolean(operation);
  if (operation) {
    pickup.value = operation.body.pickup;
    dropoff.value = operation.body.dropoff;
  }
  $("#create-form button[type=submit]").textContent = operation ? "Retry delivery" : "Create delivery";
  const feedback = $("#create-feedback");
  if (feedback) {
    feedback.hidden = !operation;
    feedback.textContent = operation
      ? "The last attempt was not confirmed. Retry these same addresses to avoid a duplicate."
      : "";
  }
}

$("#create-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const owner = session();
  if (owner.user?.role !== "sender" || state.createBusy) return;
  let operation = pending(owner).create;
  if (!operation) {
    operation = {
      key: newKey(),
      body: { pickup: $("#pickup").value.trim(), dropoff: $("#dropoff").value.trim() },
    };
    editPending(owner, (saved) => { saved.create = operation; });
  }
  state.createBusy = true;
  $("#pickup").readOnly = $("#dropoff").readOnly = true;
  await busy(e.submitter || $("#create-form button"), async () => {
    try {
      const delivery = await api("/deliveries", {
        method: "POST", body: operation.body, key: operation.key, token: owner.token,
      });
      if (!isCurrent(owner)) return;
      if (typeof delivery.id !== "string") throw new ApiError(0, "The delivery result was incomplete.");
      editPending(owner, (saved) => { saved.create = null; });
      $("#create-form").reset();
      toast("Delivery created. Couriers can see it now.", "ok");
      $("#status-filter").value = "";
      await refresh(true);
    } catch (err) {
      if (!isCurrent(owner)) return;
      if (definitive(err)) editPending(owner, (saved) => { saved.create = null; });
      toast(err.message, "bad");
    }
  });
  if (isCurrent(owner)) {
    state.createBusy = false;
    renderCreate(owner);
  }
});

/* ---------------- courier ---------------- */

const jobsKey = (owner) => "cp.jobs." + owner.user.id;
function getJobs(owner) {
  const saved = storedJSON("localStorage", jobsKey(owner));
  return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
}
const setJobs = (owner, ids) => store("localStorage", jobsKey(owner), JSON.stringify(ids));
function rememberJob(owner, id) {
  const ids = getJobs(owner);
  if (!ids.includes(id)) setJobs(owner, [id, ...ids]);
}

async function loadQueue(owner) {
  const rows = await api("/courier/queue?limit=" + PAGE, { token: owner.token });
  if (!isCurrent(owner) || state.tab !== "courier") return;
  const list = $("#queue-list");
  list.innerHTML = rows.map((d) => `
    <div class="item">
      <div class="main">
        <div class="route">Order #${esc(short(d.id))}</div>
        <div class="meta">Created ${esc(ago(d.created_at))}</div>
      </div>
      <div class="actions">${actionButton(d.id, "claim")}</div>
    </div>`).join("") || `<div class="empty">No orders are waiting. New orders appear here automatically.</div>`;
}

async function loadJobs(owner) {
  const ids = getJobs(owner);
  const results = await Promise.allSettled(ids.map((id) => api("/deliveries/" + encodeURIComponent(id), { token: owner.token })));
  if (!isCurrent(owner) || state.tab !== "courier") return;
  const jobs = [];
  const unauthorized = new Set();
  results.forEach((r, i) => {
    if (r.status === "fulfilled") jobs.push(r.value);
    else if (r.reason.status === 404 || r.reason.status === 403) unauthorized.add(ids[i]);
  });
  if (unauthorized.size) setJobs(owner, getJobs(owner).filter((id) => !unauthorized.has(id)));
  const list = $("#jobs-list");
  list.innerHTML = jobs.map((d) => `
    <div class="item">
      <div class="main">
        <button class="detail-link route" type="button" data-open="${esc(d.id)}">${esc(d.pickup)} → ${esc(d.dropoff)}</button>
        <div class="meta">#${esc(short(d.id))} · created ${esc(ago(d.created_at))}</div>
      </div>
      ${badge(d.status)}
      <div class="actions">${availableActions(d).map((a) => actionButton(d.id, a)).join("")}</div>
    </div>`).join("") || `<div class="empty">You have no jobs yet. Claim an order from the available orders.</div>`;
  $("#clear-done").dataset.finished = JSON.stringify(jobs.filter((d) => d.status === "DELIVERED" || d.status === "CANCELLED").map((d) => d.id));
}

$("#clear-done").addEventListener("click", () => {
  const owner = session();
  if (owner.user?.role !== "courier") return;
  const finished = JSON.parse($("#clear-done").dataset.finished || "[]");
  setJobs(owner, getJobs(owner).filter((id) => !finished.includes(id)));
  loadJobs(owner).catch((err) => { if (isCurrent(owner)) toast(err.message, "bad"); });
});

/* ---------------- admin ---------------- */

$("#courier-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const owner = session();
  if (owner.user?.role !== "admin") return;
  const button = e.submitter || $("#courier-form button");
  if (button.disabled) return;
  const body = {
    email: $("#c-email").value.trim(),
    password: $("#c-password").value,
    display_name: $("#c-name").value.trim(),
  };
  const attempt = credentialAttempt(courierAttempt, body);
  courierAttempt = attempt;
  busy(button, async () => {
    try {
      const acc = await api("/admin/couriers", {
        method: "POST", body: attempt.body, key: attempt.key, token: owner.token,
      });
      if (!isCurrent(owner)) return;
      if (typeof acc.email !== "string") throw new ApiError(0, "The account result was incomplete.");
      if (courierAttempt === attempt) {
        courierAttempt = null;
        $("#courier-form").reset();
      }
      $("#courier-created").innerHTML = `<div class="verdict ok">Courier ${esc(acc.email)} created. They can sign in now.</div>`;
      toast("Courier account created.", "ok");
    } catch (err) {
      if (!isCurrent(owner)) return;
      if (definitive(err) && courierAttempt === attempt) {
        courierAttempt = null;
        $("#c-password").value = "";
      }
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
  state.dialogRequest++;
  const modal = $("#modal");
  if (modal.open) modal.close();
  delete modal.dataset.delivery;
  $("#modal-toasts")?.replaceChildren();
}
$("#modal-close").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
$("#modal").addEventListener("cancel", (e) => { e.preventDefault(); closeModal(); });
$("#modal-body").addEventListener("click", (e) => {
  if (e.target.closest("#modal-refresh")) {
    const id = $("#modal").dataset.delivery;
    if (id) openDelivery(id);
  }
});

function who(actorId, d, user) {
  if (actorId === user.id) return "you";
  if (actorId === d.sender_id) return "the sender";
  if (actorId === d.courier_id) return "the courier";
  return "user #" + short(actorId);
}

async function openDelivery(id) {
  const owner = session();
  if (!owner.user) return;
  const version = ++state.dialogRequest;
  const path = "/deliveries/" + encodeURIComponent(id);
  let d, events;
  try {
    [d, events] = await Promise.all([
      api(path, { token: owner.token }),
      api(path + "/history", { token: owner.token }),
    ]);
    if (typeof d.id !== "string" || !Array.isArray(events)) {
      throw new ApiError(0, "The delivery details were incomplete.");
    }
  } catch (err) {
    if (isCurrent(owner) && version === state.dialogRequest) toast(err.message, "bad");
    return;
  }
  if (!isCurrent(owner) || version !== state.dialogRequest) return;
  const restoreRefreshFocus = document.activeElement?.id === "modal-refresh";
  const reached = d.status === "CANCELLED" ? 0 : STEPS.indexOf(d.status);
  const steps = STEPS.map((s, i) => `<div class="step ${i <= reached ? "done" : ""}">${esc(LABEL[s])}</div>`).join("");
  $("#modal-body").innerHTML = `
    <div class="detail-head"><h2 id="modal-title">Delivery #${esc(short(d.id))}</h2>${badge(d.status)}</div>
    <div class="steps ${d.status === "CANCELLED" ? "cancelled" : ""}">${steps}</div>
    <dl class="facts">
      <dt>Pickup</dt><dd>${esc(d.pickup)}</dd>
      <dt>Drop-off</dt><dd>${esc(d.dropoff)}</dd>
      <dt>Created</dt><dd>${esc(when(d.created_at))}</dd>
      <dt>Courier</dt><dd>${d.courier_id ? (d.courier_id === owner.user.id ? "You" : "#" + esc(short(d.courier_id))) : "Not assigned yet"}</dd>
      <dt>Delivery ID</dt><dd class="mono">${esc(d.id)}</dd>
    </dl>
    <h3>History</h3>
    <ul class="timeline">
      ${events.map((ev) => `<li><strong>${esc(LABEL[ev.status])}</strong> by ${esc(who(ev.actor_id, d, owner.user))}<div class="when">${esc(when(ev.occurred_at))}</div></li>`).join("")}
    </ul>
    <div class="modal-actions">
      <button class="btn ghost" id="modal-refresh" type="button">Refresh</button>
      ${availableActions(d).map((a) => actionButton(d.id, a, "")).join("")}
    </div>`;
  const modal = $("#modal");
  modal.dataset.delivery = id;
  if (!modal.open) modal.showModal();
  if (restoreRefreshFocus) $("#modal-refresh").focus();
}

/* ---------------- distributed systems demo ---------------- */

const demoTokens = new Map();
async function demoToken(handle, owner) {
  const cached = demoTokens.get(handle);
  if (cached && Date.now() - cached.at < 50 * 60 * 1000) return cached.token;
  const token = await login(DEMO_EMAIL(handle), DEMO_PASSWORD);
  if (isCurrent(owner)) demoTokens.set(handle, { token, at: Date.now() });
  return token;
}

function logger(out, owner) {
  out.innerHTML = `<ul class="log"></ul>`;
  const ul = out.querySelector("ul");
  return {
    line(text, kind = "") {
      if (!isCurrent(owner)) return;
      const li = document.createElement("li");
      li.className = kind;
      li.textContent = text;
      ul.append(li);
    },
    verdict(text, ok) {
      if (!isCurrent(owner)) return;
      out.insertAdjacentHTML("beforeend", `<div class="verdict ${ok ? "ok" : "bad"}">${esc(text)}</div>`);
    },
  };
}

$("#run-balance").addEventListener("click", (e) => busy(e.target, async () => {
  const owner = session();
  const out = $("#out-balance");
  const counts = {};
  try {
    for (let i = 0; i < 10; i++) {
      const h = await api("/health", { token: null });
      if (!isCurrent(owner)) return;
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
    if (isCurrent(owner)) out.innerHTML = `<div class="verdict bad">${esc(err.message)}</div>`;
  }
}));

$("#run-idem").addEventListener("click", (e) => busy(e.target, async () => {
  const owner = session();
  const log = logger($("#out-idem"), owner);
  try {
    const token = await demoToken("sender", owner);
    if (!isCurrent(owner)) return;
    const key = newKey();
    const order = { pickup: "Oak Street 12", dropoff: "Main Avenue 3" };
    log.line("Idempotency-Key: " + key);
    const first = await api("/deliveries", { method: "POST", body: order, key, token });
    if (!isCurrent(owner)) return;
    log.line("1st request → delivery #" + short(first.id));
    const second = await api("/deliveries", { method: "POST", body: order, key, token });
    if (!isCurrent(owner)) return;
    log.line("2nd request, same key → delivery #" + short(second.id), first.id === second.id ? "ok" : "bad");
    let rejectedChangedPayload = false;
    try {
      await api("/deliveries", { method: "POST", body: { ...order, dropoff: "Different Street 9" }, key, token });
      log.line("Same key with a different payload was accepted", "bad");
    } catch (err) {
      rejectedChangedPayload = err.status === 409;
      log.line(`Same key, different payload → HTTP ${err.status}: ${err.message}`, rejectedChangedPayload ? "ok" : "bad");
    }
    const passed = Boolean(first.id) && first.id === second.id && rejectedChangedPayload;
    log.verdict(passed
      ? "The retry returned the original delivery and the API rejected the changed payload."
      : "The demo needs the original delivery ID and HTTP 409 for the changed payload.", passed);
  } catch (err) {
    log.line(err.message, "bad");
  }
}));

$("#run-race").addEventListener("click", (e) => busy(e.target, async () => {
  const owner = session();
  const log = logger($("#out-race"), owner);
  try {
    const [sender, c1, c2] = await Promise.all(
      ["sender", "courier1", "courier2"].map((handle) => demoToken(handle, owner)),
    );
    if (!isCurrent(owner)) return;
    const order = await api("/deliveries", {
      method: "POST", body: { pickup: "Race Street 1", dropoff: "Finish Avenue 2" }, key: newKey(), token: sender,
    });
    if (!isCurrent(owner)) return;
    log.line("Sender created order #" + short(order.id));
    log.line("courier1 and courier2 claim it at the same time…");
    const claim = (token) => api(`/deliveries/${order.id}/claim`, {
      method: "POST", body: {}, key: newKey(), token, withStatus: true,
    });
    const results = await Promise.allSettled([claim(c1), claim(c2)]);
    if (!isCurrent(owner)) return;
    let winners = 0, conflicts = 0;
    results.forEach((r, i) => {
      const name = "courier" + (i + 1);
      if (r.status === "fulfilled") {
        const won = r.value.status === 200 && r.value.data.status === "ASSIGNED";
        if (won) winners++;
        log.line(`${name} → HTTP ${r.value.status}, status ${r.value.data.status}`, won ? "ok" : "bad");
      } else {
        if (r.reason.status === 409) conflicts++;
        log.line(`${name} → HTTP ${r.reason.status}: ${r.reason.message}`, r.reason.status === 409 ? "ok" : "bad");
      }
    });
    const passed = winners === 1 && conflicts === 1;
    log.verdict(passed
      ? "Exactly one courier won. The competing claim returned HTTP 409."
      : "The demo needs exactly one HTTP 200 assignment and one HTTP 409.", passed);
  } catch (err) {
    log.line(err.message, "bad");
  }
}));

/* ---------------- start ---------------- */

checkHealth();
setInterval(checkHealth, 15000);
setInterval(() => {
  if (state.user && document.visibilityState === "visible" && !$("#modal").open) refresh(true);
}, 10000);

const savedToken = stored("sessionStorage", "cp.token");
if (savedToken) {
  authenticate(async (owner) => {
    try {
      await startSession(savedToken, owner);
    } catch (err) {
      if (isCurrent(owner)) signOut(err.message);
    }
  });
} else {
  showLogin();
}
