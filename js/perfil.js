/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — PÁGINA DE PERFIL
   Conta do cliente organizada em seções: dados pessoais,
   endereços, segurança (alterar senha), histórico de pedidos,
   favoritos e configurações.

   • Exige login (js/auth.js). Visitante vê a tela de bloqueio
     e o modal de login; ao autenticar, o conteúdo aparece sozinho.
   • Dados guardados no localStorage (mesmo padrão de account.js e
     cart.js). Pronto para integração futura com o backend — os
     pontos de integração estão comentados; nada finge dados reais.

   Carregar DEPOIS de auth.js, cart.js e account.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  const PROFILE_KEY   = 'amo_user_v1';        // { name, email, phone, cpf }
  const ADDRESS_KEY   = 'amo_addresses_v1';   // [{ id, label, cep, street, number, complement, district, city, uf, isDefault }]
  const ORDERS_KEY    = 'amo_orders_v1';      // via window.AmoUser.recordOrder

  // Resolvido no boot (start): funciona mesmo se o script carregar antes de
  // o #perfilShell existir no DOM (ex.: tag no <head> ou sem defer).
  let shell = null;

  const $  = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[m]));

  function read(key, def) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; }
    catch (e) { return def; }
  }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* noop */ } }

  const getProfile   = () => Object.assign({ name: '', email: '', phone: '', cpf: '' }, read(PROFILE_KEY, {}) || {});
  const getAddresses = () => (Array.isArray(read(ADDRESS_KEY, [])) ? read(ADDRESS_KEY, []) : []);
  const getOrders    = () => (Array.isArray(read(ORDERS_KEY, [])) ? read(ORDERS_KEY, []) : []);
  const getLikes     = () => (Array.isArray(read('amo_likes_v1', [])) ? read('amo_likes_v1', []) : []);

  const TABS = [
    { id: 'dados',     label: 'Dados pessoais' },
    { id: 'enderecos', label: 'Endereços' },
    { id: 'seguranca', label: 'Segurança' },
    { id: 'pedidos',   label: 'Últimas compras' },
    { id: 'favoritos', label: 'Favoritos' },
    { id: 'config',    label: 'Configurações' }
  ];
  let activeTab = 'dados';
  let editingAddr = null;   // id em edição, ou 'new'

  /* ════════════ máscaras simples ════════════ */
  function maskPhone(v) {
    v = String(v).replace(/\D/g, '').slice(0, 11);
    if (v.length <= 10) return v.replace(/(\d{0,2})(\d{0,4})(\d{0,4}).*/, (m, a, b, c) => [a && '(' + a + ')', b, c && '-' + c].filter(Boolean).join(' ').trim());
    return v.replace(/(\d{2})(\d{5})(\d{0,4}).*/, '($1) $2-$3');
  }
  function maskCpf(v) {
    return String(v).replace(/\D/g, '').slice(0, 11)
      .replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  function maskCep(v) { return String(v).replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2'); }

  /* ════════════ ícones ════════════ */
  const ico = {
    user:  '<svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    pin:   '<svg viewBox="0 0 24 24"><path d="M12 21s-7-5.2-7-11a7 7 0 0 1 14 0c0 5.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    lock:  '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    bag:   '<svg viewBox="0 0 24 24"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
    gear:  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.3 1a7 7 0 0 0-1.7-1l-.3-2.5H9.4l-.3 2.5a7 7 0 0 0-1.7 1l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 1.7 1l.3 2.5h5.2l.3-2.5a7 7 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5c.07-.33.1-.66.1-1z"/></svg>'
  };

  /* ════════════ guarda de autenticação ════════════ */
  function isAuthed() { return !!(window.AmoAuth && window.AmoAuth.isAuthed()); }

  function renderGate() {
    shell.innerHTML =
      '<div class="perfil-gate">' +
        '<span class="perfil-gate-ico">' + ico.user + '</span>' +
        '<h1>Acesse sua conta</h1>' +
        '<p>Entre para ver seus dados, endereços, histórico de pedidos e favoritos.</p>' +
        '<button type="button" class="perfil-btn" id="perfilGateBtn">Entrar ou criar conta</button>' +
      '</div>';
    const btn = $('#perfilGateBtn');
    if (btn) btn.addEventListener('click', () => {
      if (window.AmoAuth) window.AmoAuth.openLogin({ reason: 'Entre para acessar seu perfil.' });
    });
  }

  /* ════════════ layout principal ════════════ */
  function render() {
    if (!isAuthed()) { renderGate(); return; }

    const p = getProfile();
    const nome = (p.name || '').trim() || 'Bem-vinda';
    const first = nome.split(' ')[0];
    const initial = (first.charAt(0) || (p.email || '?').charAt(0)).toUpperCase();

    shell.innerHTML =
      '<header class="perfil-head">' +
        '<span class="perfil-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
        '<div class="perfil-head-info">' +
          '<span class="perfil-hello">Olá,</span>' +
          '<h1 class="perfil-name">' + esc(first) + '</h1>' +
          '<span class="perfil-email">' + esc(p.email || '') + '</span>' +
        '</div>' +
        '<button type="button" class="perfil-logout" id="perfilLogout">Sair</button>' +
      '</header>' +
      '<nav class="perfil-tabs" aria-label="Seções do perfil">' +
        TABS.map((t) => '<button type="button" class="perfil-tab' + (t.id === activeTab ? ' is-active' : '') +
          '" data-tab="' + t.id + '">' + t.label + '</button>').join('') +
      '</nav>' +
      '<div class="perfil-panels" id="perfilPanels"></div>';

    $('#perfilLogout').addEventListener('click', () => {
      if (window.AmoAuth) window.AmoAuth.logout();
      window.location.href = '/index.html';
    });

    $$('.perfil-tab', shell).forEach((b) => b.addEventListener('click', () => {
      activeTab = b.dataset.tab;
      editingAddr = null;
      if (history.replaceState) history.replaceState(null, '', '#' + activeTab);
      render();
    }));

    renderPanel();
  }

  function renderPanel() {
    const host = $('#perfilPanels');
    if (!host) return;
    if (activeTab === 'dados')     host.innerHTML = panelDados();
    if (activeTab === 'enderecos') host.innerHTML = panelEnderecos();
    if (activeTab === 'seguranca') host.innerHTML = panelSeguranca();
    if (activeTab === 'pedidos')   host.innerHTML = panelPedidos();
    if (activeTab === 'favoritos') host.innerHTML = panelFavoritos();
    if (activeTab === 'config')    host.innerHTML = panelConfig();
    wirePanel();
  }

  /* ════════════ seção: dados pessoais ════════════ */
  function panelDados() {
    const p = getProfile();
    return card(ico.user, 'Dados pessoais', 'Mantenha seus dados em dia para agilizar suas compras.',
      '<form class="perfil-form" id="formDados">' +
        inputRow('Nome completo', 'name', 'text', p.name, { autocomplete: 'name' }) +
        '<div class="perfil-row-2">' +
          inputRow('E-mail', 'email', 'email', p.email, { autocomplete: 'email' }) +
          inputRow('Telefone', 'phone', 'tel', p.phone, { autocomplete: 'tel', placeholder: '(00) 00000-0000' }) +
        '</div>' +
        inputRow('CPF', 'cpf', 'text', p.cpf, { placeholder: '000.000.000-00', required: false }) +
        feedback('msgDados') +
        '<div class="perfil-form-actions"><button type="submit" class="perfil-btn">Salvar alterações</button></div>' +
      '</form>');
  }

  /* ════════════ seção: endereços ════════════ */
  function panelEnderecos() {
    const list = getAddresses();
    let inner;

    if (editingAddr) {
      const a = editingAddr === 'new' ? {} : (list.find((x) => x.id === editingAddr) || {});
      inner =
        '<form class="perfil-form" id="formEndereco" data-id="' + esc(editingAddr) + '">' +
          inputRow('Identificação (ex.: Casa, Trabalho)', 'label', 'text', a.label, { placeholder: 'Casa' }) +
          '<div class="perfil-row-2">' +
            inputRow('CEP', 'cep', 'text', a.cep, { placeholder: '00000-000' }) +
            inputRow('Número', 'number', 'text', a.number, { placeholder: '123' }) +
          '</div>' +
          inputRow('Endereço (rua, avenida)', 'street', 'text', a.street, { placeholder: 'Rua das Flores' }) +
          '<div class="perfil-row-2">' +
            inputRow('Complemento', 'complement', 'text', a.complement, { required: false, placeholder: 'Apto 101' }) +
            inputRow('Bairro', 'district', 'text', a.district, { placeholder: 'Centro' }) +
          '</div>' +
          '<div class="perfil-row-2">' +
            inputRow('Cidade', 'city', 'text', a.city, { placeholder: 'Florianópolis' }) +
            inputRow('UF', 'uf', 'text', a.uf, { placeholder: 'SC' }) +
          '</div>' +
          '<label class="perfil-check"><input type="checkbox" name="isDefault"' + (a.isDefault ? ' checked' : '') + '> Definir como endereço principal</label>' +
          feedback('msgEndereco') +
          '<div class="perfil-form-actions">' +
            '<button type="button" class="perfil-btn-ghost" data-addr-cancel>Cancelar</button>' +
            '<button type="submit" class="perfil-btn">Salvar endereço</button>' +
          '</div>' +
        '</form>';
    } else if (!list.length) {
      inner = empty('Você ainda não cadastrou endereços.', 'Adicione um endereço para agilizar suas entregas.') +
        '<div class="perfil-form-actions"><button type="button" class="perfil-btn" data-addr-new>Adicionar endereço</button></div>';
    } else {
      inner = '<ul class="perfil-addr-list">' + list.map(addrCard).join('') + '</ul>' +
        '<div class="perfil-form-actions"><button type="button" class="perfil-btn" data-addr-new>Adicionar endereço</button></div>';
    }

    return card(ico.pin, 'Endereços', 'Endereço principal e endereços de entrega.', inner);
  }

  function addrCard(a) {
    const linha = [a.street, a.number].filter(Boolean).join(', ');
    const linha2 = [a.district, a.city && (a.city + (a.uf ? '/' + a.uf : ''))].filter(Boolean).join(' · ');
    return '<li class="perfil-addr' + (a.isDefault ? ' is-default' : '') + '">' +
      '<div class="perfil-addr-main">' +
        '<span class="perfil-addr-label">' + esc(a.label || 'Endereço') + (a.isDefault ? '<span class="perfil-addr-badge">Principal</span>' : '') + '</span>' +
        '<span class="perfil-addr-line">' + esc(linha) + (a.complement ? ' — ' + esc(a.complement) : '') + '</span>' +
        '<span class="perfil-addr-line">' + esc(linha2) + '</span>' +
        (a.cep ? '<span class="perfil-addr-line">CEP ' + esc(a.cep) + '</span>' : '') +
      '</div>' +
      '<div class="perfil-addr-acts">' +
        (a.isDefault ? '' : '<button type="button" class="perfil-mini" data-addr-default="' + esc(a.id) + '">Tornar principal</button>') +
        '<button type="button" class="perfil-mini" data-addr-edit="' + esc(a.id) + '">Editar</button>' +
        '<button type="button" class="perfil-mini perfil-mini--danger" data-addr-del="' + esc(a.id) + '">Remover</button>' +
      '</div></li>';
  }

  /* ════════════ seção: segurança (alterar senha) ════════════ */
  function panelSeguranca() {
    return card(ico.lock, 'Segurança e senha', 'Altere sua senha de acesso quando quiser.',
      '<form class="perfil-form" id="formSenha">' +
        passRow('Senha atual', 'current') +
        passRow('Nova senha', 'next') +
        passRow('Confirmar nova senha', 'confirm') +
        '<p class="perfil-hint">A senha deve ter ao menos 8 caracteres.</p>' +
        feedback('msgSenha') +
        '<div class="perfil-form-actions"><button type="submit" class="perfil-btn">Alterar senha</button></div>' +
      '</form>');
  }

  /* ════════════ seção: últimas compras / histórico ════════════ */
  function panelPedidos() {
    const orders = getOrders();
    let inner;
    if (!orders.length) {
      inner = empty('Você ainda não tem pedidos.', 'Quando finalizar uma compra, o histórico aparece aqui com número, data, itens, valor e status.');
    } else {
      inner = '<ul class="perfil-orders">' + orders.map(orderCard).join('') + '</ul>';
    }
    return card(ico.bag, 'Últimas compras', 'Acompanhe seus pedidos e repita o que amou.', inner);
  }

  function orderCard(o) {
    const d = o.date ? new Date(o.date) : null;
    const ds = d && !isNaN(d) ? d.toLocaleDateString('pt-BR') : '';
    const n = o.count || (Array.isArray(o.items) ? o.items.reduce((s, i) => s + (i.qty || 1), 0) : 0);
    const status = o.status || 'Processando';
    const entrega = o.delivery || o.shipping || '';
    const thumbs = (o.items || []).slice(0, 4).map((it) =>
      '<span class="perfil-order-thumb"><img src="' + esc(it.img || '') + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>').join('');
    const rebuy = (o.items && o.items.length)
      ? '<button type="button" class="perfil-mini" data-rebuy="' + esc(o.id) + '">Comprar novamente</button>' : '';
    return '<li class="perfil-order">' +
      '<div class="perfil-order-top">' +
        '<div><b>Pedido ' + esc(o.id) + '</b>' + (ds ? '<span class="perfil-order-date">' + ds + '</span>' : '') + '</div>' +
        '<span class="perfil-order-status">' + esc(status) + '</span>' +
      '</div>' +
      (thumbs ? '<div class="perfil-order-thumbs">' + thumbs + '</div>' : '') +
      '<div class="perfil-order-foot">' +
        '<span>' + n + ' ' + (n === 1 ? 'item' : 'itens') + (entrega ? ' · ' + esc(entrega) : '') + ' · <b>' + esc(o.total || '') + '</b></span>' +
        rebuy +
      '</div></li>';
  }

  /* ════════════ seção: favoritos ════════════ */
  function panelFavoritos() {
    const likes = getLikes();
    let inner;
    if (!likes.length) {
      inner = empty('Nenhum favorito ainda.', 'Toque no coração dos produtos para salvá-los aqui.');
    } else {
      inner = '<div class="perfil-fav-grid">' + likes.map(favCard).join('') + '</div>';
    }
    return card(ico.heart, 'Produtos favoritos', 'Os produtos que você salvou para depois.', inner);
  }

  function favCard(p) {
    return '<a class="perfil-fav" href="/catalogo.html?q=' + encodeURIComponent(p.name) + '">' +
      '<span class="perfil-fav-thumb"><img src="' + esc(p.img || '') + '" alt="' + esc(p.name) + '" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>' +
      '<span class="perfil-fav-name">' + esc(p.name) + '</span>' +
      (p.price ? '<span class="perfil-fav-price">' + esc(p.price) + '</span>' : '') +
    '</a>';
  }

  /* ════════════ seção: configurações ════════════ */
  function panelConfig() {
    const prefs = read('amo_prefs_v1', { news: true, promos: true }) || {};
    return card(ico.gear, 'Configurações da conta', 'Preferências de comunicação e conta.',
      '<form class="perfil-form" id="formConfig">' +
        '<label class="perfil-switch"><input type="checkbox" name="news"' + (prefs.news !== false ? ' checked' : '') + '><span>Novidades e lançamentos por e-mail</span></label>' +
        '<label class="perfil-switch"><input type="checkbox" name="promos"' + (prefs.promos !== false ? ' checked' : '') + '><span>Ofertas e cupons exclusivos</span></label>' +
        feedback('msgConfig') +
        '<div class="perfil-form-actions"><button type="submit" class="perfil-btn">Salvar preferências</button></div>' +
      '</form>' +
      '<div class="perfil-danger"><button type="button" class="perfil-link-danger" id="perfilLogout2">Sair da conta</button></div>');
  }

  /* ════════════ helpers de markup ════════════ */
  function card(icon, title, sub, inner) {
    return '<section class="perfil-card">' +
      '<div class="perfil-card-head"><span class="perfil-card-ico">' + icon + '</span>' +
        '<div><h2>' + esc(title) + '</h2><p>' + esc(sub) + '</p></div></div>' +
      '<div class="perfil-card-body">' + inner + '</div></section>';
  }
  function inputRow(label, name, type, val, opts) {
    opts = opts || {};
    return '<label class="perfil-field"><span>' + esc(label) + '</span>' +
      '<input type="' + type + '" name="' + name + '" value="' + esc(val || '') + '" ' +
      (opts.autocomplete ? 'autocomplete="' + opts.autocomplete + '" ' : '') +
      (opts.placeholder ? 'placeholder="' + esc(opts.placeholder) + '" ' : '') +
      (opts.required === false ? '' : 'required') + '></label>';
  }
  function passRow(label, name) {
    return '<label class="perfil-field perfil-field--pass"><span>' + esc(label) + '</span>' +
      '<span class="perfil-pass-wrap">' +
        '<input type="password" name="' + name + '" minlength="8" autocomplete="off" required>' +
        '<button type="button" class="perfil-eye" data-eye aria-label="Mostrar senha">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>' +
        '</button>' +
      '</span></label>';
  }
  function feedback(id) { return '<p class="perfil-msg" id="' + id + '" hidden role="alert"></p>'; }
  function empty(title, sub) { return '<div class="perfil-empty"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div>'; }

  function setMsg(id, text, kind) {
    const el = $('#' + id);
    if (!el) return;
    el.hidden = !text; el.textContent = text || '';
    el.classList.toggle('is-error', kind === 'error');
    el.classList.toggle('is-ok', kind === 'ok');
  }

  /* ════════════ eventos dos painéis ════════════ */
  function wirePanel() {
    // mostrar/ocultar senha
    $$('[data-eye]', shell).forEach((btn) => btn.addEventListener('click', () => {
      const input = btn.closest('.perfil-pass-wrap').querySelector('input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.classList.toggle('is-on', show);
      btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    }));

    // máscaras
    bindMask('#formDados [name="phone"]', maskPhone);
    bindMask('#formDados [name="cpf"]', maskCpf);
    bindMask('#formEndereco [name="cep"]', maskCep);

    // dados pessoais
    const fd = $('#formDados');
    if (fd) fd.addEventListener('submit', (e) => {
      e.preventDefault();
      const p = getProfile();
      p.name = fd.name.value.trim();
      p.email = fd.email.value.trim();
      p.phone = fd.phone.value.trim();
      p.cpf = fd.cpf.value.trim();
      write(PROFILE_KEY, p);
      setMsg('msgDados', 'Dados atualizados com sucesso.', 'ok');
      // atualiza o cabeçalho (nome) sem re-renderizar o painel
      const head = $('.perfil-name'); if (head) head.textContent = (p.name || 'Bem-vinda').split(' ')[0];
    });

    // endereços
    $$('[data-addr-new]', shell).forEach((b) => b.addEventListener('click', () => { editingAddr = 'new'; renderPanel(); }));
    $$('[data-addr-cancel]', shell).forEach((b) => b.addEventListener('click', () => { editingAddr = null; renderPanel(); }));
    $$('[data-addr-edit]', shell).forEach((b) => b.addEventListener('click', () => { editingAddr = b.dataset.addrEdit; renderPanel(); }));
    $$('[data-addr-del]', shell).forEach((b) => b.addEventListener('click', () => {
      write(ADDRESS_KEY, getAddresses().filter((a) => a.id !== b.dataset.addrDel));
      renderPanel();
    }));
    $$('[data-addr-default]', shell).forEach((b) => b.addEventListener('click', () => {
      write(ADDRESS_KEY, getAddresses().map((a) => Object.assign({}, a, { isDefault: a.id === b.dataset.addrDefault })));
      renderPanel();
    }));

    const fe = $('#formEndereco');
    if (fe) fe.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = fe.dataset.id;
      let list = getAddresses();
      const data = {
        id: id === 'new' ? ('addr-' + Date.now().toString(36)) : id,
        label: fe.label.value.trim() || 'Endereço',
        cep: fe.cep.value.trim(), street: fe.street.value.trim(), number: fe.number.value.trim(),
        complement: fe.complement.value.trim(), district: fe.district.value.trim(),
        city: fe.city.value.trim(), uf: fe.uf.value.trim().toUpperCase().slice(0, 2),
        isDefault: fe.isDefault.checked
      };
      if (!data.street || !data.number || !data.cep) { setMsg('msgEndereco', 'Preencha CEP, endereço e número.', 'error'); return; }
      if (id === 'new') list.push(data); else list = list.map((a) => a.id === id ? data : a);
      if (data.isDefault) list = list.map((a) => Object.assign({}, a, { isDefault: a.id === data.id }));
      if (list.length === 1) list[0].isDefault = true;  // o primeiro vira principal
      write(ADDRESS_KEY, list);
      editingAddr = null; renderPanel();
    });

    // segurança — valida mas NÃO finge troca real sem backend
    const fs = $('#formSenha');
    if (fs) fs.addEventListener('submit', (e) => {
      e.preventDefault();
      const cur = fs.current.value, next = fs.next.value, conf = fs.confirm.value;
      if (cur.length < 8) { setMsg('msgSenha', 'Informe sua senha atual.', 'error'); return; }
      if (next.length < 8) { setMsg('msgSenha', 'A nova senha deve ter ao menos 8 caracteres.', 'error'); return; }
      if (next !== conf) { setMsg('msgSenha', 'A confirmação não corresponde à nova senha.', 'error'); return; }
      if (next === cur) { setMsg('msgSenha', 'A nova senha deve ser diferente da atual.', 'error'); return; }
      // ►► INTEGRAÇÃO FUTURA: enviar a troca ao backend (ex.: POST /api/auth/password)
      //    com o token de sessão. Sem esse endpoint, não aplicamos troca real
      //    nem fingimos sucesso — avisamos o estado honestamente.
      fs.reset();
      setMsg('msgSenha', 'Senha validada. A alteração será aplicada assim que a autenticação do servidor estiver conectada.', 'ok');
    });

    // configurações
    const fc = $('#formConfig');
    if (fc) fc.addEventListener('submit', (e) => {
      e.preventDefault();
      write('amo_prefs_v1', { news: fc.news.checked, promos: fc.promos.checked });
      setMsg('msgConfig', 'Preferências salvas.', 'ok');
    });
    const lo2 = $('#perfilLogout2');
    if (lo2) lo2.addEventListener('click', () => { if (window.AmoAuth) window.AmoAuth.logout(); window.location.href = '/index.html'; });

    // recompra (reusa a sacola)
    $$('[data-rebuy]', shell).forEach((b) => b.addEventListener('click', () => {
      const order = getOrders().find((o) => String(o.id) === String(b.dataset.rebuy));
      if (!order || !order.items || !window.AmoCart) return;
      order.items.forEach((it) => {
        const qty = Math.max(1, it.qty || 1);
        for (let k = 0; k < qty; k++) window.AmoCart.add({ id: it.id, name: it.name, brand: it.brand, price: it.price, old: it.old, img: it.img });
      });
      window.AmoCart.open();
    }));
  }

  function bindMask(sel, fn) {
    const el = $(sel, shell);
    if (!el) return;
    el.addEventListener('input', () => { const s = el.selectionStart; el.value = fn(el.value); });
  }

  /* ════════════ boot ════════════ */
  function applyHash() {
    const h = (location.hash || '').replace('#', '');
    if (TABS.some((t) => t.id === h)) activeTab = h;
  }

  function start() {
    shell = document.getElementById('perfilShell');
    if (!shell) return;
    applyHash();
    render();
    // reage ao login/logout feito pelo modal
    if (window.AmoAuth) window.AmoAuth.onChange(() => render());
    // se o visitante fechar o modal sem entrar, volta para a home
    document.addEventListener('amo:auth', () => { if (!isAuthed()) renderGate(); });

    // abre o login automaticamente para visitantes
    if (!isAuthed() && window.AmoAuth) {
      window.AmoAuth.openLogin({ reason: 'Entre para acessar seu perfil, pedidos e favoritos.' });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();