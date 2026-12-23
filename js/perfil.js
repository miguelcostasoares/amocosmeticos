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

   Navegação: as seções ficam lado a lado num carrossel com rolagem
   lateral (scroll-snap). Dá para navegar por: toque/arraste, abas,
   setas laterais (acessibilidade) e teclado (setas ←/→ nas abas).

   Carregar DEPOIS de auth.js, cart.js e account.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  const PROFILE_KEY   = 'amo_user_v1';        // cache local só de leitura (nome/e-mail do header) — fonte real é a API
  const ORDERS_KEY    = 'amo_orders_v1';      // via window.AmoUser.recordOrder

  // ►► Estado remoto da conta/endereços. Substitui o antigo ADDRESS_KEY em
  // localStorage: agora address é sempre carregado da API (GET /api/account/*)
  // e cacheado aqui em memória só durante a sessão desta página.
  let accountData = null;     // { id, username, email, full_name, phone, cpf }
  let addressList = [];       // [{ id, label, cep, street, number, complement, district, city, uf, is_default }]
  let remoteLoaded = false;   // true depois do primeiro carregamento bem-sucedido da API
  let remoteLoading = false;  // evita disparar o GET duas vezes em paralelo

  // ►► Favoritos agora vêm de GET /api/account/favorites (substitui 'amo_likes_v1'
  // em localStorage). Carregados sob demanda na 1ª vez que a aba é aberta.
  let favoriteList = [];       // [{ product: {id, slug, name, brand, price, old_price, main_image_url, ...}, favorited_at }]
  let favoritesLoaded = false;
  let favoritesLoading = false;

  // Resolvido no boot (start): funciona mesmo se o script carregar antes de
  // o #perfilShell existir no DOM (ex.: tag no <head> ou sem defer).
  let shell = null;

  const $  = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[m]));

  // Respeita quem pede menos animação no sistema.
  const reduzMovimento = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function read(key, def) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; }
    catch (e) { return def; }
  }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* noop */ } }

  /** Token JWT da sessão atual (gravado por auth.js no login). */
  function getToken() { return (window.AmoAuth && window.AmoAuth.getToken()) || null; }

  /**
   * Envolve uma Promise de chamada à API: se o token expirou (401), derruba
   * a sessão local e reabre o login — em vez de deixar a tela travada num
   * erro silencioso. Toda chamada a window.AmoAPI.* autenticada passa por aqui.
   */
  function withAuth(promise) {
    return promise.catch((err) => {
      if (err && err.status === 401 && window.AmoAuth) {
        window.AmoAuth.logout();
        window.AmoAuth.openLogin({ reason: 'Sua sessão expirou. Entre novamente.' });
      }
      throw err;
    });
  }

  /** Perfil vindo da API (fonte real). Enquanto não carregou, cai no cache local só p/ não piscar vazio. */
  function getProfile() {
    if (accountData) {
      return {
        name: accountData.full_name || '',
        email: accountData.email || '',
        phone: accountData.phone || '',
        cpf: accountData.cpf || ''
      };
    }
    return Object.assign({ name: '', email: '', phone: '', cpf: '' }, read(PROFILE_KEY, {}) || {});
  }
  const getAddresses = () => (Array.isArray(addressList) ? addressList : []);
  const getOrders    = () => (Array.isArray(read(ORDERS_KEY, [])) ? read(ORDERS_KEY, []) : []);
  const getFavorites = () => (Array.isArray(favoriteList) ? favoriteList : []);

  /**
   * Carrega os favoritos da API uma vez por sessão de página (chamado ao
   * abrir a aba Favoritos). Em erro, mantém a lista vazia e avisa no console
   * — a tela trata o estado vazio normalmente (empty state), não é bug.
   */
  function loadRemoteFavorites() {
    if (favoritesLoading || favoritesLoaded || !isAuthed()) return Promise.resolve();
    const token = getToken();
    if (!token) return Promise.resolve();

    favoritesLoading = true;
    return withAuth(window.AmoAPI.listFavorites(token))
      .then((list) => {
        favoriteList = Array.isArray(list) ? list : [];
        favoritesLoaded = true;
      })
      .catch((err) => { console.error('Falha ao carregar favoritos da API:', err); })
      .finally(() => { favoritesLoading = false; });
  }

  /**
   * Carrega perfil + endereços da API uma vez por sessão de página.
   * Chamado no boot (start) e logo após login. Em erro, mantém a tela
   * utilizável com o cache local antigo (getProfile/getAddresses acima
   * já cobrem esse fallback) e avisa no console — não trava a UI.
   */
  function loadRemoteAccount() {
    if (remoteLoading || !isAuthed()) return Promise.resolve();
    const token = getToken();
    if (!token) return Promise.resolve();

    remoteLoading = true;
    return withAuth(Promise.all([
      window.AmoAPI.getAccount(token),
      window.AmoAPI.listAddresses(token)
    ]))
      .then(([account, addresses]) => {
        accountData = account;
        addressList = Array.isArray(addresses) ? addresses : [];
        remoteLoaded = true;
        // mantém o cache local do header (nome exibido antes do fetch) coerente
        write(PROFILE_KEY, { name: account.full_name || '', email: account.email || '' });
      })
      .catch((err) => { console.error('Falha ao carregar perfil/endereços da API:', err); })
      .finally(() => { remoteLoading = false; });
  }

  /** Formata valores em BRL. Número → moeda; string (já formatada) → como está. */
  function brl(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'string') return v;
    const n = Number(v);
    if (!isFinite(n)) return '';
    if (window.Amo && typeof window.Amo.BRL === 'function') return window.Amo.BRL(n);
    try { return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
    catch (e) { return 'R$ ' + n.toFixed(2).replace('.', ','); }
  }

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
  let slider = null;        // referências do carrossel, montadas em initSlider()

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
    gear:  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.3 1a7 7 0 0 0-1.7-1l-.3-2.5H9.4l-.3 2.5a7 7 0 0 0-1.7 1l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 1.7 1l.3 2.5h5.2l.3-2.5a7 7 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5c.07-.33.1-.66.1-1z"/></svg>',
    // olho aberto / olho fechado (eye-off) para o toggle de senha
    eyeOpen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3l18 18"/><path d="M10.6 5.2A9.9 9.9 0 0 1 12 5c6.5 0 10 7 10 7a16.8 16.8 0 0 1-3.3 4.1"/><path d="M6.5 6.6A16.9 16.9 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
    // alvo de localização (geolocalização)
    geo:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3.2M12 18.8V22M2 12h3.2M18.8 12H22"/></svg>',
    close:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    chevron:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>'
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

    // dispara o carregamento real (1ª vez) sem travar a renderização atual;
    // quando chegar, re-renderiza com os dados de verdade (nome, CPF, endereços…)
    if (!remoteLoaded && !remoteLoading) {
      loadRemoteAccount().then(() => { if (isAuthed()) render(); });
    }

    const p = getProfile();
    const nome = (p.name || '').trim() || 'Bem-vinda';
    const first = nome.split(' ')[0];
    const initial = (first.charAt(0) || (p.email || '?').charAt(0)).toUpperCase();

    const tabsHtml = TABS.map((t) => {
      const on = t.id === activeTab;
      return '<button type="button" role="tab" id="tab-' + t.id + '" class="perfil-tab' + (on ? ' is-active' : '') +
        '" data-tab="' + t.id + '" aria-selected="' + on + '" aria-controls="panel-' + t.id + '" tabindex="' + (on ? '0' : '-1') + '">' +
        t.label + '</button>';
    }).join('');

    const slidesHtml = TABS.map((t) =>
      '<section class="perfil-slide" id="panel-' + t.id + '" role="tabpanel" aria-labelledby="tab-' + t.id + '" data-slide="' + t.id + '"></section>'
    ).join('');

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
      '<div class="perfil-tabsbar">' +
        '<button type="button" class="perfil-arrow perfil-arrow--prev" id="perfilPrev" aria-label="Seção anterior">' + ico.chevron + '</button>' +
        '<nav class="perfil-tabs" id="perfilTabs" role="tablist" aria-label="Seções do perfil">' + tabsHtml + '</nav>' +
        '<button type="button" class="perfil-arrow perfil-arrow--next" id="perfilNext" aria-label="Próxima seção">' + ico.chevron + '</button>' +
      '</div>' +
      '<div class="perfil-stage">' +
        '<div class="perfil-viewport" id="perfilViewport">' +
          '<div class="perfil-track" id="perfilTrack">' + slidesHtml + '</div>' +
        '</div>' +
      '</div>';

    $('#perfilLogout').addEventListener('click', doLogout);

    // preenche cada seção e liga seus eventos
    TABS.forEach((t) => {
      const el = $('#panel-' + t.id, shell);
      if (el) { el.innerHTML = panelHtml(t.id); wireSlide(t.id, el); }
    });

    wireTabs();
    initSlider();
  }

  function doLogout() {
    if (window.AmoAuth) window.AmoAuth.logout();
    window.location.href = '/index.html';
  }

  /** HTML da seção pedida. */
  function panelHtml(id) {
    switch (id) {
      case 'dados':     return panelDados();
      case 'enderecos': return panelEnderecos();
      case 'seguranca': return panelSeguranca();
      case 'pedidos':   return panelPedidos();
      case 'favoritos': return panelFavoritos();
      case 'config':    return panelConfig();
      default:          return '';
    }
  }

  /** Re-desenha UMA seção sem recriar o carrossel (mantém a posição da rolagem). */
  function refreshSlide(id) {
    const el = $('#panel-' + id, shell);
    if (!el) return;
    el.innerHTML = panelHtml(id);
    wireSlide(id, el);
    syncHeight();
  }

  /* ════════════ seção: dados pessoais ════════════ */
  function panelDados() {
    const p = getProfile();
    const carregando = !remoteLoaded && remoteLoading;
    return card(ico.user, 'Dados pessoais', 'Mantenha seus dados em dia para agilizar suas compras.',
      '<form class="perfil-form" id="formDados">' +
        inputRow('Nome completo', 'name', 'text', p.name, { autocomplete: 'name' }) +
        '<div class="perfil-row-2">' +
          // E-mail aqui é só exibição: trocar e-mail de login é fluxo de autenticação (auth.js),
          // por isso vem readonly — mudar nomes/atributos exige acompanhar o PUT /api/account/me.
          inputRow('E-mail', 'email', 'email', p.email, { autocomplete: 'email', readonly: true }) +
          inputRow('Telefone', 'phone', 'tel', p.phone, { autocomplete: 'tel', placeholder: '(00) 00000-0000', required: false }) +
        '</div>' +
        inputRow('CPF', 'cpf', 'text', p.cpf, { placeholder: '000.000.000-00', required: false }) +
        feedback('msgDados') +
        '<div class="perfil-form-actions"><button type="submit" class="perfil-btn"' + (carregando ? ' disabled' : '') + '>Salvar alterações</button></div>' +
      '</form>');
  }

  /* ════════════ seção: endereços ════════════ */
  function panelEnderecos() {
    const list = getAddresses();
    let inner;

    if (!remoteLoaded && remoteLoading) {
      return card(ico.pin, 'Endereços', 'Endereço principal e endereços de entrega.',
        '<div class="perfil-empty"><b>Carregando endereços…</b></div>');
    }

    if (editingAddr) {
      const a = editingAddr === 'new' ? {} : (list.find((x) => String(x.id) === String(editingAddr)) || {});
      inner =
        '<form class="perfil-form" id="formEndereco" data-id="' + esc(editingAddr) + '">' +
          // ►► detecção por localização (só com permissão do usuário)
          '<div class="perfil-geo">' +
            '<button type="button" class="perfil-geo-btn" id="btnGeo">' +
              '<span class="perfil-geo-ico">' + ico.geo + '</span>' +
              '<span class="perfil-geo-txt"><b>Usar minha localização</b><small>Preenchemos o endereço automaticamente</small></span>' +
            '</button>' +
          '</div>' +
          feedback('msgGeo') +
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
          '<label class="perfil-check"><input type="checkbox" name="isDefault"' + (a.is_default ? ' checked' : '') + '> Definir como endereço principal</label>' +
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
    return '<li class="perfil-addr' + (a.is_default ? ' is-default' : '') + '">' +
      '<div class="perfil-addr-main">' +
        '<span class="perfil-addr-label">' + esc(a.label || 'Endereço') + (a.is_default ? '<span class="perfil-addr-badge">Principal</span>' : '') + '</span>' +
        '<span class="perfil-addr-line">' + esc(linha) + (a.complement ? ' — ' + esc(a.complement) : '') + '</span>' +
        '<span class="perfil-addr-line">' + esc(linha2) + '</span>' +
        (a.cep ? '<span class="perfil-addr-line">CEP ' + esc(a.cep) + '</span>' : '') +
      '</div>' +
      '<div class="perfil-addr-acts">' +
        (a.is_default ? '' : '<button type="button" class="perfil-mini" data-addr-default="' + esc(a.id) + '">Tornar principal</button>') +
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
    return card(ico.bag, 'Últimas compras', 'Toque em um pedido para ver o resumo completo.', inner);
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
    // o pedido inteiro é um botão: abre o resumo em pop-up
    return '<li class="perfil-order">' +
      '<button type="button" class="perfil-order-open" data-order="' + esc(o.id) + '" aria-label="Ver resumo do pedido ' + esc(o.id) + '">' +
        '<div class="perfil-order-top">' +
          '<div><b>Pedido ' + esc(o.id) + '</b>' + (ds ? '<span class="perfil-order-date">' + ds + '</span>' : '') + '</div>' +
          '<span class="perfil-order-status">' + esc(status) + '</span>' +
        '</div>' +
        (thumbs ? '<div class="perfil-order-thumbs">' + thumbs + '</div>' : '') +
        '<div class="perfil-order-foot">' +
          '<span>' + n + ' ' + (n === 1 ? 'item' : 'itens') + (entrega ? ' · ' + esc(entrega) : '') + ' · <b>' + esc(o.total || '') + '</b></span>' +
          '<span class="perfil-order-cue">Ver resumo ' + ico.chevron + '</span>' +
        '</div>' +
      '</button>' +
      (rebuy ? '<div class="perfil-order-extra">' + rebuy + '</div>' : '') +
    '</li>';
  }

  /* ════════════ seção: favoritos ════════════ */
  function panelFavoritos() {
    // dispara o carregamento real (1ª vez que a aba é aberta) sem travar a
    // renderização atual; quando chegar, re-renderiza só esta seção
    if (!favoritesLoaded && !favoritesLoading) {
      loadRemoteFavorites().then(() => { if (isAuthed()) refreshSlide('favoritos'); });
    }

    let inner;
    if (!favoritesLoaded && favoritesLoading) {
      inner = '<div class="perfil-empty"><b>Carregando favoritos…</b></div>';
    } else {
      const favs = getFavorites();
      if (!favs.length) {
        inner = empty('Nenhum favorito ainda.', 'Toque no coração dos produtos para salvá-los aqui.');
      } else {
        inner = '<div class="perfil-fav-grid">' + favs.map(favCard).join('') + '</div>';
      }
    }
    return card(ico.heart, 'Produtos favoritos', 'Toque para abrir o produto que você salvou.', inner);
  }

  /** Link direto ao produto (produto.html?id=<slug>), a chave usada por produtos.js. */
  function favHref(p) {
    return '/produto.html?id=' + encodeURIComponent(p.slug || p.id || '');
  }

  function favCard(fav) {
    const p = fav.product || {};
    const price = p.price != null ? brl(p.price) : '';
    return '<div class="perfil-fav" data-fav-id="' + esc(p.id) + '">' +
      '<a href="' + esc(favHref(p)) + '">' +
        '<span class="perfil-fav-thumb"><img src="' + esc(p.main_image_url || '') + '" alt="' + esc(p.name || '') + '" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>' +
        '<span class="perfil-fav-name">' + esc(p.name || '') + '</span>' +
        (price ? '<span class="perfil-fav-price">' + esc(price) + '</span>' : '') +
      '</a>' +
      '<button type="button" class="perfil-fav-remove" data-fav-remove="' + esc(p.id) + '" aria-label="Remover dos favoritos">' + ico.close + '</button>' +
    '</div>';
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
      (opts.readonly ? 'readonly ' : '') +
      (opts.required === false ? '' : 'required') + '></label>';
  }
  function passRow(label, name) {
    return '<label class="perfil-field perfil-field--pass"><span>' + esc(label) + '</span>' +
      '<span class="perfil-pass-wrap">' +
        '<input type="password" name="' + name + '" minlength="8" autocomplete="off" required>' +
        '<button type="button" class="perfil-eye" data-eye aria-label="Mostrar senha" aria-pressed="false">' +
          '<span class="perfil-eye-ico perfil-eye-open" aria-hidden="true">' + ico.eyeOpen + '</span>' +
          '<span class="perfil-eye-ico perfil-eye-off" aria-hidden="true">' + ico.eyeOff + '</span>' +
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
    el.classList.toggle('is-info', kind === 'info');
    syncHeight();
  }

  /* ════════════ eventos de cada seção ════════════ */
  function wireSlide(id, el) {
    if (id === 'dados')     return wireDados(el);
    if (id === 'enderecos') return wireEnderecos(el);
    if (id === 'seguranca') return wireSeguranca(el);
    if (id === 'pedidos')   return wirePedidos(el);
    if (id === 'favoritos') return wireFavoritos(el);
    if (id === 'config')    return wireConfig(el);
  }

  function wireFavoritos(el) {
    $$('[data-fav-remove]', el).forEach((b) => b.addEventListener('click', () => {
      const token = getToken();
      if (!token) return;
      const productId = b.dataset.favRemove;
      const card = b.closest('[data-fav-id]');
      if (card) card.classList.add('is-removing');
      b.disabled = true;

      withAuth(window.AmoAPI.removeFavorite(productId, token))
        .then(() => {
          favoriteList = getFavorites().filter((f) => String((f.product || {}).id) !== String(productId));
          refreshSlide('favoritos');
        })
        .catch(() => {
          b.disabled = false;
          if (card) card.classList.remove('is-removing');
        });
    }));
  }

  function wireDados(el) {
    bindMask('[name="phone"]', maskPhone, el);
    bindMask('[name="cpf"]', maskCpf, el);
    const fd = $('#formDados', el);
    if (!fd) return;
    fd.addEventListener('submit', (e) => {
      e.preventDefault();
      const token = getToken();
      if (!token) { setMsg('msgDados', 'Sua sessão expirou. Entre novamente.', 'error'); return; }

      const payload = {
        full_name: fd.name.value.trim(),
        phone: fd.phone.value.trim() || null,
        cpf: fd.cpf.value.trim() || null
      };

      const btn = $('button[type="submit"]', fd);
      if (btn) btn.disabled = true;
      setMsg('msgDados', 'Salvando…', 'info');

      withAuth(window.AmoAPI.updateAccount(payload, token))
        .then((account) => {
          accountData = account;
          write(PROFILE_KEY, { name: account.full_name || '', email: account.email || '' });
          setMsg('msgDados', 'Dados atualizados com sucesso.', 'ok');
          const head = $('.perfil-name'); if (head) head.textContent = (account.full_name || 'Bem-vinda').split(' ')[0];
        })
        .catch((err) => {
          if (err && err.status === 409) { setMsg('msgDados', 'Este CPF já está em uso por outra conta.', 'error'); return; }
          if (err && err.status === 400) { setMsg('msgDados', 'Confira os dados informados e tente novamente.', 'error'); return; }
          setMsg('msgDados', 'Não foi possível salvar agora. Tente novamente.', 'error');
        })
        .finally(() => { if (btn) btn.disabled = false; });
    });
  }

  function wireEnderecos(el) {
    bindMask('#formEndereco [name="cep"]', maskCep, el);

    $$('[data-addr-new]', el).forEach((b) => b.addEventListener('click', () => { editingAddr = 'new'; refreshSlide('enderecos'); }));
    $$('[data-addr-cancel]', el).forEach((b) => b.addEventListener('click', () => { editingAddr = null; refreshSlide('enderecos'); }));
    $$('[data-addr-edit]', el).forEach((b) => b.addEventListener('click', () => {
      // os ids agora vêm da API como number; o dataset é sempre string, então
      // comparamos como string em getAddresses().find (ver 4.11/4.12 abaixo)
      editingAddr = b.dataset.addrEdit;
      refreshSlide('enderecos');
    }));

    $$('[data-addr-del]', el).forEach((b) => b.addEventListener('click', () => {
      const token = getToken();
      if (!token) return;
      const id = b.dataset.addrDel;
      b.disabled = true;
      withAuth(window.AmoAPI.deleteAddress(id, token))
        .then(() => {
          addressList = getAddresses().filter((a) => String(a.id) !== String(id));
          refreshSlide('enderecos');
        })
        .catch(() => { b.disabled = false; setMsg('msgEndereco', 'Não foi possível remover agora. Tente novamente.', 'error'); });
    }));

    $$('[data-addr-default]', el).forEach((b) => b.addEventListener('click', () => {
      const token = getToken();
      if (!token) return;
      const id = b.dataset.addrDefault;
      b.disabled = true;
      withAuth(window.AmoAPI.setDefaultAddress(id, token))
        .then(() => {
          addressList = getAddresses().map((a) => Object.assign({}, a, { is_default: String(a.id) === String(id) }));
          refreshSlide('enderecos');
        })
        .catch(() => { b.disabled = false; setMsg('msgEndereco', 'Não foi possível definir como principal agora. Tente novamente.', 'error'); });
    }));

    const geo = $('#btnGeo', el);
    if (geo) geo.addEventListener('click', () => detectarLocalizacao(geo));

    const fe = $('#formEndereco', el);
    if (fe) fe.addEventListener('submit', (e) => {
      e.preventDefault();
      const token = getToken();
      if (!token) { setMsg('msgEndereco', 'Sua sessão expirou. Entre novamente.', 'error'); return; }

      const id = fe.dataset.id;
      const payload = {
        label: fe.label.value.trim() || 'Endereço',
        cep: fe.cep.value.trim(),
        street: fe.street.value.trim(),
        number: fe.number.value.trim(),
        complement: fe.complement.value.trim() || null,
        district: fe.district.value.trim(),
        city: fe.city.value.trim(),
        uf: fe.uf.value.trim().toUpperCase().slice(0, 2),
        is_default: fe.isDefault.checked
      };
      if (!payload.street || !payload.number || !payload.cep) { setMsg('msgEndereco', 'Preencha CEP, endereço e número.', 'error'); return; }

      const btn = $('button[type="submit"]', fe);
      if (btn) btn.disabled = true;
      setMsg('msgEndereco', 'Salvando…', 'info');

      const chamada = (id === 'new')
        ? window.AmoAPI.createAddress(payload, token)
        : window.AmoAPI.updateAddress(id, payload, token);

      withAuth(chamada)
        .then((salvo) => {
          let list = getAddresses();
          if (id === 'new') list = list.concat([salvo]);
          else list = list.map((a) => String(a.id) === String(id) ? salvo : a);
          // o backend já zera is_default dos outros quando um novo vira principal;
          // refletimos isso aqui pra não esperar outro GET
          if (salvo.is_default) list = list.map((a) => Object.assign({}, a, { is_default: a.id === salvo.id }));
          addressList = list;
          editingAddr = null;
          refreshSlide('enderecos');
        })
        .catch((err) => {
          if (btn) btn.disabled = false;
          if (err && err.status === 400) { setMsg('msgEndereco', 'Confira o CEP e os demais campos.', 'error'); return; }
          setMsg('msgEndereco', 'Não foi possível salvar o endereço agora. Tente novamente.', 'error');
        });
    });
  }

  function wireSeguranca(el) {
    // mostrar/ocultar senha: o ícone do olho abre e fecha a cada clique
    $$('[data-eye]', el).forEach((btn) => btn.addEventListener('click', () => {
      const input = btn.closest('.perfil-pass-wrap').querySelector('input');
      const mostrar = input.type === 'password';
      input.type = mostrar ? 'text' : 'password';
      btn.classList.toggle('is-on', mostrar);
      btn.setAttribute('aria-pressed', String(mostrar));
      btn.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
    }));

    const fs = $('#formSenha', el);
    if (!fs) return;
    fs.addEventListener('submit', (e) => {
      e.preventDefault();
      const cur = fs.current.value, next = fs.next.value, conf = fs.confirm.value;
      if (cur.length < 8) { setMsg('msgSenha', 'Informe sua senha atual.', 'error'); return; }
      if (next.length < 8) { setMsg('msgSenha', 'A nova senha deve ter ao menos 8 caracteres.', 'error'); return; }
      if (next !== conf) { setMsg('msgSenha', 'A confirmação não corresponde à nova senha.', 'error'); return; }
      if (next === cur) { setMsg('msgSenha', 'A nova senha deve ser diferente da atual.', 'error'); return; }

      const token = getToken();
      if (!token) { setMsg('msgSenha', 'Sua sessão expirou. Entre novamente.', 'error'); return; }

      const btn = $('button[type="submit"]', fs);
      if (btn) btn.disabled = true;
      setMsg('msgSenha', 'Alterando senha…', 'info');

      withAuth(window.AmoAPI.changePassword({ current_password: cur, new_password: next }, token))
        .then(() => {
          fs.reset();
          setMsg('msgSenha', 'Senha alterada com sucesso.', 'ok');
        })
        .catch((err) => {
          if (err && err.status === 401) { setMsg('msgSenha', 'Senha atual incorreta.', 'error'); return; }
          if (err && err.status === 400) { setMsg('msgSenha', 'Confira os dados informados e tente novamente.', 'error'); return; }
          setMsg('msgSenha', 'Não foi possível alterar a senha agora. Tente novamente.', 'error');
        })
        .finally(() => { if (btn) btn.disabled = false; });
    });
  }

  function wirePedidos(el) {
    // abrir o resumo do pedido em pop-up
    $$('[data-order]', el).forEach((b) => b.addEventListener('click', () => {
      const order = getOrders().find((o) => String(o.id) === String(b.dataset.order));
      if (order) openOrderModal(order);
    }));
    // recompra (reusa a sacola)
    $$('[data-rebuy]', el).forEach((b) => b.addEventListener('click', () => {
      const order = getOrders().find((o) => String(o.id) === String(b.dataset.rebuy));
      if (!order || !order.items || !window.AmoCart) return;
      order.items.forEach((it) => {
        const qty = Math.max(1, it.qty || 1);
        for (let k = 0; k < qty; k++) window.AmoCart.add({ id: it.id, name: it.name, brand: it.brand, price: it.price, old: it.old, img: it.img });
      });
      window.AmoCart.open();
    }));
  }

  function wireConfig(el) {
    const fc = $('#formConfig', el);
    if (fc) fc.addEventListener('submit', (e) => {
      e.preventDefault();
      write('amo_prefs_v1', { news: fc.news.checked, promos: fc.promos.checked });
      setMsg('msgConfig', 'Preferências salvas.', 'ok');
    });
    const lo2 = $('#perfilLogout2', el);
    if (lo2) lo2.addEventListener('click', doLogout);
  }

  function bindMask(sel, fn, ctx) {
    const el = $(sel, ctx || shell);
    if (!el) return;
    el.addEventListener('input', () => { el.value = fn(el.value); });
  }

  /* ════════════ geolocalização → endereço ════════════ */
  function detectarLocalizacao(btn) {
    if (!('geolocation' in navigator)) {
      setMsg('msgGeo', 'Seu navegador não oferece localização. Preencha o endereço manualmente.', 'error');
      return;
    }
    btn.classList.add('is-loading');
    btn.disabled = true;
    setMsg('msgGeo', 'Buscando sua localização…', 'info');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        reverseGeocode(latitude, longitude)
          .then((addr) => {
            preencherEndereco(addr);
            setMsg('msgGeo', 'Endereço preenchido pela sua localização. Confira o número e o complemento. 💜', 'ok');
          })
          .catch(() => {
            setMsg('msgGeo', 'Não consegui converter sua localização em endereço agora. Tente novamente ou preencha manualmente.', 'error');
          })
          .finally(() => { btn.classList.remove('is-loading'); btn.disabled = false; });
      },
      (err) => {
        btn.classList.remove('is-loading');
        btn.disabled = false;
        const msg = err && err.code === 1
          ? 'Permissão de localização negada. Você pode preencher o endereço manualmente.'
          : 'Não foi possível obter sua localização. Tente novamente ou preencha manualmente.';
        setMsg('msgGeo', msg, 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  /** Converte lat/long em endereço usando o Nominatim (OpenStreetMap), sem chave. */
  function reverseGeocode(lat, lon) {
    const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1' +
      '&accept-language=pt-BR&lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon);
    return fetch(url, { headers: { 'Accept': 'application/json' } })
      .then((r) => { if (!r.ok) throw new Error('geocode ' + r.status); return r.json(); })
      .then((data) => {
        const a = (data && data.address) || {};
        return {
          street: a.road || a.pedestrian || a.footway || a.residential || '',
          number: a.house_number || '',
          district: a.suburb || a.neighbourhood || a.city_district || a.quarter || '',
          city: a.city || a.town || a.village || a.municipality || '',
          uf: ufSigla(a.state, a['ISO3166-2-lvl4']),
          cep: a.postcode || ''
        };
      });
  }

  /** Normaliza a UF: usa o código ISO (BR-SC → SC) ou o nome do estado. */
  function ufSigla(estado, iso) {
    if (iso && /^BR-[A-Z]{2}$/.test(iso)) return iso.slice(3);
    const mapa = {
      'acre':'AC','alagoas':'AL','amapá':'AP','amazonas':'AM','bahia':'BA','ceará':'CE',
      'distrito federal':'DF','espírito santo':'ES','goiás':'GO','maranhão':'MA',
      'mato grosso':'MT','mato grosso do sul':'MS','minas gerais':'MG','pará':'PA',
      'paraíba':'PB','paraná':'PR','pernambuco':'PE','piauí':'PI','rio de janeiro':'RJ',
      'rio grande do norte':'RN','rio grande do sul':'RS','rondônia':'RO','roraima':'RR',
      'santa catarina':'SC','são paulo':'SP','sergipe':'SE','tocantins':'TO'
    };
    const k = String(estado || '').trim().toLowerCase();
    return mapa[k] || (estado ? estado.slice(0, 2).toUpperCase() : '');
  }

  function preencherEndereco(addr) {
    const fe = $('#formEndereco', shell);
    if (!fe) return;
    const set = (name, val) => { if (fe[name] != null && val) fe[name].value = name === 'cep' ? maskCep(val) : val; };
    set('street', addr.street);
    set('number', addr.number);
    set('district', addr.district);
    set('city', addr.city);
    set('uf', addr.uf);
    set('cep', addr.cep);
    // foca o número, que a geolocalização raramente traz
    if (fe.number && !addr.number) { try { fe.number.focus(); } catch (e) {} }
  }

  /* ════════════ pop-up: resumo do pedido ════════════ */
  function openOrderModal(o) {
    closeOrderModal();

    const d = o.date ? new Date(o.date) : null;
    const ds = d && !isNaN(d) ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : '';

    // itens — thumb + infos viram link para a página do produto quando possível
    const itensHtml = (o.items || []).map((it) => {
      const qty = it.qty || 1;
      const unit = brl(it.price);
      const linha = (typeof it.price === 'number') ? brl(it.price * qty) : '';
      const miolo =
        '<span class="omodal-item-thumb"><img src="' + esc(it.img || '') + '" alt="' + esc(it.name || '') + '" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>' +
        '<div class="omodal-item-info">' +
          (it.brand ? '<span class="omodal-item-brand">' + esc(it.brand) + '</span>' : '') +
          '<span class="omodal-item-name">' + esc(it.name || '') + '</span>' +
          '<span class="omodal-item-unit">' + esc(qty) + ' × ' + esc(unit) + '</span>' +
        '</div>';
      // envolve em <a> só quando há destino confiável; senão mantém como bloco estático
      const corpo = temLink(it)
        ? '<a class="omodal-item-link" href="' + esc(prodHref(it)) + '" aria-label="Ver ' + esc(it.name || 'produto') + '">' +
            miolo + '<span class="omodal-item-go" aria-hidden="true">' + ico.arrow + '</span>' +
          '</a>'
        : '<div class="omodal-item-link is-static">' + miolo + '</div>';
      return '<li class="omodal-item">' +
        corpo +
        (linha ? '<span class="omodal-item-total">' + esc(linha) + '</span>' : '') +
      '</li>';
    }).join('');

    // totais
    const rows = [];
    if (o.subtotal != null) rows.push(resumoLinha('Subtotal', brl(o.subtotal)));
    if (o.discount)         rows.push(resumoLinha('Desconto' + (o.coupon ? ' (' + o.coupon + ')' : ''), '− ' + brl(o.discount), 'is-discount'));
    if (o.shipping != null) rows.push(resumoLinha('Frete' + (o.delivery ? ' (' + o.delivery + ')' : ''), o.shipping === 0 ? 'Grátis' : brl(o.shipping)));
    if (o.paymentDiscount)  rows.push(resumoLinha('Desconto' + (o.paymentDiscountLabel ? ' (' + o.paymentDiscountLabel + ')' : ' no pagamento'), '− ' + brl(o.paymentDiscount), 'is-discount'));
    const totaisHtml = rows.length
      ? '<div class="omodal-totais">' + rows.join('') + '<div class="omodal-total-row"><span>Total</span><strong>' + esc(o.total || '') + '</strong></div></div>'
      : '<div class="omodal-totais"><div class="omodal-total-row"><span>Total</span><strong>' + esc(o.total || '') + '</strong></div></div>';

    // endereço de entrega
    const a = o.address;
    const enderecoHtml = a
      ? '<div class="omodal-block"><h4>' + ico.pin + 'Entrega</h4>' +
          '<p>' + esc([a.street, a.number].filter(Boolean).join(', ')) + (a.complement ? ' — ' + esc(a.complement) : '') + '<br>' +
          esc([a.district, a.city && (a.city + (a.uf ? '/' + a.uf : ''))].filter(Boolean).join(' · ')) +
          (a.cep ? '<br>CEP ' + esc(a.cep) : '') + '</p></div>'
      : '';

    // dados do cliente (não fiscais)
    const c = o.customer;
    const clienteHtml = c
      ? '<div class="omodal-block"><h4>' + ico.user + 'Dados do cliente</h4>' +
          '<p>' + [c.name, c.email, c.phone].filter(Boolean).map(esc).join('<br>') + '</p></div>'
      : '';

    // dados fiscais (nota)
    let fiscalHtml = '';
    if (o.billingSame === false && o.billing && (o.billing.billName || o.billing.billDoc)) {
      fiscalHtml = '<div class="omodal-block"><h4>' + ico.lock + 'Dados fiscais (nota)</h4>' +
        '<p>' + [o.billing.billName, o.billing.billDoc].filter(Boolean).map(esc).join('<br>') + '</p></div>';
    } else if (o.billingSame === true && c) {
      fiscalHtml = '<div class="omodal-block"><h4>' + ico.lock + 'Dados fiscais (nota)</h4>' +
        '<p>Emitida com os dados do cliente' + (c.cpf ? '<br>CPF ' + esc(c.cpf) : '') + '</p></div>';
    }

    // pagamento
    const pagHtml = o.payment
      ? '<div class="omodal-block"><h4>' + ico.bag + 'Pagamento</h4><p>' + esc(o.payment) + '</p></div>'
      : '';

    const semDetalhe = !a && !c && !o.payment && o.subtotal == null;
    const avisoHtml = semDetalhe
      ? '<p class="omodal-aviso">Este pedido foi registrado antes do resumo detalhado. Os próximos trarão endereço, pagamento e dados fiscais completos.</p>'
      : '';

    const rebuyHtml = (o.items && o.items.length)
      ? '<button type="button" class="perfil-btn" data-modal-rebuy="' + esc(o.id) + '">Comprar novamente</button>' : '';

    const overlay = document.createElement('div');
    overlay.className = 'omodal-overlay';
    overlay.innerHTML =
      '<div class="omodal" role="dialog" aria-modal="true" aria-labelledby="omodalTitle">' +
        '<header class="omodal-head">' +
          '<div>' +
            '<span class="omodal-eyebrow">Resumo do pedido</span>' +
            '<h3 id="omodalTitle">Pedido ' + esc(o.id) + '</h3>' +
            (ds ? '<span class="omodal-date">' + esc(ds) + '</span>' : '') +
          '</div>' +
          '<span class="omodal-status">' + esc(o.status || 'Processando') + '</span>' +
          '<button type="button" class="omodal-close" id="omodalClose" aria-label="Fechar resumo">' + ico.close + '</button>' +
        '</header>' +
        '<div class="omodal-body">' +
          avisoHtml +
          '<div class="omodal-section"><h4 class="omodal-section-title">Produtos</h4>' +
            '<ul class="omodal-items">' + (itensHtml || '<li class="omodal-empty">Sem itens registrados.</li>') + '</ul>' +
          '</div>' +
          totaisHtml +
          '<div class="omodal-grid">' + enderecoHtml + pagHtml + clienteHtml + fiscalHtml + '</div>' +
        '</div>' +
        (rebuyHtml ? '<footer class="omodal-foot">' + rebuyHtml + '</footer>' : '') +
      '</div>';

    document.body.appendChild(overlay);
    document.body.classList.add('perfil-modal-open');

    // animação de entrada
    requestAnimationFrame(() => overlay.classList.add('is-open'));

    const close = () => closeOrderModal();
    $('#omodalClose', overlay).addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    const rb = $('[data-modal-rebuy]', overlay);
    if (rb) rb.addEventListener('click', () => {
      const order = getOrders().find((x) => String(x.id) === String(rb.dataset.modalRebuy));
      if (order && order.items && window.AmoCart) {
        order.items.forEach((it) => {
          const qty = Math.max(1, it.qty || 1);
          for (let k = 0; k < qty; k++) window.AmoCart.add({ id: it.id, name: it.name, brand: it.brand, price: it.price, old: it.old, img: it.img });
        });
        close();
        window.AmoCart.open();
      }
    });

    // acessibilidade: Esc fecha, foco entra no diálogo
    overlay._onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', overlay._onKey);
    const dlg = $('.omodal', overlay);
    if (dlg) { try { dlg.setAttribute('tabindex', '-1'); dlg.focus(); } catch (e) {} }
  }

  function resumoLinha(label, valor, cls) {
    return '<div class="omodal-resumo-row' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span><span>' + esc(valor) + '</span></div>';
  }

  function closeOrderModal() {
    const overlay = $('.omodal-overlay');
    if (!overlay) return;
    if (overlay._onKey) document.removeEventListener('keydown', overlay._onKey);
    overlay.classList.remove('is-open');
    document.body.classList.remove('perfil-modal-open');
    const remove = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    if (reduzMovimento()) remove();
    else setTimeout(remove, 220);
  }

  /* ════════════ carrossel (rolagem lateral) ════════════ */
  function initSlider() {
    const viewport = $('#perfilViewport', shell);
    const track = $('#perfilTrack', shell);
    const prev = $('#perfilPrev', shell);
    const next = $('#perfilNext', shell);
    if (!viewport || !track) return;

    slider = { viewport, track, prev, next, index: tabIndex(activeTab), lockScroll: false };

    // posição inicial, sem animação
    scrollToIndex(slider.index, false);
    updateArrows();
    syncHeight();
    applyInert();

    prev && prev.addEventListener('click', () => go(slider.index - 1));
    next && next.addEventListener('click', () => go(slider.index + 1));

    // rolar/arrastar manualmente sincroniza a aba ativa
    let raf = null;
    viewport.addEventListener('scroll', () => {
      if (slider.lockScroll) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(onScrollSettle);
    });

    // altura acompanha o conteúdo da seção ativa (sem buracos entre seções)
    if ('ResizeObserver' in window) {
      slider.ro = new ResizeObserver(() => syncHeight());
      $$('.perfil-slide', track).forEach((s) => slider.ro.observe(s));
    }
    window.addEventListener('resize', onResize);
  }

  function onResize() {
    if (!slider) return;
    scrollToIndex(slider.index, false);
    syncHeight();
  }

  function onScrollSettle() {
    if (!slider) return;
    const w = slider.viewport.clientWidth || 1;
    const idx = Math.round(slider.viewport.scrollLeft / w);
    if (idx !== slider.index) setActiveByIndex(idx, { scroll: false });
  }

  const tabIndex = (id) => Math.max(0, TABS.findIndex((t) => t.id === id));

  function go(idx) {
    idx = Math.max(0, Math.min(TABS.length - 1, idx));
    setActiveByIndex(idx, { scroll: true });
  }

  function setActiveByIndex(idx, opts) {
    opts = opts || {};
    idx = Math.max(0, Math.min(TABS.length - 1, idx));
    const id = TABS[idx].id;
    const mudou = slider.index !== idx;
    slider.index = idx;
    activeTab = id;

    // abas
    $$('.perfil-tab', shell).forEach((b) => {
      const on = b.dataset.tab === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
      b.setAttribute('tabindex', on ? '0' : '-1');
    });
    // garante a aba ativa visível na barra de abas
    const activeBtn = $('.perfil-tab.is-active', shell);
    if (activeBtn && activeBtn.scrollIntoView) { try { activeBtn.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) {} }

    if (opts.scroll) scrollToIndex(idx, true);
    updateArrows();
    applyInert();
    syncHeight();
    if (mudou && history.replaceState) history.replaceState(null, '', '#' + id);
  }

  function scrollToIndex(idx, animate) {
    if (!slider) return;
    const left = (slider.viewport.clientWidth || 0) * idx;
    slider.lockScroll = true;
    try {
      slider.viewport.scrollTo({ left: left, behavior: (animate && !reduzMovimento()) ? 'smooth' : 'auto' });
    } catch (e) { slider.viewport.scrollLeft = left; }
    // libera o listener de scroll após o movimento
    setTimeout(() => { if (slider) slider.lockScroll = false; }, animate && !reduzMovimento() ? 420 : 60);
  }

  function updateArrows() {
    if (!slider) return;
    if (slider.prev) slider.prev.disabled = slider.index <= 0;
    if (slider.next) slider.next.disabled = slider.index >= TABS.length - 1;
  }

  function syncHeight() {
    if (!slider) return;
    const active = $('#panel-' + activeTab, shell);
    if (!active) return;
    const h = active.scrollHeight;
    if (h) slider.viewport.style.height = h + 'px';
  }

  // desativa interação/foco nas seções que não estão ativas (acessibilidade)
  function applyInert() {
    $$('.perfil-slide', shell).forEach((s) => {
      const on = s.dataset.slide === activeTab;
      s.setAttribute('aria-hidden', String(!on));
      try { if ('inert' in s) s.inert = !on; } catch (e) {}
    });
  }

  function wireTabs() {
    const tabs = $('#perfilTabs', shell);
    if (!tabs) return;
    $$('.perfil-tab', tabs).forEach((b) => {
      b.addEventListener('click', () => go(tabIndex(b.dataset.tab)));
    });
    // teclado: ←/→ e Home/End navegam entre abas (padrão tablist)
    tabs.addEventListener('keydown', (e) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      let idx = slider ? slider.index : tabIndex(activeTab);
      if (e.key === 'ArrowLeft') idx--;
      if (e.key === 'ArrowRight') idx++;
      if (e.key === 'Home') idx = 0;
      if (e.key === 'End') idx = TABS.length - 1;
      go(idx);
      const btn = $('.perfil-tab.is-active', tabs);
      if (btn) btn.focus();
    });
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
    if (window.AmoAuth) window.AmoAuth.onChange(() => {
      // logout: limpa o cache remoto pra não vazar dados da sessão anterior
      // num próximo login (ex.: troca de conta na mesma aba)
      if (!isAuthed()) {
        accountData = null; addressList = []; remoteLoaded = false;
        favoriteList = []; favoritesLoaded = false;
      }
      render();
    });
    // se o visitante fechar o modal sem entrar, volta para a tela de bloqueio
    document.addEventListener('amo:auth', () => { if (!isAuthed()) renderGate(); });

    // abre o login automaticamente para visitantes
    if (!isAuthed() && window.AmoAuth) {
      window.AmoAuth.openLogin({ reason: 'Entre para acessar seu perfil, pedidos e favoritos.' });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();