/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — CATÁLOGO
   Navegação em dois eixos independentes:
     1. Linha → subcategoria (Linha capilar → Máscaras)
     2. Necessidade (Cabelos ressecados, Frizz…), na barra lateral
   Mais marca, preço, ofertas, busca e ordenação.
   O estado fica na URL (?linha=&cat=&necessidade=…),
   então qualquer combinação pode ser compartilhada.

   ►► Produtos, linhas e necessidades vêm 100% do backend, via
   js/produtos.js (Amo.fetchRemoteProducts / Amo.LINES / Amo.NEEDS).
   Sem dados mockados neste arquivo. ◄◄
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

  let Amo = null;          // window.Amo (produtos.js)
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
   * Busca os produtos direto do backend. ►► Mockados removidos: o
   * catálogo não lê mais window.AMO_PRODUCTS (produtos.js) — só a API.
   */
  async function loadProducts() {
    const remote = await Amo.fetchRemoteProducts();
    return remote.map((p) => Object.assign({ needs: [] }, p, { line: p.line || Amo.lineOfCat(p.cat) }));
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
      if (state.saleOnly && !Amo.onSale(p)) return false;
      if (p.price > state.priceMax) return false;
      if (q) {
        const needNames = p.needs.map((id) => (needById(id) || {}).name || '').join(' ');
        if (!norm([p.name, p.brand, p.cat, p.desc, needNames].join(' ')).includes(q)) return false;
      }
      return true;
    });
  }

  function sortList(list) {
    const by = {
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price,
      name: (a, b) => a.name.localeCompare(b.name),
      rating: (a, b) => b.rating - a.rating,
      relevance: (a, b) => b.pop - a.pop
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
            <span class="line-name">${Amo.esc(l.name)}</span>
            <span class="line-blurb">${Amo.esc(l.blurb)}</span>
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
        <span class="filter-dot filter-dot--${n.tone}" aria-hidden="true"></span>${Amo.esc(n.name)}<span class="filter-n">${c}</span></button></li>`;
    }).join('');
  }

  function renderTree() {
    const base = filterList(['line', 'cat']);
    if (state.line) openLines.add(state.line);   // a linha escolhida sempre aparece aberta
    const all = `<li><button class="filter-opt${state.line ? '' : ' is-active'}" type="button" data-line="" aria-pressed="${!state.line}">Todos os produtos<span class="filter-n">${base.length}</span></button></li>`;
    $('#filterTree').innerHTML = all + LINES.map((l) => {
      const inLine = base.filter((p) => p.line === l.id);
      const selected = state.line === l.id;
      const lineBtn = `<button class="filter-opt filter-opt--line${selected && !state.cat ? ' is-active' : ''}${selected ? ' is-current' : ''}" type="button" data-line="${l.id}" aria-pressed="${selected && !state.cat}">${Amo.esc(l.name)}<span class="filter-n">${inLine.length || 'em breve'}</span></button>`;
      if (!l.subs.length) return `<li class="tree-line">${lineBtn}</li>`;

      const open = openLines.has(l.id);
      const subId = 'treeSubs-' + l.id;
      const subs = l.subs.map((s) => {
        const c = inLine.filter((p) => p.cat === s).length;
        const on = state.cat === s;
        return `<li><button class="filter-opt filter-opt--sub${on ? ' is-active' : ''}" type="button" data-line="${l.id}" data-cat="${Amo.esc(s)}" aria-pressed="${on}">${Amo.esc(s)}<span class="filter-n">${c || 'em breve'}</span></button></li>`;
      }).join('');
      return `
        <li class="tree-line${open ? '' : ' is-collapsed'}">
          <div class="tree-row">
            ${lineBtn}
            <button class="tree-toggle" type="button" data-toggle="${l.id}" aria-expanded="${open}" aria-controls="${subId}" aria-label="${open ? 'Esconder' : 'Mostrar'} categorias de ${Amo.esc(l.name)}">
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
      return `<li><label class="filter-check"><input type="checkbox" value="${Amo.esc(b)}"${on ? ' checked' : ''}><span class="filter-box" aria-hidden="true"></span>${Amo.esc(b)}<span class="filter-n">${c}</span></label></li>`;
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
      return `<button class="subcat${on ? ' is-active' : ''}${n ? '' : ' is-soon'}" type="button" data-cat="${Amo.esc(cat)}" aria-pressed="${on}">${Amo.esc(label)}<span>${n || 'em breve'}</span></button>`;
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
    if (state.priceMax < PRICE_MAX) chips.push({ key: 'price', label: 'Até ' + Amo.BRL(state.priceMax) });
    if (state.search.trim()) chips.push({ key: 'search', label: '“' + state.search.trim() + '”' });
    return chips;
  }

  function renderActiveChips() {
    const box = $('#activeFilters');
    const chips = activeChips();
    box.hidden = !chips.length;
    box.innerHTML = chips.map((c) => `
      <li><button class="active-chip" type="button" data-remove="${c.key}"${c.value ? ` data-value="${Amo.esc(c.value)}"` : ''} aria-label="Remover filtro ${Amo.esc(c.label)}">
        ${Amo.esc(c.label)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></button></li>`).join('');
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
      crumbs.push(last ? `<span aria-current="page">${Amo.esc(label)}</span>` : `<a href="${href}" data-crumb="${i}">${Amo.esc(label)}</a>`);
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
    const wa = `https://wa.me/${Amo.WHATSAPP}?text=${encodeURIComponent('Olá! Quero ser avisada quando chegar: ' + label)}`;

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

  function render() {
    const list = sortList(filterList());
    const grid = $('#catalogGrid');
    Amo.renderInto(grid, list.slice(0, shown));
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
    $('#filterPriceMaxLabel').textContent = Amo.BRL(Number(v));
    const pct = ((v - PRICE_MIN) / (PRICE_MAX - PRICE_MIN || 1)) * 100;
    $('#filterRangeFill').style.width = pct + '%';
  }

  function initPrice() {
    const range = $('#filterPrice');
    range.min = PRICE_MIN;
    range.max = PRICE_MAX;
    $('#filterPriceMinLabel').textContent = Amo.BRL(PRICE_MIN);
    setPrice(state.priceMax);
  }

  /* ══════════════ URL ══════════════ */

  function readURL() {
    const q = new URLSearchParams(location.search);
    let cat = q.get('cat') || '';
    cat = CAT_ALIASES[cat] || cat;
    const line = q.get('linha') || (cat ? Amo.lineOfCat(cat) : '');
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
    Amo = window.Amo;
    if (!Amo) return;
    // Amo.LINES/Amo.NEEDS são preenchidas por produtos.js (loadTaxonomy),
    // que busca GET /api/lines e GET /api/needs e só cai no fallback
    // estático mínimo (LINES_FALLBACK/NEEDS_FALLBACK) se a API falhar de
    // verdade — então catalogo.js só precisa aguardar esse boot terminar,
    // sem duplicar a chamada de fetch. whenReady() garante essa ordem
    // mesmo que catalogo.html não tenha nenhuma vitrine que force
    // produtos.js a rodar mais cedo.
    await Amo.whenReady();
    LINES = Amo.LINES;
    NEEDS = Amo.NEEDS;
    PRODUCTS = await loadProducts();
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