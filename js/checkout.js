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

  /* ──────── verificação de CEP (ViaCEP) ──────── */
  /* Consulta a API pública dos Correios (ViaCEP) para confirmar que o CEP
     existe e preencher o endereço. Resultados ficam em cache na sessão.
     Retorno: { ok:true, data:{...} } | { ok:false, reason:'formato'|'inexistente'|'rede' }.
     Em falha de rede não bloqueamos a compra (fail-open) — só avisamos. */
  const cepCache = {};
  function verifyCep(cepRaw) {
    const cep = String(cepRaw || '').replace(/\D/g, '');
    if (cep.length !== 8) return Promise.resolve({ ok: false, reason: 'formato' });
    if (cepCache[cep]) return Promise.resolve(cepCache[cep]);
    return fetch('https://viacep.com.br/ws/' + cep + '/json/')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('http'))))
      .then((d) => {
        const res = (d && !d.erro)
          ? { ok: true, data: { street: d.logradouro || '', district: d.bairro || '', city: d.localidade || '', uf: d.uf || '' } }
          : { ok: false, reason: 'inexistente' };
        cepCache[cep] = res;
        return res;
      })
      .catch(() => ({ ok: false, reason: 'rede' }));
  }

  /* qual endereço está em edição (não persistido entre recargas) */
  let editingAddrId = null;

  /* ──────── C. endereço de entrega ──────── */
  function stepAddress() {
    return step('3', 'Endereço de entrega', '<div id="coAddr"></div>');
  }
  function fillAddress() {
    const host = $('#coAddr'); if (!host) return;
    const addrs = getAddresses();

    // modo formulário: novo, em edição, ou primeiro cadastro
    const editing = editingAddrId ? addrs.find((a) => a.id === editingAddrId) : null;
    if (co.addressId === 'new' || editing || !addrs.length) {
      const hasCancel = (co.addressId === 'new' && addrs.length) || !!editing;
      host.innerHTML = addrForm({ data: editing || null, hasCancel: hasCancel });
      bindAddrForm(editing || null);
      return;
    }

    // modo lista: cada endereço com seleção (rádio) e edição rápida
    host.innerHTML =
      '<div class="co-addr-list">' + addrs.map((a) => {
        const l1 = [a.street, a.number].filter(Boolean).join(', ');
        const l2 = [a.district, a.city && (a.city + (a.uf ? '/' + a.uf : ''))].filter(Boolean).join(' · ');
        return '<label class="co-addr' + (a.id === co.addressId ? ' is-selected' : '') + '">' +
          '<input type="radio" name="coAddr" value="' + esc(a.id) + '"' + (a.id === co.addressId ? ' checked' : '') + '>' +
          '<span class="co-addr-body"><b>' + esc(a.label || 'Endereço') + (a.isDefault ? ' · principal' : '') + '</b>' +
          '<span>' + esc(l1) + (a.complement ? ' — ' + esc(a.complement) : '') + '</span>' +
          '<span>' + esc(l2) + (a.cep ? ' · CEP ' + esc(a.cep) : '') + '</span></span>' +
          '<button type="button" class="co-addr-edit" data-edit="' + esc(a.id) + '" aria-label="Editar endereço">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/></svg>' +
            '<span>Editar</span>' +
          '</button>' +
        '</label>';
      }).join('') + '</div>' +
      '<button type="button" class="co-link" id="coAddrNew">+ Adicionar novo endereço</button>';

    $$('input[name="coAddr"]', host).forEach((r) => r.addEventListener('change', () => {
      co.addressId = r.value; saveCo(); fillAddress(); syncCepFromAddress(); fillFrete(); fillSummary();
    }));
    $$('.co-addr-edit', host).forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      editingAddrId = b.dataset.edit; fillAddress();
    }));
    const nb = $('#coAddrNew', host);
    if (nb) nb.addEventListener('click', () => { editingAddrId = null; co.addressId = 'new'; saveCo(); fillAddress(); });
  }

  function addrForm(opts) {
    opts = opts || {};
    const d = opts.data || {};
    const editing = !!opts.data;
    return '<form class="co-form" id="coAddrForm">' +
      (editing ? '<p class="co-form-title">Editar endereço</p>' : '') +
      field('Identificação (ex.: Casa)', 'label', 'text', d.label, { placeholder: 'Casa', required: false }) +
      '<div class="co-row-2">' +
        field('CEP', 'cep', 'text', d.cep, { placeholder: '00000-000' }) +
        field('Número', 'number', 'text', d.number, { placeholder: '123' }) +
      '</div>' +
      '<p class="co-cep-status" id="coCepStatus" hidden></p>' +
      field('Endereço', 'street', 'text', d.street, { placeholder: 'Rua das Flores' }) +
      '<div class="co-row-2">' +
        field('Complemento', 'complement', 'text', d.complement, { required: false, placeholder: 'Apto 101' }) +
        field('Bairro', 'district', 'text', d.district, { placeholder: 'Centro' }) +
      '</div>' +
      '<div class="co-row-2">' +
        field('Cidade', 'city', 'text', d.city, { placeholder: 'Florianópolis' }) +
        field('UF', 'uf', 'text', d.uf, { placeholder: 'SC' }) +
      '</div>' +
      '<label class="co-check"><input type="checkbox" name="isDefault"' + (d.isDefault ? ' checked' : '') + '> Definir como endereço principal</label>' +
      '<p class="co-msg" id="coAddrMsg" hidden></p>' +
      '<div class="co-form-actions">' +
        (opts.hasCancel ? '<button type="button" class="co-btn-ghost" id="coAddrCancel">Cancelar</button>' : '') +
        '<button type="submit" class="co-btn">' + (editing ? 'Salvar alterações' : 'Salvar endereço') + '</button>' +
      '</div>' +
    '</form>';
  }

  function setCepStatus(text, cls) {
    const el = $('#coCepStatus'); if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false; el.textContent = text; el.className = 'co-cep-status' + (cls ? ' ' + cls : '');
  }

  /* autopreenchimento + verificação do CEP no formulário */
  function bindCepLookup(cepEl, form) {
    if (!cepEl) return;
    const run = () => {
      const raw = cepEl.value.replace(/\D/g, '');
      if (raw.length !== 8) { setCepStatus('', null); return; }
      setCepStatus('Verificando CEP…', 'is-loading');
      verifyCep(raw).then((res) => {
        if (res.ok) {
          // o CEP determina rua/bairro/cidade/UF; preenche o que a API retornar
          ['street', 'district', 'city', 'uf'].forEach((k) => {
            if (res.data[k] && form[k]) form[k].value = res.data[k];
          });
          setCepStatus('Endereço encontrado ✓', 'is-ok');
          const num = form.number; if (num && !num.value) num.focus();
        } else if (res.reason === 'inexistente') {
          setCepStatus('CEP não encontrado. Confira o número digitado.', 'is-error');
        } else if (res.reason === 'rede') {
          setCepStatus('Não deu para verificar o CEP agora — confira os dados manualmente.', 'is-warn');
        }
      });
    };
    cepEl.addEventListener('blur', run);
    cepEl.addEventListener('input', () => { if (cepEl.value.replace(/\D/g, '').length === 8) run(); });
  }

  function bindAddrForm(editing) {
    const f = $('#coAddrForm'); if (!f) return;
    const cepEl = f.querySelector('[name="cep"]');
    bindMask(cepEl, maskCep);
    bindCepLookup(cepEl, f);

    const cancel = $('#coAddrCancel');
    if (cancel) cancel.addEventListener('click', () => {
      editingAddrId = null;
      const addrs = getAddresses();
      if (co.addressId === 'new') co.addressId = (addrs[0] && addrs[0].id) || null;
      saveCo(); fillAddress();
    });

    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = {
        label: f.label.value.trim() || 'Endereço',
        cep: f.cep.value.trim(), street: f.street.value.trim(), number: f.number.value.trim(),
        complement: f.complement.value.trim(), district: f.district.value.trim(),
        city: f.city.value.trim(), uf: f.uf.value.trim().toUpperCase().slice(0, 2),
        isDefault: f.isDefault.checked
      };
      const msg = $('#coAddrMsg');
      const fail = (t) => { if (msg) { msg.hidden = false; msg.textContent = t; msg.className = 'co-msg is-error'; } };
      if (!data.cep || !data.street || !data.number) { fail('Preencha CEP, endereço e número.'); return; }

      // sempre confirma que o CEP existe antes de salvar
      if (msg) { msg.hidden = false; msg.textContent = 'Verificando endereço…'; msg.className = 'co-msg'; }
      verifyCep(data.cep).then((res) => {
        if (res.ok === false && res.reason === 'formato') { fail('Informe um CEP válido com 8 dígitos.'); return; }
        if (res.ok === false && res.reason === 'inexistente') { fail('Esse CEP não existe. Confira o número digitado.'); return; }
        // res.ok (ou falha de rede: não bloqueia a compra) → salva
        persistAddress(data, editing);
      });
    });
  }

  function persistAddress(data, editing) {
    let list = getAddresses();
    if (editing) {
      list = list.map((a) => (a.id === editing.id ? Object.assign({}, a, data, { id: editing.id }) : a));
      if (data.isDefault) list = list.map((a) => Object.assign({}, a, { isDefault: a.id === editing.id }));
      co.addressId = editing.id;
    } else {
      data.id = 'addr-' + Date.now().toString(36);
      list.push(data);
      if (data.isDefault || list.length === 1) list = list.map((a) => Object.assign({}, a, { isDefault: a.id === data.id }));
      co.addressId = data.id;
    }
    write(ADDRESS_KEY, list);
    editingAddrId = null;
    saveCo(); fillAddress(); syncCepFromAddress(); fillFrete(); fillSummary();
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
  /* ícone de entrega (caminhão) — neutro, no estilo da marca */
  const CARRIER_TRUCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6.5h12v9h-12z"/><path d="M13.5 9.5h4l3 3v3h-7z"/><circle cx="6" cy="17.5" r="1.9"/><circle cx="17.5" cy="17.5" r="1.9"/></svg>';
  function freightIcon() {
    return '<span class="co-carrier" aria-hidden="true">' + CARRIER_TRUCK + '</span>';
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
        freightIcon(o.id) +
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
  /* ícones discretos (monocromáticos) de cada meio de pagamento */
  const PAY_ICONS = {
    pix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3.4 3.4 12 12 20.6 20.6 12z"/><path d="M8.7 8.7 12 12l3.3-3.3M8.7 15.3 12 12l3.3 3.3"/></svg>',
    card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 9.8h18M6.5 14.5h3.5"/></svg>',
    boleto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M4 6v12" stroke-width="1.4"/><path d="M7 6v12" stroke-width="2.2"/><path d="M10.2 6v12" stroke-width="1.2"/><path d="M13 6v12" stroke-width="2.2"/><path d="M16.4 6v12" stroke-width="1.2"/><path d="M19.4 6v12" stroke-width="1.8"/></svg>'
  };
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
          '<span class="co-pay-ico" aria-hidden="true">' + (PAY_ICONS[o.id] || '') + '</span>' +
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

    const pixPct = Math.round((cfg.pixDiscount || 0) * 100);

    host.innerHTML =
      '<h2 class="co-summary-title">Resumo do pedido</h2>' +
      '<div class="co-summary-rows">' +
        row('Produtos (' + s.count + ')', BRL(s.subtotal)) +
        (s.discount > 0 ? row('Desconto' + (s.coupon ? ' (' + esc(s.coupon) + ')' : ''), '-' + BRL(s.discount), 'is-discount') : '') +
        row('Frete', shipping == null ? '<span class="co-pending">a calcular</span>' : (shipping === 0 ? '<b class="co-free">Grátis</b>' : BRL(shipping))) +
      '</div>' +
      /* ── cupom de desconto ── */
      '<div class="co-coupon-wrap" id="coCouponWrap">' +
        (s.coupon
          ? '<div class="co-coupon-active">' +
              '<span class="co-coupon-tag-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.6" cy="7.6" r="1.2"/></svg></span>' +
              '<span class="co-coupon-info"><b>' + esc(s.coupon) + '</b> · ' + esc(s.couponLabel || '') + '</span>' +
              '<button type="button" class="co-coupon-remove" id="coCouponRemove" aria-label="Remover cupom">✕</button>' +
            '</div>'
          : '<div class="co-coupon-input">' +
              '<input type="text" id="coCouponInput" placeholder="Cupom de desconto" autocomplete="off" style="text-transform:uppercase">' +
              '<button type="button" class="co-coupon-btn" id="coCouponBtn">Aplicar</button>' +
            '</div>' +
            '<p class="co-coupon-hint" id="coCouponHint">Experimente: <b>AMO10</b></p>'
        ) +
      '</div>' +
      '<div class="co-summary-total">' +
        '<span>Total' + (co.delivery ? '' : ' estimado') + '</span>' +
        '<b>' + BRL(total) + '</b>' +
      '</div>' +
      (pix != null ? '<div class="co-summary-pix"><span class="co-pix-dot" aria-hidden="true"></span>' +
        '<span>ou <b>' + BRL(pix) + '</b> à vista no Pix' + (pixPct ? ' <em>(-' + pixPct + '%)</em>' : '') + '</span></div>' : '') +
      '<div class="co-summary-meta">' +
        metaRow(
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="7" width="13" height="10" rx="1.5"/><path d="M14.5 10h3.4l3.1 3.2V17h-6.5z"/><circle cx="6" cy="18.5" r="1.9"/><circle cx="17.5" cy="18.5" r="1.9"/></svg>',
          'Entrega', co.delivery ? esc(co.delivery.name) + ' · ' + esc(co.delivery.eta) : 'selecione acima',
          co.delivery ? '' : ' is-pending') +
        metaRow(
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 9.8h18"/></svg>',
          'Pagamento', payLabel(co.payment), '') +
        metaRow(
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
          'Endereço', addrLine(),
          currentAddress() ? '' : ' is-pending') +
      '</div>' +
      '<p class="co-msg" id="coConfirmMsg" hidden></p>' +
      '<button type="button" class="co-confirm" id="coConfirm">Confirmar pedido</button>' +
      '<div class="co-safe">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' +
        'Ambiente seguro · seus dados são protegidos</div>';

    /* ── eventos do cupom no resumo ── */
    const couponInput = $('#coCouponInput', host);
    const couponBtn = $('#coCouponBtn', host);
    const couponHint = $('#coCouponHint', host);
    if (couponBtn && couponInput) {
      const applyCoupon = () => {
        const code = couponInput.value.trim();
        if (!code) return;
        if (window.AmoCart && window.AmoCart.applyCoupon) {
          const res = window.AmoCart.applyCoupon(code);
          if (res && !res.ok && couponHint) {
            couponHint.textContent = res.msg;
            couponHint.classList.add('is-error');
            return;
          }
          // após aplicar, re-renderiza o resumo para refletir o desconto
          setTimeout(() => fillSummary(), 60);
        }
      };
      couponBtn.addEventListener('click', applyCoupon);
      couponInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } });
    }
    const couponRemove = $('#coCouponRemove', host);
    if (couponRemove) {
      couponRemove.addEventListener('click', () => {
        if (window.AmoCart && window.AmoCart.removeCoupon) {
          window.AmoCart.removeCoupon();
          setTimeout(() => fillSummary(), 60);
        }
      });
    }

    const btn = $('#coConfirm', host);
    if (btn) btn.addEventListener('click', confirmar);
  }
  /* linha do bloco "entrega / pagamento / endereço" com ícone */
  function metaRow(ico, label, value, cls) {
    return '<div class="co-meta-row' + (cls || '') + '">' +
      '<span class="co-meta-ico" aria-hidden="true">' + ico + '</span>' +
      '<span class="co-meta-text"><span class="co-meta-k">' + esc(label) + '</span>' +
      '<span class="co-meta-v">' + value + '</span></span></div>';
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

    // dispara a animação de confirmação; ao final mostra o aviso na base do site
    playPaymentAnimation(orderId);
  }

  /* ──────── animação de confirmação do pagamento ──────── */
  /* overlay roxo que se expande de forma esférica, com a logo centralizada,
     bolinhas de carregamento e, ao final, o sinal de sucesso. Fecha sozinho
     e deixa um aviso flutuante na base do site. */
  let payOverlay = null;
  function buildPayOverlay() {
    if (payOverlay) return payOverlay;
    const ov = document.createElement('div');
    ov.className = 'co-pay-overlay';
    ov.id = 'coPayOverlay';
    ov.setAttribute('aria-hidden', 'true');
    ov.innerHTML =
      '<div class="co-pay-stage" role="status" aria-live="polite">' +
        '<span class="co-pay-logo" role="img" aria-label="Amo Cosméticos"></span>' +
        '<div class="co-pay-check" aria-hidden="true">' +
          '<svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l8 8 15-16"/></svg>' +
        '</div>' +
        '<div class="co-pay-dots" aria-hidden="true"><span></span><span></span><span></span></div>' +
        '<p class="co-pay-status">Confirmando pagamento…</p>' +
      '</div>';
    document.body.appendChild(ov);
    payOverlay = ov;
    return ov;
  }

  function playPaymentAnimation(orderId) {
    const ov = buildPayOverlay();
    const status = $('.co-pay-status', ov);
    const btn = $('#coConfirm');
    if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }

    ov.classList.remove('is-done', 'is-closing');
    if (status) status.textContent = 'Confirmando pagamento…';
    // força o reflow para a transição do clip-path acontecer a partir do zero
    void ov.offsetWidth;
    ov.classList.add('is-active');

    // 1) processando → 2) sucesso → 3) fecha sozinho → 4) aviso na base
    setTimeout(() => {
      ov.classList.add('is-done');
      if (status) status.textContent = 'Pagamento confirmado!';
    }, 1900);
    setTimeout(() => { ov.classList.add('is-closing'); }, 3100);
    setTimeout(() => {
      ov.classList.remove('is-active', 'is-done', 'is-closing');
      if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); }
      showOrderToast(orderId);
    }, 3750);
  }

  /* ──────── aviso flutuante (igual ao de "adicionado à sacola") ──────── */
  let orderToast = null;
  let orderToastTimer = null;
  function buildOrderToast() {
    if (orderToast) return orderToast;
    const t = document.createElement('div');
    t.className = 'co-toast';
    t.id = 'coOrderToast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.innerHTML =
      '<span class="co-toast-ico"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg></span>' +
      '<span class="co-toast-text">Pedido <b id="coToastId"></b> finalizado! Acompanhe pelo seu perfil.</span>' +
      '<a class="co-toast-link" href="/perfil.html#pedidos">Ver pedidos</a>';
    document.body.appendChild(t);
    orderToast = t;
    return t;
  }
  function showOrderToast(orderId) {
    const t = buildOrderToast();
    const idEl = $('#coToastId', t);
    if (idEl) idEl.textContent = orderId;
    void t.offsetWidth;
    t.classList.add('is-on');
    clearTimeout(orderToastTimer);
    orderToastTimer = setTimeout(() => t.classList.remove('is-on'), 6000);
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
        const opts = $('#coFreteOpts');
        const raw = cep.value.replace(/\D/g, '');
        if (raw.length !== 8) { if (hint) hint.textContent = 'Digite um CEP válido com 8 dígitos.'; if (opts) opts.innerHTML = ''; return; }
        if (hint) hint.textContent = 'Verificando CEP…';
        // confirma que o CEP existe antes de mostrar os fretes
        verifyCep(raw).then((res) => {
          if (res.ok === false && res.reason === 'inexistente') {
            if (hint) hint.textContent = 'CEP não encontrado. Confira o número digitado.';
            if (opts) opts.innerHTML = '';
            return;
          }
          if (hint) hint.textContent = 'Escolha a forma de entrega:';
          fillFrete();
        });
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

  /* ──────── folga da navbar flutuante ──────── */
  /* Mede a navbar fixa e reserva o espaço exato abaixo dela, tanto em repouso
     quanto no estado "scrolled" (que encolhe a barra). Evita que a navbar
     fique por cima do título e do resumo. */
  function initNavClearance() {
    const nav = document.getElementById('nav');
    const page = document.querySelector('.checkout-page');
    if (!nav || !page) return;

    /* Mede a altura real da navbar e define --co-nav-clear.
       Em vez de reler .getBoundingClientRect() a cada frame (que causa
       reflow e faz o card sticky "travar"), usamos a altura da navbar
       e deixamos a transição CSS cuidar da suavidade. */
    let lastClear = 0;
    let ticking = false;

    const apply = () => {
      const navH = nav.offsetHeight;
      // A navbar é fixa no topo, então a folga = altura da navbar
      const clear = Math.max(0, navH);
      if (clear !== lastClear) {
        lastClear = clear;
        page.style.setProperty('--co-nav-clear', clear + 'px');
      }
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) { ticking = true; requestAnimationFrame(apply); }
    };

    // aplica de imediato e após a transição da navbar (encolher/expandir)
    apply();
    window.addEventListener('resize', apply, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('load', apply);

    // observa mudanças de tamanho na navbar (transição scrolled)
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        if (!ticking) { ticking = true; requestAnimationFrame(apply); }
      }).observe(nav);
    }
  }

  /* ──────── boot ──────── */
  function start() {
    root = document.getElementById('checkoutRoot');
    if (!root) return;
    initNavClearance();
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