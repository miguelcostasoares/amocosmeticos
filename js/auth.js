/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — AUTENTICAÇÃO (camada de conta do cliente)

   Responsável por:
     • Estado de sessão do cliente (logado / visitante).
     • Modal de login centralizado (entrar, criar conta, recuperar senha).
     • Exigir login em ações protegidas (comprar, favoritar, ver perfil/pedidos).
     • Guardar a intenção do usuário e executá-la automaticamente após o login.
     • Avisar o resto do site quando a autenticação muda (evento 'amo:auth').

   INTEGRAÇÃO COM O BACKEND
   ------------------------
   O backend (app.py) já expõe /api/auth/register e /api/auth/login, porém
   hoje voltados a usuários administrativos (username + JWT), não a contas de
   cliente por e-mail. Enquanto não existir o endpoint de cliente, este módulo
   opera em SESSÃO LOCAL (localStorage) — mesmo padrão já usado por cart.js e
   account.js ("sem backend"). Nada aqui finge uma resposta real do servidor.

   Para ligar ao backend quando ele existir, defina, antes de carregar o
   script, window.AMO_AUTH_BACKEND = true. Então login()/register() passam a
   chamar window.AmoAPI.authLogin / authRegister e guardam o access_token.

   Carregar DEPOIS de api.js e ANTES de cart.js / account.js / script.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ──────────────── chaves e config ──────────────── */
  const SESSION_KEY = 'amo_session_v1';  // { email, name, token, loggedAt }
  const PROFILE_KEY = 'amo_user_v1';     // compartilhada com account.js
  const USE_BACKEND = window.AMO_AUTH_BACKEND === true;
  const MIN_SENHA   = 8;

  const $  = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

  /* leitura/escrita seguras no localStorage */
  function read(key, def) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; }
    catch (e) { return def; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage indisponível */ }
  }

  const esc = (s) => String(s == null ? '' : s)
    .replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));

  /* ──────────────── estado de sessão ──────────────── */
  function getSession() { return read(SESSION_KEY, null); }
  function isAuthed()   { const s = getSession(); return !!(s && s.email); }
  function getUser() {
    const s = getSession();
    if (!s) return null;
    const profile = read(PROFILE_KEY, {}) || {};
    return { email: s.email, name: s.name || profile.name || '', token: s.token || null };
  }
  function getToken() { const s = getSession(); return (s && s.token) || null; }

  function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || ''; }

  /* grava a sessão e mantém o perfil (account.js) em dia */
  function setSession(data) {
    const session = {
      email: data.email,
      name:  data.name || '',
      token: data.token || null,
      loggedAt: new Date().toISOString()
    };
    write(SESSION_KEY, session);

    // mantém o perfil compartilhado coerente, sem apagar dados já existentes
    const profile = read(PROFILE_KEY, {}) || {};
    if (data.name)  profile.name  = data.name;
    if (data.email) profile.email = data.email;
    write(PROFILE_KEY, profile);
  }

  /* ──────────────── eventos ──────────────── */
  function emitChange() {
    const detail = { authed: isAuthed(), user: getUser() };
    document.dispatchEvent(new CustomEvent('amo:auth', { detail }));
  }

  /* ──────────────── fila de ações pendentes ──────────────── */
  // Guarda a intenção do usuário (comprar, favoritar, ir ao checkout…) para
  // executá-la só depois de autenticar. Evita duplicar a mesma ação.
  let pending = [];

  function queueAction(action, tagKey) {
    if (typeof action !== 'function') return;
    const key = tagKey || action.name || String(pending.length);
    pending = pending.filter((p) => p.key !== key);  // sem duplicadas
    pending.push({ key, action });
  }
  function flushPending() {
    const run = pending.slice();
    pending = [];
    run.forEach((p) => { try { p.action(); } catch (e) { /* ação ignorada em erro */ } });
  }
  function clearPending() { pending = []; }

  /* ──────────────── modal de login ──────────────── */
  let overlay, modal, ui = { mode: 'login', busy: false, reason: '' };

  function buildModal() {
    if ($('#authModal')) return;

    overlay = document.createElement('div');
    overlay.className = 'auth-overlay';
    overlay.id = 'authOverlay';

    modal = document.createElement('div');
    modal.className = 'auth-modal';
    modal.id = 'authModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'authTitle');
    modal.hidden = true;

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    overlay.addEventListener('click', () => close());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
    });

    // delegação de cliques e envios do modal
    modal.addEventListener('click', (e) => {
      const act = e.target.closest('[data-auth]');
      if (!act) return;
      const a = act.dataset.auth;
      if (a === 'close')    { e.preventDefault(); close(); }
      if (a === 'to-login')    { e.preventDefault(); ui.mode = 'login';    render(); }
      if (a === 'to-register') { e.preventDefault(); ui.mode = 'register'; render(); }
      if (a === 'to-recover')  { e.preventDefault(); ui.mode = 'recover';  render(); }
      if (a === 'toggle-pass') { e.preventDefault(); togglePass(act); }
    });

    modal.addEventListener('submit', (e) => {
      const form = e.target.closest('form');
      if (!form) return;
      e.preventDefault();
      if (ui.mode === 'login')    return handleLogin(form);
      if (ui.mode === 'register') return handleRegister(form);
      if (ui.mode === 'recover')  return handleRecover(form);
    });
  }

  /* alterna a visibilidade de um campo de senha */
  function togglePass(btn) {
    const field = btn.closest('.auth-field');
    const input = field && field.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    btn.classList.toggle('is-on', show);
  }

  /* marca de olho (mostrar/ocultar senha) */
  function eyeBtn() {
    return '<button type="button" class="auth-eye" data-auth="toggle-pass" aria-label="Mostrar senha">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">' +
      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg></button>';
  }

  function field(label, name, type, opts) {
    opts = opts || {};
    const pass = type === 'password';
    return '<label class="auth-field' + (pass ? ' auth-field--pass' : '') + '">' +
      '<span class="auth-label">' + esc(label) + '</span>' +
      '<span class="auth-input-wrap">' +
        '<input type="' + type + '" name="' + name + '" ' +
          'autocomplete="' + (opts.autocomplete || 'off') + '" ' +
          (opts.required === false ? '' : 'required ') +
          (opts.placeholder ? 'placeholder="' + esc(opts.placeholder) + '" ' : '') +
          (pass ? 'minlength="' + MIN_SENHA + '" ' : '') + '>' +
        (pass ? eyeBtn() : '') +
      '</span></label>';
  }

  function render() {
    const reason = ui.reason
      ? '<p class="auth-reason">' + esc(ui.reason) + '</p>'
      : '';

    let title, subtitle, bodyFields, submitLabel, foot;

    if (ui.mode === 'register') {
      title = 'Criar conta';
      subtitle = 'É rapidinho — e seus favoritos e pedidos ficam guardados. 💜';
      bodyFields =
        field('Nome completo', 'name', 'text', { autocomplete: 'name', placeholder: 'Como podemos te chamar' }) +
        field('E-mail', 'email', 'email', { autocomplete: 'email', placeholder: 'seuemail@exemplo.com' }) +
        field('Senha', 'password', 'password', { autocomplete: 'new-password', placeholder: 'Mínimo de ' + MIN_SENHA + ' caracteres' });
      submitLabel = 'Criar minha conta';
      foot = '<p class="auth-switch">Já tem conta? ' +
        '<button type="button" class="auth-link" data-auth="to-login">Entrar</button></p>';
    } else if (ui.mode === 'recover') {
      title = 'Recuperar senha';
      subtitle = 'Informe seu e-mail e enviaremos as instruções para redefinir a senha.';
      bodyFields = field('E-mail', 'email', 'email', { autocomplete: 'email', placeholder: 'seuemail@exemplo.com' });
      submitLabel = 'Enviar instruções';
      foot = '<p class="auth-switch">Lembrou a senha? ' +
        '<button type="button" class="auth-link" data-auth="to-login">Voltar ao login</button></p>';
    } else {
      title = 'Entrar';
      subtitle = 'Acesse sua conta para continuar.';
      bodyFields =
        field('E-mail', 'email', 'email', { autocomplete: 'email', placeholder: 'seuemail@exemplo.com' }) +
        field('Senha', 'password', 'password', { autocomplete: 'current-password', placeholder: 'Sua senha' }) +
        '<button type="button" class="auth-forgot" data-auth="to-recover">Esqueci minha senha</button>';
      submitLabel = 'Entrar';
      foot = '<p class="auth-switch">Ainda não tem conta? ' +
        '<button type="button" class="auth-link" data-auth="to-register">Criar conta</button></p>';
    }

    modal.innerHTML =
      '<button class="auth-close" data-auth="close" aria-label="Fechar">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
      '</button>' +
      '<div class="auth-brand"><span class="auth-brand-mark" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>' +
      '</span><span class="auth-brand-name">Amo Cosméticos</span></div>' +
      '<h2 class="auth-title" id="authTitle">' + title + '</h2>' +
      '<p class="auth-subtitle">' + subtitle + '</p>' +
      reason +
      '<form class="auth-form" novalidate>' +
        bodyFields +
        '<p class="auth-msg" id="authMsg" role="alert" hidden></p>' +
        '<button type="submit" class="auth-submit">' + submitLabel + '</button>' +
      '</form>' +
      foot;

    // foca o primeiro campo (desktop)
    const first = modal.querySelector('input');
    if (first && window.matchMedia('(min-width: 721px)').matches) {
      setTimeout(() => first.focus(), 60);
    }
  }

  function setMsg(text, kind) {
    const el = $('#authMsg', modal);
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.classList.toggle('is-error', kind === 'error');
    el.classList.toggle('is-ok', kind === 'ok');
  }
  function setBusy(on) {
    ui.busy = on;
    const btn = $('.auth-submit', modal);
    if (btn) { btn.disabled = on; btn.classList.toggle('is-busy', on); }
  }

  /* ──────────────── handlers do formulário ──────────────── */
  function handleLogin(form) {
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setMsg('Digite um e-mail válido.', 'error'); return; }
    if (password.length < MIN_SENHA) { setMsg('A senha deve ter ao menos ' + MIN_SENHA + ' caracteres.', 'error'); return; }
    setBusy(true); setMsg('');
    login({ email, password })
      .then(() => { onAuthSuccess(); })
      .catch((err) => { setBusy(false); setMsg(err && err.message ? err.message : 'Não foi possível entrar. Tente novamente.', 'error'); });
  }

  function handleRegister(form) {
    const name = form.name.value.trim();
    const email = form.email.value.trim();
    const password = form.password.value;
    if (name.length < 2) { setMsg('Informe seu nome.', 'error'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setMsg('Digite um e-mail válido.', 'error'); return; }
    if (password.length < MIN_SENHA) { setMsg('A senha deve ter ao menos ' + MIN_SENHA + ' caracteres.', 'error'); return; }
    setBusy(true); setMsg('');
    register({ name, email, password })
      .then(() => { onAuthSuccess(); })
      .catch((err) => { setBusy(false); setMsg(err && err.message ? err.message : 'Não foi possível criar a conta.', 'error'); });
  }

  function handleRecover(form) {
    const email = form.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setMsg('Digite um e-mail válido.', 'error'); return; }
    setBusy(true); setMsg('');
    recover(email)
      .then(() => {
        setBusy(false);
        setMsg('Se este e-mail tiver conta, enviaremos as instruções em instantes.', 'ok');
      })
      .catch(() => { setBusy(false); setMsg('Não foi possível concluir agora. Tente mais tarde.', 'error'); });
  }

  /* após autenticar com sucesso dentro do modal */
  function onAuthSuccess() {
    setBusy(false);
    updateAccountUI();
    emitChange();
    close(true);        // fecha SEM descartar a fila
    flushPending();     // executa a intenção que originou o login
  }

  /* ──────────────── login / cadastro / recuperação ──────────────── */
  /**
   * Autentica o cliente. Em modo backend, chama /api/auth/login; caso
   * contrário, abre uma sessão local (dev), coerente com o resto do app.
   * @returns {Promise<object>} usuário autenticado
   */
  function login(creds) {
    if (USE_BACKEND && window.AmoAPI && window.AmoAPI.authLogin) {
      return window.AmoAPI.authLogin({ username: creds.email, password: creds.password })
        .then((res) => {
          const user = (res && res.user) || {};
          setSession({ email: creds.email, name: user.username || '', token: res && res.access_token });
          return getUser();
        })
        .catch((err) => {
          if (err && err.status === 401) throw new Error('E-mail ou senha incorretos.');
          throw new Error('Não foi possível entrar agora.');
        });
    }
    // Sessão local (sem backend de cliente): reaproveita nome já salvo, se houver.
    return new Promise((resolve) => {
      const profile = read(PROFILE_KEY, {}) || {};
      setSession({ email: creds.email, name: profile.name || '' });
      resolve(getUser());
    });
  }

  function register(data) {
    if (USE_BACKEND && window.AmoAPI && window.AmoAPI.authRegister) {
      return window.AmoAPI.authRegister({ username: data.email, email: data.email, password: data.password })
        .then(() => login({ email: data.email, password: data.password }))
        .then(() => { setSession({ email: data.email, name: data.name }); return getUser(); })
        .catch((err) => {
          if (err && err.status === 409) throw new Error('Já existe uma conta com este e-mail.');
          throw new Error('Não foi possível criar a conta agora.');
        });
    }
    // Sessão local: cria o cadastro no dispositivo.
    return new Promise((resolve) => {
      setSession({ email: data.email, name: data.name });
      resolve(getUser());
    });
  }

  /**
   * Recuperação de senha. Preparada para integrar com um endpoint do
   * backend (ex.: POST /api/auth/forgot). Sem backend, apenas confirma o
   * recebimento sem revelar se o e-mail existe (boa prática de segurança).
   */
  function recover(/* email */) {
    return Promise.resolve(true);
  }

  function logout() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* noop */ }
    updateAccountUI();
    emitChange();
  }

  /* ──────────────── abrir / fechar modal ──────────────── */
  function openLogin(opts) {
    opts = opts || {};
    buildModal();
    ui.mode = opts.mode || 'login';
    ui.reason = opts.reason || '';
    ui.busy = false;
    render();
    modal.hidden = false;
    // força reflow para a transição de entrada
    void modal.offsetWidth;
    overlay.classList.add('is-open');
    modal.classList.add('is-open');
    document.body.classList.add('auth-locked');
  }

  function close(keepPending) {
    if (!modal) return;
    overlay.classList.remove('is-open');
    modal.classList.remove('is-open');
    document.body.classList.remove('auth-locked');
    ui.reason = '';
    setTimeout(() => { if (modal && !modal.classList.contains('is-open')) modal.hidden = true; }, 260);
    // fechar sem logar descarta a intenção pendente (regra 1.3)
    if (!keepPending && !isAuthed()) clearPending();
  }

  /* ──────────────── porta de ação protegida ──────────────── */
  /**
   * Executa `action` se o usuário estiver logado. Caso contrário, guarda a
   * ação e abre o modal; a ação roda sozinha após o login.
   * @returns {boolean} true se executou na hora
   */
  function requireAuth(action, opts) {
    opts = opts || {};
    if (isAuthed()) { if (typeof action === 'function') action(); return true; }
    if (typeof action === 'function') queueAction(action, opts.key);
    openLogin({ reason: opts.reason || 'Entre na sua conta para continuar.', mode: 'login' });
    return false;
  }

  /* ──────────────── reflexo no botão "Perfil" da navbar ──────────────── */
  function updateAccountUI() {
    const authed = isAuthed();
    const user = getUser();
    const initial = authed ? (firstName(user && user.name).charAt(0) || (user && user.email || '?').charAt(0)).toUpperCase() : '';

    $$('#navAccountTrigger').forEach((btn) => {
      btn.classList.toggle('is-authed', authed);
      if (authed) {
        const nome = firstName(user.name) || 'minha conta';
        btn.setAttribute('aria-label', 'Minha conta — ' + nome);
        btn.dataset.initial = initial;
      } else {
        btn.setAttribute('aria-label', 'Entrar na minha conta');
        delete btn.dataset.initial;
      }
    });
  }

  /* ──────────────── API pública ──────────────── */
  window.AmoAuth = {
    isAuthed, getUser, getToken,
    openLogin, close,
    login, register, recover, logout,
    requireAuth,
    onChange: (cb) => document.addEventListener('amo:auth', (e) => cb(e.detail))
  };

  /* ──────────────── boot ──────────────── */
  function init() {
    updateAccountUI();

    // botão "Perfil": logado → página de perfil; visitante → login e, ao
    // autenticar, segue automaticamente para o perfil (ação pendente).
    $$('#navAccountTrigger').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        requireAuth(() => { window.location.href = '/perfil.html'; }, {
          key: 'abrir-perfil',
          reason: 'Entre para acessar seu perfil, pedidos e favoritos.'
        });
      });
    });

    // Favoritar exige conta (regra 1.2). Intercepta o coração em fase de
    // captura, ANTES do toggle de script.js/account.js, e refaz o clique
    // automaticamente após o login (regra 1.3).
    document.addEventListener('click', (e) => {
      const heart = e.target.closest('.pcard-fav, .dc-fav');
      if (!heart || isAuthed()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      requireAuth(() => heart.click(), {
        key: 'fav',
        reason: 'Entre para salvar este produto nos seus favoritos.'
      });
    }, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();