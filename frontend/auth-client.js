/*
  ==============================================================================
  TỔNG CÔNG TY TÂN CẢNG SÀI GÒN (SNP) - HỆ THỐNG ĐIỀU HÀNH KHAI THÁC CẢNG SPMS
  NGƯỜI THỰC HIỆN: Nguyễn Đặng Việt (Frontend Developer - FE)
  VAI TRÒ: Frontend Developer / Lập trình viên Giao diện
  PHÂN CÔNG: V.0 (Hoàn thiện Login/Logout và kết nối token trên FE) & V.1 (Thành phần UI dùng chung)
  MODULE: Shared JWT Auth Client, Fetch Interceptor & Session/RBAC UI
  ==============================================================================
*/
(function () {
  const ACCESS_TOKEN_KEY = 'spms.accessToken';
  const REFRESH_TOKEN_KEY = 'spms.refreshToken';
  const USER_KEY = 'spms.user';
  const originalFetch = window.fetch.bind(window);
  let refreshPromise = null;
  let loginOverlay;
  let sessionBadge;

  // ----------------------------------------------------------------------------
  // Function: getAccessToken
  // Mục đích sử dụng: Lấy access token hiện tại từ localStorage.
  // ----------------------------------------------------------------------------
  function getAccessToken() {
    return sessionStorage.getItem(ACCESS_TOKEN_KEY);
  }

  // ----------------------------------------------------------------------------
  // Function: getUser
  // Mục đích sử dụng: Đọc và giải mã thông tin người dùng đang đăng nhập từ localStorage.
  // ----------------------------------------------------------------------------
  function getUser() {
    try {
      return JSON.parse(sessionStorage.getItem(USER_KEY) || 'null');
    } catch (error) {
      clearSession();
      return null;
    }
  }

  // ----------------------------------------------------------------------------
  // Function: clearSession
  // Mục đích sử dụng: Xóa toàn bộ thông tin phiên đăng nhập (token, user) khỏi localStorage.
  // ----------------------------------------------------------------------------
  function clearSession() {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }

  // ----------------------------------------------------------------------------
  // Function: showMessage
  // Mục đích sử dụng: Hiển thị thông báo trạng thái hoặc lỗi trên hộp thoại đăng nhập.
  // ----------------------------------------------------------------------------
  function showMessage(message, isError) {
    const messageElement = document.getElementById('spms-auth-message');
    if (!messageElement) return;
    messageElement.textContent = message;
    messageElement.className = isError
      ? 'mt-3 text-sm text-rose-300'
      : 'mt-3 text-sm text-emerald-300';
    messageElement.classList.remove('hidden');
  }

  // ----------------------------------------------------------------------------
  // Function: showLogin
  // Mục đích sử dụng: Mở lớp phủ (overlay) đăng nhập và hiển thị thông báo tùy chọn.
  // ----------------------------------------------------------------------------
  function showLogin(message) {
    if (!loginOverlay) return;
    loginOverlay.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    const usernameField = document.getElementById('spms-username');
    if (usernameField) usernameField.focus();
    if (message) showMessage(message, true);
  }

  // ----------------------------------------------------------------------------
  // Function: hideLogin
  // Mục đích sử dụng: Ẩn lớp phủ đăng nhập khi người dùng đã xác thực thành công.
  // ----------------------------------------------------------------------------
  function hideLogin() {
    if (loginOverlay) loginOverlay.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
  }

  // ----------------------------------------------------------------------------
  // Function: isAdmin
  // Mục đích sử dụng: Kiểm tra danh sách vai trò có chứa quyền quản trị (ADMIN) hay không.
  // ----------------------------------------------------------------------------
  function isAdmin(roles) {
    return roles.includes('ROLE_ADMIN') || roles.includes('PORT_ADMIN');
  }

  // ----------------------------------------------------------------------------
  // Function: canAccess
  // Mục đích sử dụng: Kiểm tra người dùng có ít nhất một vai trò hợp lệ trong danh sách cho phép hay không.
  // ----------------------------------------------------------------------------
  function canAccess(roles, allowedRoles) {
    return isAdmin(roles) || allowedRoles.some(role => roles.includes(role));
  }

  // ----------------------------------------------------------------------------
  // Function: applyRoleVisibility
  // Mục đích sử dụng: Ẩn hoặc hiện các thành phần giao diện theo thuộc tính phân quyền data-roles của người dùng.
  // ----------------------------------------------------------------------------
  function applyRoleVisibility(user) {
    const roles = (user && user.roles) || [];
    document.querySelectorAll('[data-spms-roles]').forEach(element => {
      const requiredRoles = element.dataset.spmsRoles.split(',').map(role => role.trim());
      element.classList.toggle('spms-role-denied', !canAccess(roles, requiredRoles));
    });
  }

  // ----------------------------------------------------------------------------
  // Function: renderSession
  // Mục đích sử dụng: Cập nhật giao diện thanh phiên đăng nhập, hiển thị tên/vai trò hoặc yêu cầu đăng nhập.
  // ----------------------------------------------------------------------------
  function renderSession() {
    const user = getUser();
    if (!user || !getAccessToken()) {
      if (sessionBadge) sessionBadge.classList.add('hidden');
      showLogin();
      return;
    }

    hideLogin();
    applyRoleVisibility(user);
    sessionBadge.classList.remove('hidden');
    document.getElementById('spms-session-name').textContent =
      user.full_name || user.username || 'Người dùng';
    document.getElementById('spms-session-roles').textContent =
      (user.roles || []).join(', ') || 'Chưa có vai trò';
  }

  // ----------------------------------------------------------------------------
  // Function: showToast
  // Mục đích sử dụng: Hiển thị thông báo nổi (toast) ngắn hạn ở góc màn hình.
  // ----------------------------------------------------------------------------
  function showToast(message) {
    const toast = document.getElementById('spms-auth-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    window.clearTimeout(showToast.timeoutId);
    showToast.timeoutId = window.setTimeout(() => toast.classList.add('hidden'), 5000);
  }

  // ----------------------------------------------------------------------------
  // Function: mountAuthUI
  // Mục đích sử dụng: Khởi tạo và gắn các phần tử giao diện xác thực (thanh trạng thái, modal đăng nhập, toast) vào DOM.
  // ----------------------------------------------------------------------------
  function mountAuthUI() {
    const roleStyle = document.createElement('style');
    roleStyle.textContent = '.spms-role-denied { display: none !important; }';
    document.head.appendChild(roleStyle);

    const overlay = document.createElement('div');
    overlay.id = 'spms-auth-overlay';
    overlay.className = 'hidden fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm';
    overlay.innerHTML = `
      <section class="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-7 text-slate-100 shadow-2xl" aria-labelledby="spms-login-title">
        <div class="mb-5 text-center">
          <div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600 text-xl text-white">
            <i class="fa-solid fa-anchor" aria-hidden="true"></i>
          </div>
          <h2 id="spms-login-title" class="text-xl font-bold text-white">Đăng nhập SPMS</h2>
          <p class="mt-1 text-sm text-slate-400">Xác thực để truy cập hệ thống quản lý cảng.</p>
        </div>
        <form id="spms-login-form" class="space-y-4">
          <label class="block text-sm text-slate-300" for="spms-username">Tên đăng nhập
            <input id="spms-username" name="username" autocomplete="username" required
              class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-sky-500">
          </label>
          <label class="block text-sm text-slate-300" for="spms-password">Mật khẩu
            <input id="spms-password" name="password" type="password" autocomplete="current-password" required
              class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-sky-500">
          </label>
          <button id="spms-login-submit" type="submit"
            class="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-bold text-white transition hover:bg-blue-500">
            Đăng nhập
          </button>
          <p id="spms-auth-message" class="hidden" role="status" aria-live="polite"></p>
        </form>
        <p class="mt-5 border-t border-slate-800 pt-4 text-center text-xs text-slate-500">
          Phiên demo lưu token trong bộ nhớ phiên của trình duyệt.
        </p>
      </section>`;
    document.body.appendChild(overlay);
    loginOverlay = overlay;

    const badge = document.createElement('aside');
    badge.id = 'spms-session-badge';
    badge.className = 'hidden fixed right-3 top-3 z-[9000] max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-2 text-xs text-slate-200 shadow-xl';
    badge.innerHTML = `
      <div class="min-w-0">
        <div id="spms-session-name" class="truncate font-bold text-white"></div>
        <div id="spms-session-roles" class="truncate text-[10px] text-slate-400"></div>
      </div>
      <button id="spms-logout" type="button" class="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-rose-700 hover:text-white">
        Đăng xuất
      </button>`;
    document.body.appendChild(badge);
    badge.classList.add('flex');
    sessionBadge = badge;

    const toast = document.createElement('div');
    toast.id = 'spms-auth-toast';
    toast.className = 'hidden fixed bottom-4 right-4 z-[11000] max-w-md rounded-xl border border-rose-700 bg-rose-950 px-4 py-3 text-sm text-rose-100 shadow-xl';
    toast.setAttribute('role', 'alert');
    document.body.appendChild(toast);

    document.getElementById('spms-login-form').addEventListener('submit', submitLogin);
    document.getElementById('spms-logout').addEventListener('click', logout);
    renderSession();
  }

  // ----------------------------------------------------------------------------
  // Function: submitLogin
  // Mục đích sử dụng: Xử lý sự kiện gửi biểu mẫu đăng nhập, gọi API xác thực và lưu phiên người dùng.
  // ----------------------------------------------------------------------------
  async function submitLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = document.getElementById('spms-login-submit');
    const message = document.getElementById('spms-auth-message');
    const credentials = Object.fromEntries(new FormData(form).entries());
    button.disabled = true;
    button.textContent = 'Đang xác thực...';
    message.classList.add('hidden');

    try {
      const response = await originalFetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials)
      });
      const result = await response.json();
      if (!response.ok || result.status !== 'SUCCESS') {
        throw new Error(result.message || 'Không thể đăng nhập.');
      }

      sessionStorage.setItem(ACCESS_TOKEN_KEY, result.data.access_token);
      sessionStorage.setItem(REFRESH_TOKEN_KEY, result.data.refresh_token);
      sessionStorage.setItem(USER_KEY, JSON.stringify(result.data.user));
      window.location.reload();
    } catch (error) {
      showMessage(error.message || 'Không thể kết nối máy chủ xác thực.', true);
    } finally {
      button.disabled = false;
      button.textContent = 'Đăng nhập';
    }
  }

  // ----------------------------------------------------------------------------
  // Function: logout
  // Mục đích sử dụng: Đăng xuất người dùng khỏi hệ thống, xóa phiên cục bộ và hiển thị lại màn hình đăng nhập.
  // ----------------------------------------------------------------------------
  async function logout() {
    let logoutConfirmed = false;
    try {
      const response = await window.fetch('/api/v1/auth/logout', { method: 'POST' });
      logoutConfirmed = response.ok;
      if (!response.ok) {
        showToast('Máy chủ chưa xác nhận thu hồi phiên. Token cục bộ vẫn sẽ được xóa.');
      }
    } catch (error) {
      showToast('Không kết nối được máy chủ đăng xuất. Token cục bộ vẫn sẽ được xóa.');
    } finally {
      clearSession();
      if (logoutConfirmed) window.location.assign('/');
      else {
        renderSession();
      }
    }
  }

  // ----------------------------------------------------------------------------
  // Function: getRequestPath
  // Mục đích sử dụng: Chuẩn hóa và trích xuất đường dẫn pathname từ đối tượng request đầu vào của fetch.
  // ----------------------------------------------------------------------------
  function getRequestPath(input) {
    const requestUrl = typeof input === 'string' || input instanceof URL ? input : input.url;
    return new URL(requestUrl, window.location.href).pathname;
  }

  // ----------------------------------------------------------------------------
  // Function: getRequestHeaders
  // Mục đích sử dụng: Tạo đối tượng Headers mới và tự động đính kèm Bearer token nếu có.
  // ----------------------------------------------------------------------------
  function getRequestHeaders(input, init, token) {
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  }

  // ----------------------------------------------------------------------------
  // Function: authResponse
  // Mục đích sử dụng: Tạo đối tượng Response JSON giả lập cho các lỗi xác thực hoặc phân quyền ở phía client.
  // ----------------------------------------------------------------------------
  function authResponse(status, code, message) {
    return new Response(JSON.stringify({ status: 'ERROR', code, message }), {
      status,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // ----------------------------------------------------------------------------
  // Function: mayWrite
  // Mục đích sử dụng: Kiểm tra quyền thực hiện thao tác ghi (POST/PUT/PATCH/DELETE) theo đường dẫn API và vai trò người dùng.
  // ----------------------------------------------------------------------------
  function mayWrite(path, method, user) {
    const roles = (user && user.roles) || [];
    if (path === '/api/v1/auth/users' || path === '/api/system/db-info') {
      return isAdmin(roles);
    }
    if (/^\/api\/v1\/auth\/users\/[^/]+\/?$/.test(path)) {
      const profileId = decodeURIComponent(path.split('/').filter(Boolean).pop());
      return isAdmin(roles) || (method === 'GET' && user.user_id === profileId);
    }

    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (/\/audit-logs\/?$/.test(path)) {
        return canAccess(roles, ['ROLE_APPROVER']);
      }
      return true;
    }

    if (path === '/api/v1/tests/run-all' || /^\/api\/v1\/yard\/(reset|simulate-race-condition)\/?$/.test(path)) {
      return isAdmin(roles);
    }
    if (/\/(berth-plans\/(approve|publish)|port-calls\/[^/]+\/(close|reopen))\/?$/.test(path)) {
      return canAccess(roles, ['ROLE_APPROVER']);
    }
    if (path.startsWith('/api/vessel-berth/') || path.startsWith('/api/v1/vessels') ||
        path.startsWith('/api/v1/port-calls') || path.startsWith('/api/v1/berths') ||
        path.startsWith('/api/v1/ai/')) {
      return canAccess(roles, ['ROLE_DISPATCHER']);
    }
    if (path.startsWith('/api/v1/yard/')) {
      return canAccess(roles, ['ROLE_OPERATOR', 'ROLE_DISPATCHER']);
    }
    return true;
  }

  // ----------------------------------------------------------------------------
  // Function: refreshAccessToken
  // Mục đích sử dụng: Gọi API làm mới access token khi token hiện tại hết hạn.
  // ----------------------------------------------------------------------------
  async function refreshAccessToken() {
    const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
    if (!refreshToken) return null;
    if (!refreshPromise) {
      refreshPromise = originalFetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken })
      }).then(async response => {
        if (!response.ok) return null;
        const result = await response.json();
        const accessToken = result.data && result.data.access_token;
        if (!accessToken) return null;
        sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
        return accessToken;
      }).catch(() => null).finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  }

  // ----------------------------------------------------------------------------
  // Function: window.fetch
  // Mục đích sử dụng: Ghi đè window.fetch để tự động gắn token, kiểm tra quyền ghi và xử lý làm mới token khi gặp lỗi 401.
  // ----------------------------------------------------------------------------
  window.fetch = async function (input, init) {
    const path = getRequestPath(input);
    if (!path.startsWith('/api/')) return originalFetch(input, init);

    const method = (init && init.method) || (input instanceof Request && input.method) || 'GET';
    const token = getAccessToken();
    const user = getUser();
    const isAuthEndpoint = /^\/api\/v1\/auth\/(login|refresh|logout)\/?$/.test(path);

    if (token && user && !mayWrite(path, method.toUpperCase(), user)) {
      return authResponse(403, 'ERR_AUTH_FORBIDDEN', 'Vai trò hiện tại không được phép thực hiện thao tác này.');
    }

    const requestInit = { ...(init || {}), headers: getRequestHeaders(input, init || {}, token) };
    const response = await originalFetch(input, requestInit);
    if (response.status === 403) {
      let message = 'Tài khoản không có quyền thực hiện thao tác này.';
      try {
        const result = await response.clone().json();
        message = result.message || result.error || message;
      } catch (error) {
        // Keep the generic permission message when the endpoint does not return JSON.
      }
      showToast(message);
      return response;
    }
    if (response.status !== 401 || isAuthEndpoint) return response;

    if (token) {
      const refreshedToken = await refreshAccessToken();
      if (refreshedToken) {
        const retryInit = { ...(init || {}), headers: getRequestHeaders(input, init || {}, refreshedToken) };
        return originalFetch(input, retryInit);
      }
      clearSession();
      showLogin('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    } else {
      showLogin('Vui lòng đăng nhập để tiếp tục.');
    }
    return response;
  };

  document.addEventListener('DOMContentLoaded', mountAuthUI, { once: true });
})();
