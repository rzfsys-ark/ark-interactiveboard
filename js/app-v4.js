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
  }

  /* ---------- catalogue ---------- */
  var filter = "all", query = "", sort = "featured";

  function matchesFilter(p) {
    if (filter === "all") return true;
    return String(p.category || "").trim().toLowerCase() === String(filter).trim().toLowerCase();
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
      return '<article class="p-card" style="animation-delay:' + (i * 70) + 'ms;background-color:#ffffff">' +
        visualHTML(p, i) +
        '<div class="p-body" style="background-color:#ffffff">' +
          '<span class="p-cat">' + esc(p.category || "Interactive Board") + "</span>" +
          '<h3 class="p-name">' + esc(p.name) + "</h3>" +
          (p.description ? '<p class="p-desc">' + esc(p.description) + "</p>" : "") +
          '<div class="p-specs">' + specChips + "</div>" +
          '<div class="p-foot">' +
            '<div class="p-price"><small>' + (price ? "From" : "Get a Quote") + "</small><b" +
              (price ? "" : ' class="enquire"') + ">" + (price || "Enquire Now") + "</b></div>" +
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
      return '<div class="m-item"><div class="m-info"><b>' + esc(p.name) + "</b><span>" +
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
      var wantedCat = link.getAttribute("data-series-link") === "v7" ? "V7 Series" : "E3 Series";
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
      } else if (aiMode === "speaker") {
        setFramePos(frame, Math.max(1, PEOPLE[sp].x - 10.5), 24, 21, 62);
        frameTag.textContent = "TRACKING · " + PEOPLE[sp].name.toUpperCase();
        hud.textContent = "Tracking " + PEOPLE[sp].name + " — voice located";
      } else if (aiMode === "focus") {
        setFramePos(frame, Math.max(1, PEOPLE[sp].x - 3), 27, 22, 53);
        setFramePos(frame2, Math.max(1, PEOPLE[sp2].x - 10.5), 24, 21, 62);
        frameTag.textContent = "FOCUS · " + PEOPLE[sp].name.toUpperCase();
        frameTag2.textContent = "FOCUS · " + PEOPLE[sp2].name.toUpperCase();
        hud.textContent = "Close-ups: " + PEOPLE[sp].name + " + " + PEOPLE[sp2].name;
      } else {
        setFramePos(frame, 3, 24, 52, 62);
        frameTag.textContent = "INSIDE THE FENCE";
        hud.textContent = "Fence active · " + PEOPLE[sp].name + " speaking inside zone";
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
    setInterval(function () { aiTick++; applyAI(); }, 2800);
    applyAI();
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

  /* ---------- init ---------- */
  $("year").textContent = new Date().getFullYear();
  applySettings();
  applyOwnerVisibility();
  renderProducts();
  resetProductForm();
  if (window.fetch) loadBackendData();
  if (window.location.hash === "#owner") setTimeout(openLogin, 400);
})();
