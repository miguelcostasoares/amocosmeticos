/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — CARRINHO / SACOLA
   Módulo independente. Funciona em qualquer página
   (index, catálogo...). Guarda o estado no
   localStorage e injeta o próprio drawer na página.

   COMO USAR NOS BOTÕES:
   - Qualquer <button class="pcard-add"> dentro de um
     .pcard é ligado automaticamente (lê nome, marca,
     preço e imagem do próprio card).
   - Para ligar outros botões manualmente, adicione:
       data-cart-add
       data-id / data-name / data-brand / data-price
       data-old (opcional) / data-img
   - Para abrir a sacola: data-cart-open (ou a própria
     .nav-bag / .nav-cta já são ligadas).

   AJUSTES RÁPIDOS: veja o bloco CONFIG abaixo.
   ══════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ──────────────── CONFIG ──────────────── */
  const CONFIG = {
    storeName: 'Amo Cosméticos',
    freeShippingFrom: 149,          // frete grátis (PAC) a partir de R$
    pixDiscount: 0,                 // ►► vem do backend (GET /api/settings/payment), ver loadPaymentSettings()
    paymentMethods: [],             // ►► vem do backend (GET /api/settings/payment); [] até o admin configurar
    maxInstallments: 12,            // parcelas no cartão
    minInstallment: 20,            // valor mínimo da parcela (R$)
     whatsapp: '5584981291807',      // ►► TROQUE pelo número real (DDI+DDD+numero)
    // Cupons de exemplo — troque/expanda à vontade:
    coupons: {
      AMO10:       { type: 'percent', value: 10, label: '10% de desconto' },
      BEMVINDA:    { type: 'fixed',   value: 15, label: 'R$15 de desconto', min: 80 },
      FRETEGRATIS: { type: 'ship',    value: 0,  label: 'Frete grátis' }
    }
  };

  /**
   * Busca o desconto do Pix configurado no backend (store_settings via
   * GET /api/settings/payment). Sem nenhuma configuração cadastrada
   * ainda (admin não criou a tela de Configurações), a API devolve
   * pix_discount: null e CONFIG.pixDiscount fica 0 — nada de mock.
   * Espera-se { type: 'percent', value: <0-100> } quando configurado.
   */
  async function loadPaymentSettings() {
    if (!window.AmoAPI) return;
    try {
      const data = await window.AmoAPI.getPaymentSettings();
      const pix = data && data.pix_discount;
      CONFIG.pixDiscount = (pix && pix.type === 'percent' && typeof pix.value === 'number')
        ? pix.value / 100
        : 0;
      CONFIG.paymentMethods = Array.isArray(data && data.payment_methods) ? data.payment_methods : [];
    } catch (err) {
      console.error('[cart] Falha ao buscar configurações de pagamento:', err);
      CONFIG.pixDiscount = 0;
      CONFIG.paymentMethods = [];
    }
    render();
  }

  const STORAGE_KEY = 'amo_cart_v1'; // ►► mantido só para cep/shipping/coupon locais — itens agora vêm do backend (ver load())
  const BRL = (n) => 'R$' + (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
  const $ = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ──────────────── ESTADO ──────────────── */
  // `items` agora é só um espelho em memória do que está no backend
  // (GET/POST/PUT/DELETE /api/cart) — nunca persiste no localStorage.
  // cep/shipping/coupon continuam locais (frete e cupom não mudam nesta etapa).
  let state = load();
  let cartLoaded = false;   // true depois do primeiro fetchCart() bem-sucedido

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return {
        items: [],
        coupon: (raw && raw.coupon) || null,
        cep: (raw && raw.cep) || '',
        shipping: (raw && raw.shipping) || null,   // opção escolhida
        payment: (raw && raw.payment) || 'pix'
      };
    } catch (e) {
      return { items: [], coupon: null, cep: '', shipping: null, payment: 'pix' };
    }
  }
  function save() {
    // só persiste cep/shipping/coupon/payment — itens vivem no backend
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      coupon: state.coupon, cep: state.cep, shipping: state.shipping, payment: state.payment
    }));
  }

  function getAuthToken() { return (window.AmoAuth && window.AmoAuth.getToken()) || null; }
  function isAuthed() { return !!(window.AmoAuth && window.AmoAuth.isAuthed()); }

  /** Converte um item cru de GET/POST/PUT /api/cart para o shape local {id, name, brand, price, old, img, qty}. */
  function adaptCartItem(apiItem) {
    const p = apiItem.product;
    const v = apiItem.variant;
    return {
      cartItemId: apiItem.id,          // id da LINHA (cart_items.id) — usado em PUT/DELETE
      productId: p.id,                 // id numérico do produto (para re-adicionar/montar payload)
      variantId: v ? v.id : null,
      id: p.slug,                      // mantém compat com o resto do front (links, etc.)
      name: p.name + (v ? ' — ' + v.name : ''),
      brand: p.brand,
      price: Number(v ? v.price : p.price),
      old: Number(v ? (v.old_price || 0) : (p.old_price || 0)),
      img: p.main_image_url,
      qty: apiItem.quantity
    };
  }

  /** Busca a sacola do backend e substitui state.items. Sem login, zera a sacola local. */
  async function fetchCart() {
    if (!isAuthed() || !window.AmoAPI) { state.items = []; cartLoaded = true; render(); return; }
    const token = getAuthToken();
    try {
      const rows = await window.AmoAPI.getCart(token);
      state.items = (Array.isArray(rows) ? rows : []).map(adaptCartItem);
    } catch (err) {
      console.error('[cart] Falha ao buscar a sacola da API:', err);
      state.items = [];
    } finally {
      cartLoaded = true;
      render();
    }
  }

  // login/logout: recarrega a sacola do backend (ou zera, se deslogou)
  if (window.AmoAuth && typeof window.AmoAuth.onChange === 'function') {
    window.AmoAuth.onChange(() => { fetchCart(); });
  }

  /* ──────────────── CÁLCULOS ──────────────── */
  const parsePrice = (txt) => {
    if (typeof txt === 'number') return txt;
    if (!txt) return 0;
    const n = parseFloat(String(txt).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
    return isNaN(n) ? 0 : n;
  };
  const count = () => state.items.reduce((s, i) => s + i.qty, 0);
  const subtotal = () => state.items.reduce((s, i) => s + i.price * i.qty, 0);

  function discount() {
    const c = state.coupon && CONFIG.coupons[state.coupon];
    if (!c) return 0;
    const sub = subtotal();
    if (c.min && sub < c.min) return 0;
    if (c.type === 'percent') return sub * (c.value / 100);
    if (c.type === 'fixed')   return Math.min(c.value, sub);
    return 0;
  }
  function shippingCost() {
    if (!state.shipping) return 0;
    // cupom "frete grátis" ou meta de frete grátis zeram o PAC
    const couponFree = state.coupon && CONFIG.coupons[state.coupon] && CONFIG.coupons[state.coupon].type === 'ship';
    if (couponFree) return 0;
    if (state.shipping.free) return 0;
    return state.shipping.price;
  }
  function total() {
    return Math.max(0, subtotal() - discount()) + shippingCost();
  }
  function pixTotal() { return total() * (1 - CONFIG.pixDiscount); }

  /* ──────────────── FRETE (SIMULAÇÃO) ────────────────
     MVP sem backend: estimativa client-side por região
     do CEP + peso. Troque initFreightQuote() por uma
     chamada real à API dos Correios / Melhor Envio.
     ───────────────────────────────────────────────── */
  function quoteFreight(cep) {
    const clean = String(cep).replace(/\D/g, '');
    if (clean.length !== 8) return null;

    // fator por região (1º dígito do CEP) — distância relativa a partir de SP
    const region = parseInt(clean[0], 10);
    const factorByRegion = [1.0, 1.0, 1.15, 1.25, 1.35, 1.45, 1.55, 1.6, 1.7, 1.3];
    const daysByRegion   = [2, 2, 3, 4, 5, 6, 7, 7, 8, 5];
    const f = factorByRegion[region] || 1.4;
    const baseDays = daysByRegion[region] || 6;

    const weight = Math.max(0.3, count() * 0.3);   // ~300g por item
    const sub = subtotal();

    const pacPrice = (11.9 + weight * 3.8) * f;
    const sedexPrice = (19.9 + weight * 6.2) * f;
    const freePac = sub >= CONFIG.freeShippingFrom;

    return [
      {
        id: 'pac',
        name: 'PAC — Correios',
        eta: `${baseDays + 2} a ${baseDays + 4} dias úteis`,
        price: Math.round(pacPrice * 100) / 100,
        free: freePac
      },
      {
        id: 'sedex',
        name: 'SEDEX — Correios',
        eta: `${baseDays} a ${baseDays + 1} dias úteis`,
        price: Math.round(sedexPrice * 100) / 100,
        free: false
      }
    ];
  }

  /* ──────────────── AÇÕES ──────────────── */
  /**
   * Adiciona um item à sacola. Exige login (regra 1): sem sessão,
   * guarda a intenção e abre o modal de login (auth.js) — a adição
   * de verdade só acontece depois do login, com os mesmos argumentos.
   * `prod.productId` é o id NUMÉRICO do produto no banco (obrigatório
   * — vem de data-cart-id nos cards; ver wireAddButtons).
   */
  function addItem(prod, fromEl) {
    if (!prod || prod.productId == null) {
      console.error('[cart] addItem chamado sem productId numérico — produto não será adicionado.', prod);
      return;
    }

    if (!isAuthed()) {
      if (window.AmoAuth) {
        window.AmoAuth.requireAuth(() => addItem(prod, fromEl), {
          key: 'cart-add-' + prod.productId + (prod.variantId ? '-' + prod.variantId : ''),
          reason: 'Entre na sua conta para adicionar produtos à sacola.'
        });
      }
      return;
    }

    const token = getAuthToken();
    const quantity = Math.max(1, Math.min(99, parseInt(prod.quantity, 10) || 1));
    window.AmoAPI.addCartItem({ product_id: prod.productId, variant_id: prod.variantId || null, quantity }, token)
      .then(() => fetchCart())
      .then(() => {
        bumpBag();
        if (fromEl && !prefersReduced) flyToBag(fromEl);
        toast(prod.name);
      })
      .catch((err) => {
        console.error('[cart] Falha ao adicionar item na sacola:', err);
        if (err && err.status === 401 && window.AmoAuth) {
          window.AmoAuth.logout();
          window.AmoAuth.openLogin({ reason: 'Sua sessão expirou. Entre novamente.' });
        }
      });
  }

  function setQty(cartItemId, qty) {
    const it = state.items.find((i) => i.cartItemId === cartItemId);
    if (!it) return;
    if (qty <= 0) return removeItem(cartItemId);

    const token = getAuthToken();
    if (!token) return;
    // otimista: atualiza a UI na hora, sincroniza com o backend depois
    it.qty = qty;
    render(); bumpBag();
    window.AmoAPI.updateCartItem(cartItemId, qty, token)
      .catch((err) => {
        console.error('[cart] Falha ao atualizar quantidade:', err);
        fetchCart(); // desfaz o otimismo, volta ao estado real do backend
      });
  }

  function removeItem(cartItemId) {
    const row = $(`.cart-item[data-cart-item-id="${cssEsc(cartItemId)}"]`);
    if (row && !prefersReduced) {
      row.classList.add('is-leaving');
      setTimeout(() => commitRemove(cartItemId), 300);
    } else commitRemove(cartItemId);
  }

  function commitRemove(cartItemId) {
    const token = getAuthToken();
    if (!token) return;
    window.AmoAPI.removeCartItem(cartItemId, token)
      .then(() => {
        state.items = state.items.filter((i) => i.cartItemId !== cartItemId);
        if (!state.items.length) { state.shipping = null; }
        render(); bumpBag();
      })
      .catch((err) => console.error('[cart] Falha ao remover item da sacola:', err));
  }
  function applyCoupon(code) {
    const key = String(code).trim().toUpperCase();
    const c = CONFIG.coupons[key];
    const hint = $('#cartCouponHint');
    if (!c) { setHint(hint, 'Cupom inválido ou expirado.', 'error'); return { ok: false, msg: 'Cupom inválido ou expirado.' }; }
    if (c.min && subtotal() < c.min) {
      const m = `Válido em compras acima de ${BRL(c.min)}.`;
      setHint(hint, m, 'error'); return { ok: false, msg: m };
    }
    state.coupon = key; save(); render();
    return { ok: true };
  }
  function removeCoupon() { state.coupon = null; save(); render(); }

  function chooseShipping(opt) { state.shipping = opt; save(); render(); }
  function choosePayment(p) { state.payment = p; save(); render(); }

  /* ──────────────── CHECKOUT ────────────────
     A finalização completa (dados, endereço, frete, pagamento,
     faturamento e resumo) acontece na página "Finalizar compra"
     (js/checkout.js). A sacola apenas encaminha para lá. */

  /* Prosseguir: a sacola é apenas a revisão inicial. A finalização (dados,
     endereço, frete, pagamento, faturamento e resumo) acontece na página
     "Finalizar compra". Exige login antes de continuar, preservando a sacola. */
  function proceedToCheckout() {
    if (!state.items.length) return;
    const go = () => { window.location.href = '/finalizar-compra.html'; };
    if (window.AmoAuth && typeof window.AmoAuth.requireAuth === 'function') {
      window.AmoAuth.requireAuth(go, {
        key: 'checkout',
        reason: 'Entre na sua conta para finalizar a compra com segurança.'
      });
    } else {
      go();
    }
  }

  /* Fotografia do estado + totais, para a página de checkout ler sem
     duplicar a regra de cálculo. */
  function snapshot() {
    return {
      items: state.items.map((i) => Object.assign({}, i)),
      coupon: state.coupon,
      couponLabel: (state.coupon && CONFIG.coupons[state.coupon]) ? CONFIG.coupons[state.coupon].label : '',
      cep: state.cep,
      shipping: state.shipping ? Object.assign({}, state.shipping) : null,
      payment: state.payment,
      count: count(),
      subtotal: subtotal(),
      discount: discount(),
      shippingCost: shippingCost(),
      total: total(),
      pixTotal: pixTotal(),
      config: {
        pixDiscount: CONFIG.pixDiscount,
        maxInstallments: CONFIG.maxInstallments,
        minInstallment: CONFIG.minInstallment,
        freeShippingFrom: CONFIG.freeShippingFrom,
        whatsapp: CONFIG.whatsapp
      }
    };
  }

  /* ──────────────── RENDER ──────────────── */
  function render() {
    const cart = $('#amoCart');
    if (!cart) return;

    const n = count();
    cart.classList.toggle('is-empty', n === 0);

    // contador do cabeçalho do drawer
    const hc = $('#cartHeadCount'); if (hc) hc.textContent = n + (n === 1 ? ' item' : ' itens');

    // lista de itens
    const list = $('#cartItems');
    if (list) {
      list.innerHTML = state.items.map((i) => `
        <div class="cart-item" data-cart-item-id="${escAttr(i.cartItemId)}">
          <div class="cart-item-media"><img src="${escAttr(i.img)}" alt="${escAttr(i.name)}"></div>
          <div class="cart-item-info">
            ${i.brand ? `<span class="cart-item-brand">${escHtml(i.brand)}</span>` : ''}
            <span class="cart-item-name">${escHtml(i.name)}</span>
            <span class="cart-item-price">${BRL(i.price)}${i.old && i.old > i.price ? `<s>${BRL(i.old)}</s>` : ''}</span>
          </div>
          <div class="cart-item-right">
            <button class="cart-item-remove" data-remove="${escAttr(i.cartItemId)}" aria-label="Remover ${escAttr(i.name)}">
              <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
            <div class="cart-qty">
              <button data-dec="${escAttr(i.cartItemId)}" aria-label="Diminuir">−</button>
              <span>${i.qty}</span>
              <button data-inc="${escAttr(i.cartItemId)}" aria-label="Aumentar">+</button>
            </div>
          </div>
        </div>`).join('');
    }

    // barra de frete grátis
    const sub = subtotal();
    const remaining = Math.max(0, CONFIG.freeShippingFrom - sub);
    const fbText = $('#cartFreebarText');
    const fbFill = $('#cartFreebarFill');
    if (fbText && fbFill) {
      if (remaining > 0) fbText.innerHTML = `Faltam <b>${BRL(remaining)}</b> para o frete grátis 🚚`;
      else fbText.innerHTML = `🎉 Você ganhou <b>frete grátis</b> no PAC!`;
      fbFill.style.width = Math.min(100, (sub / CONFIG.freeShippingFrom) * 100) + '%';
    }

    // frete: opções
    renderShipping();

    // cupom
    const tag = $('#cartCouponTag');
    if (tag) {
      const c = state.coupon && CONFIG.coupons[state.coupon];
      tag.classList.toggle('is-on', !!c);
      if (c) {
        $('#cartCouponCode').textContent = state.coupon;
        $('#cartCouponLabel').textContent = c.label;
      }
    }

    // pagamento (seleção + parcelas)
    $$('.cart-pay-opt').forEach((o) => o.classList.toggle('is-selected', o.dataset.pay === state.payment));
    const r = $(`.cart-pay-opt input[value="${state.payment}"]`); if (r) r.checked = true;
    const inst = $('#cartInstallments');
    if (inst) {
      const t = total();
      const maxP = Math.max(1, Math.min(CONFIG.maxInstallments, Math.floor(t / CONFIG.minInstallment) || 1));
      inst.textContent = t > 0 ? `em até ${maxP}x de ${BRL(t / maxP)} sem juros` : 'parcele em até 12x';
    }
    const pixNote = $('#cartPixNote');
    if (pixNote) pixNote.innerHTML = `<b>-${(CONFIG.pixDiscount * 100).toFixed(0)}%</b> à vista`;

    // resumo
    setText('#cartSubtotal', BRL(sub));
    const dRow = $('#cartDiscountRow');
    if (dRow) {
      const d = discount();
      dRow.style.display = d > 0 ? 'flex' : 'none';
      setText('#cartDiscount', '-' + BRL(d));
    }
    const shRow = $('#cartShippingRow');
    if (shRow) {
      shRow.style.display = state.shipping ? 'flex' : 'none';
      setText('#cartShipping', shippingCost() === 0 ? 'Grátis' : BRL(shippingCost()));
    }
    setText('#cartTotal', BRL(total()));
    const pixLine = $('#cartPixLine');
    if (pixLine) {
      pixLine.style.display = state.payment === 'pix' && total() > 0 ? 'block' : 'none';
      pixLine.textContent = `ou ${BRL(pixTotal())} no Pix`;
    }

    // navbar: contador + trava
    syncBag(n);
    save();

    // avisa outras telas (ex.: página de checkout) que a sacola mudou
    try { document.dispatchEvent(new CustomEvent('amo:cart', { detail: snapshot() })); } catch (e) { /* noop */ }
  }

  function renderShipping() {
    const box = $('#cartShipOptions');
    if (!box) return;
    const opts = state.cep ? quoteFreight(state.cep) : null;
    if (!opts) { box.innerHTML = ''; return; }
    // revalida a opção escolhida com os preços atuais
    if (state.shipping) {
      const match = opts.find((o) => o.id === state.shipping.id);
      state.shipping = match || null;
    }
    box.innerHTML = opts.map((o) => `
      <label class="cart-ship-opt ${state.shipping && state.shipping.id === o.id ? 'is-selected' : ''}">
        <input type="radio" name="amoShip" value="${o.id}" ${state.shipping && state.shipping.id === o.id ? 'checked' : ''}>
        <span class="cart-ship-opt-info">
          <span class="cart-ship-opt-name">${o.name}</span>
          <span class="cart-ship-opt-eta">${o.eta}</span>
        </span>
        <span class="cart-ship-opt-price ${o.free ? 'is-free' : ''}">${o.free ? 'Grátis' : BRL(o.price)}</span>
      </label>`).join('');
    box.dataset.opts = JSON.stringify(opts);
  }

  /* ──────────────── NAVBAR (contador + trava + anim) ──────────────── */
  function syncBag(n) {
    const badge = $('.nav-bag-count');
    const bag = $('.nav-bag');
    if (badge) {
      badge.textContent = n;
      badge.classList.toggle('is-zero', n === 0);
    }
    // TRAVA: body.cart-has-items faz a navbar não sumir ao rolar
    document.body.classList.toggle('cart-has-items', n > 0);
    if (bag) bag.setAttribute('aria-label', n > 0 ? `Sacola — ${n} ${n === 1 ? 'item' : 'itens'}` : 'Sacola');
  }
  function bumpBag() {
    const badge = $('.nav-bag-count');
    const bag = $('.nav-bag');
    if (!badge || prefersReduced) return;
    badge.classList.remove('is-bump'); void badge.offsetWidth; badge.classList.add('is-bump');
    if (bag) { bag.classList.remove('is-bump'); void bag.offsetWidth; bag.classList.add('is-bump'); }
    setTimeout(() => { badge.classList.remove('is-bump'); if (bag) bag.classList.remove('is-bump'); }, 500);
  }

  /* "voo" da imagem do produto até a sacola */
  function flyToBag(fromEl) {
    const bag = $('.nav-bag');
    const img = fromEl.closest('.pcard, .cat-prod, article, .fav')?.querySelector('img');
    if (!bag || !img) return;
    const s = img.getBoundingClientRect();
    const t = bag.getBoundingClientRect();
    const fly = img.cloneNode();
    fly.className = 'cart-fly';
    fly.style.left = s.left + 'px'; fly.style.top = s.top + 'px';
    fly.style.width = s.width + 'px'; fly.style.height = s.height + 'px';
    document.body.appendChild(fly);
    requestAnimationFrame(() => {
      fly.style.transform = `translate(${t.left - s.left + 10}px, ${t.top - s.top + 6}px) scale(0.12)`;
      fly.style.opacity = '0.2';
      fly.style.width = s.width + 'px'; fly.style.height = s.height + 'px';
    });
    setTimeout(() => fly.remove(), 800);
  }

  /* ──────────────── TOAST ──────────────── */
  let toastTimer = null;
  function toast(name) {
    const t = $('#cartToast');
    if (!t) return;
    $('#cartToastName').textContent = name;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), 3200);
  }

  /* ──────────────── ABRIR / FECHAR ──────────────── */
  function open() {
    $('#amoCart').classList.add('is-open');
    $('#amoCartOverlay').classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }
  function close() {
    $('#amoCart').classList.remove('is-open');
    $('#amoCartOverlay').classList.remove('is-open');
    document.body.style.overflow = '';
  }

  /* ──────────────── DOM DO DRAWER ──────────────── */
  function buildDOM() {
    if ($('#amoCart')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="cart-overlay" id="amoCartOverlay"></div>
      <aside class="cart cart-drawer" id="amoCart" role="dialog" aria-modal="true" aria-label="Sacola de compras">
        <header class="cart-head">
          <div class="cart-head-title">
            <svg viewBox="0 0 24 24"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            Sua sacola
            <span class="cart-head-count" id="cartHeadCount">0 itens</span>
          </div>
          <button class="cart-close" id="cartClose" aria-label="Fechar sacola">
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </header>

        <div class="cart-freebar">
          <p class="cart-freebar-text" id="cartFreebarText"></p>
          <div class="cart-freebar-track"><span class="cart-freebar-fill" id="cartFreebarFill"></span></div>
        </div>

        <div class="cart-body">
          <!-- vazio -->
          <div class="cart-empty">
            <svg viewBox="0 0 24 24"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            <h3>Sua sacola está vazia</h3>
            <p>Que tal dar uma olhada nos nossos queridinhos? Tem beleza esperando por você 💜</p>
            <button class="cart-empty-btn" id="cartEmptyBtn">Ver produtos</button>
          </div>

          <!-- itens -->
          <div id="cartItems"></div>

          <!-- FRETE -->
          <div class="cart-block">
            <div class="cart-block-title">
              <svg viewBox="0 0 24 24"><path d="M3 7h11v8H3z"/><path d="M14 10h4l3 3v2h-7z"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17.5" cy="17.5" r="1.6"/></svg>
              Calcular frete e prazo
            </div>
            <div class="cart-inline">
              <input type="text" id="cartCep" inputmode="numeric" maxlength="9" placeholder="Seu CEP (ex: 01001-000)" autocomplete="postal-code">
              <button id="cartCepBtn" type="button">Calcular</button>
            </div>
            <p class="cart-hint" id="cartCepHint">Não sabe seu CEP? <a href="https://buscacepinter.correios.com.br/" target="_blank" rel="noopener">Consultar</a></p>
            <div class="cart-ship-options" id="cartShipOptions"></div>
          </div>

          <!-- Cupom movido para a página de checkout (resumo do pedido) -->

          <!-- A forma de pagamento foi movida para a página "Finalizar compra".
               A sacola agora é só a revisão inicial dos produtos. -->
        </div>

        <!-- RODAPÉ -->
        <footer class="cart-foot">
          <div class="cart-summary">
            <div class="cart-summary-row"><span>Subtotal</span><span id="cartSubtotal">R$0,00</span></div>
            <div class="cart-summary-row is-discount" id="cartDiscountRow" style="display:none"><span>Desconto</span><span id="cartDiscount">-R$0,00</span></div>
            <div class="cart-summary-row" id="cartShippingRow" style="display:none"><span>Frete</span><span id="cartShipping">—</span></div>
            <div class="cart-summary-row is-total"><span>Total estimado</span><b id="cartTotal">R$0,00</b></div>
          </div>
          <p class="cart-summary-pix" id="cartPixLine" style="display:none"></p>
          <button class="cart-checkout" id="cartCheckout" type="button">
            Prosseguir com a compra
            <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>
          </button>
          <p class="cart-foot-note">Você revisa pagamento, entrega e dados na próxima etapa.</p>
          <div class="cart-foot-safe">
            <svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>
            Ambiente 100% seguro · Pix, cartão e boleto
          </div>
        </footer>
      </aside>

      <!-- TOAST -->
      <div class="cart-toast" id="cartToast" role="status" aria-live="polite">
        <span class="cart-toast-ico"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg></span>
        <span class="cart-toast-text"><b id="cartToastName">Produto</b> adicionado à sacola</span>
        <button class="cart-toast-link" id="cartToastOpen">Ver sacola</button>
      </div>`;
    document.body.appendChild(wrap);
  }

  /* ──────────────── EVENTOS ──────────────── */
  function bindEvents() {
    // abrir pela sacola / CTA "Comprar" da navbar / qualquer [data-cart-open]
    $$('.nav-bag, .nav-cta, [data-cart-open]').forEach((b) =>
      b.addEventListener('click', (e) => { e.preventDefault(); open(); }));

    $('#amoCartOverlay').addEventListener('click', close);
    $('#cartClose').addEventListener('click', close);
    $('#cartEmptyBtn').addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

    // delegação dentro do drawer (itens, cupom etc.)
    $('#amoCart').addEventListener('click', (e) => {
      const inc = e.target.closest('[data-inc]');
      const dec = e.target.closest('[data-dec]');
      const rm  = e.target.closest('[data-remove]');
      if (inc) { const id = Number(inc.dataset.inc); const it = state.items.find((i) => i.cartItemId === id); if (it) setQty(it.cartItemId, it.qty + 1); }
      if (dec) { const id = Number(dec.dataset.dec); const it = state.items.find((i) => i.cartItemId === id); if (it) setQty(it.cartItemId, it.qty - 1); }
      if (rm)  removeItem(Number(rm.dataset.remove));
    });

    // frete
    const cep = $('#cartCep');
    cep.addEventListener('input', () => {
      let v = cep.value.replace(/\D/g, '').slice(0, 8);
      if (v.length > 5) v = v.slice(0, 5) + '-' + v.slice(5);
      cep.value = v;
    });
    $('#cartCepBtn').addEventListener('click', () => {
      const clean = cep.value.replace(/\D/g, '');
      const hint = $('#cartCepHint');
      if (clean.length !== 8) { setHint(hint, 'Digite um CEP válido com 8 dígitos.', 'error'); return; }
      state.cep = cep.value;
      // seleciona a opção mais barata por padrão
      const opts = quoteFreight(state.cep);
      state.shipping = opts ? opts.reduce((a, b) => (shipPriceVal(a) <= shipPriceVal(b) ? a : b)) : null;
      setHint(hint, 'Fretes calculados para o seu CEP ✓', 'ok');
      save(); render();
    });
    cep.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#cartCepBtn').click(); });

    // escolher frete
    $('#cartShipOptions').addEventListener('change', (e) => {
      const r = e.target.closest('input[name="amoShip"]');
      if (!r) return;
      const opts = JSON.parse($('#cartShipOptions').dataset.opts || '[]');
      const opt = opts.find((o) => o.id === r.value);
      if (opt) chooseShipping(opt);
    });

    // cupom — movido para o checkout; mantém binding apenas se os elementos existirem
    const coupon = $('#cartCoupon');
    if (coupon) {
      const couponBtn = $('#cartCouponBtn');
      if (couponBtn) couponBtn.addEventListener('click', () => coupon.value.trim() && applyCoupon(coupon.value));
      coupon.addEventListener('keydown', (e) => { if (e.key === 'Enter' && couponBtn) couponBtn.click(); });
    }
    const couponRemove = $('#cartCouponRemove');
    if (couponRemove) couponRemove.addEventListener('click', removeCoupon);

    // pagamento
    $$('.cart-pay-opt').forEach((o) => o.addEventListener('click', () => choosePayment(o.dataset.pay)));

    // prosseguir: a sacola é só revisão; a finalização acontece na página própria
    $('#cartCheckout').addEventListener('click', proceedToCheckout);

    // toast
    $('#cartToastOpen').addEventListener('click', () => { $('#cartToast').classList.remove('is-on'); open(); });

    // preenche CEP salvo
    if (state.cep) cep.value = state.cep;

    wireAddButtons();
  }

  /* liga TODOS os botões de "adicionar à sacola" da página.
     Todo caminho agora exige um id NUMÉRICO do produto (productId),
     lido de data-cart-id (preenchido pelos cards com p.dbId — ver
     produtos.js/catalogo.js). Sem esse id, o clique não adiciona nada
     (ver addItem) — nunca inventamos um id a partir do slug/nome. */
  function wireAddButtons() {
    // 1) botões .pcard-add dentro de um .pcard (home + afins)
    $$('.pcard-add').forEach((btn) => {
      if (btn.dataset.cartBound) return;
      btn.dataset.cartBound = '1';
      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        const card = btn.closest('.pcard');
        if (!card) return;
        const productId = btn.dataset.cartId ? Number(btn.dataset.cartId) : null;
        addItem({
          productId,
          name:  text('.pcard-name', card),
          brand: text('.pcard-brand', card),
          price: text('.pcard-price .now', card),
          old:   text('.pcard-price .old', card),
          img:   attr('img', 'src', card)
        }, btn);
      });
    });

    // 2) botão "Comprar agora" dos Queridinhos (.fav-cta)
    $$('.fav-cta').forEach((btn) => {
      if (btn.dataset.cartBound) return;
      btn.dataset.cartBound = '1';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const root = document;
        // Queridinhos (favStage, em script.js) precisa expor o id numérico
        // do produto em destaque — ver ajuste pendente em favLink/favCta.
        const productId = btn.dataset.cartId ? Number(btn.dataset.cartId) : null;
        addItem({
          productId,
          name:  text('#favName', root),
          brand: text('#favBrand', root),
          price: text('#favNow', root),
          old:   text('#favOld', root),
          img:   attr('#favImg', 'src', root)
        }, btn);
      });
    });

    // 3) botões manuais [data-cart-add] (ex.: .combo-add em produtos.js)
    $$('[data-cart-add]').forEach((btn) => {
      if (btn.dataset.cartBound) return;
      btn.dataset.cartBound = '1';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const productId = btn.dataset.cartId ? Number(btn.dataset.cartId) : null;
        addItem({
          productId, name: btn.dataset.name, brand: btn.dataset.brand,
          price: btn.dataset.price, old: btn.dataset.old, img: btn.dataset.img
        }, btn);
      });
    });
  }

  /* ──────────────── HELPERS ──────────────── */
  function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''); }
  function text(sel, ctx) { const el = $(sel, ctx); return el ? el.textContent.trim() : ''; }
  function attr(sel, a, ctx) { const el = $(sel, ctx); return el ? el.getAttribute(a) : ''; }
  function setText(sel, v) { const el = $(sel); if (el) el.textContent = v; }
  function setHint(el, msg, kind) { if (!el) return; el.textContent = msg; el.classList.toggle('is-error', kind === 'error'); el.classList.toggle('is-ok', kind === 'ok'); }
  function shipPriceVal(o) { return o.free ? 0 : o.price; }
  function escHtml(s) { return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function escAttr(s) { return escHtml(s); }
  function cssEsc(s) { return String(s).replace(/"/g, '\\"'); }

  /* ──────────────── API PÚBLICA ──────────────── */
  window.AmoCart = {
    add: addItem, open, close, count, wire: wireAddButtons, state: () => state,
    // usados pela página "Finalizar compra" (js/checkout.js):
    snapshot,
    setQty,
    remove: removeItem,
    applyCoupon,
    removeCoupon,
    quoteFreight,
    chooseShipping,
    choosePayment,
    format: BRL
  };

  /* ──────────────── BOOT ──────────────── */
  function init() {
    buildDOM();
    bindEvents();
    render();          // primeiro desenho: sacola vazia (cartLoaded ainda false)
    fetchCart();        // busca a sacola real do backend (ou zera, se visitante)
    loadPaymentSettings(); // busca o desconto do Pix configurado (ou 0, se nada configurado)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();