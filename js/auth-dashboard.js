/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN (autenticação central)

   Responsável por:
     • Ler/guardar o token de admin (sessionStorage, chave amo_admin_token
       — mesma chave que auth.js já grava no login da landing page).
     • Checar localmente se o token expirou (decodifica o exp do JWT).
     • Validar o token no backend antes de ações importantes, batendo
       em GET /api/products/admin/summary (rota já @admin_required,
       resposta leve) — mesmo golpe que dashboard.js já dá em
       fetchDashboard(), só que sob demanda.
     • Se o token estiver ausente/expirado/inválido → abrir um popup
       de login (reaproveita o HTML/CSS do modal de auth.js/auth.css,
       mas com fluxo só de login, sem cadastro/recuperação — é a área
       admin).
     • Depois do login OK, salvar o novo token e devolver o controle
       para quem chamou (ensureAuth), sem precisar recarregar a tela.

   Carregar DEPOIS de api.js e ANTES do JS de cada tela do admin
   (produtos-dashboard.js, dashboard.js, ...).
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const TOKEN_KEY = 'amo_admin_token'; // mesma chave que auth.js grava no login

  const $ = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

  const esc = (s) => String(s == null ? '' : s)
    .replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));

  /* ──────────────── token: leitura e checagem de expiração ──────────────── */
  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }
  function setToken(token) {
    try { sessionStorage.setItem(TOKEN_KEY, token); } catch (e) { /* storage indisponível */ }
  }
  function clearToken() {
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* noop */ }
  }

  /** Decodifica o payload do JWT (base64url) sem validar assinatura — só para ler o "exp". */
  function decodePayload(token) {
    try {
      const part = token.split('.')[1];
      const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(base64));
    } catch (e) {
      return null;
    }
  }

  /** true se não há token, ou se o "exp" do token já passou (com 10s de folga). */
  function isExpiredLocally(token) {
    if (!token) return true;
    const payload = decodePayload(token);
    if (!payload || !payload.exp) return true;
    const nowSeconds = Date.now() / 1000;
    return payload.exp <= nowSeconds + 10;
  }

  /**
   * Confirma com o backend que o token ainda é aceito (não só "não expirado
   * localmente" — cobre também token revogado/inválido por outro motivo).
   * @returns {Promise<boolean>}
   */
  async function verifyWithBackend(token) {
    try {
      await window.AmoAPI.getProductSummary(token);
      return true;
    } catch (err) {
      if (err && err.status === 401) return false;
      // erro de rede/servidor: não derruba a sessão por causa disso
      return true;
    }
  }

  /* ──────────────── popup de login (admin) ──────────────── */
  let overlay, modal, lastFocus = null;
  let pendingResolves = []; // resolve() de CADA ensureAuth() aguardando o mesmo login
  // Promise única compartilhada: se duas telas chamam ensureAuth() ao mesmo
  // tempo (ex.: loadSummary() e loadProducts() via Promise.all) e o token
  // precisa de login, as duas esperam o MESMO popup/login em vez de cada
  // uma abrir o seu — evita a 2ª sobrescrever o resolver da 1ª e deixar
  // aquela chamada pendurada para sempre (era por isso que os KPIs só
  // apareciam depois do F5: loadSummary() ficava esperando um resolve que
  // nunca chegava).
  let pendingAuthPromise = null;
  let busy = false;

  function buildModal() {
    if ($('#authDashModal')) return;

    overlay = document.createElement('div');
    overlay.className = 'auth-overlay';
    overlay.id = 'authDashOverlay';

    modal = document.createElement('div');
    modal.className = 'auth-modal';
    modal.id = 'authDashModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'authDashTitle');
    modal.hidden = true;

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    // no admin não existe "fechar e seguir sem logar": a ação exige sessão.
    // Clique fora e Esc não fecham o popup — só login bem-sucedido fecha.
    document.addEventListener('keydown', (e) => {
      if (!modal.classList.contains('is-open')) return;
      if (e.key === 'Escape') { return; }
      if (e.key === 'Tab') {
        const foc = $$('button, a, input, [tabindex]:not([tabindex="-1"])', modal)
          .filter((el) => !el.disabled && el.offsetParent !== null);
        if (!foc.length) return;
        const first = foc[0], last = foc[foc.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });

    modal.addEventListener('click', (e) => {
      const act = e.target.closest('[data-auth]');
      if (!act) return;
      if (act.dataset.auth === 'toggle-pass') { e.preventDefault(); togglePass(act); }
    });

    modal.addEventListener('submit', (e) => {
      const form = e.target.closest('form');
      if (!form) return;
      e.preventDefault();
      handleLogin(form);
    });
  }

  function togglePass(btn) {
    const field = btn.closest('.auth-field');
    const input = field && field.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    btn.classList.toggle('is-on', show);
  }

  const EYE_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3l18 18"/><path d="M10.6 5.2A9.9 9.9 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-3.3 4.1"/><path d="M6.5 6.6A16.9 16.9 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  function render(reasonText) {
    const reason = reasonText
      ? '<p class="auth-reason">' + esc(reasonText) + '</p>'
      : '';

    modal.innerHTML =
      '<div class="auth-brand">' +
        '<span class="auth-logo" role="img" aria-label="Amo Cosméticos"></span>' +
      '</div>' +
      '<h2 class="auth-title" id="authDashTitle">Entrar no painel</h2>' +
      '<p class="auth-subtitle">Sua sessão expirou ou ainda não começou. Entre novamente para continuar.</p>' +
      reason +
      '<form class="auth-form" novalidate>' +
        '<label class="auth-field">' +
          '<span class="auth-label">Usuário</span>' +
          '<span class="auth-input-wrap">' +
            '<input type="text" name="username" autocomplete="username" required placeholder="Seu usuário">' +
          '</span>' +
        '</label>' +
        '<label class="auth-field auth-field--pass">' +
          '<span class="auth-label">Senha</span>' +
          '<span class="auth-input-wrap">' +
            '<input type="password" name="password" autocomplete="current-password" required placeholder="Sua senha">' +
            '<button type="button" class="auth-eye" data-auth="toggle-pass" aria-label="Mostrar senha">' +
              '<span class="auth-eye-ico auth-eye-open" aria-hidden="true">' + EYE_OPEN + '</span>' +
              '<span class="auth-eye-ico auth-eye-off" aria-hidden="true">' + EYE_OFF + '</span>' +
            '</button>' +
          '</span>' +
        '</label>' +
        '<p class="auth-msg" id="authDashMsg" role="alert" hidden></p>' +
        '<button type="submit" class="auth-submit">Entrar</button>' +
      '</form>';

    if (window.matchMedia('(min-width: 721px)').matches) {
      const first = $('input', modal);
      if (first) setTimeout(() => first.focus(), 60);
    }
  }

  function setMsg(text, kind) {
    const el = $('#authDashMsg', modal);
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.classList.toggle('is-error', kind === 'error');
    el.classList.toggle('is-ok', kind === 'ok');
  }
  function setBusy(on) {
    busy = on;
    const btn = $('.auth-submit', modal);
    if (btn) { btn.disabled = on; btn.classList.toggle('is-busy', on); }
  }

  function handleLogin(form) {
    const username = form.username.value.trim();
    const password = form.password.value;
    if (!username) { setMsg('Informe o usuário.', 'error'); form.username.focus(); return; }
    if (!password) { setMsg('Informe a senha.', 'error'); form.password.focus(); return; }

    setBusy(true); setMsg('');
    window.AmoAPI.authLogin({ username, password })
      .then((res) => {
        const token = res && res.access_token;
        const role = res && res.user && res.user.role;
        if (!token || role !== 'admin') {
          throw { code: 'not-admin' };
        }
        setToken(token);
        setBusy(false);
        close();
        // resolve TODAS as chamadas de ensureAuth() que estavam esperando
        // este mesmo login (ver pendingAuthPromise), não só a primeira.
        const resolvers = pendingResolves;
        pendingResolves = [];
        pendingAuthPromise = null;
        resolvers.forEach((r) => r(token));
      })
      .catch((err) => {
        setBusy(false);
        if (err && err.status === 401) return setMsg('Usuário ou senha incorretos.', 'error');
        if (err && err.code === 'not-admin') return setMsg('Este usuário não tem permissão de admin.', 'error');
        setMsg('Não foi possível entrar agora. Tente novamente.', 'error');
      });
  }

  /* ──────────────── abrir / fechar popup ──────────────── */
  function open(reasonText) {
    buildModal();
    lastFocus = document.activeElement;
    render(reasonText);
    modal.hidden = false;
    void modal.offsetWidth;
    overlay.classList.add('is-open');
    modal.classList.add('is-open');
    document.body.classList.add('auth-locked');
  }

  function close() {
    if (!modal) return;
    overlay.classList.remove('is-open');
    modal.classList.remove('is-open');
    document.body.classList.remove('auth-locked');
    setTimeout(() => { if (modal && !modal.classList.contains('is-open')) modal.hidden = true; }, 260);
    if (lastFocus && typeof lastFocus.focus === 'function') { try { lastFocus.focus(); } catch (e) {} }
    lastFocus = null;
  }

  /* ──────────────── porta única: garante token válido antes de agir ──────────────── */
  /**
   * Garante um token de admin válido (localmente E no backend). Se precisar,
   * abre o popup e só resolve quando o login terminar (ou null se cancelado).
   * @param {string} [reasonText]  texto contextual mostrado no popup
   * @returns {Promise<string|null>}  token válido, ou null se o popup foi cancelado
   */
  async function ensureAuth(reasonText) {
    const token = getToken();
    if (!isExpiredLocally(token)) {
      const ok = await verifyWithBackend(token);
      if (ok) return token;
    }
    clearToken();
    // Já existe um login em andamento (ex.: loadSummary() chegou aqui um
    // instante depois de loadProducts() já ter aberto o popup) — entra na
    // fila do MESMO popup em vez de abrir um segundo.
    if (pendingAuthPromise) {
      return new Promise((resolve) => { pendingResolves.push(resolve); });
    }
    pendingAuthPromise = new Promise((resolve) => {
      pendingResolves.push(resolve);
      open(reasonText);
    });
    return pendingAuthPromise;
  }

  /* ──────────────── API pública ──────────────── */
  window.AmoAdminAuth = {
    getToken,
    setToken,
    clearToken,
    isExpiredLocally: () => isExpiredLocally(getToken()),
    ensureAuth
  };
})();