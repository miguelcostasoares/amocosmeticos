/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — CATÁLOGO
   Navegação em dois eixos independentes:
     1. Linha → subcategoria (Linha capilar → Máscaras)
     2. Necessidade (Cabelos ressecados, Frizz…), na barra lateral
   Mais marca, preço, ofertas, busca e ordenação.
   O estado fica na URL (?linha=&cat=&necessidade=…),
   então qualquer combinação pode ser compartilhada.

   ►► 100% desvinculado de produtos.js — fala só com window.AmoAPI
   (js/api.js). Produtos, linhas e necessidades vêm direto do backend
   (GET /api/products, /api/lines, /api/needs). Sem dados mockados,
   sem localStorage de favoritos, sem depender de produtos.js rodar:
   esse arquivo pode ser apagado no futuro sem quebrar nada aqui. ◄◄
   Os cards são os mesmos .pcard da home: cart.js liga
   o "adicionar à sacola" sozinho.
   ══════════════════════════════════════════════ */

(function () {
  'use strict';

  const PER_PAGE = 12;
  const PRICE_MIN = 0;
  const DEFAULT_SUB = 'Cabelo, corpo e acessórios escolhidos item a item, de marcas originais. Navegue por linha ou filtre pelo que seu cabelo precisa.';

  /* nomes antigos de categoria que ainda podem chegar por link */
  /* grupos da barra lateral que a pessoa recolheu (lembrado neste navegador) */
  const COLLAPSE_KEY = 'amo_catalogo_recolhidos_v1';

  const CAT_ALIASES = { 'Perfumes': 'Perfumes capilares' };

  /* ícones de traço das linhas (desenhados para caber no arco) */
  const LINE_ICONS = {
    capilar: '<path d="M10 4v4.5M14 4v4.5M8.5 8.5h7l1 3v9a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 7.5 20.5v-9z"/><path d="M7.5 14h9"/>',
    corporal: '<path d="M12 3.5c3 4 5.5 7 5.5 10.5a5.5 5.5 0 0 1-11 0C6.5 10.5 9 7.5 12 3.5z"/><path d="M9.5 15a2.6 2.6 0 0 0 2.5 2.4"/>',
    acessorios: '<rect x="4" y="9" width="16" height="5" rx="2.5"/><path d="M6.5 14v4M9.5 14v4M12 14v4M14.5 14v4M17.5 14v4M9 9V6.5a3 3 0 0 1 6 0V9"/>',
    combos: '<rect x="4" y="10" width="16" height="10" rx="1.5"/><path d="M3 7h18v3H3zM12 7v13"/><path d="M12 7c-1.5-3.5-5.5-3.5-5.5-1.2C6.5 7 9 7 12 7c3 0 5.5 0 5.5-1.2C17.5 3.5 13.5 3.5 12 7z"/>'
  };

  const $ = (s, c) => (c || document).querySelector(s);
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  /* ►► Helpers próprios deste arquivo — mesmo padrão adotado em script.js.
     Nada aqui lê window.Amo/produtos.js. */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const BRL = (n) => 'R$' + (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
  const prodUrl = (slug) => 'produto.html?id=' + encodeURIComponent(slug);
  const onSale = (p) => !!(p.old && p.old > p.price);
  const offPct = (p) => (onSale(p) ? Math.round((1 - p.price / p.old) * 100) : 0);
  const stockOf = (p) => p.stock;
  // ►► TROQUE pelo número real (o mesmo WHATSAPP de produtos.js/script.js/cart.js)
  const WHATSAPP = '5599999999999';

  let PRODUCTS = [];       // vem só da API (ver loadProducts)
  let LINES = [];
  let NEEDS = [];
  let PRICE_MAX = 200;

  const state = {
    line: '',              // id da linha ('' = todas)
    cat: '',               // subcategoria ('' = todas da linha)
    need: '',              // id da necessidade
    brands: [],            // marcas marcadas
    search: '',
    sort: 'relevance',
    saleOnly: false,
    priceMax: 200
  };
  let shown = PER_PAGE;
  const openLines = new Set();   // linhas com as subcategorias abertas na barra lateral

  /* ══════════════ DADOS ══════════════ */

  /**
   * Converte um produto da LISTAGEM (GET /api/products) para o shape
   * que este arquivo usa (id/cat/img/desc/line/dbId). Mesma tradução
   * que produtos.js fazia (adaptApiProduct) — reimplementada aqui para
   * não depender dele.
   */
  function adaptProduct(apiProduct) {
    return {
      id: apiProduct.slug,
      dbId: apiProduct.id, // id numérico real do banco — usado para favoritar
      name: apiProduct.name,
      brand: apiProduct.brand,
      cat: apiProduct.category,
      line: apiProduct.line,
      needs: Array.isArray(apiProduct.needs) ? apiProduct.needs : [],
      price: Number(apiProduct.price),
      old: apiProduct.old_price != null ? Number(apiProduct.old_price) : 0,
      img: apiProduct.main_image_url,
      desc: apiProduct.short_description,
      rating: Number(apiProduct.rating),
      pop: apiProduct.popularity,
      // posição de exibição (menor = primeiro; 0 = automático)
      pos: apiProduct.display_order || 0,
      stock: apiProduct.stock_quantity
    };
  }

  /**
   * Busca TODAS as páginas de produtos direto do backend (GET
   * /api/products), já adaptadas ao shape local. Sem mockados, sem
   * window.AMO_PRODUCTS: só a API.
   */
  async function fetchAllProducts() {
    if (!window.AmoAPI) { console.error('[catalogo] api.js não carregou antes de catalogo.js'); return []; }
    const MAX_PAGE_SIZE = 60; // mesmo teto de Config.MAX_PAGE_SIZE no backend
    try {
      let page = 1;
      let totalPages = 1;
      const all = [];
      do {
        const data = await window.AmoAPI.listProducts({ page, page_size: MAX_PAGE_SIZE });
        const items = data && Array.isArray(data.items) ? data.items : [];
        all.push(...items);
        totalPages = (data && data.pagination && data.pagination.total_pages) || 1;
        page += 1;
      } while (page <= totalPages);
      return all.map(adaptProduct);
    } catch (err) {
      console.error('[catalogo] Falha ao buscar produtos da API:', err);
      return [];
    }
  }

  /** Linhas direto do backend (GET /api/lines), adaptadas: { id, name, blurb, subs: [nomes] }. */
  async function fetchLines() {
    if (!window.AmoAPI) return [];
    try {
      const raw = await window.AmoAPI.listLines();
      return (Array.isArray(raw) ? raw : []).map((l) => ({
        id: l.slug,
        name: l.name,
        blurb: l.blurb,
        subs: Array.isArray(l.categories) ? l.categories.map((c) => c.name) : []
      }));
    } catch (err) {
      console.error('[catalogo] Falha ao buscar linhas da API:', err);
      return [];
    }
  }

  /** Necessidades direto do backend (GET /api/needs), adaptadas: { id, name, tone, hint }. */
  async function fetchNeeds() {
    if (!window.AmoAPI) return [];
    try {
      const raw = await window.AmoAPI.listNeeds();
      return (Array.isArray(raw) ? raw : []).map((n) => ({ id: n.slug, name: n.name, tone: n.tone, hint: n.hint }));
    } catch (err) {
      console.error('[catalogo] Falha ao buscar necessidades da API:', err);
      return [];
    }
  }

  const lineById = (id) => LINES.find((l) => l.id === id) || null;
  const needById = (id) => NEEDS.find((n) => n.id === id) || null;
  const countWhere = (fn) => PRODUCTS.filter(fn).length;
  const brandsAll = () => Array.from(new Set(PRODUCTS.map((p) => p.brand))).sort((a, b) => a.localeCompare(b));

  /* necessidades com pelo menos um produto (as vazias não aparecem) */
  const needsInUse = () => NEEDS.filter((n) => PRODUCTS.some((p) => p.needs.includes(n.id)));

  /* ══════════════ FILTRAGEM ══════════════ */

  /* aplica todos os filtros, exceto os nomeados em `skip` (usado nas contagens) */
  function filterList(skip) {
    skip = skip || [];
    const q = norm(state.search.trim());
    return PRODUCTS.filter((p) => {
      if (!skip.includes('line') && state.line && p.line !== state.line) return false;
      if (!skip.includes('cat') && state.cat && p.cat !== state.cat) return false;
      if (!skip.includes('need') && state.need && !p.needs.includes(state.need)) return false;
      if (!skip.includes('brand') && state.brands.length && !state.brands.includes(p.brand)) return false;
      if (state.saleOnly && !onSale(p)) return false;
      if (p.price > state.priceMax) return false;
      if (q) {
        const needNames = p.needs.map((id) => (needById(id) || {}).name || '').join(' ');
        if (!norm([p.name, p.brand, p.cat, p.desc, needNames].join(' ')).includes(q)) return false;
      }
      return true;
    });
  }

  function sortList(list) {
    // posição fixada pelo admin (menor = primeiro); 0 = automático cai no desempate
    const posRank = (p) => (p.pos && p.pos > 0 ? p.pos : Infinity);
    const by = {
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price,
      name: (a, b) => a.name.localeCompare(b.name),
      rating: (a, b) => b.rating - a.rating,
      // relevância (padrão): respeita a posição fixada e, no empate, a popularidade
      relevance: (a, b) => (posRank(a) - posRank(b)) || (b.pop - a.pop)
    };
    return list.sort(by[state.sort] || by.relevance);
  }

  /* ══════════════ RENDER ══════════════ */

  function renderLines() {
    const box = $('#linesList');
    box.innerHTML = LINES.map((l) => {
      const n = countWhere((p) => p.line === l.id);
      const active = state.line === l.id;
      return `
        <li>
          <button class="line-tile${active ? ' is-active' : ''}${n ? '' : ' is-soon'}" type="button" data-line="${l.id}" aria-pressed="${active}">
            <span class="line-arch" aria-hidden="true"><svg viewBox="0 0 24 24">${LINE_ICONS[l.id] || ''}</svg></span>
            <span class="line-name">${esc(l.name)}</span>
            <span class="line-blurb">${esc(l.blurb)}</span>
            <span class="line-count">${n ? plural(n, 'produto', 'produtos') : 'Em breve'}</span>
          </button>
        </li>`;
    }).join('');
  }

  function renderNeeds() {
    const list = needsInUse();
    const base = filterList(['need']);
    $('#filterNeeds').innerHTML = list.map((n) => {
      const c = base.filter((p) => p.needs.includes(n.id)).length;
      return `<li><button class="filter-opt${state.need === n.id ? ' is-active' : ''}" type="button" data-need="${n.id}" aria-pressed="${state.need === n.id}"${c || state.need === n.id ? '' : ' disabled'}>
        <span class="filter-dot filter-dot--${n.tone}" aria-hidden="true"></span>${esc(n.name)}<span class="filter-n">${c}</span></button></li>`;
    }).join('');
  }

  function renderTree() {
    const base = filterList(['line', 'cat']);
    if (state.line) openLines.add(state.line);   // a linha escolhida sempre aparece aberta
    const all = `<li><button class="filter-opt${state.line ? '' : ' is-active'}" type="button" data-line="" aria-pressed="${!state.line}">Todos os produtos<span class="filter-n">${base.length}</span></button></li>`;
    $('#filterTree').innerHTML = all + LINES.map((l) => {
      const inLine = base.filter((p) => p.line === l.id);
      const selected = state.line === l.id;
      const lineBtn = `<button class="filter-opt filter-opt--line${selected && !state.cat ? ' is-active' : ''}${selected ? ' is-current' : ''}" type="button" data-line="${l.id}" aria-pressed="${selected && !state.cat}">${esc(l.name)}<span class="filter-n">${inLine.length || 'em breve'}</span></button>`;
      if (!l.subs.length) return `<li class="tree-line">${lineBtn}</li>`;

      const open = openLines.has(l.id);
      const subId = 'treeSubs-' + l.id;
      const subs = l.subs.map((s) => {
        const c = inLine.filter((p) => p.cat === s).length;
        const on = state.cat === s;
        return `<li><button class="filter-opt filter-opt--sub${on ? ' is-active' : ''}" type="button" data-line="${l.id}" data-cat="${esc(s)}" aria-pressed="${on}">${esc(s)}<span class="filter-n">${c || 'em breve'}</span></button></li>`;
      }).join('');
      return `
        <li class="tree-line${open ? '' : ' is-collapsed'}">
          <div class="tree-row">
            ${lineBtn}
            <button class="tree-toggle" type="button" data-toggle="${l.id}" aria-expanded="${open}" aria-controls="${subId}" aria-label="${open ? 'Esconder' : 'Mostrar'} categorias de ${esc(l.name)}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </button>
          </div>
          <div class="tree-subs" id="${subId}"${open ? '' : ' inert'}><div class="tree-subs-inner"><ul class="filter-subs">${subs}</ul></div></div>
        </li>`;
    }).join('');
  }

  /* abre/fecha as subcategorias de uma linha sem mudar o filtro
     (mexe só no DOM, para a animação não ser interrompida por um re-render) */
  function toggleLineSubs(btn) {
    const id = btn.dataset.toggle;
    const open = !openLines.has(id);
    if (open) openLines.add(id); else openLines.delete(id);
    const name = (lineById(id) || {}).name || '';
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', (open ? 'Esconder' : 'Mostrar') + ' categorias de ' + name);
    btn.closest('.tree-line').classList.toggle('is-collapsed', !open);
    const subs = document.getElementById(btn.getAttribute('aria-controls'));
    if (open) subs.removeAttribute('inert'); else subs.setAttribute('inert', '');
  }

  function renderBrands() {
    const base = filterList(['brand']);
    $('#filterBrands').innerHTML = brandsAll().map((b) => {
      const on = state.brands.includes(b);
      const c = base.filter((p) => p.brand === b).length;
      return `<li><label class="filter-check"><input type="checkbox" value="${esc(b)}"${on ? ' checked' : ''}><span class="filter-box" aria-hidden="true"></span>${esc(b)}<span class="filter-n">${c}</span></label></li>`;
    }).join('');
  }

  /* chips de subcategoria acima da grade (só quando há linha escolhida) */
  function renderSubcats() {
    const box = $('#subcats');
    const line = lineById(state.line);
    if (!line || !line.subs.length) { box.hidden = true; box.innerHTML = ''; return; }
    const base = filterList(['cat']);
    const chip = (label, cat, n) => {
      const on = state.cat === cat;
      return `<button class="subcat${on ? ' is-active' : ''}${n ? '' : ' is-soon'}" type="button" data-cat="${esc(cat)}" aria-pressed="${on}">${esc(label)}<span>${n || 'em breve'}</span></button>`;
    };
    box.innerHTML = chip('Tudo', '', base.length) + line.subs.map((s) => chip(s, s, base.filter((p) => p.cat === s).length)).join('');
    box.hidden = false;
  }

  /* filtros ativos que não são a linha/categoria (essas já aparecem no título) */
  function activeChips() {
    const chips = [];
    if (state.need) chips.push({ key: 'need', label: (needById(state.need) || {}).name });
    state.brands.forEach((b) => chips.push({ key: 'brand', value: b, label: b }));
    if (state.saleOnly) chips.push({ key: 'sale', label: 'Em oferta' });
    if (state.priceMax < PRICE_MAX) chips.push({ key: 'price', label: 'Até ' + BRL(state.priceMax) });
    if (state.search.trim()) chips.push({ key: 'search', label: '“' + state.search.trim() + '”' });
    return chips;
  }

  function renderActiveChips() {
    const box = $('#activeFilters');
    const chips = activeChips();
    box.hidden = !chips.length;
    box.innerHTML = chips.map((c) => `
      <li><button class="active-chip" type="button" data-remove="${c.key}"${c.value ? ` data-value="${esc(c.value)}"` : ''} aria-label="Remover filtro ${esc(c.label)}">
        ${esc(c.label)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></button></li>`).join('');
    const n = $('#catalogFilterN');
    const total = chips.length + (state.line ? 1 : 0);
    n.hidden = !total;
    n.textContent = total;
  }

  /* título, texto e trilha do cabeçalho refletem a escolha atual */
  function renderHero() {
    const line = lineById(state.line);
    const need = needById(state.need);
    let title = 'Catálogo';
    let sub = DEFAULT_SUB;
    if (state.cat) title = state.cat;
    else if (line) title = line.name;
    else if (need) title = need.name;
    if (line && !state.cat) sub = line.blurb + '.';
    if (need && (line || state.cat)) sub = 'Indicados para: ' + need.name.toLowerCase() + '.';
    else if (need) sub = need.hint + '. Estes são os produtos indicados.';

    $('#catalogTitle').textContent = title;
    $('#catalogSub').textContent = sub;
    document.title = (title === 'Catálogo' ? 'Catálogo' : title + ' — Catálogo') + ' — Amo Cosméticos';

    const crumbs = ['<a href="/index.html">Início</a>'];
    const sep = '<span class="crumb-sep" aria-hidden="true">/</span>';
    const parts = [['Catálogo', '/catalogo.html']];
    if (line) parts.push([line.name, '?linha=' + line.id]);
    if (state.cat) parts.push([state.cat, null]);
    parts.forEach(([label, href], i) => {
      const last = i === parts.length - 1;
      crumbs.push(last ? `<span aria-current="page">${esc(label)}</span>` : `<a href="${href}" data-crumb="${i}">${esc(label)}</a>`);
    });
    $('#catalogCrumbs').innerHTML = crumbs.join(sep);
  }

  /* estado vazio: diferencia "categoria ainda sem produtos" de "filtros sem resultado" */
  function renderEmpty(list) {
    const box = $('#catalogEmpty');
    box.hidden = list.length > 0;
    if (list.length) return;

    const scopeEmpty = !PRODUCTS.some((p) => (!state.line || p.line === state.line) && (!state.cat || p.cat === state.cat));
    const label = state.cat || (lineById(state.line) || {}).name || 'Esta categoria';
    const wa = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Olá! Quero ser avisada quando chegar: ' + label)}`;

    if (scopeEmpty) {
      $('#catalogEmptyTitle').textContent = 'Chegando em breve';
      $('#catalogEmptyText').textContent = `Estamos escolhendo um a um os produtos de ${label.toLowerCase()}. Chame a gente no WhatsApp e avisamos assim que chegarem.`;
      $('#catalogEmptyActions').innerHTML =
        `<a class="empty-btn empty-btn--main" href="${wa}" target="_blank" rel="noopener noreferrer">Quero ser avisada</a>` +
        `<button class="empty-btn" type="button" data-go="capilar">Ver a linha capilar</button>`;
      box.classList.add('is-soon');
    } else {
      $('#catalogEmptyTitle').textContent = 'Nenhum produto com esses filtros';
      $('#catalogEmptyText').textContent = 'Remova um dos filtros acima ou limpe todos para ver o catálogo inteiro.';
      $('#catalogEmptyActions').innerHTML = '<button class="empty-btn empty-btn--main" type="button" data-go="clear">Limpar filtros</button>';
      box.classList.remove('is-soon');
    }
  }

  /* ══════════════ CARDS (.pcard) ══════════════ */

  /**
   * Ids numéricos (products.id) favoritados pela pessoa logada — vindos
   * de GET /api/account/favorites. Cacheado em memória por sessão de
   * página, invalidado no login/logout, mesmo padrão usado em produtos.js.
   */
  let favoriteIdsCache = null;
  let favoriteIdsLoading = null;

  function loadFavoriteIds() {
    if (favoriteIdsCache) return Promise.resolve(favoriteIdsCache);
    if (favoriteIdsLoading) return favoriteIdsLoading;
    if (!window.AmoAuth || !window.AmoAuth.isAuthed() || !window.AmoAPI) {
      favoriteIdsCache = new Set();
      return Promise.resolve(favoriteIdsCache);
    }
    const token = window.AmoAuth.getToken();
    if (!token) { favoriteIdsCache = new Set(); return Promise.resolve(favoriteIdsCache); }

    favoriteIdsLoading = window.AmoAPI.listFavorites(token)
      .then((list) => {
        const ids = (Array.isArray(list) ? list : [])
          .map((f) => f && f.product && f.product.id)
          .filter((id) => id != null);
        favoriteIdsCache = new Set(ids);
        return favoriteIdsCache;
      })
      .catch((err) => {
        console.error('[catalogo] Falha ao buscar favoritos da API:', err);
        favoriteIdsCache = new Set();
        return favoriteIdsCache;
      })
      .finally(() => { favoriteIdsLoading = null; });
    return favoriteIdsLoading;
  }

  if (window.AmoAuth && typeof window.AmoAuth.onChange === 'function') {
    window.AmoAuth.onChange(() => { favoriteIdsCache = null; });
  }

  /** Card .pcard — mesmo HTML/classes de produtos.js, para cart.js continuar funcionando sem mudança. */
  function cardHTML(p, favoriteIds) {
    const sale = onSale(p);
    const out = stockOf(p) <= 0;
    const fav = !!(favoriteIds && p.dbId != null && favoriteIds.has(p.dbId));
    const favIdAttr = p.dbId != null ? ` data-fav-id="${esc(p.dbId)}"` : '';

    const selos = [];
    if (out) selos.push('<span class="pcard-tag pcard-tag--out">Esgotado</span>');
    else if (sale) selos.push(`<span class="pcard-tag pcard-tag--sale">-${offPct(p)}%</span>`);
    const tag = selos.length ? `<div class="pcard-tags">${selos.join('')}</div>` : '';

    return `
      <article class="pcard${sale ? ' pcard--sale' : ''}${out ? ' pcard--out' : ''}" data-id="${esc(p.id)}" data-cat="${esc(p.cat)}">
        <div class="pcard-media">
          <img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy" draggable="false">
          ${tag}
          <button class="pcard-fav${fav ? ' is-fav' : ''}" type="button"${favIdAttr} aria-label="Favoritar ${esc(p.name)}" aria-pressed="${fav}"><svg class="ico" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
        </div>
        <div class="pcard-body">
          <span class="pcard-brand">${esc(p.brand)}</span>
          <h3 class="pcard-name"><a class="pcard-link" href="${prodUrl(p.id)}">${esc(p.name)}</a></h3>
          <p class="pcard-desc">${esc(p.desc)}</p>
          <div class="pcard-foot">
            <span class="pcard-price"><span class="now">${BRL(p.price)}</span>${sale ? `<span class="old">${BRL(p.old)}</span>` : ''}</span>
            <button class="pcard-add" type="button" data-cart-id="${esc(p.dbId)}" aria-label="Adicionar ${esc(p.name)} à sacola"${out ? ' disabled' : ''}><svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
          </div>
        </div>
      </article>`;
  }

  /** Favoritar: igual produtos.js/script.js — delega no document, persiste
      de verdade via AmoAPI.add/removeFavorite. Ligado uma única vez. */
  function wireFavDelegation() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.pcard-fav');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const productId = btn.dataset.favId;
      if (!productId) return;

      if (!window.AmoAuth || !window.AmoAuth.isAuthed()) {
        if (window.AmoAuth) window.AmoAuth.openLogin({ reason: 'Entre para favoritar produtos.' });
        return;
      }
      const token = window.AmoAuth.getToken();
      if (!token) return;

      const vaiFavoritar = !btn.classList.contains('is-fav');
      btn.disabled = true;
      btn.classList.toggle('is-fav', vaiFavoritar);
      btn.setAttribute('aria-pressed', String(vaiFavoritar));

      const chamada = vaiFavoritar
        ? window.AmoAPI.addFavorite(productId, token)
        : window.AmoAPI.removeFavorite(productId, token);

      chamada
        .catch((err) => {
          if (err && err.status === 401 && window.AmoAuth) {
            window.AmoAuth.logout();
            window.AmoAuth.openLogin({ reason: 'Sua sessão expirou. Entre novamente.' });
          }
          btn.classList.toggle('is-fav', !vaiFavoritar);
          btn.setAttribute('aria-pressed', String(!vaiFavoritar));
        })
        .finally(() => { btn.disabled = false; });
    });
  }
  wireFavDelegation();

  function renderGrid(grid, list) {
    loadFavoriteIds().then((favoriteIds) => {
      grid.innerHTML = list.map((p) => cardHTML(p, favoriteIds)).join('');
      if (window.AmoCart && window.AmoCart.wire) window.AmoCart.wire();
    });
  }

  function render() {
    const list = sortList(filterList());
    const grid = $('#catalogGrid');
    renderGrid(grid, list.slice(0, shown));
    grid.hidden = !list.length;

    $('#catalogCount').innerHTML = `<b>${list.length}</b> ${list.length === 1 ? 'produto' : 'produtos'}`;
    $('#catalogMore').hidden = list.length <= shown;

    renderHero();
    renderLines();
    renderNeeds();
    renderTree();
    renderBrands();
    renderSubcats();
    renderActiveChips();
    renderEmpty(list);
    writeURL();
  }

  /* ══════════════ AÇÕES ══════════════ */

  function update(changes) {
    Object.assign(state, changes);
    shown = PER_PAGE;
    render();
  }

  function selectLine(id) {
    // clicar na linha já ativa (sem subcategoria) volta para "todas"
    const same = state.line === id && !state.cat;
    update({ line: same ? '' : id, cat: '' });
  }

  function selectCat(lineId, cat) {
    update({ line: lineId || state.line, cat: state.cat === cat ? '' : cat });
  }

  function toggleNeed(id) {
    update({ need: state.need === id ? '' : id });
  }

  function clearAll() {
    const search = $('#catalogSearch');
    search.value = '';
    $('#catalogSort').value = 'relevance';
    $('#filterSale').checked = false;
    setPrice(PRICE_MAX);
    update({ line: '', cat: '', need: '', brands: [], search: '', sort: 'relevance', saleOnly: false, priceMax: PRICE_MAX });
  }

  function removeChip(key, value) {
    const map = {
      need: () => ({ need: '' }),
      brand: () => ({ brands: state.brands.filter((b) => b !== value) }),
      sale: () => { $('#filterSale').checked = false; return { saleOnly: false }; },
      price: () => { setPrice(PRICE_MAX); return { priceMax: PRICE_MAX }; },
      search: () => { $('#catalogSearch').value = ''; return { search: '' }; }
    };
    if (map[key]) update(map[key]());
  }

  /* leva a grade para a vista depois de escolher algo lá em cima */
  function scrollToGrid() {
    const wrap = $('#catalogo');
    const top = wrap.getBoundingClientRect().top + window.scrollY - 150;
    if (window.scrollY < top - 40) window.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  /* ══════════════ PREÇO ══════════════ */

  function setPrice(v) {
    const range = $('#filterPrice');
    range.value = v;
    $('#filterPriceMaxLabel').textContent = BRL(Number(v));
    const pct = ((v - PRICE_MIN) / (PRICE_MAX - PRICE_MIN || 1)) * 100;
    $('#filterRangeFill').style.width = pct + '%';
  }

  function initPrice() {
    const range = $('#filterPrice');
    range.min = PRICE_MIN;
    range.max = PRICE_MAX;
    $('#filterPriceMinLabel').textContent = BRL(PRICE_MIN);
    setPrice(state.priceMax);
  }

  /* ══════════════ URL ══════════════ */

  /** Acha o id da linha que tem essa subcategoria, a partir das LINES já carregadas da API. */
  function lineOfCat(cat) {
    const found = LINES.find((l) => Array.isArray(l.subs) && l.subs.includes(cat));
    return found ? found.id : '';
  }

  function readURL() {
    const q = new URLSearchParams(location.search);
    let cat = q.get('cat') || '';
    cat = CAT_ALIASES[cat] || cat;
    const line = q.get('linha') || (cat ? lineOfCat(cat) : '');
    if (lineById(line)) state.line = line;
    if (cat && lineById(state.line) && lineById(state.line).subs.includes(cat)) state.cat = cat;
    if (needById(q.get('necessidade'))) state.need = q.get('necessidade');
    const brands = q.getAll('marca').filter((b) => brandsAll().includes(b));
    if (brands.length) state.brands = brands;
    if (q.get('ofertas') === '1') state.saleOnly = true;
    if (q.get('q')) state.search = q.get('q');
  }

  function writeURL() {
    const q = new URLSearchParams();
    if (state.line) q.set('linha', state.line);
    if (state.cat) q.set('cat', state.cat);
    if (state.need) q.set('necessidade', state.need);
    state.brands.forEach((b) => q.append('marca', b));
    if (state.saleOnly) q.set('ofertas', '1');
    if (state.search.trim()) q.set('q', state.search.trim());
    const qs = q.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }

  /* ══════════════ EVENTOS ══════════════ */

  function bindTopNav() {
    $('#linesList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-line]');
      if (!b) return;
      selectLine(b.dataset.line);
      scrollToGrid();
    });
    $('#subcats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (b) update({ cat: b.dataset.cat });
    });
    $('#activeFilters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (b) removeChip(b.dataset.remove, b.dataset.value);
    });
    $('#catalogCrumbs').addEventListener('click', (e) => {
      const a = e.target.closest('[data-crumb]');
      if (!a) return;
      e.preventDefault();
      update(a.dataset.crumb === '0' ? { line: '', cat: '' } : { cat: '' });
    });
    $('#catalogEmptyActions').addEventListener('click', (e) => {
      const b = e.target.closest('[data-go]');
      if (!b) return;
      if (b.dataset.go === 'clear') clearAll();
      else update({ line: b.dataset.go, cat: '' });
    });
  }

  function bindAside() {
    $('#filterTree').addEventListener('click', (e) => {
      const t = e.target.closest('.tree-toggle');
      if (t) { toggleLineSubs(t); return; }
      const b = e.target.closest('.filter-opt');
      if (!b) return;
      if (b.dataset.cat) selectCat(b.dataset.line, b.dataset.cat);
      else if (b.dataset.line) selectLine(b.dataset.line);
      else update({ line: '', cat: '' });
    });
    $('#filterNeeds').addEventListener('click', (e) => {
      const b = e.target.closest('[data-need]');
      if (b) toggleNeed(b.dataset.need);
    });
    $('#filterBrands').addEventListener('change', () => {
      const boxes = Array.from(document.querySelectorAll('#filterBrands input:checked'));
      update({ brands: boxes.map((i) => i.value) });
    });
    $('#filterSale').addEventListener('change', (e) => update({ saleOnly: e.target.checked }));
    $('#filterPrice').addEventListener('input', (e) => {
      setPrice(e.target.value);
      update({ priceMax: parseFloat(e.target.value) });
    });
    $('#filterClear').addEventListener('click', clearAll);
  }

  function bindToolbar() {
    const search = $('#catalogSearch');
    let timer = null;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => update({ search: search.value }), 180);
    });
    $('#catalogSort').addEventListener('change', (e) => update({ sort: e.target.value }));
    $('#catalogMoreBtn').addEventListener('click', () => { shown += PER_PAGE; render(); });
  }

  /* grupos recolhíveis da barra lateral */
  function readCollapsed() {
    try { const a = JSON.parse(localStorage.getItem(COLLAPSE_KEY)); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }

  function saveCollapsed(ids) {
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(ids)); } catch (e) { /* armazenamento indisponível: só não lembra */ }
  }

  function setGroupOpen(btn, open) {
    const body = document.getElementById(btn.getAttribute('aria-controls'));
    btn.setAttribute('aria-expanded', String(open));
    btn.closest('.filter-group').classList.toggle('is-collapsed', !open);
    // conteúdo recolhido sai da ordem de tabulação e dos leitores de tela
    if (open) body.removeAttribute('inert'); else body.setAttribute('inert', '');
  }

  function bindCollapsibles() {
    const heads = Array.from(document.querySelectorAll('.filter-head'));
    const collapsed = readCollapsed();
    heads.forEach((btn) => {
      if (collapsed.includes(btn.getAttribute('aria-controls'))) setGroupOpen(btn, false);
      btn.addEventListener('click', () => {
        setGroupOpen(btn, btn.getAttribute('aria-expanded') !== 'true');
        saveCollapsed(heads.filter((h) => h.getAttribute('aria-expanded') === 'false').map((h) => h.getAttribute('aria-controls')));
      });
    });
  }

  /* gaveta de filtros no mobile */
  function bindDrawer() {
    const aside = $('#catalogAside');
    const overlay = $('#catalogAsideOverlay');
    const btn = $('#catalogFilterBtn');
    const open = () => {
      aside.classList.add('is-open'); overlay.classList.add('is-open');
      btn.setAttribute('aria-expanded', 'true');
      $('#catalogAsideClose').focus();
    };
    const close = () => {
      if (!aside.classList.contains('is-open')) return;
      aside.classList.remove('is-open'); overlay.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    };
    btn.addEventListener('click', open);
    $('#catalogAsideClose').addEventListener('click', close);
    $('#filterApply').addEventListener('click', close);
    overlay.addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }

  /* ══════════════ INÍCIO ══════════════ */

  async function init() {
    if (!window.AmoAPI) { console.error('[catalogo] api.js não carregou antes de catalogo.js'); return; }

    // linhas, necessidades e produtos buscados em paralelo, direto do backend
    const [lines, needs, products] = await Promise.all([fetchLines(), fetchNeeds(), fetchAllProducts()]);
    LINES = lines;
    NEEDS = needs;
    PRODUCTS = products;
    PRICE_MAX = Math.ceil(Math.max(...PRODUCTS.map((p) => p.price), 0) / 10) * 10 || 200;
    state.priceMax = PRICE_MAX;

    readURL();
    if (state.saleOnly) $('#filterSale').checked = true;
    if (state.search) $('#catalogSearch').value = state.search;
    initPrice();

    bindTopNav();
    bindAside();
    bindToolbar();
    bindDrawer();
    bindCollapsibles();
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();