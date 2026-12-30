/* ============ ARK INTERACTIVE BOARD — app logic ============ */
(function () {
  "use strict";

  var STORAGE_KEY = "ark-interactiveboard-v2";
  var THEMES = {
    cyan:    { g1: "#0ea5c6", g2: "#2563eb", glow: "rgba(34,211,238,.30)" },
    violet:  { g1: "#7c6cf0", g2: "#a855f7", glow: "rgba(139,123,248,.30)" },
    emerald: { g1: "#10b981", g2: "#0ea5c6", glow: "rgba(52,211,153,.28)" },
    amber:   { g1: "#f59e0b", g2: "#f97316", glow: "rgba(251,191,36,.28)" },
    rose:    { g1: "#ec4899", g2: "#8b5cf6", glow: "rgba(232,121,249,.28)" },
    blue:    { g1: "#3b82f6", g2: "#06b6d4", glow: "rgba(96,165,250,.30)" }
  };

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- owner login (Manage is hidden from visitors) ---------- */
  var SESSION_KEY = "ark-owner-session-v1";
  function hashPw(pw) {
    var h1 = 0xdeadbeef ^ 42, h2 = 0x41c6ce57 ^ 42;
    pw = String(pw || "");
    for (var i = 0; i < pw.length; i++) {
      var c = pw.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  }
  function isOwner() {
    try { return localStorage.getItem(SESSION_KEY) === "1"; } catch (e) { return false; }
  }
  function applyOwnerVisibility() {
    var on = isOwner();
    $all(".manage-only").forEach(function (el) { el.classList.toggle("hidden", !on); });
    var loginBtn = $("ownerLoginBtn");
    if (loginBtn) loginBtn.classList.toggle("hidden", on);
    var bb = $("builderBar");
    if (bb) bb.classList.toggle("hidden", !on);
    if (on) {
      document.body.classList.toggle("builder-panel-open", !builderCollapsed);
      if (bb) bb.classList.toggle("collapsed", builderCollapsed);
      var tab = $("builderOpenTab");
      if (tab) tab.classList.toggle("hidden", !builderCollapsed);
      buildBuilderLayers();
    } else {
      document.body.classList.remove("builder-panel-open");
      if (builderOn) setBuilderOn(false);
    }
  }
  function setOwner(on) {
    try { if (on) localStorage.setItem(SESSION_KEY, "1"); else localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    applyOwnerVisibility();
  }
  var TOKEN_KEY = "ark-backend-token-v1";
  var backendMode = false;
  var backendToken = "";
  try { backendToken = localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { backendToken = ""; }
  function apiFetch(apiPath, options) {
    options = options || {};
    var headers = { "Content-Type": "application/json" };
    if (options.auth !== false && backendToken) headers["Authorization"] = "Bearer " + backendToken;
    return fetch(apiPath, {
      method: options.method || "GET",
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: res.ok, status: res.status, data: data };
      });
    }).catch(function () { return { ok: false, status: 0, data: {} }; });
  }
  function refreshFromBackend() {
    if (!backendMode) return;
    Promise.all([
      apiFetch("/api/products", { auth: false }),
      apiFetch("/api/settings", { auth: false })
    ]).then(function (results) {
      var prodRes = results[0], setRes = results[1];
      if (prodRes.ok && prodRes.data && Array.isArray(prodRes.data.products)) {
        state.products = prodRes.data.products;
      }
      if (setRes.ok && setRes.data && setRes.data.settings) {
        var hash = state.settings.ownerPasswordHash;
        state.settings = setRes.data.settings;
        if (hash) state.settings.ownerPasswordHash = hash;
      }
      applyProductOrder();
      save();
      applySettings();
      renderProducts();
      if ($("manageDrawer").classList.contains("open")) renderManageList();
    });
  }
  function loadBackendData() {
    apiFetch("/api/health", { auth: false }).then(function (res) {
      if (!res.ok) return; // static hosting (e.g. GitHub Pages) — local mode stays in charge
      backendMode = true;
      refreshFromBackend();
    });
  }
  function syncToBackend(apiPath, method, body) {
    if (!backendMode || !backendToken) return;
    apiFetch(apiPath, { method: method, body: body }).then(function (res) {
      if (res.ok) refreshFromBackend();
    });
  }
  function openLogin() {
    $("loginModal").classList.remove("hidden");
    $("loginError").classList.add("hidden");
    $("loginPw").value = "";
    document.body.style.overflow = "hidden";
    setTimeout(function () { $("loginPw").focus(); }, 80);
  }
  function closeLogin() {
    $("loginModal").classList.add("hidden");
    if ($("manageDrawer").classList.contains("open") || !$("productModal").classList.contains("hidden")) return;
    document.body.style.overflow = "";
  }
  function logoutOwner() {
    if (backendMode && backendToken) apiFetch("/api/logout", { method: "POST", body: {} });
    backendToken = "";
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    setOwner(false);
    closeManage();
    toast("Logged out — Manage is now hidden from everyone.");
  }

  /* ---------- state ---------- */
  var defaults = clone(window.ARK_DEFAULTS || { settings: {}, products: [] });
  var state = loadState();

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.settings && Array.isArray(parsed.products)) {
          if (!parsed.settings.ownerPasswordHash && defaults.settings) {
            parsed.settings.ownerPasswordHash = defaults.settings.ownerPasswordHash;
          }
          ["contentOverrides", "imageOverrides"].forEach(function (k) {
            if (!parsed.settings[k] || typeof parsed.settings[k] !== "object") parsed.settings[k] = {};
          });
          ["sectionOrder", "productOrder"].forEach(function (k) {
            if (!Array.isArray(parsed.settings[k])) parsed.settings[k] = null;
          });
          if (!Array.isArray(parsed.settings.hiddenSections)) parsed.settings.hiddenSections = [];
          return parsed;
        }
      }
    } catch (e) { /* fall through to defaults */ }
    return clone(defaults);
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
  }

  /* ---------- WhatsApp helpers ---------- */
  function normalizeNumber(num) {
    var d = String(num || "").replace(/\D/g, "");
    if (!d) return "";
    if (d.indexOf("60") === 0) return d;                // already international (MY)
    if (d.charAt(0) === "0") return "60" + d.slice(1);  // 0123... -> 60123...
    return "60" + d;                                     // 123...  -> 60123...
  }
  function waLink(message) {
    var n = normalizeNumber(state.settings.whatsappNumber);
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(message);
  }
  function genericMessage() {
    return "Hi " + (state.settings.businessName || "ARK Interactive Board") + "! 👋\n\nI'm interested in your interactive boards. Could you please share your latest models and availability?\n\nThank you!";
  }
  function productMessage(p) {
    return "Hi " + (state.settings.businessName || "ARK Interactive Board") + "! 👋\n\nI'm interested in the " + p.name + (p.size ? " (" + p.size + '")' : "") + ".\nCould you please share the full specifications, availability and a quotation?\n\nThank you!";
  }

  /* ---------- formatting ---------- */
  function fmtPrice(p) {
    var n = Number(p.price) || 0;
    if (n > 0) return "RM " + n.toLocaleString("en-MY");
    return "";
  }
  function boardWidth(size) {
    var s = Number(size) || 65;
    var w = 58 + (s - 43) * 0.85; // 55"→68%, 65"→77%, 75"→85%, 86"→95%, 98"→100%
    return Math.max(56, Math.min(100, Math.round(w))) + "%";
  }
  function chartHeights(seed) {
    var out = "", h = [55, 80, 64, 95, 72];
    for (var i = 0; i < 5; i++) out += '<i style="height:' + h[(i + (seed % 3)) % 5] + '%"></i>';
    return out;
  }
  function seriesImage(p) {
    if (p.image) return p.image;
    var hay = String(p.category || "") + " " + String(p.name || "");
    return /V7/i.test(hay) ? "assets/products/v7.jpg" : "assets/products/e3.jpg";
  }
  function visualHTML(p, seed) {
    return '<div class="p-visual" style="background-color:#eef2f7;background-image:none">' +
      '<img class="p-photo" style="width:100%;height:100%;object-fit:cover;display:block" src="' + esc(seriesImage(p)) + '" alt="' + esc(p.name) + ' — MAXHUB interactive board" loading="lazy">' +
      (p.badge ? '<span class="p-badge">' + esc(p.badge) + "</span>" : "") +
      (p.size ? '<span class="p-size">' + esc(p.size) + '″</span>' : "") +
      "</div>";
  }

  /* ---------- settings rendering ---------- */
  function applySettings() {
    var s = state.settings;
    $all("[data-bind]").forEach(function (el) {
      if (document.activeElement === el) return;
      var key = el.getAttribute("data-bind");
      if (s[key] != null) el.textContent = s[key];
    });
    $all("[data-bind-row]").forEach(function (el) {
      var key = el.getAttribute("data-bind");
      el.classList.toggle("hidden", !String(s[key] || "").trim());
    });
    var link = waLink(genericMessage());
    $all(".wa-generic").forEach(function (a) { a.href = link; });
    if (s.businessName) document.title = s.businessName + " — MAXHUB E3 & XBoard V7 Interactive Displays";
    // settings form
    ["businessName", "heroTitle", "heroSubtitle", "whatsappNumber", "phoneDisplay", "email", "address", "hours"].forEach(function (k) {
      var f = $("sf-" + k);
      if (f && document.activeElement !== f) f.value = s[k] || "";
    });
    applyBuilderOverrides();
  }

  /* ---------- catalogue ---------- */
  var filter = "all", query = "", sort = "featured";

  function matchesFilter(p) {
    if (filter === "all") return true;
    var cat = String(p.category || "").trim().toLowerCase();
    return String(filter).split("|").some(function (f) { return cat === f.trim().toLowerCase(); });
  }
  function renderFilterChips() {
    var cats = [];
    state.products.forEach(function (p) {
      var c = String(p.category || "").trim();
      if (c && cats.indexOf(c) === -1) cats.push(c);
    });
    if (filter !== "all" && cats.indexOf(filter) === -1) filter = "all";
    var host = $("filterChips");
    if (!host) return;
    host.innerHTML = ['<button class="chip-f" data-filter="all" type="button">All Models</button>']
      .concat(cats.map(function (c) {
        return '<button class="chip-f" data-filter="' + esc(c) + '" type="button">' + esc(c) + "</button>";
      })).join("");
    $all(".chip-f", host).forEach(function (chip) {
      chip.classList.toggle("active", chip.getAttribute("data-filter") === filter);
      chip.addEventListener("click", function () {
        filter = chip.getAttribute("data-filter");
        renderProducts();
      });
    });
  }
  function visibleProducts() {
    var list = state.products.filter(function (p) {
      if (!matchesFilter(p)) return false;
      if (!query) return true;
      var hay = [p.name, p.size + '"', p.category, p.resolution, p.touchPoints, p.os, (p.features || []).join(" ")]
        .join(" ").toLowerCase();
      return hay.indexOf(query) !== -1;
    });
    if (sort === "size-asc") list.sort(function (a, b) { return (a.size || 0) - (b.size || 0); });
    if (sort === "size-desc") list.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
    if (sort === "price-asc") list.sort(function (a, b) { return (a.price || 0) - (b.price || 0); });
    if (sort === "price-desc") list.sort(function (a, b) { return (b.price || 0) - (a.price || 0); });
    return list;
  }

  function renderProducts() {
    renderFilterChips();
    var grid = $("productGrid");
    var list = visibleProducts();
    $("catalogueCount").textContent =
      state.products.length + " model" + (state.products.length === 1 ? "" : "s") +
      " in the catalogue — tap Enquire on any model to get an instant WhatsApp quotation.";
    $("emptyState").classList.toggle("hidden", list.length > 0);

    grid.innerHTML = list.map(function (p, i) {
      var price = fmtPrice(p);
      var specChips = [p.resolution, p.touchPoints, p.os, p.brightness]
        .filter(Boolean).slice(0, 3)
        .map(function (s) { return "<span>" + esc(s) + "</span>"; }).join("");
      return '<article class="p-card" data-pid="' + esc(p.id) + '" style="animation-delay:' + (i * 70) + 'ms;background-color:#ffffff">' +
        visualHTML(p, i) +
        '<div class="p-body" style="background-color:#ffffff">' +
          '<span class="p-cat">' + esc(p.category || "Interactive Board") + "</span>" +
          '<h3 class="p-name">' + esc(p.name) + "</h3>" +
          (p.description ? '<p class="p-desc">' + esc(p.description) + "</p>" : "") +
          '<div class="p-specs">' + specChips + "</div>" +
          '<div class="p-foot">' +
            (price ? '<div class="p-price"><small>From</small><b>' + price + "</b></div>" : "") +
            '<div class="p-actions">' +
              '<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="' + esc(waLink(productMessage(p))) + '">Enquire</a>' +
              '<button type="button" class="btn-details" data-details="' + esc(p.id) + '">Details &amp; specs →</button>' +
            "</div>" +
          "</div>" +
        "</div></article>";
    }).join("");

    $all("[data-details]", grid).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = state.products.filter(function (x) { return x.id === btn.getAttribute("data-details"); })[0];
        if (p) openModal(p);
      });
    });
    if (builderOn) decorateProductCards();
  }

  /* ---------- product modal ---------- */
  var currentProduct = null;
  function openModal(p) {
    currentProduct = p;
    $("modalVisual").innerHTML =
      '<div class="p-visual" style="height:100%;background-color:#eef2f7;background-image:none">' +
        '<img class="p-photo" style="width:100%;height:100%;object-fit:cover;display:block" src="' + esc(seriesImage(p)) + '" alt="' + esc(p.name) + ' — MAXHUB interactive board">' +
        (p.badge ? '<span class="p-badge">' + esc(p.badge) + "</span>" : "") +
        (p.size ? '<span class="p-size">' + esc(p.size) + '″</span>' : "") +
        "</div>";
    $("modalTitle").textContent = p.name;
    var price = fmtPrice(p);
    $("modalPrice").textContent = price ? "From " + price : "Enquire on WhatsApp for a quotation";
    $("modalDesc").textContent = p.description || "";
    var specs = [
      ["Size", p.size ? p.size + " inch" : ""], ["Category", p.category],
      ["Resolution", p.resolution], ["Touch", p.touchPoints], ["System", p.os],
      ["Brightness", p.brightness], ["Connectivity", p.connectivity], ["Warranty", p.warranty]
    ].filter(function (r) { return r[1]; });
    $("modalSpecs").innerHTML = specs.map(function (r) {
      return "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd></div>";
    }).join("");
    $("modalFeatures").innerHTML = (p.features || []).map(function (f) {
      return "<li>" + esc(f) + "</li>";
    }).join("");
    $("enqMsg").value = productMessage(p);
    $("enqName").value = "";
    $("enqQty").value = 1;
    var m = $("productModal");
    m.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }
  function closeModal() {
    $("productModal").classList.add("hidden");
    document.body.style.overflow = "";
  }
  $("productModal").addEventListener("click", function (e) { if (e.target === this) closeModal(); });
  $all("[data-close-modal]").forEach(function (b) { b.addEventListener("click", closeModal); });
  $("enquiryForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var msg = $("enqMsg").value.trim() || (currentProduct ? productMessage(currentProduct) : genericMessage());
    var name = $("enqName").value.trim();
    var qty = parseInt($("enqQty").value, 10) || 1;
    if (qty > 1) msg += "\n\nQuantity: " + qty + " unit(s)";
    if (name) msg += "\nName: " + name;
    if (backendMode) {
      apiFetch("/api/enquiries", {
        method: "POST", auth: false,
        body: { name: name, quantity: qty, product: currentProduct ? currentProduct.name : "", message: $("enqMsg").value.trim() || msg }
      });
    }
    window.open(waLink(msg), "_blank", "noopener");
  });

  /* ---------- toast ---------- */
  var toastTimer = null;
  function toast(text) {
    var t = $("toast");
    t.textContent = text;
    t.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add("hidden"); }, 3200);
  }

  /* ---------- manage panel ---------- */
  function openManage() {
    if (!isOwner()) { openLogin(); return; }
    renderManageList();
    applySettings();
    $("manageDrawer").classList.add("open");
    $("manageScrim").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }
  function closeManage() {
    $("manageDrawer").classList.remove("open");
    $("manageScrim").classList.add("hidden");
    if ($("productModal").classList.contains("hidden")) document.body.style.overflow = "";
  }
  $all("[data-open-manage]").forEach(function (b) { b.addEventListener("click", openManage); });
  $("closeManage").addEventListener("click", closeManage);
  $("manageScrim").addEventListener("click", closeManage);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeModal(); closeManage(); closeLogin(); }
  });

  $all(".dtab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      $all(".dtab").forEach(function (t) { t.classList.toggle("active", t === tab); });
      $all(".dpage").forEach(function (pg) {
        pg.classList.toggle("active", pg.getAttribute("data-dpage") === tab.getAttribute("data-dtab"));
      });
    });
  });

  function renderManageList() {
    $("manageCount").textContent = state.products.length;
    $("manageList").innerHTML = state.products.map(function (p) {
      var price = fmtPrice(p);
      return '<div class="m-item" data-pid="' + esc(p.id) + '"><span class="m-drag" draggable="true" title="Drag to reorder products">⠿</span><div class="m-info"><b>' + esc(p.name) + "</b><span>" +
        esc([p.size ? p.size + '″' : "", p.category, price || "Enquire"].filter(Boolean).join(" · ")) +
        '</span></div>' +
        '<button type="button" class="m-btn" data-edit="' + esc(p.id) + '">Edit</button>' +
        '<button type="button" class="m-btn del" data-del="' + esc(p.id) + '">Delete</button></div>';
    }).join("") || '<p class="form-note">No products yet — add your first one above.</p>';

    $all("[data-edit]", $("manageList")).forEach(function (b) {
      b.addEventListener("click", function () { fillProductForm(b.getAttribute("data-edit")); });
    });
    $all("[data-del]", $("manageList")).forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-del");
        var p = state.products.filter(function (x) { return x.id === id; })[0];
        if (p && confirm('Delete "' + p.name + '" from the catalogue?')) {
          state.products = state.products.filter(function (x) { return x.id !== id; });
          save(); renderProducts(); renderManageList(); resetProductForm();
          syncToBackend("/api/products/" + encodeURIComponent(id), "DELETE", null);
          toast("Product deleted.");
        }
      });
    });
  }

  function fillProductForm(id) {
    var p = state.products.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    $("pf-id").value = p.id;
    $("pf-name").value = p.name || "";
    $("pf-size").value = p.size || 65;
    $("pf-category").value = p.category || "E3 Series";
    $("pf-badge").value = p.badge || "";
    $("pf-resolution").value = p.resolution || "";
    $("pf-touch").value = p.touchPoints || "";
    $("pf-os").value = p.os || "";
    $("pf-brightness").value = p.brightness || "";
    $("pf-conn").value = p.connectivity || "";
    $("pf-warranty").value = p.warranty || "";
    $("pf-theme").value = p.theme || "cyan";
    $("pf-desc").value = p.description || "";
    $("pf-features").value = (p.features || []).join("\n");
    setPfImage(p.image || "");
    $("pf-heading").textContent = "Edit product";
    $("pf-submit").textContent = "Save Changes";
    $("pf-cancel").classList.remove("hidden");
    $("productForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function resetProductForm() {
    $("productForm").reset();
    $("pf-id").value = "";
    $("pf-size").value = 65;
    $("pf-category").value = "E3 Series";
    $("pf-resolution").value = "4K UHD (3840 × 2160)";
    $("pf-touch").value = "20-point touch"; $("pf-os").value = "Android 13";
    $("pf-brightness").value = "450 nits"; $("pf-conn").value = "HDMI · USB-C · Wi-Fi 6";
    $("pf-warranty").value = "3-year on-site warranty";
    $("pf-heading").textContent = "Add a new product";
    $("pf-submit").textContent = "Add Product";
    $("pf-cancel").classList.add("hidden");
    setPfImage("");
  }
  $("pf-cancel").addEventListener("click", resetProductForm);

  $("productForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var id = $("pf-id").value || ("p-" + Date.now().toString(36));
    var data = {
      id: id,
      name: $("pf-name").value.trim(),
      size: Number($("pf-size").value) || 0,
      category: $("pf-category").value,
      price: 0,
      badge: $("pf-badge").value.trim(),
      resolution: $("pf-resolution").value.trim(),
      touchPoints: $("pf-touch").value.trim(),
      os: $("pf-os").value.trim(),
      brightness: $("pf-brightness").value.trim(),
      connectivity: $("pf-conn").value.trim(),
      warranty: $("pf-warranty").value.trim(),
      image: $("pf-image").value.trim(),
      theme: $("pf-theme").value,
      description: $("pf-desc").value.trim(),
      features: $("pf-features").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean)
    };
    if (!data.name) return;
    var idx = state.products.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) { state.products[idx] = data; toast("Product updated ✓"); }
    else { state.products.push(data); toast("Product added to catalogue ✓"); }
    save(); renderProducts(); renderManageList(); resetProductForm();
    if (idx >= 0) syncToBackend("/api/products/" + encodeURIComponent(data.id), "PUT", data);
    else syncToBackend("/api/products", "POST", data);
  });

  $("settingsForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var newPw = $("sf-newpw").value, confirmPw = $("sf-confirmpw").value;
    if (newPw || confirmPw) {
      if (newPw !== confirmPw) { toast("\u26a0 New passwords don't match."); return; }
      if (newPw.length < 6) { toast("\u26a0 Password must be at least 6 characters."); return; }
      state.settings.ownerPasswordHash = hashPw(newPw);
      $("sf-newpw").value = ""; $("sf-confirmpw").value = "";
    }
    ["businessName", "heroTitle", "heroSubtitle", "whatsappNumber", "phoneDisplay", "email", "address", "hours"].forEach(function (k) {
      state.settings[k] = $("sf-" + k).value.trim();
    });
    save(); applySettings(); renderProducts();
    if (backendMode && backendToken) {
      var pubSettings = clone(state.settings);
      delete pubSettings.ownerPasswordHash;
      syncToBackend("/api/settings", "PUT", pubSettings);
    }
    toast("Site info saved ✓");
  });

  $("exportBtn").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ark-interactiveboard-backup.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast("Backup downloaded ✓");
  });

  $("importInput").addEventListener("change", function () {
    var file = this.files && this.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.products)) throw new Error("bad file");
        parsed.settings = Object.assign({}, defaults.settings, parsed.settings || {});
        state = parsed;
        save(); applySettings(); renderProducts(); renderManageList(); resetProductForm();
        toast("Backup imported ✓");
      } catch (err) {
        toast("⚠ That doesn't look like an ARK backup file.");
      }
    };
    reader.readAsText(file);
    this.value = "";
  });

  $("resetBtn").addEventListener("click", function () {
    if (confirm("Reset the whole website to the original defaults? Your added products will be removed.")) {
      state = clone(defaults);
      save(); setOwner(false);
      syncToBackend("/api/reset", "POST", {});
      applySettings(); renderProducts(); renderManageList(); resetProductForm();
      toast("Website reset to defaults ✓");
      setTimeout(function () { location.reload(); }, 80);
    }
  });

  /* ---------- login events ---------- */
  $all("[data-close-login]").forEach(function (b) { b.addEventListener("click", closeLogin); });
  $("loginModal").addEventListener("click", function (e) { if (e.target === this) closeLogin(); });
  if ($("ownerLoginBtn")) $("ownerLoginBtn").addEventListener("click", openLogin);
  if ($("footerLogoutBtn")) $("footerLogoutBtn").addEventListener("click", logoutOwner);
  if ($("logoutBtn")) $("logoutBtn").addEventListener("click", logoutOwner);
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var pw = $("loginPw").value;
    function failLogin() {
      $("loginError").classList.remove("hidden");
      var panel = $("loginPanel");
      panel.classList.remove("shake");
      void panel.offsetWidth; // restart animation
      panel.classList.add("shake");
      $("loginPw").value = "";
      $("loginPw").focus();
    }
    function succeedLogin() {
      setOwner(true);
      closeLogin();
      toast("Welcome back 👋 Manage is unlocked.");
      setTimeout(openManage, 180);
    }
    function checkLocal() {
      var expected = state.settings.ownerPasswordHash || (defaults.settings && defaults.settings.ownerPasswordHash) || "";
      if (hashPw(pw) === expected) succeedLogin(); else failLogin();
    }
    if (backendMode) {
      apiFetch("/api/login", { method: "POST", auth: false, body: { password: pw } }).then(function (res) {
        if (res.ok && res.data && res.data.token) {
          backendToken = res.data.token;
          try { localStorage.setItem(TOKEN_KEY, backendToken); } catch (err) { /* ignore */ }
          succeedLogin();
          refreshFromBackend();
        } else if (res.status === 401 || res.status === 429) {
          failLogin();
        } else {
          checkLocal(); // backend unreachable — static login fallback
        }
      });
    } else {
      checkLocal();
    }
  });

  /* ---------- toolbar events ---------- */
  $("searchInput").addEventListener("input", function () {
    query = this.value.trim().toLowerCase();
    renderProducts();
  });
  $("sortSelect").addEventListener("change", function () {
    sort = this.value;
    renderProducts();
  });
  $all("[data-series-link]").forEach(function (link) {
    link.addEventListener("click", function () {
      var wantedCat = link.getAttribute("data-series-link") === "v7" ? "V7 Series|V7 MTR Series" : "E3A Series|E3C Series";
      var found = state.products.filter(function (p) {
        return String(p.category || "").trim().toLowerCase() === wantedCat.toLowerCase();
      })[0];
      filter = found ? found.category : "all";
      renderProducts();
    });
  });

  /* ---------- ambience: nav, reveal, counters, tilt, marquee ---------- */
  var nav = $("topbar");
  window.addEventListener("scroll", function () {
    nav.classList.toggle("scrolled", window.scrollY > 24);
  }, { passive: true });

  var burger = $("burger"), navLinks = $("navLinks");
  burger.addEventListener("click", function () {
    var open = navLinks.classList.toggle("open");
    burger.classList.toggle("open", open);
    burger.setAttribute("aria-expanded", String(open));
  });
  $all("a", navLinks).forEach(function (a) {
    a.addEventListener("click", function () {
      navLinks.classList.remove("open"); burger.classList.remove("open");
    });
  });

  var revealIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { en.target.classList.add("in"); revealIO.unobserve(en.target); }
    });
  }, { threshold: 0.12 });
  $all(".reveal").forEach(function (el) { revealIO.observe(el); });

  var countIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      countIO.unobserve(en.target);
      var target = Number(en.target.getAttribute("data-count")) || 0;
      var start = null;
      function step(ts) {
        if (!start) start = ts;
        var t = Math.min((ts - start) / 1500, 1);
        en.target.textContent = Math.round(target * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
  }, { threshold: 0.5 });
  $all("[data-count]").forEach(function (el) { countIO.observe(el); });

  var tiltZone = $("tiltZone"), heroBoard = $("heroBoard");
  if (tiltZone && heroBoard && window.matchMedia("(hover:hover)").matches) {
    var raf = null;
    tiltZone.addEventListener("mousemove", function (e) {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        var r = tiltZone.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        heroBoard.style.transform = "rotateY(" + (x * 14) + "deg) rotateX(" + (-y * 10) + "deg)";
        raf = null;
      });
    });
    tiltZone.addEventListener("mouseleave", function () {
      heroBoard.style.transform = "";
    });
  }

  (function buildMarquee() {
    var items = ["AI Camera · 50MP", "Auto Framing", "Speaker Tracking", "4K · 98% sRGB", "40–50 Point Touch", "Skywave Sound", "Google EDLA", "3-Year Warranty"];
    var html = items.map(function (t) { return "<span>" + t + "</span>"; }).join("");
    $("marqueeTrack").innerHTML = html + html; // duplicate for seamless loop
  })();

  /* ---------- AI camera animation (XBoard V7 showcase) ---------- */
  (function initAiDemo() {
    var room = $("aiRoom");
    if (!room) return;
    var frame = $("aiFrame"), frame2 = $("aiFrame2"), fence = $("aiFence");
    var frameTag = $("aiFrameTag"), frameTag2 = $("aiFrameTag2");
    var ring = $("voiceRing"), hud = $("aiHudText"), caption = $("aiCaption");
    var PEOPLE = [
      { name: "Ahmad", x: 14 },
      { name: "Mei",   x: 32 },
      { name: "Sarah", x: 50 },
      { name: "Raj",   x: 68 },
      { name: "Lisa",  x: 86 }
    ];
    var CAPTIONS = {
      auto: "The camera automatically adjusts its view based on how many people are in the room and where they’re sitting — so remote colleagues always see everyone, just like being there.",
      speaker: "Speaker tracking locates the sound source in real time through the 16-mic array, keeping whoever is talking perfectly centred — and it can follow two active speakers at once.",
      focus: "Intelligent Focus gives individual close-ups to multiple participants simultaneously, so remote attendees feel like they’re sitting right next to each speaker.",
      fence: "Video Fence lets you draw a precise boundary for the camera — AI framing and tracking only apply inside your zone, keeping the focus exactly where you want it."
    };
    var host = $("aiPeople");
    var shadeEls = PEOPLE.map(function (person) {
      var el = document.createElement("div");
      el.className = "person-shade";
      el.style.left = (person.x - 9.5) + "%";
      host.appendChild(el);
      return el;
    });
    var labelEls = PEOPLE.map(function (person) {
      var el = document.createElement("span");
      el.className = "person-label";
      el.style.left = person.x + "%";
      el.textContent = person.name;
      host.appendChild(el);
      return el;
    });
    var aiWorld = $("aiWorld");
    var speakerEl = $("aiSpeakerName"), zoomEl = $("aiZoom"), facesEl = $("aiFaces"), micMeter = $("aiMicMeter");
    function setWorld(cx, cy, s) {
      if (!aiWorld) return;
      var tx = 50 - cx * s, ty = 50 - cy * s;
      var minT = 100 - 100 * s;
      tx = Math.max(minT, Math.min(0, tx));
      ty = Math.max(minT, Math.min(0, ty));
      aiWorld.style.transform = "translate(" + tx + "%, " + ty + "%) scale(" + s + ")";
      if (zoomEl) zoomEl.textContent = s.toFixed(1) + "×";
    }
    var eq = $("aiEq");

    var aiMode = "auto", aiTick = 2;
    function allowedSpeakers() { return aiMode === "fence" ? [0, 1, 2] : [0, 1, 2, 3, 4]; }
    function currentSpeaker() { var a = allowedSpeakers(); return a[aiTick % a.length]; }
    function setFramePos(el, left, top, width, height) {
      el.style.left = left + "%"; el.style.top = top + "%";
      el.style.width = width + "%"; el.style.height = height + "%";
    }
    function applyAI() {
      var sp = currentSpeaker();
      var sp2 = (sp + 2) % PEOPLE.length;
      shadeEls.forEach(function (el, i) {
        el.classList.toggle("dim",
          aiMode === "speaker" ? i !== sp :
          aiMode === "focus" ? !(i === sp || i === sp2) :
          aiMode === "fence" ? i >= 3 : false);
      });
      labelEls.forEach(function (el, i) {
        el.classList.toggle("speaking", i === sp || (aiMode === "focus" && i === sp2));
      });
      if (speakerEl) speakerEl.textContent = aiMode === "focus" ? PEOPLE[sp].name + " + " + PEOPLE[sp2].name : PEOPLE[sp].name;
      if (facesEl) facesEl.textContent = aiMode === "fence" ? "3 in zone" : "5 detected";
      if (micMeter) micMeter.classList.add("live");
      if (eq) {
        eq.style.left = PEOPLE[sp].x + "%";
        eq.style.top = "31%";
        eq.classList.add("on");
      }
      frame2.classList.toggle("off", aiMode !== "focus");
      fence.classList.toggle("off", aiMode !== "fence");
      var showRing = aiMode === "speaker" || aiMode === "focus";
      ring.classList.toggle("on", showRing);
      if (showRing) {
        ring.style.left = PEOPLE[sp].x + "%";
        ring.style.top = "42%";
      }
      if (aiMode === "auto") {
        setFramePos(frame, 3, 24, 94, 62);
        frameTag.textContent = "AUTO FRAMING · 5 PEOPLE";
        hud.textContent = PEOPLE[sp].name + " is speaking · everyone in frame";
        setWorld(50, 50, 1.06);
      } else if (aiMode === "speaker") {
        setFramePos(frame, Math.max(1, PEOPLE[sp].x - 10.5), 24, 21, 62);
        frameTag.textContent = "TRACKING · " + PEOPLE[sp].name.toUpperCase();
        hud.textContent = "Tracking " + PEOPLE[sp].name + " — voice located";
        setWorld(PEOPLE[sp].x, 44, 2);
      } else if (aiMode === "focus") {
        setFramePos(frame, Math.max(1, PEOPLE[sp].x - 3), 27, 22, 53);
        setFramePos(frame2, Math.max(1, PEOPLE[sp2].x - 10.5), 24, 21, 62);
        frameTag.textContent = "FOCUS · " + PEOPLE[sp].name.toUpperCase();
        frameTag2.textContent = "FOCUS · " + PEOPLE[sp2].name.toUpperCase();
        hud.textContent = "Close-ups: " + PEOPLE[sp].name + " + " + PEOPLE[sp2].name;
        var focusSpan = Math.abs(PEOPLE[sp].x - PEOPLE[sp2].x);
        var focusZoom = Math.max(1.25, Math.min(1.9, 100 / (focusSpan + 36)));
        setWorld((PEOPLE[sp].x + PEOPLE[sp2].x) / 2, 44, focusZoom);
      } else {
        setFramePos(frame, 3, 24, 52, 62);
        frameTag.textContent = "INSIDE THE FENCE";
        hud.textContent = "Fence active · " + PEOPLE[sp].name + " speaking inside zone";
        setWorld(30, 50, 1.35);
      }
    }
    $all(".ai-mode").forEach(function (btn) {
      btn.addEventListener("click", function () {
        aiMode = btn.getAttribute("data-aimode");
        $all(".ai-mode").forEach(function (b) { b.classList.toggle("active", b === btn); });
        if (caption) caption.textContent = CAPTIONS[aiMode] || CAPTIONS.auto;
        aiTick = 2;
        applyAI();
      });
    });
    var clockEl = $("aiClock");
    if (clockEl) {
      var pad2 = function (n) { return (n < 10 ? "0" : "") + n; };
      var tickClock = function () {
        var d = new Date();
        clockEl.textContent = pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
      };
      tickClock();
      setInterval(tickClock, 1000);
    }
    setInterval(function () { aiTick++; applyAI(); }, 2800);
    applyAI();
  })();


  /* ---------- whiteboard collaboration demo (XBoard V7, two branches) ---------- */
  (function initWhiteboard() {
    var cvA = $("wbCanvasA"), cvB = $("wbCanvasB");
    if (!cvA || !cvB || !cvA.getContext) return;
    var ctxA = cvA.getContext("2d"), ctxB = cvB.getContext("2d");
    var card = $("wbCard"), statusText = $("wbStatusText"), latencyEl = $("wbLatency"), hintEl = $("wbHint");
    var btnConnect = $("wbConnectBtn"), btnRemote = $("wbRemoteBtn"), offline = $("wbOffline");
    var cursorA = $("wbCursorA"), cursorB = $("wbCursorB");
    var W = 920, H = 560;
    var connected = false, remoteBusy = false, sketchesDone = 0;
    var toolColor = "#0e2a47", toolErase = false;
    var strokes = [];
    var active = null;
    var lastActivity = Date.now();
    var latencyTimer = null;

    function posFromEvent(canvas, e) {
      var r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height];
    }
    function drawSegment(ctx, stroke, p1, p2) {
      ctx.save();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = stroke.width;
      if (stroke.erase) { ctx.globalCompositeOperation = "destination-out"; ctx.strokeStyle = "rgba(0,0,0,1)"; }
      else { ctx.globalCompositeOperation = "source-over"; ctx.strokeStyle = stroke.color; }
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
      ctx.restore();
    }
    function drawDot(ctx, stroke, p) { drawSegment(ctx, stroke, p, [p[0] + 0.01, p[1] + 0.01]); }
    function drawTextStroke(ctx, s) {
      ctx.save();
      ctx.fillStyle = s.color;
      ctx.font = "700 " + s.size + "px Sora, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(s.text, s.x, s.y);
      ctx.restore();
    }
    function redrawAll(ctx) {
      ctx.clearRect(0, 0, W, H);
      strokes.forEach(function (s) {
        if (s.text) { drawTextStroke(ctx, s); return; }
        if (s.points.length === 1) drawDot(ctx, s, s.points[0]);
        for (var i = 1; i < s.points.length; i++) drawSegment(ctx, s, s.points[i - 1], s.points[i]);
      });
    }
    function redrawBoth() { redrawAll(ctxA); redrawAll(ctxB); }
    function setCursor(el, x, y, show) {
      if (!el) return;
      el.style.left = (x / W * 100) + "%";
      el.style.top = (y / H * 100) + "%";
      el.style.opacity = show ? "1" : "0";
    }
    function strokeCountHint() {
      if (hintEl) hintEl.textContent = connected
        ? "Live link — draw on one board, it appears on the other"
        : "Pick a colour and draw — link the boards to share live";
    }

    function bindBoard(canvas, ownCtx, peerCtx, peerCursorEl) {
      canvas.addEventListener("pointerdown", function (e) {
        if (remoteBusy) return;
        e.preventDefault();
        lastActivity = Date.now();
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        var p = posFromEvent(canvas, e);
        var stroke = { color: toolColor, erase: toolErase, width: toolErase ? 30 : 5, points: [p] };
        strokes.push(stroke);
        active = { stroke: stroke, own: ownCtx };
        drawDot(ownCtx, stroke, p);
        if (connected) drawDot(peerCtx, stroke, p);
        setCursor(peerCursorEl, p[0], p[1], connected);
      });
      canvas.addEventListener("pointermove", function (e) {
        if (!active || active.own !== ownCtx) return;
        lastActivity = Date.now();
        var p = posFromEvent(canvas, e);
        var pts = active.stroke.points;
        var prev = pts[pts.length - 1];
        pts.push(p);
        drawSegment(ownCtx, active.stroke, prev, p);
        if (connected) drawSegment(peerCtx, active.stroke, prev, p);
        setCursor(peerCursorEl, p[0], p[1], connected);
      });
      function endStroke() {
        if (!active || active.own !== ownCtx) return;
        active = null;
        setCursor(peerCursorEl, 0, 0, false);
      }
      canvas.addEventListener("pointerup", endStroke);
      canvas.addEventListener("pointercancel", endStroke);
    }
    bindBoard(cvA, ctxA, ctxB, cursorB);
    bindBoard(cvB, ctxB, ctxA, cursorA);

    function linePts(x1, y1, x2, y2, n) {
      var pts = [];
      for (var i = 0; i <= n; i++) pts.push([x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n]);
      return pts;
    }
    function rectPts(x, y, w, h) {
      return linePts(x, y, x + w, y, 8).concat(linePts(x + w, y, x + w, y + h, 6),
        linePts(x + w, y + h, x, y + h, 8), linePts(x, y + h, x, y, 6));
    }
    function polyPts(coords) {
      var pts = [];
      for (var s = 0; s < coords.length - 1; s++) {
        var seg = linePts(coords[s][0], coords[s][1], coords[s + 1][0], coords[s + 1][1], 9);
        pts = pts.concat(s === 0 ? seg : seg.slice(1));
      }
      return pts;
    }
    function circlePts(cx, cy, r) {
      var pts = [];
      for (var i = 0; i <= 40; i++) { var a = i / 40 * Math.PI * 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      return pts;
    }
    var SKETCHES = [
      { color: "#165dff", text: { str: "Sales up 32%!", x: 215, y: 95, color: "#0e2a47", size: 44 }, strokes: [
        polyPts([[150, 420], [150, 130]]), polyPts([[150, 420], [770, 420]]),
        rectPts(230, 300, 90, 120), rectPts(360, 250, 90, 170), rectPts(490, 190, 90, 230), rectPts(620, 140, 90, 280),
        polyPts([[210, 330], [405, 260], [535, 205], [665, 150], [718, 118]]),
        polyPts([[718, 118], [674, 122]]), polyPts([[718, 118], [710, 162]])
      ] },
      { color: "#e11d48", text: { str: "Hello from Penang!", x: 230, y: 472, color: "#0e2a47", size: 44 }, strokes: [
        polyPts([[260, 380], [260, 250], [410, 150], [560, 250], [560, 380], [260, 380]]),
        polyPts([[372, 380], [372, 302], [448, 302], [448, 380]]),
        circlePts(665, 155, 46),
        polyPts([[665, 68], [665, 94]]), polyPts([[752, 155], [726, 155]]), polyPts([[600, 92], [620, 112]])
      ] }
    ];

    function runRemoteSketch(idx) {
      if (remoteBusy) return;
      var sk = SKETCHES[idx % SKETCHES.length];
      remoteBusy = true;
      lastActivity = Date.now();
      var strokeIdx = 0, ptIdx = 0, current = null;
      function typeText() {
        var t = sk.text, shown = 0;
        var textStroke = { text: true, x: t.x, y: t.y, color: t.color, size: t.size, text: "" };
        strokes.push(textStroke);
        setCursor(cursorA, t.x, t.y, true);
        var timer = setInterval(function () {
          shown++;
          textStroke.text = t.str.slice(0, shown);
          redrawBoth();
          if (shown >= t.str.length) {
            clearInterval(timer);
            setTimeout(function () {
              setCursor(cursorA, 0, 0, false);
              remoteBusy = false;
              sketchesDone++;
              lastActivity = Date.now();
            }, 900);
          }
        }, 70);
      }
      function finishStroke() {
        if (current) { strokes.push(current); current = null; }
        strokeIdx++; ptIdx = 0;
        if (strokeIdx >= sk.strokes.length) typeText();
        else next();
      }
      function next() {
        var pts = sk.strokes[strokeIdx];
        current = { color: sk.color, erase: false, width: 6, points: [] };
        (function step() {
          if (ptIdx >= pts.length) { finishStroke(); return; }
          var p = pts[ptIdx];
          if (ptIdx === 0) {
            current.points.push(p);
            drawDot(ctxB, current, p); drawDot(ctxA, current, p);
          } else {
            var prev = current.points[current.points.length - 1];
            current.points.push(p);
            drawSegment(ctxB, current, prev, p);
            drawSegment(ctxA, current, prev, p);
          }
          setCursor(cursorA, p[0], p[1], connected);
          ptIdx++;
          setTimeout(step, 18);
        })();
      }
      next();
    }

    function setConnected(on) {
      connected = on;
      if (card) card.classList.toggle("live", on);
      if (offline) offline.classList.toggle("hide", on);
      btnConnect.textContent = on ? "Disconnect boards" : "Link the two boards";
      btnConnect.classList.toggle("btn-primary", !on);
      btnConnect.classList.toggle("btn-ghost", on);
      if (statusText) statusText.textContent = on ? "Live — both boards synced" : "Boards not connected";
      if (latencyTimer) { clearInterval(latencyTimer); latencyTimer = null; }
      if (on) {
        if (latencyEl) latencyEl.textContent = "≈ 18 ms · Penang ↔ Puchong";
        latencyTimer = setInterval(function () {
          if (latencyEl) latencyEl.textContent = "≈ " + (14 + Math.round(Math.random() * 9)) + " ms · Penang ↔ Puchong";
        }, 1600);
        lastActivity = Date.now();
        setTimeout(function () { if (connected && strokes.length <= 1) runRemoteSketch(0); }, 800);
      } else {
        if (latencyEl) latencyEl.textContent = "";
        setCursor(cursorA, 0, 0, false);
        setCursor(cursorB, 0, 0, false);
      }
      strokeCountHint();
    }
    btnConnect.addEventListener("click", function () { setConnected(!connected); });
    btnRemote.addEventListener("click", function () {
      if (!connected) {
        setConnected(true);
        setTimeout(function () { runRemoteSketch(sketchesDone); }, 650);
      } else {
        runRemoteSketch(sketchesDone);
      }
    });

    $all(".wb-tool.swatch").forEach(function (b) {
      b.addEventListener("click", function () {
        toolColor = b.getAttribute("data-wb-color");
        toolErase = false;
        $all(".wb-tool.swatch").forEach(function (x) { x.classList.toggle("active", x === b); });
        var er = document.querySelector('[data-wb-tool="eraser"]');
        if (er) er.classList.remove("active");
      });
    });
    var eraserBtn = document.querySelector('[data-wb-tool="eraser"]');
    if (eraserBtn) eraserBtn.addEventListener("click", function () {
      toolErase = !toolErase;
      eraserBtn.classList.toggle("active", toolErase);
      if (toolErase) $all(".wb-tool.swatch").forEach(function (x) { x.classList.remove("active"); });
    });
    $("wbUndoBtn").addEventListener("click", function () { if (!remoteBusy) { strokes.pop(); redrawBoth(); } });
    $("wbClearBtn").addEventListener("click", function () { if (!remoteBusy) { strokes = []; redrawBoth(); } });

    /* gentle starter hint on HQ board */
    strokes.push({ text: true, x: 250, y: 275, color: "#b6c4d8", size: 42, text: "Sketch something…" });
    redrawBoth();

    /* idle remote activity: Penang occasionally adds a sketch */
    setInterval(function () {
      if (connected && !remoteBusy && !active && Date.now() - lastActivity > 12000) runRemoteSketch(sketchesDone);
    }, 4000);
    strokeCountHint();
  })();

  /* ---------- geometric cursor background (plain + interactive) ---------- */
  (function initGeoBg() {
    var canvas = $("geoCanvas");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    var W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var shapes = [], dots = [];
    var mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, nx: 0, ny: 0, tnx: 0, tny: 0 };
    var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function rand(a, b) { return a + Math.random() * (b - a); }
    function build() {
      var types = ["triangle", "square", "circle", "plus", "diamond"];
      shapes = [];
      for (var i = 0; i < 30; i++) {
        shapes.push({
          x: Math.random() * W, y: Math.random() * H,
          size: rand(12, 54), type: types[i % types.length],
          rot: rand(0, Math.PI * 2), depth: rand(.35, 1),
          ox: 0, oy: 0,
          color: i % 3 === 0 ? "14,42,71" : "22,93,255",
          alpha: rand(.05, .13)
        });
      }
      dots = [];
      for (var gx = 24; gx < W; gx += 46) {
        for (var gy = 24; gy < H; gy += 46) dots.push({ x: gx, y: gy });
      }
    }
    function drawShape(s, x, y, rot) {
      var u = s.size;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.strokeStyle = "rgba(" + s.color + "," + s.alpha + ")";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (s.type === "circle") {
        ctx.arc(0, 0, u * .5, 0, Math.PI * 2);
      } else if (s.type === "square") {
        ctx.rect(-u / 2, -u / 2, u, u);
      } else if (s.type === "diamond") {
        ctx.moveTo(0, -u / 2); ctx.lineTo(u / 2, 0); ctx.lineTo(0, u / 2); ctx.lineTo(-u / 2, 0); ctx.closePath();
      } else if (s.type === "plus") {
        ctx.moveTo(-u / 2, 0); ctx.lineTo(u / 2, 0); ctx.moveTo(0, -u / 2); ctx.lineTo(0, u / 2);
      } else {
        ctx.moveTo(0, -u / 2); ctx.lineTo(u / 2, u / 2); ctx.lineTo(-u / 2, u / 2); ctx.closePath();
      }
      ctx.stroke();
      ctx.restore();
    }
    function frame() {
      mouse.x += (mouse.tx - mouse.x) * .12;
      mouse.y += (mouse.ty - mouse.y) * .12;
      mouse.nx += (mouse.tnx - mouse.nx) * .06;
      mouse.ny += (mouse.tny - mouse.ny) * .06;
      ctx.clearRect(0, 0, W, H);

      var i, d, dx, dy;
      ctx.fillStyle = "rgba(10,22,40,.07)";
      for (i = 0; i < dots.length; i++) {
        var px = dots[i].x, py = dots[i].y;
        dx = px - mouse.x; dy = py - mouse.y; d = Math.sqrt(dx * dx + dy * dy);
        if (d < 150 && d > .01) {
          var push = (1 - d / 150) * 16;
          px += (dx / d) * push; py += (dy / d) * push;
        }
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }

      var placed = [];
      for (i = 0; i < shapes.length; i++) {
        var s = shapes[i];
        var bx = s.x + mouse.nx * 18 * s.depth;
        var by = s.y + mouse.ny * 18 * s.depth;
        var tx = 0, ty = 0;
        dx = bx - mouse.x; dy = by - mouse.y; d = Math.sqrt(dx * dx + dy * dy);
        if (d < 170 && d > .01) {
          var f = (1 - d / 170) * 28;
          tx = (dx / d) * f; ty = (dy / d) * f;
        }
        s.ox += (tx - s.ox) * .08;
        s.oy += (ty - s.oy) * .08;
        placed.push({ x: bx + s.ox, y: by + s.oy, s: s, d: d });
      }

      if (mouse.x > -100) {
        ctx.lineWidth = 1;
        placed.forEach(function (p) {
          if (p.d < 230) {
            ctx.strokeStyle = "rgba(22,93,255," + ((1 - p.d / 230) * .14).toFixed(3) + ")";
            ctx.beginPath();
            ctx.moveTo(mouse.x, mouse.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }
        });
      }

      placed.forEach(function (p) {
        drawShape(p.s, p.x, p.y, p.s.rot + mouse.nx * .3 * p.s.depth);
      });

      if (!reduceMotion) requestAnimationFrame(frame);
    }
    function resize() {
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
      if (reduceMotion) frame();
    }
    function setMouse(clientX, clientY) {
      mouse.tx = clientX; mouse.ty = clientY;
      mouse.tnx = W ? (clientX / W - .5) * 2 : 0;
      mouse.tny = H ? (clientY / H - .5) * 2 : 0;
    }
    window.addEventListener("mousemove", function (e) { setMouse(e.clientX, e.clientY); }, { passive: true });
    window.addEventListener("touchmove", function (e) {
      if (e.touches && e.touches[0]) setMouse(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    document.addEventListener("mouseleave", function () { mouse.tx = -9999; mouse.ty = -9999; mouse.tnx = 0; mouse.tny = 0; });
    var resizeTimer = null;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, 160);
    });
    resize();
    if (!reduceMotion) requestAnimationFrame(frame);
  })();

  /* ---------- Website Builder (owner visual editor) ---------- */
  var BUILDER_SECTIONS = ["hero", "series", "features", "ai-camera", "wb-demo", "products", "how", "faq", "contact"];
  var BUILDER_LABELS = { hero: "Hero", series: "Series", features: "Features", "ai-camera": "AI Camera", "wb-demo": "Whiteboard Demo", products: "Catalogue", how: "How to Enquire", faq: "FAQ", contact: "Contact CTA" };
  var builderOn = false;
  var builderCollapsed = false;
  try { builderCollapsed = localStorage.getItem("ark-builder-collapsed") === "1"; } catch (e) { builderCollapsed = false; }
  var builderSaveTimer = null;
  var builderFileTarget = null;
  var builderSavedRange = null;
  var draggingSectionId = null;
  var draggingPid = null;
  var manageDragEl = null;

  function closestSel(el, sel) { return (el && el.closest) ? el.closest(sel) : null; }
  function ensureBuilderSettings() {
    var s = state.settings;
    if (!s.contentOverrides || typeof s.contentOverrides !== "object") s.contentOverrides = {};
    if (!s.imageOverrides || typeof s.imageOverrides !== "object") s.imageOverrides = {};
    if (!Array.isArray(s.hiddenSections)) s.hiddenSections = [];
    if (!Array.isArray(s.sectionOrder)) s.sectionOrder = null;
    if (!Array.isArray(s.productOrder)) s.productOrder = null;
    return s;
  }
  function applyBuilderOverrides() {
    var s = ensureBuilderSettings();
    $all("[data-edit]").forEach(function (el) {
      if (document.activeElement === el) return;
      var key = el.getAttribute("data-edit");
      if (Object.prototype.hasOwnProperty.call(s.contentOverrides, key)) {
        el.innerHTML = s.contentOverrides[key];
      }
    });
    $all("[data-img]").forEach(function (img) {
      var key = img.getAttribute("data-img");
      if (s.imageOverrides[key]) img.src = s.imageOverrides[key];
    });
    if (s.sectionOrder && s.sectionOrder.length) {
      var main = $("home");
      if (main) {
        var order = s.sectionOrder.filter(function (id) { return BUILDER_SECTIONS.indexOf(id) !== -1; });
        BUILDER_SECTIONS.forEach(function (id) {
          if (order.indexOf(id) !== -1) return;
          var after = id === "wb-demo" ? order.indexOf("ai-camera") : -1;
          if (after !== -1) order.splice(after + 1, 0, id); else order.push(id);
        });
        var els = order.map(function (id) { return document.getElementById(id); }).filter(Boolean);
        var domOrder = els.slice().sort(function (x, y) { return (x.compareDocumentPosition(y) & 4) ? -1 : 1; }).map(function (e) { return e.id; });
        if (domOrder.join(",") !== order.join(",")) {
          els.forEach(function (el, i) { main.insertBefore(el, main.children[i] || null); });
        }
      }
    }
    BUILDER_SECTIONS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.toggle("builder-hidden-sec", s.hiddenSections.indexOf(id) !== -1);
    });
    buildBuilderLayers();
  }
  function applyProductOrder() {
    var s = ensureBuilderSettings();
    if (!s.productOrder || !s.productOrder.length) return;
    var rank = {};
    s.productOrder.forEach(function (id, i) { rank[id] = i; });
    state.products.sort(function (x, y) {
      var ra = rank.hasOwnProperty(x.id) ? rank[x.id] : 9999;
      var rb = rank.hasOwnProperty(y.id) ? rank[y.id] : 9999;
      return ra - rb;
    });
  }
  function builderStatus(txt) { var el = $("builderStatus"); if (el) el.textContent = txt; }
  function persistBuilderSettingsSoon() {
    builderStatus("Saving…");
    clearTimeout(builderSaveTimer);
    builderSaveTimer = setTimeout(function () {
      save();
      if (backendMode && backendToken) {
        var pub = clone(state.settings);
        delete pub.ownerPasswordHash;
        syncToBackend("/api/settings", "PUT", pub);
      }
      builderStatus("All changes saved ✓");
    }, 500);
  }
  function saveBuilderEdit(el) {
    var s = ensureBuilderSettings();
    var key = el.getAttribute("data-edit");
    s.contentOverrides[key] = el.innerHTML;
    if (key === "hero-title-text") s.heroTitle = el.textContent.trim();
    if (key === "hero-subtitle-text") s.heroSubtitle = el.textContent.trim();
    persistBuilderSettingsSoon();
  }
  function currentSectionOrder() {
    return BUILDER_SECTIONS.slice().sort(function (x, y) {
      var ea = document.getElementById(x), eb = document.getElementById(y);
      if (!ea || !eb) return 0;
      return (ea.compareDocumentPosition(eb) & 4) ? -1 : 1;
    });
  }
  function saveSectionOrderFromDOM() {
    ensureBuilderSettings().sectionOrder = currentSectionOrder();
    persistBuilderSettingsSoon();
    buildBuilderLayers();
  }
  function moveSection(id, dir) {
    var sec = document.getElementById(id);
    if (!sec || !sec.parentNode) return;
    var sibs = BUILDER_SECTIONS.map(function (x) { return document.getElementById(x); }).filter(Boolean);
    var i = sibs.indexOf(sec), j = i + dir;
    if (j < 0 || j >= sibs.length) return;
    if (dir < 0) sec.parentNode.insertBefore(sec, sibs[j]);
    else sec.parentNode.insertBefore(sibs[j], sec);
    saveSectionOrderFromDOM();
  }
  function toggleSectionHidden(id) {
    var s = ensureBuilderSettings();
    var i = s.hiddenSections.indexOf(id);
    if (i === -1) s.hiddenSections.push(id); else s.hiddenSections.splice(i, 1);
    applyBuilderOverrides();
    persistBuilderSettingsSoon();
  }
  function buildSectionHandles() {
    BUILDER_SECTIONS.forEach(function (id) {
      var sec = document.getElementById(id);
      if (!sec || sec.querySelector(":scope > .section-handle")) return;
      var h = document.createElement("div");
      h.className = "section-handle";
      h.draggable = true;
      h.setAttribute("data-section", id);
      h.innerHTML = '<span class="sh-grip" title="Drag to move this section">⠿</span><span>' + (BUILDER_LABELS[id] || id) + '</span>' +
        '<button type="button" class="sh-btn" data-sh="up" title="Move section up">↑</button>' +
        '<button type="button" class="sh-btn" data-sh="down" title="Move section down">↓</button>' +
        '<button type="button" class="sh-btn" data-sh="hide" title="Show / hide this section on the website">👁</button>';
      sec.appendChild(h);
    });
  }
  function buildBuilderLayers() {
    var box = $("builderLayers");
    if (!box) return;
    var s = ensureBuilderSettings();
    box.innerHTML = currentSectionOrder().map(function (id) {
      var hidden = s.hiddenSections.indexOf(id) !== -1;
      return '<div class="layer-row' + (hidden ? ' is-hidden' : '') + '" draggable="true" data-section="' + id + '">' +
        '<span class="layer-grip" title="Drag to reorder this section">⠿</span>' +
        '<span class="layer-name">' + (BUILDER_LABELS[id] || id) + '</span>' +
        '<button type="button" class="layer-btn" data-lact="up" title="Move up">↑</button>' +
        '<button type="button" class="layer-btn" data-lact="down" title="Move down">↓</button>' +
        '<button type="button" class="layer-btn" data-lact="hide" title="Show / hide section">' + (hidden ? "🚫" : "👁") + '</button></div>';
    }).join("");
  }
  function setBuilderCollapsed(c) {
    builderCollapsed = c;
    try { localStorage.setItem("ark-builder-collapsed", c ? "1" : "0"); } catch (e) { /* ignore */ }
    var bar = $("builderBar");
    if (bar) bar.classList.toggle("collapsed", c);
    var tab = $("builderOpenTab");
    if (tab) tab.classList.toggle("hidden", !c);
    document.body.classList.toggle("builder-panel-open", !c);
    buildBuilderLayers();
  }
  function decorateProductCards() {
    $all("#productGrid .p-card").forEach(function (card) {
      if (card.querySelector(".card-handle")) return;
      var btn = card.querySelector("[data-details]");
      var pid = card.getAttribute("data-pid") || (btn ? btn.getAttribute("data-details") : "");
      if (pid) card.setAttribute("data-pid", pid);
      var h = document.createElement("div");
      h.className = "card-handle";
      h.draggable = true;
      h.title = "Drag to reorder products";
      h.textContent = "⠿ Move";
      card.appendChild(h);
    });
  }
  function commitProductCardOrder() {
    var ids = $all("#productGrid .p-card").map(function (c) { return c.getAttribute("data-pid"); }).filter(Boolean);
    var byId = {};
    state.products.forEach(function (p) { byId[p.id] = p; });
    var visibleSet = {};
    ids.forEach(function (id) { visibleSet[id] = true; });
    var queue = ids.slice(), out = [];
    state.products.forEach(function (p) {
      out.push(visibleSet[p.id] ? (byId[queue.shift()] || p) : p);
    });
    state.products = out.filter(Boolean);
    ensureBuilderSettings().productOrder = state.products.map(function (p) { return p.id; });
    save();
    persistBuilderSettingsSoon();
    if ($("manageDrawer").classList.contains("open")) renderManageList();
  }
  function commitManageOrder() {
    var ids = $all("#manageList .m-item").map(function (it) { return it.getAttribute("data-pid"); }).filter(Boolean);
    var byId = {};
    state.products.forEach(function (p) { byId[p.id] = p; });
    var ordered = ids.map(function (id) { return byId[id]; }).filter(Boolean);
    state.products.forEach(function (p) { if (ordered.indexOf(p) === -1) ordered.push(p); });
    state.products = ordered;
    ensureBuilderSettings().productOrder = state.products.map(function (p) { return p.id; });
    save();
    renderProducts();
    persistBuilderSettingsSoon();
  }
  function fileToDataURL(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var max = 1100;
          var w = img.naturalWidth, h = img.naturalHeight;
          var scale = Math.min(1, max / Math.max(w, h));
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          cb(canvas.toDataURL("image/jpeg", 0.82));
        } catch (e) { cb(reader.result); }
      };
      img.onerror = function () { cb(reader.result); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  function openBuilderFilePicker(target) {
    builderFileTarget = target;
    var f = $("builderFileInput");
    if (f) { f.value = ""; f.click(); }
  }
  function applyBuilderImage(target, url) {
    if (!target || !url) return;
    if (target.type === "img") {
      ensureBuilderSettings().imageOverrides[target.key] = url;
      $all('img[data-img="' + target.key + '"]').forEach(function (img) { img.src = url; });
      persistBuilderSettingsSoon();
      toast("Picture updated ✓");
    } else if (target.type === "product") {
      var prod = state.products.filter(function (x) { return x.id === target.id; })[0];
      if (prod) {
        prod.image = url;
        save();
        renderProducts();
        if (backendMode && backendToken) syncToBackend("/api/products/" + encodeURIComponent(prod.id), "PUT", prod);
        toast("Product picture updated ✓");
      }
    }
  }
  function updatePfPreview() {
    var inp = $("pf-image"), img = $("pf-preview"), txt = $("pf-dropText");
    if (!inp || !img) return;
    var u = inp.value.trim();
    if (u) {
      img.src = u;
      img.classList.remove("hidden");
      if (txt) txt.classList.add("hidden");
    } else {
      img.removeAttribute("src");
      img.classList.add("hidden");
      if (txt) txt.classList.remove("hidden");
    }
  }
  function setPfImage(url) {
    var inp = $("pf-image");
    if (inp) inp.value = url || "";
    updatePfPreview();
  }
  function handlePfFile(f) {
    if (!f || !f.type || f.type.indexOf("image/") !== 0) { toast("Please choose an image file."); return; }
    fileToDataURL(f, function (url) {
      setPfImage(url);
      toast("Picture added — remember to click Add/Save product ✓");
    });
  }
  function builderFormat(cmd) {
    if (!builderSavedRange) { toast("Click some text first, select it, then press B or I."); return; }
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(builderSavedRange);
    document.execCommand(cmd, false, null);
    var n = builderSavedRange.startContainer;
    var el = (n.nodeType === 1) ? n : n.parentElement;
    var ed = closestSel(el, "[data-edit]");
    if (ed) saveBuilderEdit(ed);
    sel.removeAllRanges();
    sel.addRange(builderSavedRange);
  }
  function setBuilderOn(on) {
    builderOn = on;
    document.body.classList.toggle("builder-on", on);
    var bar = $("builderBar");
    if (bar) bar.classList.toggle("editing", on);
    var tg = $("builderToggle");
    if (tg) { tg.textContent = on ? "✓ Done" : "✏️ Edit Page"; tg.classList.toggle("on", on); }
    var hint = $("builderHint");
    if (hint) hint.classList.toggle("hidden", !on);
    $all("[data-edit]").forEach(function (el) {
      if (on) { el.setAttribute("contenteditable", "true"); el.setAttribute("spellcheck", "false"); }
      else { el.removeAttribute("contenteditable"); if (document.activeElement === el) el.blur(); }
    });
    if (on) {
      buildSectionHandles();
      if (sort !== "featured") {
        sort = "featured";
        var ss = $("sortSelect");
        if (ss) ss.value = "featured";
        renderProducts();
      }
      decorateProductCards();
      builderStatus("Editing — click text to type");
      toast("🎨 Builder on — click any text to edit, drag ⠿ to reorder, click a picture to replace it.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      persistBuilderSettingsSoon();
    }
  }
  function resetBuilderPage() {
    if (!confirm("Reset ALL builder edits (page texts, pictures, section order, product order) back to the original website? Your products stay untouched.")) return;
    var s = ensureBuilderSettings();
    s.contentOverrides = {};
    s.imageOverrides = {};
    s.sectionOrder = null;
    s.hiddenSections = [];
    s.productOrder = null;
    save();
    persistBuilderSettingsSoon();
    toast("Page reset — reloading original layout…");
    setTimeout(function () { location.reload(); }, backendMode ? 1500 : 120);
  }

  /* builder: toolbar wiring */
  $("builderCollapse").addEventListener("click", function () { setBuilderCollapsed(true); });
  $("builderOpenTab").addEventListener("click", function () { setBuilderCollapsed(false); });
  $("builderToggle").addEventListener("click", function () { setBuilderOn(!builderOn); });
  $("builderBold").addEventListener("click", function () { builderFormat("bold"); });
  $("builderItalic").addEventListener("click", function () { builderFormat("italic"); });
  $("builderAddProduct").addEventListener("click", function () {
    openManage();
    setTimeout(function () { var n = $("pf-name"); if (n) n.focus(); }, 250);
  });
  $("builderManage").addEventListener("click", function () { openManage(); });
  $("builderReset").addEventListener("click", resetBuilderPage);
  $("builderHint").addEventListener("click", function (e) {
    if (closestSel(e.target, ".bh-done")) setBuilderOn(false);
  });
  $("builderFileInput").addEventListener("change", function (e) {
    var f = e.target.files && e.target.files[0];
    if (f && builderFileTarget) fileToDataURL(f, function (url) { applyBuilderImage(builderFileTarget, url); });
    e.target.value = "";
  });
  var openBuilderBtn = $("openBuilderBtn");
  if (openBuilderBtn) openBuilderBtn.addEventListener("click", function () {
    closeManage();
    setBuilderOn(true);
  });

  /* builder: inline text editing */
  document.addEventListener("input", function (e) {
    if (!builderOn) return;
    var el = closestSel(e.target, "[data-edit]");
    if (el) saveBuilderEdit(el);
  });
  document.addEventListener("selectionchange", function () {
    if (!builderOn) return;
    var sel = window.getSelection();
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      var n = r.startContainer;
      var el = (n.nodeType === 1) ? n : n.parentElement;
      if (closestSel(el, "[data-edit]")) builderSavedRange = r.cloneRange();
    }
  });
  document.addEventListener("click", function (e) {
    var shBtn = closestSel(e.target, ".sh-btn");
    if (shBtn) {
      var handle = closestSel(shBtn, ".section-handle");
      var sid = handle ? handle.getAttribute("data-section") : "";
      var act = shBtn.getAttribute("data-sh");
      if (act === "up") moveSection(sid, -1);
      else if (act === "down") moveSection(sid, 1);
      else if (act === "hide") {
        toggleSectionHidden(sid);
        toast(sid && ensureBuilderSettings().hiddenSections.indexOf(sid) !== -1 ? "Section hidden from visitors (still visible here in the builder)." : "Section shown again.");
      }
      return;
    }
    if (!builderOn) return;
    if (closestSel(e.target, "#builderBar") || closestSel(e.target, "#builderOpenTab") || closestSel(e.target, ".section-handle") ||
        closestSel(e.target, ".card-handle") || closestSel(e.target, ".builder-hint")) return;
    var img = closestSel(e.target, "img[data-img]");
    if (img) {
      e.preventDefault();
      openBuilderFilePicker({ type: "img", key: img.getAttribute("data-img") });
      return;
    }
    var photo = closestSel(e.target, ".p-photo");
    if (photo) {
      e.preventDefault();
      var card = closestSel(photo, ".p-card");
      var pid = card ? card.getAttribute("data-pid") : "";
      if (pid) openBuilderFilePicker({ type: "product", id: pid });
      return;
    }
    var ed = closestSel(e.target, "[data-edit]");
    if (ed) {
      if (closestSel(e.target, "summary") || closestSel(e.target, "a")) e.preventDefault();
      return;
    }
    if (closestSel(e.target, "a,button,summary,input,select,textarea")) e.preventDefault();
  }, true);

  /* builder sidebar: layers list (drag rows to reorder sections) */
  var layerDragEl = null;
  var layersBox = $("builderLayers");
  layersBox.addEventListener("click", function (e) {
    var b = closestSel(e.target, ".layer-btn");
    if (!b) return;
    var row = closestSel(b, ".layer-row");
    var sid = row ? row.getAttribute("data-section") : "";
    var act = b.getAttribute("data-lact");
    if (act === "up") moveSection(sid, -1);
    else if (act === "down") moveSection(sid, 1);
    else if (act === "hide") toggleSectionHidden(sid);
  });
  layersBox.addEventListener("dragstart", function (e) {
    var row = closestSel(e.target, ".layer-row");
    if (!row) return;
    layerDragEl = row;
    row.classList.add("dragging");
    try { e.dataTransfer.setData("text/plain", row.getAttribute("data-section") || ""); } catch (err) { /* ignore */ }
    e.dataTransfer.effectAllowed = "move";
  });
  layersBox.addEventListener("dragover", function (e) {
    if (!layerDragEl) return;
    var row = closestSel(e.target, ".layer-row");
    if (!row || row === layerDragEl) return;
    e.preventDefault();
    var rect = row.getBoundingClientRect();
    if (e.clientY > rect.top + rect.height / 2) row.parentNode.insertBefore(layerDragEl, row.nextSibling);
    else row.parentNode.insertBefore(layerDragEl, row);
    $all("#builderLayers .layer-row.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
    row.classList.add("builder-drop");
  });
  layersBox.addEventListener("dragend", function () {
    if (!layerDragEl) return;
    layerDragEl.classList.remove("dragging");
    layerDragEl = null;
    $all("#builderLayers .layer-row.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
    var ids = $all("#builderLayers .layer-row").map(function (r) { return r.getAttribute("data-section"); }).filter(Boolean);
    var main = $("home");
    if (main) {
      ids.map(function (id) { return document.getElementById(id); }).filter(Boolean)
        .forEach(function (el, i) { main.insertBefore(el, main.children[i] || null); });
    }
    saveSectionOrderFromDOM();
  });

  /* builder: drag sections */
  document.addEventListener("dragstart", function (e) {
    var h = closestSel(e.target, ".section-handle");
    if (h) {
      draggingSectionId = h.getAttribute("data-section");
      try { e.dataTransfer.setData("text/plain", draggingSectionId); } catch (err) { /* ignore */ }
      e.dataTransfer.effectAllowed = "move";
    }
  });
  document.addEventListener("dragover", function (e) {
    if (!builderOn || !draggingSectionId) return;
    var el = e.target;
    while (el && BUILDER_SECTIONS.indexOf(el.id) === -1) el = el.parentElement;
    if (!el || el.id === draggingSectionId) return;
    e.preventDefault();
    var rect = el.getBoundingClientRect();
    var after = e.clientY > rect.top + rect.height / 2;
    var dragEl = document.getElementById(draggingSectionId);
    if (dragEl) {
      if (after) el.parentNode.insertBefore(dragEl, el.nextSibling);
      else el.parentNode.insertBefore(dragEl, el);
    }
    $all("main>section.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
    el.classList.add("builder-drop");
  });
  document.addEventListener("dragend", function (e) {
    if (draggingSectionId) {
      saveSectionOrderFromDOM();
      draggingSectionId = null;
    }
    $all("main>section.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
  });

  /* builder: drag product cards */
  $("productGrid").addEventListener("dragstart", function (e) {
    var h = closestSel(e.target, ".card-handle");
    if (!h) return;
    var card = closestSel(h, ".p-card");
    draggingPid = card ? card.getAttribute("data-pid") : null;
    try { e.dataTransfer.setData("text/plain", draggingPid || ""); } catch (err) { /* ignore */ }
    e.dataTransfer.effectAllowed = "move";
  });
  $("productGrid").addEventListener("dragover", function (e) {
    if (!draggingPid) return;
    var card = closestSel(e.target, ".p-card");
    if (!card || card.getAttribute("data-pid") === draggingPid) return;
    e.preventDefault();
    var dragCard = null;
    $all("#productGrid .p-card").forEach(function (c) { if (c.getAttribute("data-pid") === draggingPid) dragCard = c; });
    if (!dragCard) return;
    var rect = card.getBoundingClientRect();
    var after = e.clientY > rect.top + rect.height / 2;
    if (after) card.parentNode.insertBefore(dragCard, card.nextSibling);
    else card.parentNode.insertBefore(dragCard, card);
    $all("#productGrid .p-card.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
    card.classList.add("builder-drop");
  });
  $("productGrid").addEventListener("dragend", function () {
    if (draggingPid) {
      commitProductCardOrder();
      draggingPid = null;
    }
    $all("#productGrid .p-card.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
  });

  /* manage: drag-to-reorder product list */
  $("manageList").addEventListener("dragstart", function (e) {
    var h = closestSel(e.target, ".m-drag");
    if (!h) return;
    manageDragEl = closestSel(h, ".m-item");
    if (manageDragEl) manageDragEl.classList.add("dragging");
    try { e.dataTransfer.setData("text/plain", ""); } catch (err) { /* ignore */ }
    e.dataTransfer.effectAllowed = "move";
  });
  $("manageList").addEventListener("dragover", function (e) {
    if (!manageDragEl) return;
    var item = closestSel(e.target, ".m-item");
    if (!item || item === manageDragEl) return;
    e.preventDefault();
    var rect = item.getBoundingClientRect();
    if (e.clientY > rect.top + rect.height / 2) item.parentNode.insertBefore(manageDragEl, item.nextSibling);
    else item.parentNode.insertBefore(manageDragEl, item);
    $all("#manageList .m-item.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
    item.classList.add("builder-drop");
  });
  $("manageList").addEventListener("dragend", function () {
    if (manageDragEl) {
      manageDragEl.classList.remove("dragging");
      manageDragEl = null;
      $all("#manageList .m-item.builder-drop").forEach(function (x) { x.classList.remove("builder-drop"); });
      commitManageOrder();
      toast("Catalogue order saved ✓");
    }
  });

  /* manage: product picture dropzone */
  var pfDrop = $("pf-drop");
  if (pfDrop) {
    pfDrop.addEventListener("click", function (e) { e.preventDefault(); $("pf-file").click(); });
    pfDrop.addEventListener("dragover", function (e) { e.preventDefault(); pfDrop.classList.add("drag-over"); });
    pfDrop.addEventListener("dragleave", function () { pfDrop.classList.remove("drag-over"); });
    pfDrop.addEventListener("drop", function (e) {
      e.preventDefault();
      pfDrop.classList.remove("drag-over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handlePfFile(f);
    });
  }
  $("pf-file").addEventListener("change", function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) handlePfFile(f);
    e.target.value = "";
  });
  $("pf-image").addEventListener("input", updatePfPreview);


  /* ---------- init ---------- */
  $("year").textContent = new Date().getFullYear();
  applySettings();
  applyOwnerVisibility();
  renderProducts();
  resetProductForm();
  if (window.fetch) loadBackendData();
  if (window.location.hash === "#owner") setTimeout(openLogin, 400);
})();
