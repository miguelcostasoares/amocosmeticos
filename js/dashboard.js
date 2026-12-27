/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN (dashboard)
   Depende de api.js e Chart.js. Consome GET /api/admin/dashboard
   e cai em dados de demonstração só se o backend não responder.
   O contrato de dados é o mesmo do backend — nada aqui foi alterado.
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const $ = (sel, ctx = document) => ctx.querySelector(sel);
    const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

    /* ── Formatadores reutilizáveis ── */
    const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
    const moneyShort = (v) => 'R$ ' + new Intl.NumberFormat('pt-BR', {
        notation: v >= 10000 ? 'compact' : 'standard',
        maximumFractionDigits: v >= 10000 ? 1 : 0
    }).format(v);
    const int = new Intl.NumberFormat('pt-BR');

    /* Paleta vinda da identidade da marca (espelha o :root do CSS). */
    const COR = {
        lilas: '#b48eb7', lilasDeep: '#966f9a', lilasGhost: '#f3e9f4',
        gold: '#c9a96e', ink: '#6b5570',
        ok: '#6fbd8d', warn: '#e6b566', danger: '#cf6673'
    };

    /* Estado do gráfico de vendas e do filtro de canais */
    const chartState = { type: 'bar', period: '7d', channel: 'all', salesChart: null, gaugeChart: null, custChart: null, data: null };

    /* Rótulos de canal (loja física × loja online). */
    const CANAIS = { all: 'Todos os canais', physical: 'Loja física', online: 'Loja online' };

    const STATUS = {
        pending: 'Pendente', paid: 'Pago', shipped: 'Enviado',
        delivered: 'Entregue', canceled: 'Cancelado'
    };

    /* ── Dados: API real, com demonstração como rede de segurança ── */
    async function fetchDashboard() {
        try {
            if (window.AmoAPI && typeof window.AmoAPI.getAdminDashboard === 'function') {
                // ensureAuth garante token válido (local + backend) e, se preciso,
                // abre o popup de login antes de seguir — mesmo padrão da tela de Produtos.
                const token = await window.AmoAdminAuth.ensureAuth('Entre para ver o painel.');
                if (!token) throw { code: 'auth-cancelled' };
                return await window.AmoAPI.getAdminDashboard(token);
            }
            throw new Error('API indisponível');
        } catch (err) {
            if (err && err.code === 'auth-cancelled') throw err; // popup cancelado: não cai no modo demo
            if (window.AMO_ADMIN_DEMO) {
                console.warn('Painel em modo demonstração (backend não respondeu):', err.message);
                return window.AMO_ADMIN_DEMO;
            }
            throw err;
        }
    }

    /* Preferência do admin: quais indicadores aparecem na visão geral.
       Lê a mesma configuração salva pela tela de Configurações (localStorage)
       e oculta os cartões não escolhidos. Se não houver preferência, mostra todos. */
    function aplicarIndicadoresVisao() {
        var cards = $$('.kpi-card[data-kpi-key]');
        if (!cards.length) return;
        var escolhidos;
        try {
            var cfg = JSON.parse(localStorage.getItem('amo_painel_config')) || {};
            escolhidos = cfg.interface && cfg.interface.indicadores;
        } catch (e) { escolhidos = null; }
        if (!Array.isArray(escolhidos)) return; // sem preferência: mantém todos
        cards.forEach(function (card) {
            card.hidden = escolhidos.indexOf(card.dataset.kpiKey) === -1;
        });
    }

    /* Selo de pedidos pendentes na navbar — vale para todas as páginas,
       mesmo as que não têm os cartões de KPI. */
    function syncPendingPill(data) {
        const pill = $('[data-menu-pill="pending"]');
        if (!pill) return;
        const value = data && data.kpis && data.kpis.pending_orders
            ? data.kpis.pending_orders.value : 0;
        pill.textContent = int.format(value);
        pill.hidden = !value;
    }

    /* ────────────────────────── KPIs ────────────────────────── */

    /* Monta o selo de variação (↑/↓ %) com cor conforme o sinal. */
    function deltaChip(pct) {
        if (pct === null || pct === undefined) return '';
        const up = pct >= 0;
        const arrow = up ? 'M12 5v14M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6';
        return '<span class="delta ' + (up ? 'is-up' : 'is-down') + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + arrow + '"/></svg>' +
            (up ? '+' : '') + pct + '%</span>';
    }

    function renderKpis(data) {
        // Guarda: só roda em páginas que têm os cartões de KPI (ex.: Visão geral).
        if (!$('[data-kpi="monthRevenue"]')) return;
        const k = data.kpis;
        const ch = chartState.channel;
        const channels = data.channels;              // opcional (quebra por canal)
        const hasChannels = !!(channels && (channels.physical || channels.online));

        // Faturamento do mês: por canal quando o filtro está ativo e há dados de canal.
        let revenue = k.month_revenue.value;
        let revenueNote = 'vs. mês anterior';
        let revenueDelta = k.month_revenue.delta_pct;
        if (ch !== 'all' && hasChannels && channels[ch]) {
            revenue = channels[ch].revenue;
            revenueDelta = null;
            revenueNote = CANAIS[ch] + ' · ' + int.format(channels[ch].orders) + ' pedidos';
        }
        $('[data-kpi="monthRevenue"]').textContent = money.format(revenue);
        $('[data-kpi="monthRevenueDelta"]').innerHTML =
            deltaChip(revenueDelta) + '<span class="kpi-note">' + revenueNote + '</span>';

        $('[data-kpi="salesToday"]').textContent = money.format(k.sales_today.value);
        $('[data-kpi="salesTodayDelta"]').innerHTML =
            deltaChip(k.sales_today.delta_pct) +
            '<span class="kpi-note">' + int.format(k.sales_today.orders) + ' pedido' +
            (k.sales_today.orders === 1 ? '' : 's') + ' hoje</span>';

        // Ticket médio: por canal (receita/pedidos do canal) quando aplicável.
        let ticket = k.avg_ticket.value;
        let ticketNote = int.format(k.avg_ticket.orders) + ' pedidos no mês';
        if (ch !== 'all' && hasChannels && channels[ch] && channels[ch].orders) {
            ticket = channels[ch].revenue / channels[ch].orders;
            ticketNote = CANAIS[ch] + ' · ' + int.format(channels[ch].orders) + ' pedidos';
        }
        $('[data-kpi="avgTicket"]').textContent = money.format(ticket);
        $('[data-kpi="avgTicketDelta"]').innerHTML = '<span class="kpi-note">' + ticketNote + '</span>';

        $('[data-kpi="pendingOrders"]').textContent = int.format(k.pending_orders.value);
        const oldest = k.pending_orders.oldest_days;
        $('[data-kpi="pendingOrdersDelta"]').innerHTML = k.pending_orders.value
            ? '<span class="kpi-note">' + (oldest > 0
                ? 'mais antigo há ' + oldest + ' dia' + (oldest === 1 ? '' : 's')
                : 'aguardando ação') + '</span>'
            : '<span class="kpi-note">tudo em dia ✓</span>';

        // Lucro estimado (opcional: receita − custos/despesas). Sem dado → orientação.
        const profit = data.profit;
        if (profit && typeof profit.value === 'number') {
            $('[data-kpi="profit"]').textContent = money.format(profit.value);
            $('[data-kpi="profitDelta"]').innerHTML =
                deltaChip(profit.delta_pct) +
                '<span class="kpi-note">' + (profit.margin_pct != null ? 'margem ' + profit.margin_pct + '%' : 'no mês') + '</span>';
        } else {
            $('[data-kpi="profit"]').textContent = '—';
            $('[data-kpi="profitDelta"]').innerHTML = '<span class="kpi-note">defina custos no financeiro</span>';
        }

        // Alertas de estoque: produtos/variantes abaixo do mínimo (baixo + esgotado).
        const s = data.stock || { low: 0, out: 0 };
        const alerts = (s.low || 0) + (s.out || 0);
        $('[data-kpi="stockAlerts"]').textContent = int.format(alerts);
        $('[data-kpi="stockAlertsDelta"]').innerHTML = alerts
            ? '<span class="kpi-note">' + int.format(s.out || 0) + ' esgotado' + ((s.out || 0) === 1 ? '' : 's') +
              ' · ' + int.format(s.low || 0) + ' em baixa</span>'
            : '<span class="kpi-note">estoque saudável ✓</span>';
    }

    /* ─────────────────── Gráfico de vendas ─────────────────── */

    function externalTooltipHandler(context) {
        const { chart, tooltip } = context;
        let el = chart.canvas.parentNode.querySelector('.chart-tooltip');
        if (!el) {
            el = document.createElement('div');
            el.className = 'chart-tooltip';
            chart.canvas.parentNode.appendChild(el);
        }
        if (tooltip.opacity === 0) { el.classList.remove('is-visible'); return; }

        const point = tooltip.dataPoints[0];
        const value = point.parsed.y;
        const series = currentSeries();
        const idx = point.dataIndex;
        const orders = series[idx] ? series[idx].count : null;
        const prev = series[idx - 1];
        const diff = prev && prev.total ? Math.round((value / prev.total - 1) * 100) : null;
        const avg = series.length ? series.reduce((s, d) => s + d.total, 0) / series.length : 0;
        const vsAvg = avg ? Math.round((value / avg - 1) * 100) : null;

        el.innerHTML =
            '<span class="chart-tooltip__date">' + point.label + '</span>' +
            '<div class="chart-tooltip__row"><span><span class="chart-tooltip__dot"></span>Vendas</span>' +
            '<strong>' + money.format(value) + '</strong></div>' +
            (orders !== null ? '<div class="chart-tooltip__row"><span><span class="chart-tooltip__dot chart-tooltip__dot--orders"></span>Pedidos</span>' +
                '<strong>' + int.format(orders) + '</strong></div>' : '') +
            (diff !== null ? '<div class="chart-tooltip__foot"><span>vs. anterior</span><strong class="' +
                (diff >= 0 ? 'is-up' : 'is-down') + '">' + (diff > 0 ? '+' : '') + diff + '%</strong></div>' : '') +
            (vsAvg !== null ? '<div class="chart-tooltip__foot"><span>vs. média</span><strong class="' +
                (vsAvg >= 0 ? 'is-up' : 'is-down') + '">' + (vsAvg > 0 ? '+' : '') + vsAvg + '%</strong></div>' : '');

        const { offsetLeft, offsetTop } = chart.canvas;
        el.style.left = offsetLeft + tooltip.caretX + 'px';
        el.style.top = offsetTop + tooltip.caretY - 10 + 'px';
        el.classList.add('is-visible');
    }

    /* Tooltip da rosca de estoque. Cada fatia mostra contagem + % do catálogo;
       a fatia vermelha (esgotado) ainda lista os produtos sem estoque.
       Fábrica: captura o total e a lista de esgotados do render atual. */
    function stockTooltipHandler(total, esgotados) {
        const DOT = ['dot--ok', 'dot--low', 'dot--out'];
        const LEGENDA = [
            'Acima do estoque mínimo',
            'Abaixo do mínimo — repor em breve',
            'Sem unidades — reposição urgente'
        ];
        return function (context) {
            const { chart, tooltip } = context;
            const parent = chart.canvas.closest('.panel--stock') || chart.canvas.parentNode;
            let el = parent.querySelector('.stock-tooltip');
            if (!el) {
                el = document.createElement('div');
                el.className = 'chart-tooltip stock-tooltip';
                parent.appendChild(el);
            }
            if (tooltip.opacity === 0) { el.classList.remove('is-visible'); return; }

            const point = tooltip.dataPoints[0];
            const idx = point.dataIndex;
            const value = point.parsed;
            const pct = total ? Math.round((value / total) * 100) : 0;

            let html =
                '<span class="chart-tooltip__date"><span class="dot ' + DOT[idx] + '"></span>' +
                    esc(point.label) + '</span>' +
                '<div class="chart-tooltip__row"><span>Produtos</span><strong>' + int.format(value) + '</strong></div>' +
                '<div class="chart-tooltip__row"><span>Do catálogo</span><strong>' + pct + '%</strong></div>';

            if (idx === 2 && value > 0) {
                // Lista os esgotados (máx. 6); sinaliza quando há mais sem detalhe na fila.
                const nomes = esgotados.slice(0, 6).map((n) => '<li>' + esc(n) + '</li>').join('');
                const restante = value - esgotados.length;
                const extra = restante > 0
                    ? '<li class="is-more">+ ' + int.format(restante) + ' sem detalhe na fila</li>' : '';
                html += '<div class="stock-tooltip__title">Produtos esgotados</div>' +
                    '<ul class="stock-tooltip__list">' + (nomes || '<li>—</li>') + extra + '</ul>';
            } else {
                html += '<div class="chart-tooltip__foot"><span>' + LEGENDA[idx] + '</span></div>';
            }
            el.innerHTML = html;

            // Posiciona dentro do painel: abre abaixo do ponto quando a fatia
            // está na metade superior (evita cortar no topo) e trava na horizontal.
            const alturaCanvas = chart.canvas.clientHeight || 180;
            const abaixo = tooltip.caretY < alturaCanvas * 0.55;
            el.classList.toggle('is-below', abaixo);

            const cx = chart.canvas.offsetLeft + tooltip.caretX;
            const cy = chart.canvas.offsetTop + tooltip.caretY;
            const meiaLargura = el.offsetWidth / 2;
            const limite = (chart.canvas.closest('.panel--stock') || chart.canvas.parentNode).clientWidth;
            el.style.left = Math.max(meiaLargura + 6, Math.min(cx, limite - meiaLargura - 6)) + 'px';
            el.style.top = (abaixo ? cy + 16 : cy - 10) + 'px';
            el.classList.add('is-visible');
        };
    }

    /* Devolve a série ativa (diária ou mensal) conforme o período escolhido. */
    function currentSeries() {
        const d = chartState.data;
        if (!d) return [];
        switch (chartState.period) {
            case 'today': return d.sales_daily.slice(-1);
            case '7d': return d.sales_daily.slice(-7);
            case '30d': return d.sales_daily;
            case '12m': return d.sales_monthly;
            default: return d.sales_daily.slice(-7);
        }
    }

    function seriesLabels(series) {
        return series.map((d) => d.label
            ? d.label
            : new Date(d.date + 'T00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
    }

    function buildDataset(type, series) {
        const base = { data: series.map((d) => d.total) };
        if (type === 'line') {
            return Object.assign(base, {
                borderColor: COR.lilasDeep, backgroundColor: 'rgba(180,142,183,.18)',
                pointBackgroundColor: COR.lilasDeep, pointRadius: 3, pointHoverRadius: 6,
                tension: .35, fill: true, borderWidth: 2.5
            });
        }
        return Object.assign(base, {
            backgroundColor: COR.lilas, hoverBackgroundColor: COR.lilasDeep,
            borderRadius: 7, maxBarThickness: 46
        });
    }

    function renderSalesChart() {
        if (!window.Chart || !$('#salesChart')) return;
        const series = currentSeries();
        const config = {
            type: chartState.type,
            data: { labels: seriesLabels(series), datasets: [buildDataset(chartState.type, series)] },
            options: {
                maintainAspectRatio: false,
                animation: { duration: 500 },
                plugins: { legend: { display: false }, tooltip: { enabled: false, external: externalTooltipHandler } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: COR.ink, font: { size: 11 } } },
                    y: {
                        beginAtZero: true, border: { display: false },
                        grid: { color: 'rgba(107,85,112,.08)' },
                        ticks: { color: COR.ink, font: { size: 11 }, callback: (v) => moneyShort(v) }
                    }
                }
            }
        };
        if (chartState.salesChart) chartState.salesChart.destroy();
        chartState.salesChart = new window.Chart($('#salesChart'), config);

        renderChartStats(series);
    }

    /* Resumo abaixo do gráfico: total, média por dia e melhor dia do período. */
    function renderChartStats(series) {
        if (!$('#chartSubtitle')) return;
        const total = series.reduce((s, d) => s + d.total, 0);
        const avg = series.length ? total / series.length : 0;
        const best = series.reduce((a, b) => (b.total > (a ? a.total : -1) ? b : a), null);

        $('#chartSubtitle').textContent = 'Total no período: ' + money.format(total);
        $('[data-chart-stat="total"]').textContent = money.format(total);
        $('[data-chart-stat="avg"]').textContent = money.format(avg);
        if (best) {
            $('[data-chart-stat="best"]').textContent = money.format(best.total);
            const label = best.label
                ? best.label
                : new Date(best.date + 'T00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
            $('[data-chart-stat="bestDate"]').textContent = '· ' + label;
        }
    }

    const PERIOD_LABELS = {
        today: 'Vendas de hoje', '7d': 'Vendas dos últimos 7 dias',
        '30d': 'Vendas dos últimos 30 dias', '12m': 'Vendas dos últimos 12 meses'
    };

    function initChartFilters() {
        if (!$('#periodFilters') || !$('#typeFilters')) return;
        $('#periodFilters').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-period]');
            if (!btn) return;
            chartState.period = btn.dataset.period;
            $$('#periodFilters .chip').forEach((c) => c.classList.toggle('is-active', c === btn));
            $('#chartTitle').textContent = PERIOD_LABELS[chartState.period];
            renderSalesChart();
        });
        $('#typeFilters').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-chart-type]');
            if (!btn) return;
            chartState.type = btn.dataset.chartType;
            $$('#typeFilters .chip-icon').forEach((c) => c.classList.toggle('is-active', c === btn));
            renderSalesChart();
        });
    }

    /* ─────────────────── Filtro de canais ─────────────────── */

    function initChannelFilter() {
        const bar = $('#channelFilter');
        if (!bar) return;
        const note = $('#channelNote');
        const hasChannels = !!(chartState.data && chartState.data.channels);

        bar.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-channel]');
            if (!btn) return;
            chartState.channel = btn.dataset.channel;
            $$('#channelFilter button').forEach((b) => {
                const active = b === btn;
                b.classList.toggle('is-active', active);
                b.setAttribute('aria-selected', String(active));
            });
            // Reaplica os KPIs no canal escolhido.
            renderKpis(chartState.data);
            // O gráfico de vendas mostra o total; avisa quando um canal específico está ativo.
            if (note) {
                if (chartState.channel !== 'all') {
                    note.hidden = false;
                    note.textContent = hasChannels
                        ? 'Gráfico de vendas mostra todos os canais'
                        : 'Dados por canal ainda não disponíveis';
                } else {
                    note.hidden = true;
                }
            }
        });
    }

    /* ─────────────────── Mais vendidos no mês ─────────────────── */

    /* Iniciais para o avatar/miniatura de fallback (quando não há foto). */
    function initials(name) {
        return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    }

    /* Escapa texto antes de injetar como HTML (nomes vêm do banco). */
    function esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function renderTopProducts(products) {
        const list = $('#topList');
        if (!list) return;
        list.innerHTML = '';
        if (!products || !products.length) {
            list.innerHTML = '<li class="empty">Nenhuma venda registrada neste mês.</li>';
            return;
        }
        const maxSold = Math.max(1, ...products.map((p) => p.sold));
        products.forEach((p, i) => {
            const pct = Math.round((p.sold / maxSold) * 100);
            const li = document.createElement('li');
            li.className = 'top-item';
            li.innerHTML =
                '<span class="top-rank">' + (i + 1) + '</span>' +
                '<span class="thumb" data-initial="' + esc(initials(p.name)) + '">' +
                    '<img src="' + esc(p.image_url) + '" alt="' + esc(p.name) + '" loading="lazy" ' +
                    'onerror="this.remove()"></span>' +
                '<div class="top-body">' +
                    '<div class="top-row"><span class="top-name">' + esc(p.name) + '</span>' +
                    '<strong>' + int.format(p.sold) + ' un.</strong></div>' +
                    '<div class="top-bar"><div class="top-bar__fill" style="width:' + pct + '%"></div></div>' +
                    '<small>' + money.format(p.revenue) + ' em vendas</small>' +
                '</div>';
            tornarClicavel(li, () => abrirProduto(p), 'Ver detalhes de ' + p.name);
            list.append(li);
        });
    }

    /* ─────────────────────── Clientes ─────────────────────── */

    function renderCustomers(c) {
        if (!$('[data-cust="total"]')) return;
        $('[data-cust="total"]').textContent = int.format(c.total);
        $('[data-cust="new"]').textContent = '+' + int.format(c.new_this_month);
        $('[data-cust="returning"]').textContent = c.returning_pct + '%';

        // Anel de recorrência (clientes que voltaram a comprar).
        if (window.Chart) {
            const canvas = $('#custRing');
            if (chartState.custChart) chartState.custChart.destroy();
            chartState.custChart = new window.Chart(canvas, {
                type: 'doughnut',
                data: {
                    labels: ['Recorrentes', 'Uma compra'],
                    datasets: [{
                        data: [c.returning_pct, 100 - c.returning_pct],
                        backgroundColor: [COR.lilasDeep, COR.lilasGhost],
                        borderWidth: 0
                    }]
                },
                options: {
                    maintainAspectRatio: false, cutout: '74%', responsive: true,
                    plugins: { legend: { display: false }, tooltip: { enabled: false } }
                }
            });
        }

        const list = $('#custList');
        list.innerHTML = '';
        if (!c.top || !c.top.length) {
            list.innerHTML = '<li class="empty">Sem clientes ainda.</li>';
            return;
        }
        c.top.forEach((cli) => {
            const li = document.createElement('li');
            li.innerHTML =
                '<span class="avatar">' + esc(initials(cli.name)) + '</span>' +
                '<div class="cust-body"><span class="cust-name">' + esc(cli.name) + '</span>' +
                '<small>' + int.format(cli.orders) + ' pedido' + (cli.orders === 1 ? '' : 's') + '</small></div>' +
                '<strong>' + money.format(cli.spent) + '</strong>';
            tornarClicavel(li, () => abrirCliente(acharCliente(cli.name) || cli), 'Ver cliente ' + cli.name);
            list.append(li);
        });
    }

    /* ─────────────── Comparativo de canais (física × online) ─────────────── */

    function renderChannels(data) {
        const wrap = $('#channelsList');
        if (!wrap) return;
        const section = $('#canais');
        const c = data.channels;
        if (!c || (!c.physical && !c.online)) {
            // Sem quebra por canal no backend ainda: oculta a seção com elegância.
            if (section) section.hidden = true;
            return;
        }
        if (section) section.hidden = false;

        const defs = [
            { key: 'physical', cls: 'fisica', name: 'Loja física',
              ico: '<path d="M4 9l1-5h14l1 5M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9M4 9h16"/>' },
            { key: 'online', cls: 'online', name: 'Loja online',
              ico: '<path d="M3 5h18v11H3zM8 20h8M12 16v4"/>' }
        ];
        const max = Math.max(1, ...defs.map((d) => (c[d.key] && c[d.key].revenue) || 0));
        wrap.innerHTML = '';
        defs.forEach((d) => {
            const item = c[d.key] || { revenue: 0, orders: 0 };
            const pct = Math.round((item.revenue / max) * 100);
            const ticket = item.orders ? item.revenue / item.orders : 0;
            const row = document.createElement('div');
            row.className = 'channel-row channel-row--' + d.cls;
            row.innerHTML =
                '<span class="ch-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">' + d.ico + '</svg></span>' +
                '<div class="ch-body"><span class="ch-name">' + d.name + '</span>' +
                '<small>' + int.format(item.orders) + ' pedidos · ticket ' + money.format(ticket) + '</small>' +
                '<div class="ch-bar"><i style="width:' + pct + '%"></i></div></div>' +
                '<span class="ch-value"><strong>' + money.format(item.revenue) + '</strong><span>faturamento</span></span>';
            wrap.append(row);
        });
    }

    /* ─────────────── Desempenho por categoria ─────────────── */

    function renderCategories(data) {
        const list = $('#catsList');
        if (!list) return;
        const section = $('#categorias');
        const cats = data.category_performance;
        if (!cats || !cats.length) {
            if (section) section.hidden = true;
            return;
        }
        if (section) section.hidden = false;

        const totalRev = cats.reduce((s, c) => s + (c.revenue || 0), 0) || 1;
        const max = Math.max(1, ...cats.map((c) => c.revenue || 0));
        list.innerHTML = '';
        cats.forEach((c) => {
            const share = Math.round((c.revenue / totalRev) * 100);
            const w = Math.round((c.revenue / max) * 100);
            const li = document.createElement('li');
            li.className = 'cat-item';
            li.innerHTML =
                '<div class="cat-top"><span class="cat-name">' + esc(c.name) + '</span>' +
                '<strong>' + money.format(c.revenue) + '</strong></div>' +
                '<div class="cat-bar"><i style="width:' + w + '%"></i></div>' +
                '<div class="cat-foot"><span>' + share + '% do faturamento</span>' +
                (c.sold != null ? '<span>' + int.format(c.sold) + ' un. vendidas</span>' : '') + '</div>';
            list.append(li);
        });
    }

    /* ──────────────────────── Estoque ──────────────────────── */

    function renderStock(s) {
        if (!$('[data-stock="score"]')) return;
        const total = s.total_products || (s.healthy + s.low + s.out) || 0;
        const attention = s.low + s.out;
        const score = total ? Math.round((s.healthy / total) * 100) : 0;
        // Percentual arredondado de uma faixa sobre o total de produtos.
        const pctCatalogo = (n) => (total ? Math.round((n / total) * 100) : 0) + '%';

        $('[data-stock="score"]').innerHTML = score + '<small>%</small>';
        $('[data-stock="healthy"]').textContent = int.format(s.healthy);
        $('[data-stock="low"]').textContent = int.format(s.low);
        $('[data-stock="out"]').textContent = int.format(s.out);
        $('[data-stock="healthyPct"]').textContent = pctCatalogo(s.healthy);
        $('[data-stock="lowPct"]').textContent = pctCatalogo(s.low);
        $('[data-stock="outPct"]').textContent = pctCatalogo(s.out);
        $('[data-stock="total"]').textContent = int.format(total);
        $('[data-stock="attention"]').textContent = int.format(attention);
        $('[data-stock="units"]').textContent = int.format(s.units) + ' unidades em estoque';

        // Físico / reservado / disponível (disponível = físico − reservado).
        // Campos opcionais: usa o do backend quando houver, senão deriva do físico.
        const reserved = (typeof s.reserved === 'number') ? s.reserved : null;
        const available = (typeof s.available === 'number')
            ? s.available
            : (reserved !== null ? Math.max(0, s.units - reserved) : s.units);
        $('[data-stock="available"]').textContent = int.format(available) + ' un.';
        $('[data-stock="reserved"]').textContent = reserved !== null ? int.format(reserved) + ' un.' : '—';

        // Nomes dos produtos sem estoque — alimentam o tooltip da fatia vermelha.
        const esgotados = (s.reposicao || [])
            .filter((p) => p.stock === 0)
            .map((p) => p.name);

        // Gráfico de rosca: saudável / baixo / esgotado (verde / amarelo / vermelho).
        if (window.Chart) {
            const canvas = $('#stockGauge');
            if (chartState.gaugeChart) chartState.gaugeChart.destroy();

            // Respeita quem pediu menos movimento e usa a cor do card como anel separador.
            const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const corAnel = getComputedStyle(document.documentElement)
                .getPropertyValue('--card').trim() || '#fff';

            chartState.gaugeChart = new window.Chart(canvas, {
                type: 'doughnut',
                data: {
                    labels: ['Saudável', 'Baixo', 'Esgotado'],
                    datasets: [{
                        data: [s.healthy, s.low, s.out],
                        backgroundColor: [COR.ok, COR.warn, COR.danger],
                        borderColor: corAnel, borderWidth: 2,
                        hoverOffset: 6, hoverBorderColor: corAnel
                    }]
                },
                options: {
                    maintainAspectRatio: false, cutout: '68%',
                    layout: { padding: 6 },
                    animation: semMovimento ? false : { duration: 700, easing: 'easeOutQuart' },
                    plugins: {
                        legend: { display: false },
                        tooltip: { enabled: false, external: stockTooltipHandler(total, esgotados) }
                    }
                }
            });
        }

        // Fila de reposição (esgotados e estoque baixo, por urgência).
        const list = $('#stockList');
        list.innerHTML = '';
        if (!s.reposicao || !s.reposicao.length) {
            list.innerHTML = '<li class="empty">Estoque saudável — nada para repor. ✓</li>';
            return;
        }
        s.reposicao.forEach((p) => {
            const out = p.stock === 0;
            const threshold = p.threshold || 1;
            const fill = Math.max(6, Math.min(100, Math.round((p.stock / threshold) * 100)));
            const li = document.createElement('li');
            li.className = 'stock-item ' + (out ? 'is-out' : 'is-low');
            li.innerHTML =
                '<span class="sev-dot" aria-hidden="true"></span>' +
                '<div class="stock-body"><span class="stock-name">' + esc(p.name) + '</span>' +
                (p.variant ? '<small>' + esc(p.variant) + ' · mínimo ' + int.format(threshold) + ' un.</small>' : '') +
                '<div class="stock-meter" aria-hidden="true"><i style="width:' + fill + '%"></i></div></div>' +
                '<span class="stock-tag">' + (out ? 'Esgotado' : p.stock + ' un.') + '</span>';
            list.append(li);
        });
    }

    /* ───────────────────── Últimos pedidos ───────────────────── */

    function timeAgo(iso) {
        if (!iso) return '';
        const diff = Date.now() - new Date(iso).getTime();
        const days = Math.floor(diff / 86400000);
        if (days <= 0) return 'hoje';
        if (days === 1) return 'ontem';
        if (days < 30) return 'há ' + days + ' dias';
        return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    }

    function renderRecentOrders(orders) {
        const list = $('#ordersList');
        if (!list) return;
        list.innerHTML = '';
        if (!orders || !orders.length) {
            list.innerHTML = '<li class="empty">Nenhum pedido ainda.</li>';
            return;
        }
        orders.forEach((o) => {
            const li = document.createElement('li');
            li.innerHTML =
                '<div class="order-body"><span class="order-customer">' + esc(o.customer) + '</span>' +
                '<small>' + esc(o.code) + ' · ' + timeAgo(o.created_at) + '</small></div>' +
                '<div class="order-side"><strong>' + money.format(o.total) + '</strong>' +
                '<span class="status-badge status-badge--' + esc(o.status) + '">' +
                (STATUS[o.status] || esc(o.status)) + '</span></div>';
            tornarClicavel(li, () => abrirPedido(o), 'Ver pedido ' + o.code + ' de ' + o.customer);
            list.append(li);
        });
    }

    /* ──────────────────────── Relatórios ──────────────────────── */

    /* Converte linhas em CSV (separador ';' e BOM — abre direto no Excel pt-BR). */
    function toCsv(headers, rows) {
        const cell = (v) => {
            const s = String(v == null ? '' : v);
            return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        };
        return [headers, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
    }

    /* Número com vírgula decimal (padrão pt-BR), para planilhas. */
    const br = (v) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0);

    function downloadCsv(filename, content) {
        // BOM único no início do arquivo — garante acentuação correta no Excel.
        const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /* Lê os filtros do relatório (período, canal, categoria, status). */
    function readFilters() {
        const val = (id, def) => { const el = $('#' + id); return el ? el.value : def; };
        return {
            period: val('filterPeriod', '30d'),
            channel: val('filterChannel', 'all'),
            category: val('filterCategory', 'all'),
            status: val('filterStatus', 'all')
        };
    }

    /* Cabeçalho de metadados: deixa a exportação autoexplicativa e rastreável. */
    function metaBlock(titulo, f) {
        const nome = (k, map) => map[k] || k;
        return toCsv(['Relatório', titulo], [
            ['Gerado em', new Date().toLocaleString('pt-BR')],
            ['Período', nome(f.period, { '7d': 'Últimos 7 dias', '30d': 'Últimos 30 dias', '12m': 'Últimos 12 meses' })],
            ['Canal', CANAIS[f.channel] || f.channel],
            ['Categoria', f.category === 'all' ? 'Todas' : f.category],
            ['Status', f.status === 'all' ? 'Todos' : (STATUS[f.status] || f.status)]
        ]) + '\r\n\r\n';
    }

    /* Série de vendas conforme o período escolhido no filtro. */
    function salesByPeriod(d, period) {
        if (period === '12m') return (d.sales_monthly || []).map((r) => [r.label || r.date, br(r.total), r.count]);
        const slice = period === '7d' ? (d.sales_daily || []).slice(-7) : (d.sales_daily || []);
        return slice.map((r) => [r.date, br(r.total), r.count]);
    }

    function buildReport(kind) {
        const d = chartState.data;
        if (!d) return;
        const f = readFilters();
        const hoje = new Date().toISOString().slice(0, 10);

        if (kind === 'sales') {
            const rows = salesByPeriod(d, f.period);
            const header = f.period === '12m' ? ['Mês', 'Faturamento (R$)', 'Pedidos'] : ['Data', 'Faturamento (R$)', 'Pedidos'];
            downloadCsv('amo-vendas-' + hoje + '.csv', metaBlock('Vendas por período', f) + toCsv(header, rows));
        } else if (kind === 'products') {
            const rows = (d.top_products || []).map((p) => [p.name, p.brand || '', p.sold, br(p.revenue)]);
            downloadCsv('amo-mais-vendidos-' + hoje + '.csv', metaBlock('Mais vendidos no mês', f) + toCsv(['Produto', 'Marca', 'Unidades', 'Receita (R$)'], rows));
        } else if (kind === 'stock') {
            const rows = (d.stock && d.stock.reposicao || []).map((p) => [
                p.name, p.variant || '', p.stock, p.threshold, p.stock === 0 ? 'Esgotado' : 'Baixo'
            ]);
            downloadCsv('amo-reposicao-' + hoje + '.csv', metaBlock('Estoque e reposição', f) + toCsv(['Produto', 'Variação', 'Estoque', 'Mínimo', 'Situação'], rows));
        } else if (kind === 'customers') {
            const base = (d.customers && d.customers.list) || [];
            const rows = base.length
                ? base.map((c) => [c.name, (c.city || '') + (c.state ? '/' + c.state : ''), c.orders, br(c.spent),
                    c.last_order ? new Date(c.last_order).toLocaleDateString('pt-BR') : '', c.segment || ''])
                : ((d.customers && d.customers.top) || []).map((c) => [c.name, '', c.orders, br(c.spent), '', '']);
            downloadCsv('amo-clientes-' + hoje + '.csv', metaBlock('Clientes', f) +
                toCsv(['Cliente', 'Cidade/UF', 'Pedidos', 'Total gasto (R$)', 'Última compra', 'Segmento'], rows));
        } else if (kind === 'categories') {
            const cats = d.category_performance || [];
            const totalRev = cats.reduce((s, c) => s + (c.revenue || 0), 0) || 1;
            const rows = cats.map((c) => [c.name, br(c.revenue), c.sold != null ? c.sold : '',
                c.margin_pct != null ? c.margin_pct + '%' : '', Math.round((c.revenue / totalRev) * 100) + '%']);
            downloadCsv('amo-categorias-' + hoje + '.csv', metaBlock('Desempenho por categoria', f) +
                toCsv(['Categoria', 'Faturamento (R$)', 'Unidades', 'Margem', 'Participação'], rows));
        } else if (kind === 'financial') {
            // Deixa explícito o que entra em cada linha: faturamento ≠ recebido ≠ lucro.
            const resumo = d.sales_summary || {};
            const k = d.kpis || {};
            const linha = (nome, valor, obs) => [nome, valor == null ? 'não informado' : br(valor), obs || ''];
            const rows = [
                linha('Faturamento bruto', k.month_revenue ? k.month_revenue.value : null, 'vendas do mês, exceto canceladas'),
                linha('Descontos concedidos', resumo.discounts, 'abatimentos aplicados nas vendas'),
                linha('Recebido', resumo.received, 'pagamentos já compensados'),
                linha('Lucro estimado', d.profit ? d.profit.value : null,
                    d.profit && d.profit.margin_pct != null ? 'margem de ' + d.profit.margin_pct + '%' : 'exige custo cadastrado'),
                linha('Valor investido em estoque', d.stock ? d.stock.invested_value : null, 'custo × quantidade em estoque')
            ];
            downloadCsv('amo-financeiro-' + hoje + '.csv', metaBlock('Resumo financeiro', f) +
                toCsv(['Indicador', 'Valor (R$)', 'O que entra'], rows));
        } else if (kind === 'print') {
            window.print();
        }
    }

    function initReports(data) {
        // Preenche o filtro de categorias com os dados reais, quando houver.
        const sel = $('#filterCategory');
        if (sel && data.category_performance && data.category_performance.length) {
            data.category_performance.forEach((c) => {
                const opt = document.createElement('option');
                opt.value = c.name; opt.textContent = c.name;
                sel.append(opt);
            });
        }
        $$('[data-report]').forEach((btn) => {
            btn.addEventListener('click', () => buildReport(btn.dataset.report));
        });
    }

    /* ═══════════════════════════════════════════════════════════════
       POP-UPS (produto · cliente · pedido)
       Um único modal, injetado uma vez, reaproveitado pelas três listas
       da visão geral. O detalhe do cliente é o MESMO componente usado na
       página de Clientes (exposto em AmoPainel.clienteDetalheHTML).
       ═══════════════════════════════════════════════════════════════ */

    const PAG_METODO = { pix: 'Pix', card: 'Cartão', cash: 'Dinheiro', transfer: 'Transferência', boleto: 'Boleto' };
    const PAG_STATUS = { paid: 'Pago', awaiting: 'Aguardando pagamento', refused: 'Recusado', refunded: 'Estornado' };
    const SEG_NOME = { novos: 'Novos', recorrentes: 'Recorrentes', vip: 'VIP', inativos: 'Inativos' };
    const SEG_TAG = { novos: 'info', recorrentes: 'ok', vip: 'low', inativos: 'out' };

    /* Cruza dados: acha o registro completo do cliente e seus pedidos recentes. */
    function dadosAtuais() { return chartState.data || window.AMO_PAINEL_DADOS || {}; }
    function acharCliente(nome) {
        const lista = (dadosAtuais().customers && dadosAtuais().customers.list) || [];
        return lista.find((c) => c.name === nome) || null;
    }
    function pedidosDoCliente(nome) {
        return (dadosAtuais().recent_orders || []).filter((o) => o.customer === nome);
    }

    /* Deixa um elemento de lista clicável como um botão (mouse + teclado). */
    function tornarClicavel(el, aoAtivar, rotulo) {
        el.classList.add('is-click');
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
        if (rotulo) el.setAttribute('aria-label', rotulo);
        el.addEventListener('click', aoAtivar);
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoAtivar(); }
        });
    }

    /* ── Modal: criação única, abrir, fechar, prender foco ── */
    let modalEl = null;
    let focoAnterior = null;

    function garantirModal() {
        if (modalEl) return modalEl;
        modalEl = document.createElement('div');
        modalEl.className = 'modal';
        modalEl.id = 'painelModal';
        modalEl.hidden = true;
        modalEl.innerHTML =
            '<div class="modal__backdrop" data-modal-close></div>' +
            '<div class="modal__dialog" role="dialog" aria-modal="true" aria-labelledby="modalTitulo" tabindex="-1">' +
                '<button class="modal__close" type="button" aria-label="Fechar" data-modal-close>' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
                '</button>' +
                '<div class="modal__content" id="modalConteudo"></div>' +
            '</div>';
        document.body.appendChild(modalEl);
        modalEl.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]')) fecharModal(); });
        modalEl.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { fecharModal(); return; }
            if (e.key === 'Tab') prenderFoco(e);
        });
        return modalEl;
    }
    function prenderFoco(e) {
        const foco = $$('.modal__dialog button, .modal__dialog [href], .modal__dialog [tabindex]:not([tabindex="-1"])', modalEl)
            .filter((el) => !el.disabled && el.offsetParent !== null);
        if (!foco.length) return;
        const primeiro = foco[0], ultimo = foco[foco.length - 1];
        if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
        else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    }
    function abrirModal(html) {
        const m = garantirModal();
        $('#modalConteudo').innerHTML = html;
        focoAnterior = document.activeElement;
        m.hidden = false;
        document.body.classList.add('modal-aberto');
        requestAnimationFrame(() => m.classList.add('is-open'));
        const dlg = m.querySelector('.modal__dialog');
        if (dlg) dlg.focus();
    }
    function fecharModal() {
        if (!modalEl || modalEl.hidden) return;
        modalEl.classList.remove('is-open');
        document.body.classList.remove('modal-aberto');
        window.setTimeout(() => { modalEl.hidden = true; }, 180);
        if (focoAnterior && focoAnterior.focus) focoAnterior.focus();
    }

    /* ── Conteúdo: produto ── */
    function produtoDetalheHTML(p) {
        const temPreco = typeof p.price === 'number';
        const temEstoque = typeof p.stock === 'number';
        const estoqueTag = !temEstoque ? '' :
            (p.stock <= 0 ? '<span class="tag tag--out">Esgotado</span>'
                : p.stock <= 5 ? '<span class="tag tag--low">Estoque baixo</span>'
                    : '<span class="tag tag--ok">Em estoque</span>');
        return '' +
            '<div class="modal-head">' +
                '<span class="modal-thumb" data-initial="' + esc(initials(p.name)) + '">' +
                    (p.image_url ? '<img src="' + esc(p.image_url) + '" alt="' + esc(p.name) + '" loading="lazy" onerror="this.remove()">' : '') +
                '</span>' +
                '<div class="modal-head__text">' +
                    '<span class="modal-eyebrow">Produto</span>' +
                    '<h2 id="modalTitulo">' + esc(p.name) + '</h2>' +
                    '<p>' + esc([p.brand, p.category, p.variant].filter(Boolean).join(' · ') || '—') + '</p>' +
                '</div>' +
            '</div>' +
            '<div class="detail-grid">' +
                '<div class="detail-cell"><span>Vendidos no mês</span><strong>' + int.format(p.sold || 0) + ' un.</strong></div>' +
                '<div class="detail-cell"><span>Receita no mês</span><strong>' + money.format(p.revenue || 0) + '</strong></div>' +
                '<div class="detail-cell"><span>Preço</span><strong>' + (temPreco ? money.format(p.price) : '—') + '</strong></div>' +
                '<div class="detail-cell"><span>Em estoque</span><strong>' + (temEstoque ? int.format(p.stock) + ' un.' : '—') + '</strong></div>' +
            '</div>' +
            '<ul class="detail-lines">' +
                '<li><span>Código (SKU)</span><strong>' + esc(p.sku || '—') + '</strong></li>' +
                '<li><span>Categoria</span><strong>' + esc(p.category || '—') + '</strong></li>' +
                '<li><span>Variante</span><strong>' + esc(p.variant || '—') + '</strong></li>' +
                '<li><span>Situação do estoque</span><strong>' + (estoqueTag || '—') + '</strong></li>' +
            '</ul>' +
            (p.description ? '<p class="modal-desc">' + esc(p.description) + '</p>' : '') +
            '<div class="modal-actions">' +
                '<a class="btn btn--primary" href="/produtos.html">Gerenciar no catálogo' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>' +
            '</div>';
    }

    /* ── Conteúdo: cliente (MESMO componente da página de Clientes) ── */
    function clienteDetalheHTML(c) {
        const ticket = c.orders ? c.spent / c.orders : 0;
        const desde = c.since ? new Date(c.since + 'T00:00').toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }) : null;
        const linha = (rotulo, valor) => '<li><span>' + rotulo + '</span><strong>' + esc(valor || '—') + '</strong></li>';
        const compras = pedidosDoCliente(c.name);

        return '' +
            '<div class="detail-head">' +
                '<span class="avatar avatar--brand">' + esc(initials(c.name)) + '</span>' +
                '<span class="detail-title" id="modalTitulo">' + esc(c.name) +
                    '<small>' + esc(SEG_NOME[c.segment] || c.segment || 'Cliente') + (desde ? ' · cliente desde ' + desde : '') + '</small></span>' +
            '</div>' +
            '<div class="detail-grid">' +
                '<div class="detail-cell"><span>Total gasto</span><strong>' + money.format(c.spent || 0) + '</strong></div>' +
                '<div class="detail-cell"><span>Compras</span><strong>' + int.format(c.orders || 0) + '</strong></div>' +
                '<div class="detail-cell"><span>Ticket médio</span><strong>' + money.format(ticket) + '</strong></div>' +
                '<div class="detail-cell"><span>Última compra</span><strong>' + (c.last_order ? timeAgo(c.last_order) : '—') + '</strong></div>' +
            '</div>' +
            '<ul class="detail-lines">' +
                linha('Telefone', c.phone) +
                linha('E-mail', c.email) +
                linha('Cidade', c.city ? c.city + (c.state ? '/' + c.state : '') : null) +
                linha('Origem do cadastro', c.origin) +
                linha('Categorias que mais compra', (c.categories || []).join(', ')) +
            '</ul>' +
            (compras.length
                ? '<p class="modal-sub">Últimas compras</p><ul class="modal-orders">' +
                    compras.map((o) =>
                        '<li><div><span class="mo-code">' + esc(o.code) + '</span>' +
                        '<small>' + timeAgo(o.created_at) + ' · ' + int.format(o.items || (o.lines ? o.lines.length : 0)) + ' item(ns)</small></div>' +
                        '<div class="mo-side"><strong>' + money.format(o.total) + '</strong>' +
                        '<span class="status-badge status-badge--' + esc(o.status) + '">' + (STATUS[o.status] || esc(o.status)) + '</span></div></li>'
                    ).join('') + '</ul>'
                : '') +
            (c.phone ? '<p class="needs-data" style="margin-top:14px">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 4.5 16.8L21 21l-1.2-4.5A9 9 0 0 0 12 3z"/></svg>' +
                '<span>Atendimento pelo WhatsApp a partir do telefone cadastrado — ' +
                '<strong>integração oficial ainda não conectada</strong>.</span></p>' : '');
    }

    /* ── Conteúdo: pedido ── */
    function pedidoDetalheHTML(o) {
        const cli = acharCliente(o.customer);
        const linhas = o.lines || [];
        const temResumo = typeof o.subtotal === 'number';
        const metodo = PAG_METODO[o.payment_method] || o.payment_method || '—';
        const pagStatus = PAG_STATUS[o.payment_status] || o.payment_status;
        const quando = o.created_at
            ? new Date(o.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '—';

        const itensHTML = linhas.length
            ? '<p class="modal-sub">Itens do pedido</p><ul class="modal-items">' +
                linhas.map((l) =>
                    '<li><div class="mi-main"><span class="mi-name">' + esc(l.name) + '</span>' +
                    (l.variant ? '<small>' + esc(l.variant) + '</small>' : '') + '</div>' +
                    '<span class="mi-qty">' + int.format(l.qty || 1) + ' × ' + money.format(l.unit_price || 0) + '</span>' +
                    '<strong class="mi-sub">' + money.format((l.qty || 1) * (l.unit_price || 0)) + '</strong></li>'
                ).join('') + '</ul>'
            : '';

        const resumoHTML = temResumo
            ? '<ul class="modal-totais">' +
                '<li><span>Subtotal</span><strong>' + money.format(o.subtotal) + '</strong></li>' +
                (o.coupon ? '<li><span>Cupom</span><strong class="is-coupon">' + esc(o.coupon) + '</strong></li>' : '') +
                (o.discount ? '<li><span>Desconto</span><strong class="is-neg">− ' + money.format(o.discount) + '</strong></li>' : '') +
                '<li><span>Frete</span><strong>' + (o.shipping ? money.format(o.shipping) : 'Grátis') + '</strong></li>' +
                '<li class="is-total"><span>Total</span><strong>' + money.format(o.total) + '</strong></li>' +
            '</ul>'
            : '<ul class="modal-totais"><li class="is-total"><span>Total</span><strong>' + money.format(o.total) + '</strong></li></ul>';

        const clienteBtn = cli
            ? '<button type="button" class="btn" data-abrir-cliente="' + esc(cli.name) + '">Ver cliente' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>'
            : '';

        return '' +
            '<div class="modal-head modal-head--order">' +
                '<div class="modal-head__text">' +
                    '<span class="modal-eyebrow">Pedido ' + esc(o.code) + '</span>' +
                    '<h2 id="modalTitulo">' + esc(o.customer) + '</h2>' +
                    '<p>' + quando + ' · ' + esc(CANAIS[o.channel] || o.channel || '—') + '</p>' +
                '</div>' +
                '<span class="status-badge status-badge--' + esc(o.status) + '">' + (STATUS[o.status] || esc(o.status)) + '</span>' +
            '</div>' +
            '<div class="detail-grid detail-grid--3">' +
                '<div class="detail-cell"><span>Itens</span><strong>' + int.format(o.items || linhas.length || 0) + '</strong></div>' +
                '<div class="detail-cell"><span>Pagamento</span><strong>' + esc(metodo) + '</strong></div>' +
                '<div class="detail-cell"><span>Situação</span><strong>' + esc(pagStatus || '—') + '</strong></div>' +
            '</div>' +
            itensHTML +
            resumoHTML +
            (cli
                ? '<p class="modal-sub">Cliente</p><ul class="detail-lines">' +
                    '<li><span>Telefone</span><strong>' + esc(cli.phone || '—') + '</strong></li>' +
                    '<li><span>E-mail</span><strong>' + esc(cli.email || '—') + '</strong></li>' +
                    '<li><span>Cidade</span><strong>' + esc(cli.city ? cli.city + (cli.state ? '/' + cli.state : '') : '—') + '</strong></li>' +
                '</ul>'
                : '') +
            (clienteBtn ? '<div class="modal-actions">' + clienteBtn + '</div>' : '');
    }

    /* ── Aberturas ── */
    function abrirProduto(p) { if (p) abrirModal(produtoDetalheHTML(p)); }
    function abrirCliente(c) { if (c) abrirModal(clienteDetalheHTML(c)); }
    function abrirPedido(o) {
        if (!o) return;
        abrirModal(pedidoDetalheHTML(o));
        // "Ver cliente" dentro do pedido abre o pop-up do cliente.
        const btn = modalEl && modalEl.querySelector('[data-abrir-cliente]');
        if (btn) btn.addEventListener('click', () => {
            const c = acharCliente(btn.getAttribute('data-abrir-cliente'));
            if (c) abrirCliente(c);
        });
    }

    /* ────────── API compartilhada com os módulos por página ──────────
       Os arquivos painel-*.js reaproveitam estes formatadores e escutam o
       evento 'painel:dados' em vez de refazer fetch ou duplicar código. */
    window.AmoPainel = {
        money, int, esc, timeAgo, deltaChip,
        STATUS, CANAIS, COR,
        formatoMoedaCurta: moneyShort,
        // Pop-ups compartilhados
        abrirProduto, abrirCliente, abrirPedido,
        clienteDetalheHTML, acharCliente
    };

    /* Avisa os módulos de página que os dados chegaram. */
    function publicarDados(data) {
        // Guarda os dados para um módulo que seja avaliado depois do evento.
        window.AMO_PAINEL_DADOS = data;
        document.dispatchEvent(new CustomEvent('painel:dados', { detail: data }));
    }

    /* ──────────────────────── Carga ──────────────────────── */

    async function loadDashboard() {
        const status = $('#status');
        const periodBadge = $('#periodBadge');
        const updatedAt = $('#updatedAt');
        const chartTitle = $('#chartTitle');
        try {
            const data = await fetchDashboard();
            chartState.data = data;
            syncPendingPill(data);
            if (periodBadge && data.period_label) periodBadge.textContent = data.period_label;
            if (updatedAt && data.generated_at) {
                updatedAt.textContent = new Date(data.generated_at)
                    .toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            }
            renderKpis(data);
            aplicarIndicadoresVisao();
            renderChannels(data);
            renderCategories(data);
            renderTopProducts(data.top_products);
            renderCustomers(data.customers);
            renderStock(data.stock);
            renderRecentOrders(data.recent_orders);
            if (chartTitle) chartTitle.textContent = PERIOD_LABELS[chartState.period];
            renderSalesChart();
            initChartFilters();
            initChannelFilter();
            initReports(data);
            publicarDados(data);
            if (status) status.hidden = true;
        } catch (err) {
            console.error(err);
            if (status) {
                status.textContent = err && err.code === 'auth-cancelled'
                    ? 'Entre para ver o painel.'
                    : err.status === 401
                        ? 'Sua sessão expirou. Entre novamente.'
                        : 'Não foi possível carregar o painel. Recarregue a página.';
            }
        }
    }

    /* ──────────────────────── Navbar ──────────────────────── */

    function initNavbar() {
        const nav = $('#topnav');
        if (!nav) return;

        // Encolhe/ganha contraste ao rolar.
        const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 20);
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();

        // Menu mobile (abre dentro da própria pílula).
        const toggle = $('#navToggle');
        toggle.addEventListener('click', () => {
            const open = nav.classList.toggle('is-open');
            toggle.setAttribute('aria-expanded', String(open));
        });
        // Fecha o menu mobile ao clicar em um link.
        $('#navMenu').addEventListener('click', (e) => {
            if (e.target.closest('a')) {
                nav.classList.remove('is-open');
                toggle.setAttribute('aria-expanded', 'false');
            }
        });

        // Menu do usuário (dropdown).
        const user = $('#navUser');
        const userBtn = $('#navUserBtn');
        userBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = user.classList.toggle('is-open');
            userBtn.setAttribute('aria-expanded', String(open));
        });
        document.addEventListener('click', (e) => {
            if (!user.contains(e.target)) { user.classList.remove('is-open'); userBtn.setAttribute('aria-expanded', 'false'); }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                user.classList.remove('is-open'); userBtn.setAttribute('aria-expanded', 'false');
                nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false');
            }
        });

        initScrollSpy();
    }

    /* Destaca na navbar a seção visível no momento. */
    function initScrollSpy() {
        const links = $$('#navMenu a[href^="#"]');
        const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
        const sections = Array.from(byId.keys())
            .map((id) => document.getElementById(id)).filter(Boolean);
        if (!sections.length || !('IntersectionObserver' in window)) return;

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const link = byId.get(entry.target.id);
                if (!link) return;
                links.forEach((a) => a.classList.toggle('is-active', a === link));
            });
        }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });

        sections.forEach((sec) => observer.observe(sec));
    }

    /* ──────────────────────── Início ──────────────────────── */

    initNavbar();
    loadDashboard();
})();