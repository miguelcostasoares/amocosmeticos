/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — PÁGINA "FINALIZAR COMPRA" (checkout)

   Fluxo completo de finalização, separado da sacola (que agora é só a
   revisão inicial). Etapas: revisão dos produtos, dados do cliente,
   endereço de entrega, cálculo e forma de frete, forma de pagamento,
   faturamento e resumo final com "Confirmar pedido".

   • Exige login (js/auth.js). A sacola é lida de window.AmoCart, que
     persiste no localStorage — nada se perde ao navegar ou logar.
   • Pagamento e emissão fiscal ficam preparados para integração futura
     (gateway/backend). NÃO há pagamento fictício: confirmar o pedido
     registra a solicitação e segue para o WhatsApp da loja, como no
     fluxo atual do site.

   Carregar DEPOIS de auth.js, cart.js e account.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  // Resolvido no boot (start): assim o módulo funciona mesmo se o script for
  // carregado antes de o #checkoutRoot existir (ex.: tag no <head> ou sem defer).
  let root = null;

  const PROFILE_KEY = 'amo_user_v1';
  const ADDRESS_KEY = 'amo_addresses_v1';
  const CO_KEY      = 'amo_checkout_v1';

  const $  = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[m]));

  function read(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* noop */ } }

  const BRL = (window.AmoCart && window.AmoCart.format) ||
    ((n) => 'R$' + (Math.round(n * 100) / 100).toFixed(2).replace('.', ','));

  const getProfile   = () => Object.assign({ name:'', email:'', phone:'', cpf:'' }, read(PROFILE_KEY, {}) || {});
  const getAddresses = () => (Array.isArray(read(ADDRESS_KEY, [])) ? read(ADDRESS_KEY, []) : []);

  /* estado da finalização (persistido entre recarregamentos) */
  let co = Object.assign(
    { addressId: null, delivery: null, payment: 'pix', billingSame: true },
    read(CO_KEY, {}) || {}
  );
  function saveCo() { write(CO_KEY, co); }

  function isAuthed() { return !!(window.AmoAuth && window.AmoAuth.isAuthed()); }
  function snap() { return (window.AmoCart && window.AmoCart.snapshot) ? window.AmoCart.snapshot() : null; }

  /* máscaras */
  const maskCep = (v) => String(v).replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
  const maskPhone = (v) => {
    v = String(v).replace(/\D/g, '').slice(0, 11);
    return v.length <= 10
      ? v.replace(/(\d{0,2})(\d{0,4})(\d{0,4}).*/, (m,a,b,c)=>[a&&'('+a+')',b,c&&'-'+c].filter(Boolean).join(' ').trim())
      : v.replace(/(\d{2})(\d{5})(\d{0,4}).*/, '($1) $2-$3');
  };
  const maskCpf = (v) => String(v).replace(/\D/g, '').slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');

  /* ════════════ estados de borda ════════════ */
  function renderGate() {
    root.innerHTML =
      '<div class="co-notice"><h2>Entre para finalizar</h2>' +
      '<p>Você precisa estar logada para concluir a compra. Seus produtos continuam salvos na sacola.</p>' +
      '<button type="button" class="co-btn" id="coGateBtn">Entrar ou criar conta</button></div>';
    const b = $('#coGateBtn');
    if (b) b.addEventListener('click', () => window.AmoAuth && window.AmoAuth.openLogin({ reason: 'Entre para finalizar sua compra.' }));
  }

  function renderEmpty() {
    root.innerHTML =
      '<div class="co-notice"><h2>Sua sacola está vazia</h2>' +
      '<p>Adicione produtos antes de finalizar a compra.</p>' +
      '<a class="co-btn" href="/catalogo.html">Ver produtos</a></div>';
  }

  /* ════════════ render principal ════════════ */
  function renderAll() {
    if (!isAuthed()) { renderGate(); return; }
    const s = snap();
    if (!s || !s.items.length) { renderEmpty(); return; }

    const p = getProfile();
    // escolhe endereço padrão se nada selecionado
    const addrs = getAddresses();
    if (!co.addressId && addrs.length) {
      const def = addrs.find((a) => a.isDefault) || addrs[0];
      co.addressId = def.id;
    }

    root.innerHTML =
      '<div class="checkout-main">' +
        stepReview() +
        stepCustomer(p) +
        stepAddress() +
        stepFrete() +
        stepPayment() +
        stepBilling(p) +
      '</div>' +
      '<aside class="checkout-aside">' +
        '<div class="co-summary" id="coSummary"></div>' +
      '</aside>';

    fillReview();
    fillFrete();
    fillSummary();
    wire();
  }

  /* ──────── A. revisão dos produtos ──────── */
  function stepReview() {
    return step('1', 'Revisão dos produtos', '<div id="coReview"></div>');
  }
  function fillReview() {
    const host = $('#coReview'); if (!host) return;
    const s = snap();
    host.innerHTML = s.items.map((i) => (
      '<div class="co-item" data-id="' + esc(i.id) + '">' +
        '<span class="co-item-thumb"><img src="' + esc(i.img || '') + '" alt="' + esc(i.name) + '" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>' +
        '<div class="co-item-info">' +
          (i.brand ? '<span class="co-item-brand">' + esc(i.brand) + '</span>' : '') +
          '<span class="co-item-name">' + esc(i.name) + '</span>' +
          '<span class="co-item-price">' + BRL(i.price) + '</span>' +
        '</div>' +
        '<div class="co-item-right">' +
          '<div class="co-qty">' +
            '<button type="button" data-dec="' + esc(i.id) + '" aria-label="Diminuir">−</button>' +
            '<span>' + i.qty + '</span>' +
            '<button type="button" data-inc="' + esc(i.id) + '" aria-label="Aumentar">+</button>' +
          '</div>' +
          '<button type="button" class="co-item-remove" data-remove="' + esc(i.id) + '">Remover</button>' +
        '</div>' +
      '</div>'
    )).join('');
  }

  /* ──────── B. dados do cliente ──────── */
  function stepCustomer(p) {
    return step('2', 'Dados do cliente',
      '<form class="co-form" id="coCustomer">' +
        field('Nome completo', 'name', 'text', p.name, { autocomplete: 'name' }) +
        '<div class="co-row-2">' +
          field('E-mail', 'email', 'email', p.email, { autocomplete: 'email' }) +
          field('Telefone', 'phone', 'tel', p.phone, { placeholder: '(00) 00000-0000' }) +
        '</div>' +
        field('CPF', 'cpf', 'text', p.cpf, { placeholder: '000.000.000-00' }) +
        '<p class="co-note">Seus dados vêm do seu perfil — revise ou atualize se precisar.</p>' +
      '</form>');
  }

  /* ──────── C. endereço de entrega ──────── */
  function stepAddress() {
    return step('3', 'Endereço de entrega', '<div id="coAddr"></div>');
  }
  function fillAddress() {
    const host = $('#coAddr'); if (!host) return;
    const addrs = getAddresses();
    if (co.addressId === 'new' || !addrs.length) {
      host.innerHTML = addrForm(co.addressId === 'new' && addrs.length);
      bindAddrForm();
      return;
    }
    host.innerHTML =
      '<div class="co-addr-list">' + addrs.map((a) => {
        const l1 = [a.street, a.number].filter(Boolean).join(', ');
        const l2 = [a.district, a.city && (a.city + (a.uf ? '/' + a.uf : ''))].filter(Boolean).join(' · ');
        return '<label class="co-addr' + (a.id === co.addressId ? ' is-selected' : '') + '">' +
          '<input type="radio" name="coAddr" value="' + esc(a.id) + '"' + (a.id === co.addressId ? ' checked' : '') + '>' +
          '<span class="co-addr-body"><b>' + esc(a.label || 'Endereço') + (a.isDefault ? ' · principal' : '') + '</b>' +
          '<span>' + esc(l1) + (a.complement ? ' — ' + esc(a.complement) : '') + '</span>' +
          '<span>' + esc(l2) + (a.cep ? ' · CEP ' + esc(a.cep) : '') + '</span></span>' +
        '</label>';
      }).join('') + '</div>' +
      '<button type="button" class="co-link" id="coAddrNew">+ Adicionar novo endereço</button>';

    $$('input[name="coAddr"]', host).forEach((r) => r.addEventListener('change', () => {
      co.addressId = r.value; saveCo(); fillAddress(); syncCepFromAddress(); fillFrete(); fillSummary();
    }));
    const nb = $('#coAddrNew', host);
    if (nb) nb.addEventListener('click', () => { co.addressId = 'new'; saveCo(); fillAddress(); });
  }

  function addrForm(hasCancel) {
    return '<form class="co-form" id="coAddrForm">' +
      field('Identificação (ex.: Casa)', 'label', 'text', '', { placeholder: 'Casa', required: false }) +
      '<div class="co-row-2">' +
        field('CEP', 'cep', 'text', '', { placeholder: '00000-000' }) +
        field('Número', 'number', 'text', '', { placeholder: '123' }) +
      '</div>' +
      field('Endereço', 'street', 'text', '', { placeholder: 'Rua das Flores' }) +
      '<div class="co-row-2">' +
        field('Complemento', 'complement', 'text', '', { required: false, placeholder: 'Apto 101' }) +
        field('Bairro', 'district', 'text', '', { placeholder: 'Centro' }) +
      '</div>' +
      '<div class="co-row-2">' +
        field('Cidade', 'city', 'text', '', { placeholder: 'Florianópolis' }) +
        field('UF', 'uf', 'text', '', { placeholder: 'SC' }) +
      '</div>' +
      '<label class="co-check"><input type="checkbox" name="isDefault"> Definir como endereço principal</label>' +
      '<p class="co-msg" id="coAddrMsg" hidden></p>' +
      '<div class="co-form-actions">' +
        (hasCancel ? '<button type="button" class="co-btn-ghost" id="coAddrCancel">Cancelar</button>' : '') +
        '<button type="submit" class="co-btn">Salvar endereço</button>' +
      '</div>' +
    '</form>';
  }

  function bindAddrForm() {
    const f = $('#coAddrForm'); if (!f) return;
    bindMask(f.querySelector('[name="cep"]'), maskCep);
    const cancel = $('#coAddrCancel');
    if (cancel) cancel.addEventListener('click', () => {
      const addrs = getAddresses();
      co.addressId = (addrs[0] && addrs[0].id) || null; saveCo(); fillAddress();
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = {
        id: 'addr-' + Date.now().toString(36),
        label: f.label.value.trim() || 'Endereço',
        cep: f.cep.value.trim(), street: f.street.value.trim(), number: f.number.value.trim(),
        complement: f.complement.value.trim(), district: f.district.value.trim(),
        city: f.city.value.trim(), uf: f.uf.value.trim().toUpperCase().slice(0, 2),
        isDefault: f.isDefault.checked
      };
      if (!data.cep || !data.street || !data.number) {
        const m = $('#coAddrMsg'); if (m) { m.hidden = false; m.textContent = 'Preencha CEP, endereço e número.'; m.className = 'co-msg is-error'; }
        return;
      }
      let list = getAddresses();
      list.push(data);
      if (data.isDefault || list.length === 1) list = list.map((a) => Object.assign({}, a, { isDefault: a.id === data.id }));
      write(ADDRESS_KEY, list);
      co.addressId = data.id; saveCo();
      fillAddress(); syncCepFromAddress(); fillFrete(); fillSummary();
    });
  }

  function currentAddress() {
    return getAddresses().find((a) => a.id === co.addressId) || null;
  }
  /* alimenta a sacola com o CEP do endereço, para o cálculo do frete */
  function syncCepFromAddress() {
    const a = currentAddress();
    const cepInput = $('#coCep');
    if (a && a.cep && cepInput) cepInput.value = a.cep;
  }

  /* ──────── D. cálculo do frete ──────── */
  function stepFrete() {
    const a = currentAddress();
    const cep = (a && a.cep) || (co.cep || '');
    return step('4', 'Cálculo do frete',
      '<div class="co-cep-row">' +
        '<input type="text" id="coCep" inputmode="numeric" maxlength="9" placeholder="CEP de entrega" value="' + esc(cep) + '">' +
        '<button type="button" class="co-btn-ghost" id="coCepBtn">Calcular</button>' +
      '</div>' +
      '<p class="co-note" id="coFreteHint">Informe o CEP para ver prazos e valores de entrega.</p>' +
      '<div class="co-frete-opts" id="coFreteOpts"></div>');
  }
  function fillFrete() {
    const host = $('#coFreteOpts'); if (!host) return;
    const a = currentAddress();
    const cep = (a && a.cep) || co.cep || '';
    const opts = (window.AmoCart && window.AmoCart.quoteFreight) ? window.AmoCart.quoteFreight(cep) : null;
    if (!opts) { host.innerHTML = ''; return; }
    host.innerHTML = opts.map((o) => (
      '<label class="co-frete' + (co.delivery && co.delivery.id === o.id ? ' is-selected' : '') + '">' +
        '<input type="radio" name="coFrete" value="' + o.id + '"' + (co.delivery && co.delivery.id === o.id ? ' checked' : '') + '>' +
        '<span class="co-frete-info"><b>' + esc(o.name) + '</b><span>' + esc(o.eta) + '</span></span>' +
        '<span class="co-frete-price' + (o.free ? ' is-free' : '') + '">' + (o.free ? 'Grátis' : BRL(o.price)) + '</span>' +
      '</label>'
    )).join('');
    host.dataset.opts = JSON.stringify(opts);
    $$('input[name="coFrete"]', host).forEach((r) => r.addEventListener('change', () => {
      const list = JSON.parse(host.dataset.opts || '[]');
      co.delivery = list.find((o) => o.id === r.value) || null;
      if (window.AmoCart && window.AmoCart.chooseShipping && co.delivery) window.AmoCart.chooseShipping(co.delivery);
      saveCo(); fillFrete(); fillSummary();
    }));
  }

  /* ──────── E/F combinadas visualmente mas em seções distintas ──────── */
  /* ──────── F. forma de pagamento ──────── */
  function stepPayment() {
    const opts = [
      { id: 'pix', name: 'Pix', note: 'Aprovação na hora · desconto à vista' },
      { id: 'card', name: 'Cartão de crédito', note: 'Parcele sua compra' },
      { id: 'boleto', name: 'Boleto bancário', note: 'Compensa em até 2 dias úteis' }
    ];
    const body =
      '<div class="co-pay" id="coPay">' + opts.map((o) => (
        '<label class="co-pay-opt' + (co.payment === o.id ? ' is-selected' : '') + '" data-pay="' + o.id + '">' +
          '<input type="radio" name="coPay" value="' + o.id + '"' + (co.payment === o.id ? ' checked' : '') + '>' +
          '<span class="co-pay-info"><b>' + o.name + '</b><span>' + o.note + '</span></span>' +
        '</label>'
      )).join('') + '</div>' +
      '<p class="co-note">A cobrança é feita de forma segura na etapa de pagamento. ' +
      'A integração com o meio de pagamento é concluída junto à loja — nenhum pagamento é processado automaticamente neste ambiente.</p>';
    return step('5', 'Forma de pagamento', body);
  }

  /* ──────── G. faturamento ──────── */
  function stepBilling(p) {
    return step('6', 'Faturamento',
      '<label class="co-check"><input type="checkbox" id="coBillSame"' + (co.billingSame ? ' checked' : '') + '> Usar os dados do cliente para a nota fiscal</label>' +
      '<div id="coBillFields" ' + (co.billingSame ? 'hidden' : '') + '>' +
        '<form class="co-form" id="coBilling">' +
          field('Nome / Razão social', 'billName', 'text', (co.billing && co.billing.billName) || '', { required: false }) +
          field('CPF / CNPJ', 'billDoc', 'text', (co.billing && co.billing.billDoc) || '', { required: false }) +
        '</form>' +
      '</div>' +
      '<p class="co-note">A nota fiscal é emitida conforme as regras da loja após a confirmação do pedido.</p>');
  }

  /* ──────── H. resumo final ──────── */
  function fillSummary() {
    const host = $('#coSummary'); if (!host) return;
    const s = snap(); if (!s) return;
    const shipping = co.delivery ? (co.delivery.free ? 0 : co.delivery.price) : null;
    const base = Math.max(0, s.subtotal - s.discount);
    const total = base + (shipping || 0);
    const cfg = s.config || {};
    const pix = co.payment === 'pix' ? total * (1 - (cfg.pixDiscount || 0)) : null;

    host.innerHTML =
      '<h2 class="co-summary-title">Resumo do pedido</h2>' +
      '<div class="co-summary-rows">' +
        row('Produtos (' + s.count + ')', BRL(s.subtotal)) +
        (s.discount > 0 ? row('Desconto' + (s.coupon ? ' (' + esc(s.coupon) + ')' : ''), '-' + BRL(s.discount), 'is-discount') : '') +
        row('Frete', shipping == null ? '—' : (shipping === 0 ? 'Grátis' : BRL(shipping))) +
      '</div>' +
      '<div class="co-summary-total"><span>Total' + (co.delivery ? '' : ' estimado') + '</span><b>' + BRL(total) + '</b></div>' +
      (pix != null ? '<p class="co-summary-pix">ou ' + BRL(pix) + ' à vista no Pix</p>' : '') +
      '<div class="co-summary-meta">' +
        '<span><b>Entrega:</b> ' + (co.delivery ? esc(co.delivery.name) + ' · ' + esc(co.delivery.eta) : 'selecione acima') + '</span>' +
        '<span><b>Pagamento:</b> ' + payLabel(co.payment) + '</span>' +
        '<span><b>Endereço:</b> ' + addrLine() + '</span>' +
      '</div>' +
      '<p class="co-msg" id="coConfirmMsg" hidden></p>' +
      '<button type="button" class="co-confirm" id="coConfirm">Confirmar pedido</button>' +
      '<div class="co-safe">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' +
        'Ambiente seguro · seus dados são protegidos</div>';

    const btn = $('#coConfirm', host);
    if (btn) btn.addEventListener('click', confirmar);
  }
  function payLabel(id) { return { pix: 'Pix', card: 'Cartão de crédito', boleto: 'Boleto bancário' }[id] || '—'; }
  function addrLine() {
    const a = currentAddress();
    if (!a) return 'selecione acima';
    return esc([a.street, a.number].filter(Boolean).join(', ') + (a.city ? ' — ' + a.city + (a.uf ? '/' + a.uf : '') : ''));
  }

  /* ──────── confirmar pedido ──────── */
  function confirmar() {
    const s = snap();
    const msg = $('#coConfirmMsg');
    const fail = (t) => { if (msg) { msg.hidden = false; msg.textContent = t; msg.className = 'co-msg is-error'; } };

    if (!s || !s.items.length) { fail('Sua sacola está vazia.'); return; }

    // dados do cliente
    const fc = $('#coCustomer');
    const name = fc.name.value.trim(), email = fc.email.value.trim(), phone = fc.phone.value.trim(), cpf = fc.cpf.value.trim();
    if (name.length < 2) { fail('Informe o nome completo.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fail('Informe um e-mail válido.'); return; }
    if (phone.replace(/\D/g, '').length < 10) { fail('Informe um telefone válido com DDD.'); return; }
    if (cpf.replace(/\D/g, '').length !== 11) { fail('Informe um CPF válido.'); return; }

    // endereço
    const addr = currentAddress();
    if (!addr) { fail('Selecione ou cadastre um endereço de entrega.'); return; }

    // frete e pagamento
    if (!co.delivery) { fail('Escolha uma forma de entrega.'); return; }
    if (!co.payment) { fail('Escolha uma forma de pagamento.'); return; }

    // persiste os dados do cliente no perfil
    const prof = getProfile();
    write(PROFILE_KEY, Object.assign(prof, { name, email, phone, cpf }));

    // faturamento
    const billSame = $('#coBillSame').checked;
    co.billingSame = billSame;
    if (!billSame) {
      const fb = $('#coBilling');
      co.billing = { billName: fb.billName.value.trim(), billDoc: fb.billDoc.value.trim() };
    }
    saveCo();

    // totais
    const shipping = co.delivery.free ? 0 : co.delivery.price;
    const total = Math.max(0, s.subtotal - s.discount) + shipping;
    const cfg = s.config || {};
    const pagar = co.payment === 'pix' ? total * (1 - (cfg.pixDiscount || 0)) : total;
    const orderId = '#' + Date.now().toString().slice(-6);

    // registra o pedido no histórico (Minha conta / perfil) — pronto para o backend
    if (window.AmoUser && window.AmoUser.recordOrder) {
      window.AmoUser.recordOrder({
        id: orderId,
        date: new Date().toISOString(),
        total: BRL(pagar),
        count: s.count,
        status: 'Aguardando pagamento',
        delivery: co.delivery.name,
        items: s.items
      });
    }

    // segue para o WhatsApp da loja (fluxo de finalização atual do site)
    const wa = (cfg.whatsapp || '').replace(/\D/g, '');
    if (wa) {
      const linhas = [];
      linhas.push('Olá, Amo Cosméticos! 💜');
      linhas.push('Quero finalizar meu pedido ' + orderId + ':');
      linhas.push('');
      s.items.forEach((i) => linhas.push('• ' + i.qty + 'x ' + i.name + ' — ' + BRL(i.price * i.qty)));
      linhas.push('');
      linhas.push('Subtotal: ' + BRL(s.subtotal));
      if (s.discount > 0) linhas.push('Desconto' + (s.coupon ? ' (' + s.coupon + ')' : '') + ': -' + BRL(s.discount));
      linhas.push('Frete (' + co.delivery.name + '): ' + (shipping === 0 ? 'Grátis' : BRL(shipping)));
      linhas.push('Pagamento: ' + payLabel(co.payment));
      linhas.push('Total: ' + BRL(pagar));
      linhas.push('');
      linhas.push('Cliente: ' + name + ' · ' + phone);
      linhas.push('Entrega: ' + [addr.street, addr.number].filter(Boolean).join(', ') +
        (addr.complement ? ' (' + addr.complement + ')' : '') +
        ' — ' + [addr.district, addr.city && (addr.city + (addr.uf ? '/' + addr.uf : ''))].filter(Boolean).join(', ') +
        (addr.cep ? ' · CEP ' + addr.cep : ''));
      window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(linhas.join('\n')), '_blank');
    }

    renderSuccess(orderId);
  }

  function renderSuccess(orderId) {
    root.innerHTML =
      '<div class="co-success">' +
        '<span class="co-success-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' +
        '<h2>Pedido registrado!</h2>' +
        '<p>Seu pedido <b>' + esc(orderId) + '</b> foi registrado e abrimos o WhatsApp da loja para concluir o pagamento e combinar a entrega.</p>' +
        '<div class="co-success-acts">' +
          '<a class="co-btn" href="/perfil.html#pedidos">Ver meus pedidos</a>' +
          '<a class="co-btn-ghost" href="/catalogo.html">Continuar comprando</a>' +
        '</div>' +
      '</div>';
  }

  /* ──────── helpers de markup ──────── */
  function step(n, title, body) {
    return '<section class="co-step">' +
      '<div class="co-step-head"><span class="co-step-n">' + n + '</span><h2>' + esc(title) + '</h2></div>' +
      '<div class="co-step-body">' + body + '</div></section>';
  }
  function field(label, name, type, val, opts) {
    opts = opts || {};
    return '<label class="co-field"><span>' + esc(label) + '</span>' +
      '<input type="' + type + '" name="' + name + '" value="' + esc(val || '') + '" ' +
      (opts.autocomplete ? 'autocomplete="' + opts.autocomplete + '" ' : '') +
      (opts.placeholder ? 'placeholder="' + esc(opts.placeholder) + '" ' : '') +
      (opts.required === false ? '' : 'required') + '></label>';
  }
  function row(label, val, cls) {
    return '<div class="co-summary-row' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span><span>' + val + '</span></div>';
  }
  function bindMask(el, fn) { if (el) el.addEventListener('input', () => { el.value = fn(el.value); }); }

  /* ──────── eventos globais da página ──────── */
  function wire() {
    fillAddress();

    // máscaras dos dados do cliente
    const fc = $('#coCustomer');
    if (fc) { bindMask(fc.querySelector('[name="phone"]'), maskPhone); bindMask(fc.querySelector('[name="cpf"]'), maskCpf); }

    // revisão: quantidade e remoção (via AmoCart → dispara 'amo:cart')
    const review = $('#coReview');
    if (review) review.addEventListener('click', (e) => {
      const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), rm = e.target.closest('[data-remove]');
      if (!window.AmoCart) return;
      const s = snap();
      if (inc) { const it = s.items.find((i) => i.id === inc.dataset.inc); if (it) window.AmoCart.setQty(it.id, it.qty + 1); }
      if (dec) { const it = s.items.find((i) => i.id === dec.dataset.dec); if (it) window.AmoCart.setQty(it.id, it.qty - 1); }
      if (rm) window.AmoCart.remove(rm.dataset.remove);
    });

    // frete
    const cep = $('#coCep');
    if (cep) {
      bindMask(cep, maskCep);
      const calc = () => {
        co.cep = cep.value; saveCo();
        const hint = $('#coFreteHint');
        if (cep.value.replace(/\D/g, '').length !== 8) { if (hint) hint.textContent = 'Digite um CEP válido com 8 dígitos.'; return; }
        if (hint) hint.textContent = 'Escolha a forma de entrega:';
        fillFrete();
      };
      const cb = $('#coCepBtn');
      if (cb) cb.addEventListener('click', calc);
      cep.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); calc(); } });
    }

    // pagamento
    $$('#coPay .co-pay-opt').forEach((o) => o.addEventListener('click', () => {
      co.payment = o.dataset.pay; saveCo();
      $$('#coPay .co-pay-opt').forEach((x) => x.classList.toggle('is-selected', x === o));
      const r = o.querySelector('input'); if (r) r.checked = true;
      fillSummary();
    }));

    // faturamento
    const billSame = $('#coBillSame');
    if (billSame) billSame.addEventListener('change', () => {
      co.billingSame = billSame.checked; saveCo();
      const f = $('#coBillFields'); if (f) f.hidden = billSame.checked;
    });
  }

  /* ──────── boot ──────── */
  function start() {
    root = document.getElementById('checkoutRoot');
    if (!root) return;
    renderAll();
    if (window.AmoAuth) window.AmoAuth.onChange(() => renderAll());
    // a sacola mudou noutra aba/drawer → atualiza revisão + resumo
    document.addEventListener('amo:cart', () => {
      if (!isAuthed()) return;
      const s = snap();
      if (!s || !s.items.length) { renderEmpty(); return; }
      if ($('#coReview')) { fillReview(); fillSummary(); }
      else renderAll();
    });
    if (!isAuthed() && window.AmoAuth) window.AmoAuth.openLogin({ reason: 'Entre para finalizar sua compra.' });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();