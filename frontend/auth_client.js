(function () {
  const ACCESS_KEY = "spms_access_token";
  const REFRESH_KEY = "spms_refresh_token";
  const USER_KEY = "spms_user";

  const origFetch = window.fetch.bind(window);
  let refreshingPromise = null;

  function getAccessToken() {
    return localStorage.getItem(ACCESS_KEY) || "";
  }

  function getRefreshToken() {
    return localStorage.getItem(REFRESH_KEY) || "";
  }

  function getUser() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch (_) {
      return null;
    }
  }

  function saveAuth(data) {
    if (data.access_token) localStorage.setItem(ACCESS_KEY, data.access_token);
    if (data.refresh_token) localStorage.setItem(REFRESH_KEY, data.refresh_token);
    if (data.user) localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  }

  function clearAuth() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
  }

  async function tryRefreshToken() {
    const rt = getRefreshToken();
    if (!rt) return false;
    if (!refreshingPromise) {
      refreshingPromise = origFetch("/api/v1/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: rt }),
      })
        .then(async (res) => {
          if (!res.ok) return false;
          const body = await res.json();
          if (body && body.data && body.data.access_token) {
            localStorage.setItem(ACCESS_KEY, body.data.access_token);
            return true;
          }
          return false;
        })
        .catch(() => false)
        .finally(() => {
          refreshingPromise = null;
        });
    }
    return refreshingPromise;
  }

  function isProtectedApi(urlStr) {
    if (typeof urlStr !== "string") return false;
    const isApi = urlStr.startsWith("/api/") || urlStr.startsWith(window.location.origin + "/api/");
    if (!isApi) return false;
    if (urlStr.includes("/api/v1/auth/login") || urlStr.includes("/api/v1/auth/refresh")) return false;
    return true;
  }

  window.fetch = async function (input, init) {
    const urlStr = typeof input === "string" ? input : (input && input.url) || "";
    const opts = init ? Object.assign({}, init) : {};
    if (isProtectedApi(urlStr)) {
      const token = getAccessToken();
      if (token) {
        const headers = new Headers(opts.headers || (input instanceof Request ? input.headers : undefined));
        if (!headers.has("Authorization")) {
          headers.set("Authorization", "Bearer " + token);
        }
        opts.headers = headers;
      }
    }

    let res = await origFetch(input, opts);
    if (res.status === 401 && isProtectedApi(urlStr)) {
      const refreshed = await tryRefreshToken();
      if (refreshed) {
        const headers = new Headers(opts.headers || {});
        headers.set("Authorization", "Bearer " + getAccessToken());
        opts.headers = headers;
        res = await origFetch(input, opts);
      } else {
        clearAuth();
        if (window.spmsShowLoginModal) window.spmsShowLoginModal();
      }
    }
    return res;
  };

  function injectAuthUI() {
    if (document.getElementById("spms-auth-bar")) return;

    const bar = document.createElement("div");
    bar.id = "spms-auth-bar";
    bar.style.cssText =
      "position:fixed;bottom:14px;right:14px;z-index:9998;display:flex;align-items:center;gap:8px;" +
      "background:#0f172a;border:1px solid #334155;border-radius:10px;padding:7px 12px;" +
      "box-shadow:0 8px 24px rgba(0,0,0,0.45);font-family:sans-serif;font-size:12px;color:#e2e8f0;";

    const user = getUser();
    const hasToken = !!getAccessToken();
    if (hasToken && user) {
      const roleText = (user.roles || []).join(", ");
      bar.innerHTML =
        `<span style="color:#34d399;font-weight:700;">● ${user.username}</span>` +
        `<span style="color:#94a3b8;font-size:11px;">(${roleText})</span>` +
        `<button id="spms-logout-btn" style="background:#be123c;color:#fff;border:none;border-radius:6px;padding:4px 9px;cursor:pointer;font-weight:600;font-size:11px;">Đăng xuất</button>`;
    } else {
      bar.innerHTML =
        `<span style="color:#fbbf24;font-weight:600;">Chưa đăng nhập</span>` +
        `<button id="spms-open-login-btn" style="background:#0284c7;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;font-weight:600;font-size:11px;">Đăng nhập</button>`;
    }
    document.body.appendChild(bar);

    const modal = document.createElement("div");
    modal.id = "spms-login-modal";
    modal.style.cssText =
      "position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.78);display:none;align-items:center;justify-content:center;font-family:sans-serif;";
    modal.innerHTML = `
      <div style="background:#0f172a;border:1px solid #334155;border-radius:14px;width:360px;padding:22px;color:#f1f5f9;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="margin:0;font-size:15px;font-weight:800;color:#38bdf8;">ĐĂNG NHẬP HỆ THỐNG SPMS</h3>
          <button id="spms-close-login" style="background:none;border:none;color:#94a3b8;font-size:18px;cursor:pointer;">&times;</button>
        </div>
        <form id="spms-login-form" style="display:flex;flex-direction:column;gap:10px;">
          <div>
            <label style="display:block;font-size:11px;color:#94a3b8;margin-bottom:4px;">Tên đăng nhập</label>
            <input id="spms-login-user" type="text" value="admin" required style="width:100%;box-sizing:border-box;background:#020617;border:1px solid #334155;border-radius:8px;padding:8px 10px;color:#fff;font-size:13px;">
          </div>
          <div>
            <label style="display:block;font-size:11px;color:#94a3b8;margin-bottom:4px;">Mật khẩu</label>
            <input id="spms-login-pass" type="password" value="Admin@123" required style="width:100%;box-sizing:border-box;background:#020617;border:1px solid #334155;border-radius:8px;padding:8px 10px;color:#fff;font-size:13px;">
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;font-size:10px;">
            <button type="button" class="spms-quick" data-u="admin" data-p="Admin@123" style="background:#1e293b;color:#38bdf8;border:1px solid #334155;border-radius:5px;padding:3px 7px;cursor:pointer;">admin</button>
            <button type="button" class="spms-quick" data-u="dispatcher1" data-p="Dispatch@123" style="background:#1e293b;color:#34d399;border:1px solid #334155;border-radius:5px;padding:3px 7px;cursor:pointer;">dispatcher1</button>
            <button type="button" class="spms-quick" data-u="approver1" data-p="Approve@123" style="background:#1e293b;color:#fbbf24;border:1px solid #334155;border-radius:5px;padding:3px 7px;cursor:pointer;">approver1</button>
            <button type="button" class="spms-quick" data-u="operator1" data-p="Oper@123" style="background:#1e293b;color:#c084fc;border:1px solid #334155;border-radius:5px;padding:3px 7px;cursor:pointer;">operator1</button>
          </div>
          <div id="spms-login-err" style="display:none;color:#fb7185;font-size:11px;"></div>
          <button type="submit" style="margin-top:4px;background:#0284c7;color:#fff;border:none;border-radius:8px;padding:9px;font-weight:700;font-size:13px;cursor:pointer;">Đăng nhập</button>
        </form>
      </div>`;
    document.body.appendChild(modal);

    window.spmsShowLoginModal = function () {
      modal.style.display = "flex";
    };

    const openBtn = document.getElementById("spms-open-login-btn");
    if (openBtn) openBtn.onclick = () => (modal.style.display = "flex");
    document.getElementById("spms-close-login").onclick = () => (modal.style.display = "none");

    const logoutBtn = document.getElementById("spms-logout-btn");
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        try {
          await origFetch("/api/v1/auth/logout", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + getAccessToken(),
            },
            body: JSON.stringify({ refresh_token: getRefreshToken() }),
          });
        } catch (_) {}
        clearAuth();
        window.location.reload();
      };
    }

    modal.querySelectorAll(".spms-quick").forEach((btn) => {
      btn.onclick = () => {
        document.getElementById("spms-login-user").value = btn.dataset.u;
        document.getElementById("spms-login-pass").value = btn.dataset.p;
      };
    });

    document.getElementById("spms-login-form").onsubmit = async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("spms-login-err");
      errEl.style.display = "none";
      const username = document.getElementById("spms-login-user").value.trim();
      const password = document.getElementById("spms-login-pass").value;
      try {
        const res = await origFetch("/api/v1/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
        });
        const body = await res.json();
        if (!res.ok) {
          errEl.textContent = body.message || "Đăng nhập thất bại";
          errEl.style.display = "block";
          return;
        }
        saveAuth(body.data);
        modal.style.display = "none";
        window.location.reload();
      } catch (err) {
        errEl.textContent = "Lỗi kết nối: " + err;
        errEl.style.display = "block";
      }
    };

    if (!hasToken) {
      modal.style.display = "flex";
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectAuthUI);
  } else {
    injectAuthUI();
  }
})();
