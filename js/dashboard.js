/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN (dashboard)
   Depende de api.js e Chart.js. Consome GET /api/admin/dashboard
   e cai em dados de demonstração só se o backend não responder.
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => Array.from(document.querySelectorAll(sel));

    /* ── Formatadores reutilizáveis ── */
    const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
    const moneyShort = (v) => 'R$ ' + new Intl.NumberFormat('pt-BR', {
        notation: v >= 10000 ? 'compact' : 'standard',
        maximumFractionDigits: v >= 10000 ? 1 : 0
    }).format(v);
    const int = new Intl.NumberFormat('pt-BR');

    /* Estado do gráfico de vendas */
    const chartState = { type: 'bar', period: '7d', salesChart: null, stockChart: null, custChart: null, data: null };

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

    function renderKpis(k) {
        $('[data-kpi="monthRevenue"]').textContent = money.format(k.month_revenue.value);
        $('[data-kpi="monthRevenueDelta"]').innerHTML =
            deltaChip(k.month_revenue.delta_pct) + '<span class="kpi-note">vs. mês anterior</span>';

        $('[data-kpi="salesToday"]').textContent = money.format(k.sales_today.value);
        $('[data-kpi="salesTodayDelta"]').innerHTML =
            deltaChip(k.sales_today.delta_pct) +
            '<span class="kpi-note">' + int.format(k.sales_today.orders) + ' pedido' +
            (k.sales_today.orders === 1 ? '' : 's') + ' hoje</span>';

        $('[data-kpi="avgTicket"]').textContent = money.format(k.avg_ticket.value);
        $('[data-kpi="avgTicketDelta"]').innerHTML =
            '<span class="kpi-note">' + int.format(k.avg_ticket.orders) + ' pedidos no mês</span>';

        $('[data-kpi="pendingOrders"]').textContent = int.format(k.pending_orders.value);
        // Espelha a contagem de pendentes no selo da sidebar (some se zero).
        const pill = $('[data-menu-pill="pending"]');
        if (pill) {
            pill.textContent = int.format(k.pending_orders.value);
            pill.hidden = !k.pending_orders.value;
        }
        const oldest = k.pending_orders.oldest_days;
        $('[data-kpi="pendingOrdersDelta"]').innerHTML = k.pending_orders.value
            ? '<span class="kpi-note">' + (oldest > 0
                ? 'mais antigo há ' + oldest + ' dia' + (oldest === 1 ? '' : 's')
                : 'aguardando ação') + '</span>'
            : '<span class="kpi-note">tudo em dia ✓</span>';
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
        const prev = series[idx - 1];
        const diff = prev && prev.total ? Math.round((value / prev.total - 1) * 100) : null;
        const avg = series.length ? series.reduce((s, d) => s + d.total, 0) / series.length : 0;
        const vsAvg = avg ? Math.round((value / avg - 1) * 100) : null;

        el.innerHTML =
            '<span class="chart-tooltip__date">' + point.label + '</span>' +
            '<div class="chart-tooltip__row"><span><span class="chart-tooltip__dot"></span>Vendas</span>' +
            '<strong>' + money.format(value) + '</strong></div>' +
            '<div class="chart-tooltip__row"><span><span class="chart-tooltip__dot"></span>Média do período</span>' +
            '<strong>' + money.format(avg) + '</strong></div>' +
            (diff !== null ? '<div class="chart-tooltip__foot"><span>vs. anterior</span><strong class="' +
                (diff >= 0 ? 'is-up' : 'is-down') + '">' + (diff > 0 ? '+' : '') + diff + '%</strong></div>' : '') +
            (vsAvg !== null ? '<div class="chart-tooltip__foot"><span>vs. média</span><strong class="' +
                (vsAvg >= 0 ? 'is-up' : 'is-down') + '">' + (vsAvg > 0 ? '+' : '') + vsAvg + '%</strong></div>' : '');

        const { offsetLeft, offsetTop } = chart.canvas;
        el.style.left = offsetLeft + tooltip.caretX + 'px';
        el.style.top = offsetTop + tooltip.caretY - 10 + 'px';
        el.classList.add('is-visible');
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
                borderColor: '#966f9a', backgroundColor: 'rgba(180,142,183,.18)',
                pointBackgroundColor: '#966f9a', pointRadius: 3, pointHoverRadius: 6,
                tension: .35, fill: true, borderWidth: 2.5
            });
        }
        return Object.assign(base, {
            backgroundColor: '#b48eb7', hoverBackgroundColor: '#966f9a',
            borderRadius: 7, maxBarThickness: 46
        });
    }

    function renderSalesChart() {
        if (!window.Chart) return;
        const series = currentSeries();
        const config = {
            type: chartState.type,
            data: { labels: seriesLabels(series), datasets: [buildDataset(chartState.type, series)] },
            options: {
                maintainAspectRatio: false,
                animation: { duration: 500 },
                plugins: { legend: { display: false }, tooltip: { enabled: false, external: externalTooltipHandler } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#6b5570', font: { size: 11 } } },
                    y: {
                        beginAtZero: true, border: { display: false },
                        grid: { color: 'rgba(107,85,112,.08)' },
                        ticks: { color: '#6b5570', font: { size: 11 }, callback: (v) => moneyShort(v) }
                    }
                }
            }
        };
        if (chartState.salesChart) chartState.salesChart.destroy();
        chartState.salesChart = new window.Chart($('#salesChart'), config);

        const total = series.reduce((s, d) => s + d.total, 0);
        $('#chartSubtitle').textContent = 'Total no período: ' + money.format(total);
    }

    const PERIOD_LABELS = {
        today: 'Vendas de hoje', '7d': 'Vendas dos últimos 7 dias',
        '30d': 'Vendas dos últimos 30 dias', '12m': 'Vendas dos últimos 12 meses'
    };

    function initChartFilters() {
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

    /* ─────────────────── Mais vendidos no mês ─────────────────── */

    /* Iniciais para o avatar/miniatura de fallback (quando não há foto). */
    function initials(name) {
        return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    }

    function renderTopProducts(products) {
        const list = $('#topList');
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
                '<span class="thumb" data-initial="' + initials(p.name) + '">' +
                    '<img src="' + p.image_url + '" alt="' + p.name + '" loading="lazy" ' +
                    'onerror="this.remove()"></span>' +
                '<div class="top-body">' +
                    '<div class="top-row"><span class="top-name">' + p.name + '</span>' +
                    '<strong>' + int.format(p.sold) + ' un.</strong></div>' +
                    '<div class="top-bar"><div class="top-bar__fill" style="width:' + pct + '%"></div></div>' +
                    '<small>' + money.format(p.revenue) + ' em vendas</small>' +
                '</div>';
            list.append(li);
        });
    }

    /* ─────────────────────── Clientes ─────────────────────── */

    function renderCustomers(c) {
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
                        backgroundColor: ['#966f9a', '#f0e4f1'],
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
                '<span class="avatar">' + initials(cli.name) + '</span>' +
                '<div class="cust-body"><span class="cust-name">' + cli.name + '</span>' +
                '<small>' + int.format(cli.orders) + ' pedido' + (cli.orders === 1 ? '' : 's') + '</small></div>' +
                '<strong>' + money.format(cli.spent) + '</strong>';
            list.append(li);
        });
    }

    /* ──────────────────────── Estoque ──────────────────────── */

    function renderStock(s) {
        const attention = s.low + s.out;
        $('[data-stock="attention"]').textContent = int.format(attention);
        $('[data-stock="healthy"]').textContent = int.format(s.healthy);
        $('[data-stock="low"]').textContent = int.format(s.low);
        $('[data-stock="out"]').textContent = int.format(s.out);
        $('[data-stock="units"]').textContent = int.format(s.units) + ' un. em estoque';

        if (window.Chart) {
            const canvas = $('#stockRing');
            if (chartState.stockChart) chartState.stockChart.destroy();
            chartState.stockChart = new window.Chart(canvas, {
                type: 'doughnut',
                data: {
                    labels: ['Saudável', 'Baixo', 'Esgotado'],
                    datasets: [{
                        data: [s.healthy, s.low, s.out],
                        backgroundColor: ['#7bbf93', '#e6b566', '#a8434f'],
                        borderWidth: 0
                    }]
                },
                options: {
                    maintainAspectRatio: false, cutout: '72%',
                    plugins: {
                        legend: { display: false },
                        tooltip: { callbacks: { label: (ctx) => ctx.label + ': ' + ctx.parsed + ' produto(s)' } }
                    }
                }
            });
        }

        const list = $('#stockList');
        list.innerHTML = '';
        if (!s.reposicao || !s.reposicao.length) {
            list.innerHTML = '<li class="empty">Estoque saudável — nada para repor. ✓</li>';
            return;
        }
        s.reposicao.forEach((p) => {
            const out = p.stock === 0;
            const li = document.createElement('li');
            li.className = 'stock-item ' + (out ? 'is-out' : 'is-low');
            li.innerHTML =
                '<span class="sev-dot" aria-hidden="true"></span>' +
                '<div class="stock-body"><span class="stock-name">' + p.name + '</span>' +
                (p.variant ? '<small>' + p.variant + '</small>' : '') + '</div>' +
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
        list.innerHTML = '';
        if (!orders || !orders.length) {
            list.innerHTML = '<li class="empty">Nenhum pedido ainda.</li>';
            return;
        }
        orders.forEach((o) => {
            const li = document.createElement('li');
            li.innerHTML =
                '<div class="order-body"><span class="order-customer">' + o.customer + '</span>' +
                '<small>' + o.code + ' · ' + timeAgo(o.created_at) + '</small></div>' +
                '<div class="order-side"><strong>' + money.format(o.total) + '</strong>' +
                '<span class="status-badge status-badge--' + o.status + '">' +
                (STATUS[o.status] || o.status) + '</span></div>';
            list.append(li);
        });
    }

    /* ──────────────────────── Carga ──────────────────────── */

    async function loadDashboard() {
        const status = $('#status');
        try {
            const data = await fetchDashboard();
            chartState.data = data;
            if (data.period_label) $('#periodBadge').textContent = data.period_label;
            renderKpis(data.kpis);
            renderTopProducts(data.top_products);
            renderCustomers(data.customers);
            renderStock(data.stock);
            renderRecentOrders(data.recent_orders);
            $('#chartTitle').textContent = PERIOD_LABELS[chartState.period];
            renderSalesChart();
            initChartFilters();
            status.hidden = true;
        } catch (err) {
            console.error(err);
            status.textContent = err && err.code === 'auth-cancelled'
                ? 'Entre para ver o painel.'
                : err.status === 401
                    ? 'Sua sessão expirou. Entre novamente.'
                    : 'Não foi possível carregar o painel. Recarregue a página.';
        }
    }

    /* ──────────────────────── Sidebar ──────────────────────── */

    function initSidebar() {
        const body = document.body;
        const toggle = $('#toggle');
        const arrow = $('#arrow');
        const sync = () => {
            toggle.setAttribute('aria-expanded', String(body.classList.contains('menu-open')));
            arrow.setAttribute('aria-expanded', String(!body.classList.contains('collapsed')));
        };
        const close = () => { body.classList.remove('menu-open'); sync(); };

        try { body.classList.toggle('collapsed', localStorage.getItem('amo_admin_collapsed') === '1'); } catch (e) { }

        toggle.addEventListener('click', () => { body.classList.toggle('menu-open'); sync(); });
        arrow.addEventListener('click', () => {
            const collapsed = body.classList.toggle('collapsed');
            try { localStorage.setItem('amo_admin_collapsed', collapsed ? '1' : '0'); } catch (e) { }
            sync();
        });
        $('#overlay').addEventListener('click', close);
        $('.menu').addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
        window.matchMedia('(max-width: 900px)').addEventListener('change', close);
        sync();
    }

    initSidebar();
    loadDashboard();
})();