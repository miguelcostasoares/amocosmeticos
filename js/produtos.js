/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — BASE ÚNICA DE PRODUTOS
   Este arquivo é a fonte de tudo que mostra produto:
   landing (vitrines), catálogo, página de produto e busca.

   ►► EDITE OS PRODUTOS SÓ AQUI, no array PRODUCTS. ◄◄

   Campos de cada produto:
     id        identificador único (vira o endereço: produto.html?id=...)
     name      nome           brand   marca
     cat       Shampoos | Condicionadores | Óleos | Perfumes | Máscaras | Kits
     price     preço atual    old     preço antigo (0 = sem oferta)
     img       foto principal imgs    [opcional] fotos extras da galeria
     desc      frase curta do card
     about     descrição completa (página do produto)
     benefits  lista de benefícios
     howTo     modo de uso    size    conteúdo (ex: 300 ml)
     rating    nota (0–5)     pop     popularidade (ordena "Mais vendidos")
     stock     estoque (0 = esgotado, bloqueia a compra)
     variants  [opcional] { label: 'Tamanho', options: [{ name, price, old, stock }] }

   Deve ser carregado ANTES de cart.js, search.js e catalogo.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ►► PRODUTOS ESTÁTICOS (temporários) ◄◄
     Mantidos só enquanto o upload de imagem não existe no backend/admin.
     Independentes do fetch da API (ver fetchRemoteProducts, mais abaixo):
     quando a tela de admin estiver pronta com upload de foto, apague
     este array inteiro e troque STATIC_PRODUCTS.concat(remoteProducts)
     por remoteProducts puro em catalogo.js. Nada mais precisa mudar. */
  const PRODUCTS = [
    {
      id: 'kit-newhair', name: 'Kit Completo New Hair', brand: 'New Hair', cat: 'Kits',
      price: 129.90, old: 189.90, img: 'assets/produtos/kit-newhair.jpeg',
      imgs: ['assets/modelos/modelo-produtos-02.jpeg'],
      desc: 'O ritual completo: shampoo, máscara e óleo em um só kit.',
      about: 'O ritual completo para fios macios, brilhantes e perfumados. Shampoo, máscara nutritiva e óleo finalizador trabalham juntos do banho ao finalizar — e saem mais em conta do que comprar cada um separado.',
      benefits: ['Rotina completa em um só kit', 'Brilho, maciez e perfume que duram', 'Mais econômico que comprar separado'],
      howTo: 'Lave com o shampoo, aplique a máscara mecha a mecha e deixe agir de 3 a 5 minutos. Enxágue e finalize com 2 a 3 gotas do óleo nas pontas.',
      size: 'Shampoo 300 ml · Máscara 300 g · Óleo 60 ml', rating: 4.9, pop: 98, stock: 14
    },
    {
      id: 'perfume-encanto', name: 'Perfume Capilar Encanto', brand: 'New Hair', cat: 'Perfumes',
      price: 39.90, old: 0, img: 'assets/produtos/perfume-capilar.jpeg',
      desc: 'Cheirinho irresistível que perfuma e fixa por horas.',
      about: 'Um cheirinho irresistível que perfuma os fios e fixa por horas, sem pesar e sem deixar oleosidade. Cabe na bolsa para retocar ao longo do dia.',
      benefits: ['Fragrância marcante e delicada', 'Toque leve, sem pesar nos fios', 'Perfeito para retocar durante o dia'],
      howTo: 'Borrife a cerca de 20 cm dos cabelos secos ou úmidos, das mechas às pontas.',
      size: '120 ml', rating: 4.9, pop: 95, stock: 22,
      variants: { label: 'Tamanho', options: [
        { name: '60 ml', price: 24.90, old: 0, stock: 10 },
        { name: '120 ml', price: 39.90, old: 0, stock: 22 }
      ] }
    },
    {
      id: 'oleo-noturno', name: 'Óleo Reparador Noturno', brand: 'New Hair', cat: 'Óleos',
      price: 44.90, old: 54.90, img: 'assets/produtos/oleos-newhair.jpeg',
      desc: 'Nutre enquanto você dorme e controla o frizz.',
      about: 'Tratamento noturno que nutre enquanto você dorme, controla o frizz e devolve o brilho natural dos fios. Textura leve, de rápida absorção.',
      benefits: ['Nutrição intensa durante a noite', 'Controle de frizz e pontas ressecadas', 'Textura leve, não mancha o travesseiro'],
      howTo: 'À noite, espalhe 3 a 4 gotas nas palmas e aplique do meio às pontas. Pela manhã, finalize normalmente.',
      size: '60 ml', rating: 5.0, pop: 90, stock: 4
    }
  ];

  /* ══════════════════════════════════════════════
     INTEGRAÇÃO COM A API (backend Flask)
     Busca produtos reais do banco de dados.
     Não depende de PRODUCTS (estáticos) em nenhum
     momento — é uma função isolada de propósito,
     para que os estáticos possam ser apagados no
     futuro sem exigir nenhuma mudança aqui.
     ══════════════════════════════════════════════ */

  // ►► Endpoint base da API. Ajuste se o backend rodar em outra porta/host.
  const API_BASE_URL = 'http://localhost:5000/api';

  /**
   * Converte um produto no formato devolvido pela API (GET /api/products)
   * para o formato que o frontend já usa em todo lugar (cardHTML, filtros
   * do catálogo etc.). A API usa `slug`/`category`/`main_image_url`/
   * `short_description`; o frontend usa `id`/`cat`/`img`/`desc`.
   */
  function adaptApiProduct(apiProduct) {
    return {
      id: apiProduct.slug,
      name: apiProduct.name,
      brand: apiProduct.brand,
      cat: apiProduct.category,
      price: Number(apiProduct.price),
      old: apiProduct.old_price != null ? Number(apiProduct.old_price) : 0,
      img: apiProduct.main_image_url,
      desc: apiProduct.short_description,
      rating: Number(apiProduct.rating),
      pop: apiProduct.popularity,
      stock: apiProduct.stock_quantity
    };
  }

  /**
   * Busca a listagem de produtos direto do backend.
   * Rota chamada: GET /api/products
   * Devolve SEMPRE um array (vazio em caso de erro), já adaptado para
   * o shape usado pelo restante do frontend. Nunca inclui os produtos
   * estáticos — quem decide juntar as duas listas é quem chama esta função.
   */
  async function fetchRemoteProducts() {
    try {
      const res = await fetch(`${API_BASE_URL}/products`);
      if (!res.ok) throw new Error('Resposta não-OK da API: ' + res.status);
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : [];
      return items.map(adaptApiProduct);
    } catch (err) {
      console.error('[Amo] Falha ao buscar produtos da API:', err);
      return [];
    }
  }

  /* ──────────────── helpers ──────────────── */
  const BRL = (n) => 'R$' + (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const LIKES_KEY = 'amo_likes_v1';           // mesmo do account.js
  const LOW_STOCK = 5;                         // "últimas unidades" a partir daqui
  const WHATSAPP = '5599999999999';            // ►► TROQUE pelo número real (o mesmo do cart.js)

  const find = (id) => PRODUCTS.find((p) => p.id === id) || null;
  const url = (p) => 'produto.html?id=' + encodeURIComponent(p.id);
  const onSale = (p) => !!(p.old && p.old > p.price);
  const off = (p) => (onSale(p) ? Math.round((1 - p.price / p.old) * 100) : 0);
  const stockOf = (p) => (p.variants ? p.variants.options.reduce((s, o) => s + (o.stock || 0), 0) : (p.stock == null ? 99 : p.stock));

  function likedNames() {
    try { const a = JSON.parse(localStorage.getItem(LIKES_KEY)); return Array.isArray(a) ? a.map((x) => x.name) : []; }
    catch (e) { return []; }
  }

  /* ──────────────── O CARD (moldura simples) ────────────────
     Mantém as classes .pcard-* porque cart.js e account.js
     leem nome, marca, preço e foto por elas. */
  function cardHTML(p, opts) {
    opts = opts || {};
    const sale = onSale(p);
    const out = stockOf(p) <= 0;
    const fav = (opts.liked || likedNames()).includes(p.name);
    let tag = '';
    if (out) tag = '<span class="pcard-tag pcard-tag--out">Esgotado</span>';
    else if (sale) tag = `<span class="pcard-tag pcard-tag--sale">-${off(p)}%</span>`;
    else if (opts.rank) tag = `<span class="pcard-tag">Nº ${opts.rank}</span>`;

    return `
      <article class="pcard${sale ? ' pcard--sale' : ''}${out ? ' pcard--out' : ''}" data-id="${esc(p.id)}" data-cat="${esc(p.cat)}">
        <div class="pcard-media">
          <img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy" draggable="false">
          ${tag}
          <button class="pcard-fav${fav ? ' is-fav' : ''}" type="button" aria-label="Favoritar ${esc(p.name)}" aria-pressed="${fav}"><svg class="ico" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
        </div>
        <div class="pcard-body">
          <span class="pcard-brand">${esc(p.brand)}</span>
          <h3 class="pcard-name"><a class="pcard-link" href="${url(p)}">${esc(p.name)}</a></h3>
          ${opts.noDesc ? '' : `<p class="pcard-desc">${esc(p.desc)}</p>`}
          <div class="pcard-foot">
            <span class="pcard-price"><span class="now">${BRL(p.price)}</span>${sale ? `<span class="old">${BRL(p.old)}</span>` : ''}</span>
            <button class="pcard-add" type="button" aria-label="Adicionar ${esc(p.name)} à sacola"${out ? ' disabled' : ''}><svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
          </div>
        </div>
      </article>`;
  }

  function renderInto(el, list, opts) {
    if (!el) return;
    const liked = likedNames();
    el.innerHTML = list.map((p, i) => cardHTML(p, Object.assign({ liked }, opts, opts && opts.ranked ? { rank: i + 1 } : {}))).join('');
    if (window.AmoCart && window.AmoCart.wire) window.AmoCart.wire();
  }

  /* listas prontas */
  const lists = {
    'mais-vendidos': () => PRODUCTS.filter((p) => stockOf(p) > 0).sort((a, b) => b.pop - a.pop),
    'ofertas': () => PRODUCTS.filter((p) => onSale(p) && stockOf(p) > 0).sort((a, b) => off(b) - off(a)),
    'lancamentos': () => PRODUCTS.slice().reverse()
  };

  /* <div class="prod-grid" data-vitrine="mais-vendidos" data-limit="4"></div>
     em qualquer página vira uma vitrine automática */
  function renderVitrines() {
    document.querySelectorAll('[data-vitrine]').forEach((el) => {
      const kind = el.dataset.vitrine;
      if (!lists[kind] || el.dataset.rendered) return;
      el.dataset.rendered = '1';
      const limit = parseInt(el.dataset.limit, 10) || 4;
      renderInto(el, lists[kind]().slice(0, limit), { ranked: kind === 'mais-vendidos' });
    });
  }

  /* coração: se nenhum outro script tratou o clique (script.js
     liga só os cards que já existiam), alterna aqui */
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.pcard-fav');
    if (!btn) return;
    e.preventDefault();
    btn.classList.toggle('is-fav');
  });
  // mantém aria-pressed em dia, venha o clique de onde vier
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.pcard-fav');
    if (btn) setTimeout(() => btn.setAttribute('aria-pressed', btn.classList.contains('is-fav')), 0);
  }, true);

  /* Queridinhos da semana (landing): preço vem da base única.
     Casa cada .fav-pick pelo data-name; o resto (texto, selo) segue no HTML. */
  function syncQueridinhos() {
    const picks = document.querySelectorAll('.fav-pick[data-name]');
    picks.forEach((b) => {
      const p = PRODUCTS.find((x) => x.name === b.dataset.name);
      if (!p) return;
      b.dataset.price = BRL(p.price);
      b.dataset.old = onSale(p) ? BRL(p.old) : '';
      b.dataset.save = onSale(p) ? '-' + off(p) + '%' : '';
      const i = b.querySelector('.fav-pick-txt i');
      if (i) i.textContent = BRL(p.price);
      if (b.classList.contains('is-active')) {
        const set = (sel, v) => { const el = document.querySelector(sel); if (el) el.textContent = v; };
        set('#favNow', b.dataset.price); set('#favOld', b.dataset.old); set('#favSave', b.dataset.save);
      }
    });
  }

  /* ──────────────── API PÚBLICA ──────────────── */
  window.AMO_PRODUCTS = PRODUCTS; // ainda só os estáticos — script.js e produto.js seguem lendo isto sem mudança
  window.Amo = {
    BRL, esc, find, url, onSale, off, stockOf, LOW_STOCK, WHATSAPP, cardHTML, renderInto, lists, likedNames,
    fetchRemoteProducts // ►► usado pelo catalogo.js para puxar produtos reais do banco (GET /api/products)
  };

  // vitrines já presentes no HTML acima deste <script> renderizam na hora,
  // antes do script.js/account.js, para que eles enxerguem os cards.
  renderVitrines();
  syncQueridinhos();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderVitrines);
})();