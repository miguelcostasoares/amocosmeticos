/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN · página de Clientes
   KPIs, segmentação, tabela com busca e perfil individual com
   histórico. Campos novos são OPCIONAIS — sem eles o bloco se oculta.
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const $ = (sel, ctx = document) => ctx.querySelector(sel);
    const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

    const DIAS_INATIVO = 90;   // sem comprar há este tempo = inativo

    let clientes = [];
    let segmentoAtivo = 'all';
    let selecionado = null;

    document.addEventListener('painel:dados', (e) => iniciar(e.detail));
    // Se o dashboard.js já publicou os dados antes deste arquivo ser avaliado,
    // roda imediatamente em vez de esperar um evento que não virá de novo.
    if (window.AMO_PAINEL_DADOS) iniciar(window.AMO_PAINEL_DADOS);

    function iniciar(dados) {
        const P = window.AmoPainel;
        if (!P || !dados) return;
        renderKpisClientes(dados, P);
        renderSegmentos(dados, P);
        prepararTabela(dados, P);
    }

    /* ── KPIs do topo ── */
    function renderKpisClientes(d, P) {
        if (!$('[data-ckpi="total"]')) return;
        const c = d.customers || {};
        const set = (chave, valor, rodape) => {
            const el = $('[data-ckpi="' + chave + '"]');
            if (el) el.textContent = valor == null ? '—' : valor;
            const pe = $('[data-ckpi-foot="' + chave + '"]');
            if (pe) pe.innerHTML = rodape ? '<span class="kpi-note">' + rodape + '</span>' : '';
        };

        set('total', c.total != null ? P.int.format(c.total) : null, 'cadastrados');
        set('novos', c.new_this_month != null ? '+' + P.int.format(c.new_this_month) : null, 'no mês');
        set('ativos', c.active_period != null ? P.int.format(c.active_period) : null,
            c.active_period != null ? 'compraram no período' : 'sem dado do período');
        set('recorrentes', c.returning_pct != null ? c.returning_pct + '%' : null, 'voltaram a comprar');
        set('inativos', c.inactive != null ? P.int.format(c.inactive) : null,
            'sem comprar há ' + DIAS_INATIVO + '+ dias');
        set('ticket', c.avg_ticket != null ? P.money.format(c.avg_ticket) : null, 'gasto médio por cliente');
        set('recompra', c.repurchase_pct != null ? c.repurchase_pct + '%' : null,
            c.repurchase_pct != null ? 'taxa de recompra' : 'sem dado de recompra');
    }

    /* ── Segmentos (clicáveis: filtram a tabela) ── */
    function renderSegmentos(d, P) {
        const grade = $('#segGrid');
        if (!grade) return;
        const secao = $('#segmentos');
        const segs = (d.customers && d.customers.segments) || [];
        if (!segs.length) { if (secao) secao.hidden = true; return; }
        if (secao) secao.hidden = false;

        grade.innerHTML = '';
        const todos = { key: 'all', name: 'Todos', criterion: 'Base completa', count: (d.customers && d.customers.total) || 0 };
        [todos, ...segs].forEach((s) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'seg-card' + (s.key === segmentoAtivo ? ' is-active' : '');
            btn.dataset.segmento = s.key;
            btn.innerHTML = '<b>' + P.int.format(s.count) + '</b><span>' + P.esc(s.name) + '</span>' +
                '<small>' + P.esc(s.criterion || '') + '</small>';
            btn.addEventListener('click', () => {
                segmentoAtivo = s.key;
                $$('#segGrid .seg-card').forEach((b) => b.classList.toggle('is-active', b === btn));
                desenhar(P);
            });
            grade.append(btn);
        });
    }

    /* ── Tabela de clientes ── */
    function prepararTabela(d, P) {
        const corpo = $('#tblClientesBody');
        if (!corpo) return;
        const secao = $('#baseClientes');
        clientes = (d.customers && d.customers.list) || [];

        if (!clientes.length) { if (secao) secao.hidden = true; return; }
        if (secao) secao.hidden = false;

        preencherCidades(P);
        $$('#baseClientes [data-filtro-cliente]').forEach((el) => {
            const evento = el.tagName === 'INPUT' ? 'input' : 'change';
            el.addEventListener(evento, () => desenhar(P));
        });
        desenhar(P);
    }

    function preencherCidades(P) {
        const sel = $('#clienteCidade');
        if (!sel) return;
        const cidades = [...new Set(clientes.map((c) => c.city).filter(Boolean))].sort();
        cidades.forEach((c) => {
            const opt = document.createElement('option');
            opt.value = c; opt.textContent = c;
            sel.append(opt);
        });
    }

    function nomeSegmento(chave) {
        return { novos: 'Novos', recorrentes: 'Recorrentes', vip: 'VIP', inativos: 'Inativos' }[chave] || chave;
    }
    function tagSegmento(chave) {
        return { novos: 'info', recorrentes: 'ok', vip: 'low', inativos: 'out' }[chave] || 'muted';
    }

    function desenhar(P) {
        const corpo = $('#tblClientesBody');
        const busca = ($('#clienteBusca') ? $('#clienteBusca').value : '').trim().toLowerCase();
        const cidade = $('#clienteCidade') ? $('#clienteCidade').value : 'all';

        const filtrados = clientes.filter((c) => {
            const texto = (c.name + ' ' + (c.email || '') + ' ' + (c.phone || '')).toLowerCase();
            if (busca && !texto.includes(busca)) return false;
            if (cidade !== 'all' && c.city !== cidade) return false;
            if (segmentoAtivo !== 'all' && c.segment !== segmentoAtivo) return false;
            return true;
        });

        corpo.innerHTML = '';
        if (!filtrados.length) {
            corpo.innerHTML = '<tr class="empty-row"><td colspan="6">Nenhum cliente encontrado com esses filtros.</td></tr>';
        } else {
            filtrados.forEach((c) => {
                const tr = document.createElement('tr');
                tr.className = 'is-click' + (selecionado && selecionado.name === c.name ? ' is-selected' : '');
                tr.innerHTML =
                    '<td><span class="cell-strong">' + P.esc(c.name) + '</span>' +
                        '<span class="cell-sub">' + P.esc(c.email || c.phone || '') + '</span></td>' +
                    '<td>' + P.esc(c.city || '—') + (c.state ? '/' + P.esc(c.state) : '') + '</td>' +
                    '<td class="num">' + P.int.format(c.orders) + '</td>' +
                    '<td class="num cell-strong">' + P.money.format(c.spent) + '</td>' +
                    '<td>' + (c.last_order ? P.timeAgo(c.last_order) : '—') + '</td>' +
                    '<td><span class="tag tag--' + tagSegmento(c.segment) + '">' + P.esc(nomeSegmento(c.segment)) + '</span></td>';
                tr.addEventListener('click', () => {
                    selecionado = c;
                    renderPerfil(c, P);
                    $$('#tblClientesBody tr').forEach((l) => l.classList.toggle('is-selected', l === tr));
                });
                corpo.append(tr);
            });
        }
        const contador = $('#clienteCount');
        if (contador) {
            contador.textContent = filtrados.length === clientes.length
                ? P.int.format(clientes.length) + ' clientes'
                : P.int.format(filtrados.length) + ' de ' + P.int.format(clientes.length) + ' clientes';
        }
    }

    /* ── Perfil individual ──
       Usa o MESMO componente do pop-up da visão geral (AmoPainel.clienteDetalheHTML),
       garantindo que a tela do cliente seja idêntica nas duas páginas. Se o módulo
       compartilhado não estiver disponível, cai no layout local (nunca quebra). */
    function renderPerfil(c, P) {
        const caixa = $('#perfilCliente');
        if (!caixa) return;
        if (window.AmoPainel && typeof window.AmoPainel.clienteDetalheHTML === 'function') {
            caixa.innerHTML = window.AmoPainel.clienteDetalheHTML(c);
            return;
        }
        const iniciais = c.name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
        const ticket = c.orders ? c.spent / c.orders : 0;
        const desde = c.since ? new Date(c.since + 'T00:00').toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }) : null;

        caixa.innerHTML =
            '<div class="detail-head">' +
                '<span class="avatar avatar--brand">' + P.esc(iniciais) + '</span>' +
                '<span class="detail-title">' + P.esc(c.name) +
                    '<small>' + P.esc(nomeSegmento(c.segment)) + (desde ? ' · cliente desde ' + desde : '') + '</small></span>' +
            '</div>' +
            '<div class="detail-grid">' +
                '<div class="detail-cell"><span>Total gasto</span><strong>' + P.money.format(c.spent) + '</strong></div>' +
                '<div class="detail-cell"><span>Compras</span><strong>' + P.int.format(c.orders) + '</strong></div>' +
                '<div class="detail-cell"><span>Ticket médio</span><strong>' + P.money.format(ticket) + '</strong></div>' +
                '<div class="detail-cell"><span>Última compra</span><strong>' + (c.last_order ? P.timeAgo(c.last_order) : '—') + '</strong></div>' +
            '</div>' +
            '<ul class="detail-lines">' +
                linha('Telefone', c.phone) +
                linha('E-mail', c.email) +
                linha('Cidade', c.city ? c.city + (c.state ? '/' + c.state : '') : null) +
                linha('Origem do cadastro', c.origin) +
                linha('Categorias que mais compra', (c.categories || []).join(', ')) +
            '</ul>' +
            (c.phone ? '<p class="needs-data" style="margin-top:14px">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 4.5 16.8L21 21l-1.2-4.5A9 9 0 0 0 12 3z"/></svg>' +
                '<span>Atendimento pelo WhatsApp a partir do telefone cadastrado — ' +
                '<strong>integração oficial ainda não conectada</strong>.</span></p>' : '');

        function linha(rotulo, valor) {
            return '<li><span>' + rotulo + '</span><strong>' + P.esc(valor || '—') + '</strong></li>';
        }
    }
})();