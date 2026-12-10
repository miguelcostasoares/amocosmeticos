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
  const SESSION_KEY  = 'amo_session_v1';  // { email, name, token, loggedAt }
  const PROFILE_KEY  = 'amo_user_v1';     // compartilhada com account.js
  const ACCOUNTS_KEY = 'amo_accounts_v1'; // { [email]: { name, email, pass(hash), createdAt } } — sessão local (dev)
  const USE_BACKEND  = window.AMO_AUTH_BACKEND === true;
  const MIN_SENHA    = 8;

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

  const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

  /* ──────────────── contas locais (modo sem backend) ──────────────── */
  // Guarda as contas criadas no dispositivo para que o login seja de fato
  // verificado (e-mail existe + senha confere) e o cadastro não duplique
  // e-mail. A senha é guardada como hash — nunca em texto puro.
  const getAccounts  = () => (read(ACCOUNTS_KEY, {}) || {});
  const findAccount  = (email) => getAccounts()[String(email || '').trim().toLowerCase()] || null;
  function saveAccount(acc) {
    const all = getAccounts();
    all[String(acc.email).trim().toLowerCase()] = acc;
    write(ACCOUNTS_KEY, all);
  }

  /**
   * Gera um hash da senha (com o e-mail como sal). Usa SHA-256 quando há
   * contexto seguro (https/localhost); se não houver, cai num hash simples —
   * o objetivo é não guardar a senha em texto puro no dispositivo.
   */
  function hashPass(email, password) {
    const base = 'amo::' + String(email || '').trim().toLowerCase() + '::' + String(password);
    if (window.crypto && crypto.subtle && crypto.subtle.digest) {
      const bytes = new TextEncoder().encode(base);
      return crypto.subtle.digest('SHA-256', bytes).then((buf) =>
        Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join(''));
    }
    let h = 0;
    for (let i = 0; i < base.length; i++) { h = (h * 31 + base.charCodeAt(i)) | 0; }
    return Promise.resolve('f' + (h >>> 0).toString(16));
  }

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
  let overlay, modal, lastFocus = null;
  let ui = { mode: 'login', busy: false, reason: '', values: { name: '', email: '' } };

  /* guarda o que já foi digitado, para não se perder ao trocar de modo */
  function snapshotValues() {
    const form = modal && modal.querySelector('form');
    if (!form) return;
    if (form.name && typeof form.name.value === 'string') ui.values.name = form.name.value;
    if (form.email) ui.values.email = form.email.value;
  }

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
      if (!modal.classList.contains('is-open')) return;
      if (e.key === 'Escape') { close(); return; }
      // mantém o foco dentro do modal (Tab/Shift+Tab)
      if (e.key === 'Tab') {
        const foc = $$('button, a, input, [tabindex]:not([tabindex="-1"])', modal)
          .filter((el) => !el.disabled && el.offsetParent !== null);
        if (!foc.length) return;
        const first = foc[0], last = foc[foc.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });

    // delegação de cliques e envios do modal
    modal.addEventListener('click', (e) => {
      const act = e.target.closest('[data-auth]');
      if (!act) return;
      const a = act.dataset.auth;
      if (a === 'close')    { e.preventDefault(); close(); }
      if (a === 'to-login')    { e.preventDefault(); snapshotValues(); ui.mode = 'login';    render(); }
      if (a === 'to-register') { e.preventDefault(); snapshotValues(); ui.mode = 'register'; render(); }
      if (a === 'to-recover')  { e.preventDefault(); snapshotValues(); ui.mode = 'recover';  render(); }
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

  /* alterna a visibilidade de um campo de senha (ícone do olho abre/fecha) */
  function togglePass(btn) {
    const field = btn.closest('.auth-field');
    const input = field && field.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    btn.setAttribute('aria-pressed', String(show));
    btn.classList.toggle('is-on', show);
  }

  /* ícones de olho aberto / fechado — mesma animação da tela de perfil */
  const EYE_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3l18 18"/><path d="M10.6 5.2A9.9 9.9 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-3.3 4.1"/><path d="M6.5 6.6A16.9 16.9 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  /* botão de olho (mostrar/ocultar senha) */
  function eyeBtn() {
    return '<button type="button" class="auth-eye" data-auth="toggle-pass" aria-label="Mostrar senha" aria-pressed="false">' +
      '<span class="auth-eye-ico auth-eye-open" aria-hidden="true">' + EYE_OPEN + '</span>' +
      '<span class="auth-eye-ico auth-eye-off" aria-hidden="true">' + EYE_OFF + '</span>' +
    '</button>';
  }

  function field(label, name, type, opts) {
    opts = opts || {};
    const pass = type === 'password';
    return '<label class="auth-field' + (pass ? ' auth-field--pass' : '') + '">' +
      '<span class="auth-label">' + esc(label) + '</span>' +
      '<span class="auth-input-wrap">' +
        '<input type="' + type + '" name="' + name + '" ' +
          'autocomplete="' + (opts.autocomplete || 'off') + '" ' +
          (opts.value ? 'value="' + esc(opts.value) + '" ' : '') +
          (opts.required === false ? '' : 'required ') +
          (opts.placeholder ? 'placeholder="' + esc(opts.placeholder) + '" ' : '') +
          (opts.inputmode ? 'inputmode="' + opts.inputmode + '" ' : '') +
          (pass ? 'minlength="' + MIN_SENHA + '" ' : '') + '>' +
        (pass ? eyeBtn() : '') +
      '</span></label>';
  }

  function render() {
    const reason = ui.reason
      ? '<p class="auth-reason">' + esc(ui.reason) + '</p>'
      : '';

    let title, subtitle, bodyFields, submitLabel, foot;

    const v = ui.values || {};

    if (ui.mode === 'register') {
      title = 'Criar conta';
      subtitle = 'É rapidinho — e seus favoritos e pedidos ficam guardados. 💜';
      bodyFields =
        field('Nome completo', 'name', 'text', { autocomplete: 'name', placeholder: 'Como podemos te chamar', value: v.name }) +
        field('E-mail', 'email', 'email', { autocomplete: 'email', placeholder: 'seuemail@exemplo.com', value: v.email, inputmode: 'email' }) +
        field('Senha', 'password', 'password', { autocomplete: 'new-password', placeholder: 'Mínimo de ' + MIN_SENHA + ' caracteres' }) +
        '<p class="auth-hint">Use ao menos ' + MIN_SENHA + ' caracteres. Misture letras e números para uma senha mais forte.</p>' +
        field('Confirmar senha', 'confirm', 'password', { autocomplete: 'new-password', placeholder: 'Repita a senha' });
      submitLabel = 'Criar minha conta';
      foot = '<p class="auth-switch">Já tem conta? ' +
        '<button type="button" class="auth-link" data-auth="to-login">Entrar</button></p>';
    } else if (ui.mode === 'recover') {
      title = 'Recuperar senha';
      subtitle = 'Informe seu e-mail e enviaremos as instruções para redefinir a senha.';
      bodyFields = field('E-mail', 'email', 'email', { autocomplete: 'email', placeholder: 'seuemail@exemplo.com', value: v.email, inputmode: 'email' });
      submitLabel = 'Enviar instruções';
      foot = '<p class="auth-switch">Lembrou a senha? ' +
        '<button type="button" class="auth-link" data-auth="to-login">Voltar ao login</button></p>';
    } else {
      title = 'Entrar';
      subtitle = 'Acesse sua conta para continuar.';
      bodyFields =
        field('E-mail', 'email', 'email', { autocomplete: 'email', placeholder: 'seuemail@exemplo.com', value: v.email, inputmode: 'email' }) +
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
      '<div class="auth-brand">' +
        '<span class="auth-logo" role="img" aria-label="Amo Cosméticos"></span>' +
      '</div>' +
      '<h2 class="auth-title" id="authTitle">' + title + '</h2>' +
      '<p class="auth-subtitle">' + subtitle + '</p>' +
      reason +
      '<form class="auth-form" novalidate>' +
        bodyFields +
        '<p class="auth-msg" id="authMsg" role="alert" hidden></p>' +
        '<button type="submit" class="auth-submit">' + submitLabel + '</button>' +
      '</form>' +
      foot;

    // foca o primeiro campo vazio (desktop)
    if (window.matchMedia('(min-width: 721px)').matches) {
      const inputs = $$('input', modal);
      const target = inputs.find((i) => !i.value) || inputs[0];
      if (target) setTimeout(() => target.focus(), 60);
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

  /* marca um campo como inválido (acessibilidade) e foca nele */
  function invalid(form, name, text) {
    setMsg(text, 'error');
    const el = form && form[name];
    if (el) {
      el.setAttribute('aria-invalid', 'true');
      try { el.focus(); } catch (e) {}
      el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true });
    }
  }
  function clearInvalid(form) {
    if (form) $$('input', form).forEach((i) => i.removeAttribute('aria-invalid'));
  }

  /* ──────────────── handlers do formulário ──────────────── */
  function handleLogin(form) {
    snapshotValues();
    clearInvalid(form);
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!emailOk(email)) return invalid(form, 'email', 'Digite um e-mail válido.');
    if (password.length < MIN_SENHA) return invalid(form, 'password', 'A senha deve ter ao menos ' + MIN_SENHA + ' caracteres.');
    setBusy(true); setMsg('');
    login({ email, password })
      .then(() => { onAuthSuccess(); })
      .catch((err) => {
        setBusy(false);
        // sem conta: leva ao cadastro já com o e-mail preenchido
        if (err && err.code === 'no-account') {
          ui.values.email = email;
          ui.mode = 'register';
          ui.reason = 'Não encontramos uma conta com esse e-mail. Crie a sua — leva um minuto. 💜';
          render();
          return;
        }
        setMsg(err && err.message ? err.message : 'Não foi possível entrar. Tente novamente.', 'error');
      });
  }

  function handleRegister(form) {
    snapshotValues();
    clearInvalid(form);
    const name = form.name.value.trim();
    const email = form.email.value.trim();
    const password = form.password.value;
    const confirm = form.confirm ? form.confirm.value : password;
    if (name.length < 2) return invalid(form, 'name', 'Informe seu nome.');
    if (!emailOk(email)) return invalid(form, 'email', 'Digite um e-mail válido.');
    if (password.length < MIN_SENHA) return invalid(form, 'password', 'A senha deve ter ao menos ' + MIN_SENHA + ' caracteres.');
    if (password !== confirm) return invalid(form, 'confirm', 'As senhas não coincidem.');
    setBusy(true); setMsg('');
    register({ name, email, password })
      .then(() => { onAuthSuccess(); })
      .catch((err) => {
        setBusy(false);
        // já existe: leva ao login já com o e-mail preenchido
        if (err && err.code === 'exists') {
          ui.values.email = email;
          ui.mode = 'login';
          ui.reason = 'Você já tem uma conta com esse e-mail. É só entrar. 💜';
          render();
          return;
        }
        setMsg(err && err.message ? err.message : 'Não foi possível criar a conta.', 'error');
      });
  }

  function handleRecover(form) {
    snapshotValues();
    clearInvalid(form);
    const email = form.email.value.trim();
    if (!emailOk(email)) return invalid(form, 'email', 'Digite um e-mail válido.');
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
    ui.values = { name: '', email: '' };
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
    // Sessão local (sem backend de cliente): verifica a conta no dispositivo.
    return hashPass(creds.email, creds.password).then((h) => {
      const acc = findAccount(creds.email);
      if (!acc) {
        const e = new Error('Não encontramos uma conta com este e-mail.');
        e.code = 'no-account';
        throw e;
      }
      // contas antigas (criadas antes do hash) não têm senha: aceita e migra.
      if (acc.pass && acc.pass !== h) throw new Error('E-mail ou senha incorretos.');
      if (!acc.pass) saveAccount(Object.assign({}, acc, { pass: h }));
      setSession({ email: acc.email, name: acc.name || '' });
      return getUser();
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
    // Sessão local: cria o cadastro no dispositivo (sem duplicar e-mail).
    return hashPass(data.email, data.password).then((h) => {
      if (findAccount(data.email)) {
        const e = new Error('Já existe uma conta com este e-mail.');
        e.code = 'exists';
        throw e;
      }
      saveAccount({ name: data.name, email: data.email, pass: h, createdAt: new Date().toISOString() });
      setSession({ email: data.email, name: data.name });
      return getUser();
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
    lastFocus = document.activeElement;
    ui.mode = opts.mode || 'login';
    ui.reason = opts.reason || '';
    ui.busy = false;
    ui.values = { name: '', email: '' };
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
    // devolve o foco a quem abriu o modal (acessibilidade)
    if (lastFocus && typeof lastFocus.focus === 'function') { try { lastFocus.focus(); } catch (e) {} }
    lastFocus = null;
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