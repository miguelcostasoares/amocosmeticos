/* AMO COSMÉTICOS — PAINEL ADMIN (depende de api.js e Chart.js) */
(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

    /* ── Dados: mock (se existir) ou API ── */
    function fetchDashboard() {
        if (window.AMO_ADMIN_MOCK) return Promise.resolve(window.AMO_ADMIN_MOCK);
        // O token será gravado pela futura tela de login
        return window.AmoAPI.getAdminDashboard(sessionStorage.getItem('amo_admin_token'));
    }

    /* ── Renderização ── */
    function renderKpis(data) {
        const yesterday = data.sales_7d[data.sales_7d.length - 2];
        const change = yesterday && yesterday.total
            ? Math.round((data.sales_today.total / yesterday.total - 1) * 100)
            : null;
        const values = {
            salesToday: money.format(data.sales_today.total),
            ordersToday: data.sales_today.count + ' pedidos' +
                (change === null ? '' : ', ' + (change > 0 ? '+' : '') + change + '% vs. ontem'),
            ticket: data.month_orders ? 'Ticket médio: ' + money.format(data.month_revenue / data.month_orders) : '',
            monthRevenue: money.format(data.month_revenue),
            pendingOrders: data.pending_orders,
            lowStockCount: data.low_stock_count
        };
        Object.entries(values).forEach(([key, value]) => {
            $('[data-kpi="' + key + '"]').textContent = value;
        });
    }

    function renderChart(days) {
        if (!window.Chart) return;
        new window.Chart($('#salesChart'), {
            type: 'bar',
            data: {
                // 'T00:00' evita que a data volte um dia por causa do fuso
                labels: days.map((d) => new Date(d.date + 'T00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })),
                datasets: [{ data: days.map((d) => d.total), backgroundColor: '#b48eb7', hoverBackgroundColor: '#966f9a', borderRadius: 6, maxBarThickness: 44 }]
            },
            options: {
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => money.format(ctx.parsed.y) } }
                },
                scales: {
                    x: { grid: { display: false } },
                    y: { beginAtZero: true, ticks: { callback: (v) => money.format(v) } }
                }
            }
        });
    }

    const STATUS = { pending: 'Pendente', paid: 'Pago', shipped: 'Enviado' };

    /* Lista genérica: cada linha tem título, detalhe e valor */
    function renderList(selector, rows, emptyText) {
        const list = $(selector);
        if (!rows.length) {
            list.textContent = emptyText;
            return;
        }
        rows.forEach(([title, detail, value]) => {
            const li = document.createElement('li');
            const text = document.createElement('span');
            const small = document.createElement('small');
            const strong = document.createElement('strong');
            text.textContent = title;
            small.textContent = detail;
            strong.textContent = value;
            text.append(small);
            li.append(text, strong);
            list.append(li);
        });
    }

    function renderLists(data) {
        renderList('#stockList', data.low_stock.map((p) =>
            [p.name, p.variant || '', p.stock_quantity ? p.stock_quantity + ' un.' : 'Esgotado']
        ), 'Nenhum produto precisa de reposição.');
        renderList('#ordersList', (data.recent_orders || []).map((o) =>
            [o.customer, o.code + ', ' + (STATUS[o.status] || o.status), money.format(o.total)]
        ), 'Nenhum pedido ainda.');
        renderList('#topList', (data.top_products || []).map((p) =>
            [p.name, '', p.sold + ' un.']
        ), 'Nenhuma venda neste mês.');
    }

    async function loadDashboard() {
        const status = $('#status');
        try {
            const data = await fetchDashboard();
            renderKpis(data);
            renderLists(data);
            renderChart(data.sales_7d);
            status.hidden = true;
        } catch (err) {
            console.error(err);
            status.textContent = err.status === 401
                ? 'Sua sessão expirou. Entre novamente.'
                : 'Não foi possível carregar o dashboard. Recarregue a página.';
        }
    }

    /* ── Sidebar ── */
    function initSidebar() {
        const mobile = window.matchMedia('(max-width: 900px)');
        const body = document.body;
        const toggle = $('#toggle'); // hambúrguer (mobile)
        const arrow = $('#arrow');   // seta (desktop)
        const sync = () => {
            toggle.setAttribute('aria-expanded', String(body.classList.contains('menu-open')));
            arrow.setAttribute('aria-expanded', String(!body.classList.contains('collapsed')));
        };
        const close = () => { body.classList.remove('menu-open'); sync(); };

        try { body.classList.toggle('collapsed', localStorage.getItem('amo_admin_collapsed') === '1'); } catch (e) { }

        toggle.addEventListener('click', () => {
            body.classList.toggle('menu-open');
            sync();
        });
        arrow.addEventListener('click', () => {
            const collapsed = body.classList.toggle('collapsed');
            try { localStorage.setItem('amo_admin_collapsed', collapsed ? '1' : '0'); } catch (e) { }
            sync();
        });
        $('#overlay').addEventListener('click', close);
        $('.menu').addEventListener('click', close);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
        mobile.addEventListener('change', close);
        sync();
    }

    /* ── Navegação por hash ── */
    function route() {
        const links = Array.from(document.querySelectorAll('.menu a'));
        const active = links.find((a) => a.hash === location.hash) || links[0];
        links.forEach((a) => a.removeAttribute('aria-current'));
        active.setAttribute('aria-current', 'page');
        $('#title').textContent = active.title;
        const isDashboard = active.dataset.view === 'dashboard';
        // a seção usa o id "dashboard"
        $('#dashboard').hidden = !isDashboard;
        $('#soon').hidden = isDashboard;
        window.scrollTo(0, 0);
    }

    window.addEventListener('hashchange', route);
    initSidebar();
    route();
    loadDashboard();
})();