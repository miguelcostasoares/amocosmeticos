/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — BASE ÚNICA DE PRODUTOS
   Este arquivo é a fonte de tudo que mostra produto:
   landing (vitrines), catálogo, página de produto e busca.

   ►► EDITE OS PRODUTOS SÓ AQUI, no array PRODUCTS. ◄◄

   Campos de cada produto:
     id        identificador único (vira o endereço: produto.html?id=...)
     name      nome           brand   marca
     line      linha (id em LINES: capilar | corporal | acessorios | combos)
     cat       subcategoria (um dos nomes em LINES[].subs)
     needs     necessidades atendidas (ids em NEEDS)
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

  /* ►► TAXONOMIA DO CATÁLOGO ◄◄
     LINES: linhas principais e suas subcategorias (o campo `cat` de cada
     produto precisa ser exatamente um dos nomes em `subs`).
     Linhas sem subcategoria (Combos) usam o próprio nome em `cat`.
     Para criar uma subcategoria nova, acrescente o nome aqui. */
  const LINES = [
    { id: 'capilar', name: 'Linha capilar', blurb: 'Do banho à finalização',
      subs: ['Kits', 'Shampoos', 'Máscaras', 'Óleos', 'Protetores térmicos', 'Perfumes capilares'] },
    { id: 'corporal', name: 'Linha corporal', blurb: 'Pele macia e perfumada',
      subs: ['Hidratantes', 'Esfoliantes', 'Body splashes'] },
    { id: 'acessorios', name: 'Acessórios', blurb: 'Cuidado que continua fora do banho',
      subs: ['Itens de cetim', 'Escovas', 'Toucas'] },
    { id: 'combos', name: 'Combos', blurb: 'Produtos que se completam, por um preço melhor',
      subs: [] }
  ];

  /* NEEDS: categoria "por necessidade". Cada produto lista os ids em `needs`.
     `tone` liga a necessidade à cor do cronograma capilar da home:
     h = hidratação (lilás) · n = nutrição (rosé) · r = reconstrução (dourado).
     Necessidades sem nenhum produto não aparecem no catálogo. */
  const NEEDS = [
    { id: 'ressecados', name: 'Cabelos ressecados', tone: 'n', hint: 'Fios ásperos, pontas secas e sem maciez' },
    { id: 'frizz', name: 'Controle de frizz', tone: 'h', hint: 'Fios arrepiados, principalmente em dias úmidos' },
    { id: 'danificados', name: 'Danificados e quebradiços', tone: 'r', hint: 'Fio elástico, que quebra ao pentear' },
    { id: 'quimica', name: 'Quimicamente tratados', tone: 'r', hint: 'Progressiva, coloração ou descoloração' },
    { id: 'transicao', name: 'Transição capilar', tone: 'h', hint: 'Duas texturas convivendo no mesmo fio' },
    { id: 'cacheados', name: 'Cachos e ondas', tone: 'h', hint: 'Definição e movimento sem pesar' },
    { id: 'liso', name: 'Liso alinhado', tone: 'n', hint: 'Menos volume e mais brilho no liso' },
    { id: 'perfume', name: 'Fios perfumados', tone: 'n', hint: 'Perfume que dura o dia todo' }
  ];

  /* ►► PRODUTOS ESTÁTICOS (temporários) ◄◄
     Mantidos só enquanto o upload de imagem não existe no backend/admin.
     Independentes do fetch da API (ver fetchRemoteProducts, mais abaixo):
     quando a tela de admin estiver pronta com upload de foto, apague
     este array inteiro e troque STATIC_PRODUCTS.concat(remoteProducts)
     por remoteProducts puro em catalogo.js. Nada mais precisa mudar.

     Campos novos: line (id em LINES) e needs (ids em NEEDS).
     ►► CONFIRMAR COM A LOJA: preço e estoque dos itens marcados com
        "CONFIRMAR" foram estimados a partir de produtos equivalentes. */
  const PRODUCTS = [
    /* ── KITS ── */
    {
      id: 'kit-newhair', name: 'Kit Completo New Hair', brand: 'New Hair', line: 'capilar', cat: 'Kits',
      needs: ['danificados', 'quimica'],
      price: 129.90, old: 189.90, img: 'assets/produtos/kit-newhair.jpeg',
      imgs: ['assets/modelos/modelo-produtos-02.jpeg'],
      desc: 'O ritual completo: shampoo, máscara e óleo em um só kit.',
      about: 'O ritual completo para fios macios, brilhantes e perfumados. Shampoo, máscara nutritiva e óleo finalizador trabalham juntos do banho ao finalizar — e saem mais em conta do que comprar cada um separado.',
      benefits: ['Rotina completa em um só kit', 'Brilho, maciez e perfume que duram', 'Mais econômico que comprar separado'],
      howTo: 'Lave com o shampoo, aplique a máscara mecha a mecha e deixe agir de 3 a 5 minutos. Enxágue e finalize com 2 a 3 gotas do óleo nas pontas.',
      size: 'Shampoo 300 ml · Máscara 300 g · Óleo 60 ml', rating: 4.9, pop: 98, stock: 14
    },
    {
      // CONFIRMAR preço e estoque
      id: 'kit-nutricao-newhair', name: 'Kit Nutrição Óleo Extraordinário', brand: 'New Hair', line: 'capilar', cat: 'Kits',
      needs: ['ressecados', 'frizz'],
      price: 119.90, old: 139.90, img: 'assets/produtos/kit-nutricao-newhair.webp',
      desc: 'Shampoo, condicionador e máscara para cabelos secos.',
      about: 'Linha Tratamento Sublime com óleo de flores preciosas e manteiga de murumuru. Nutre na hora, sem pesar, e devolve o brilho aos cabelos secos. Shampoo sem sulfato.',
      benefits: ['Nutrição instantânea, sem pesar', 'Shampoo sem sulfato', 'Brilho extraordinário'],
      howTo: 'Lave com o shampoo, aplique o condicionador e enxágue. Uma ou duas vezes por semana, troque o condicionador pela máscara e deixe agir de 3 a 5 minutos.',
      size: 'Shampoo 300 ml · Condicionador 300 ml · Máscara 300 g', rating: 4.8, pop: 86, stock: 8
    },
    {
      // CONFIRMAR preço e estoque
      id: 'kit-liso-obrigatorio', name: 'Kit Liso Obrigatório', brand: 'Belkit', line: 'capilar', cat: 'Kits',
      needs: ['liso', 'quimica', 'frizz'],
      price: 139.90, old: 0, img: 'assets/produtos/kit-liso-obrigatorio.webp',
      desc: 'Manutenção do liso com controle de volume e brilho intenso.',
      about: 'Shampoo, condicionador, leave-in e máscara com efeito memória para manter o liso por mais tempo, controlar o volume e alinhar os fios. Ideal depois da progressiva.',
      benefits: ['Prolonga o efeito do alisamento', 'Controle de volume e frizz', 'Brilho intenso e fios alinhados'],
      howTo: 'Lave com o shampoo e aplique o condicionador. Uma vez por semana, use a máscara. Finalize com o leave-in nos fios úmidos, do meio às pontas.',
      size: 'Shampoo · Condicionador · Leave-in 200 ml · Máscara 300 g', rating: 4.8, pop: 84, stock: 6
    },
    {
      // CONFIRMAR preço e estoque
      id: 'kit-se-liberte-bonita', name: 'Kit Se Liberte Bonita', brand: 'Belkit', line: 'capilar', cat: 'Kits',
      needs: ['transicao', 'cacheados', 'ressecados'],
      price: 109.90, old: 0, img: 'assets/produtos/kit-se-liberte-bonita.webp',
      desc: 'Shampoo, condicionador e máscara para a transição capilar.',
      about: 'Linha ativadora de cachos pensada para a transição capilar: limpa com suavidade, renova as curvas e hidrata as duas texturas do fio ao mesmo tempo.',
      benefits: ['Ativa e define os cachos', 'Hidrata e dá maciez', 'Cuida das duas texturas na transição'],
      howTo: 'Lave com o shampoo, aplique o condicionador e enxágue. Use a máscara de 1 a 2 vezes por semana, deixando agir de 5 a 10 minutos.',
      size: 'Shampoo 300 ml · Condicionador 300 ml · Máscara 300 g', rating: 4.9, pop: 82, stock: 7
    },

    /* ── SHAMPOOS ── */
    {
      id: 'shampoo-hidra', name: 'Shampoo Hidratação Intensa', brand: 'Belkit', line: 'capilar', cat: 'Shampoos',
      needs: ['ressecados', 'frizz'],
      price: 32.90, old: 0, img: 'assets/produtos/shampoo-belkit.jpeg',
      desc: 'Limpa com suavidade e hidrata a cada lavagem.',
      about: 'Limpa com suavidade e repõe a hidratação a cada lavagem, deixando os fios leves e fáceis de pentear.',
      benefits: ['Limpeza suave, sem agredir', 'Hidratação a cada lavagem', 'Ideal para o uso diário'],
      howTo: 'Aplique no couro cabeludo molhado, massageie até formar espuma e enxágue. Repita se necessário.',
      size: '500 ml', rating: 4.8, pop: 88, stock: 12
    },

    /* ── MÁSCARAS ── */
    {
      id: 'mascara-reconstrutora', name: 'Máscara Reconstrução New Hair', brand: 'New Hair', line: 'capilar', cat: 'Máscaras',
      needs: ['danificados', 'quimica'],
      price: 49.90, old: 59.90, img: 'assets/produtos/mascara-reconstrucao-newhair.webp',
      desc: 'Repõe massa e força nos fios fragilizados.',
      about: 'Complexo de aminoácidos e ativos especiais que repõem a massa do fio, devolvendo força, brilho e resistência aos cabelos danificados ou quimicamente tratados.',
      benefits: ['Repõe massa capilar', 'Força e resistência à quebra', 'Brilho desde a primeira aplicação'],
      howTo: 'Após o shampoo, retire o excesso de água e aplique mecha a mecha. Deixe agir de 5 a 10 minutos e enxágue. Use no máximo uma vez por semana.',
      size: '300 g', rating: 4.9, pop: 80, stock: 9
    },
    {
      // CONFIRMAR preço e estoque
      id: 'mascara-nutricao-newhair', name: 'Máscara Nutrição Óleo Extraordinário', brand: 'New Hair', line: 'capilar', cat: 'Máscaras',
      needs: ['ressecados', 'frizz'],
      price: 44.90, old: 0, img: 'assets/produtos/mascara-nutricao-newhair.webp',
      desc: 'Nutrição sem pesar para cabelos secos.',
      about: 'Com óleo de flores preciosas e manteiga de murumuru, nutre instantaneamente sem pesar e devolve o brilho aos cabelos secos.',
      benefits: ['Nutrição instantânea', 'Não pesa nos fios', 'Brilho extraordinário'],
      howTo: 'Após o shampoo, aplique do comprimento às pontas, deixe agir de 3 a 5 minutos e enxágue.',
      size: '300 g', rating: 4.8, pop: 76, stock: 10
    },
    {
      // CONFIRMAR preço e estoque
      id: 'mascara-liso-obrigatorio', name: 'Máscara Liso Obrigatório', brand: 'Belkit', line: 'capilar', cat: 'Máscaras',
      needs: ['liso', 'quimica'],
      price: 46.90, old: 0, img: 'assets/produtos/mascara-liso-obrigatorio.webp',
      desc: 'Efeito memória para um liso de longa duração.',
      about: 'Máscara com ativos inteligentes e efeito memória: mantém o liso por mais tempo e deixa os fios mais alinhados e brilhantes.',
      benefits: ['Efeito memória no liso', 'Fios mais alinhados', 'Ajuda a reparar após a química'],
      howTo: 'Após o shampoo, aplique mecha a mecha, deixe agir de 5 minutos e enxágue.',
      size: '300 g', rating: 4.7, pop: 72, stock: 8
    },
    {
      // CONFIRMAR preço e estoque
      id: 'mascara-se-liberte-bonita', name: 'Máscara Se Liberte Bonita', brand: 'Belkit', line: 'capilar', cat: 'Máscaras',
      needs: ['transicao', 'cacheados', 'ressecados'],
      price: 39.90, old: 0, img: 'assets/produtos/mascara-se-liberte-bonita.webp',
      desc: 'Hidratação e maciez para cachos em transição.',
      about: 'Máscara de hidratação e maciez da linha ativadora de cachos, feita para a transição capilar: deixa as duas texturas macias e mais fáceis de definir.',
      benefits: ['Hidratação e maciez', 'Ajuda a definir os cachos', 'Para todas as curvaturas'],
      howTo: 'Após o shampoo, aplique mecha a mecha, deixe agir de 5 a 10 minutos e enxágue.',
      size: '300 g', rating: 4.8, pop: 70, stock: 11
    },

    /* ── ÓLEOS ── */
    {
      id: 'oleo-noturno', name: 'Óleo Reparador Noturno', brand: 'New Hair', line: 'capilar', cat: 'Óleos',
      needs: ['ressecados', 'frizz'],
      price: 44.90, old: 54.90, img: 'assets/produtos/oleos-newhair.jpeg',
      desc: 'Nutre enquanto você dorme e controla o frizz.',
      about: 'Tratamento noturno que nutre enquanto você dorme, controla o frizz e devolve o brilho natural dos fios. Textura leve, de rápida absorção.',
      benefits: ['Nutrição intensa durante a noite', 'Controle de frizz e pontas ressecadas', 'Textura leve, não mancha o travesseiro'],
      howTo: 'À noite, espalhe 3 a 4 gotas nas palmas e aplique do meio às pontas. Pela manhã, finalize normalmente.',
      size: '60 ml', rating: 5.0, pop: 90, stock: 4
    },

    /* ── PERFUMES CAPILARES ── */
    {
      id: 'perfume-encanto', name: 'Perfume Capilar Encanto', brand: 'New Hair', line: 'capilar', cat: 'Perfumes capilares',
      needs: ['perfume'],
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
    }
  ];

  /* linha a que uma subcategoria pertence (útil para produtos da API,
     que só trazem a categoria) */
  function lineOfCat(cat) {
    const line = LINES.find((l) => l.subs.includes(cat) || l.name === cat);
    return line ? line.id : '';
  }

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
      line: lineOfCat(apiProduct.category),
      needs: Array.isArray(apiProduct.needs) ? apiProduct.needs : [],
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
    LINES, NEEDS, lineOfCat,
    fetchRemoteProducts // ►► usado pelo catalogo.js para puxar produtos reais do banco (GET /api/products)
  };

  // vitrines já presentes no HTML acima deste <script> renderizam na hora,
  // antes do script.js/account.js, para que eles enxerguem os cards.
  renderVitrines();
  syncQueridinhos();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderVitrines);
})();