/* AMO COSMÉTICOS — TELA DE PRODUTOS (depende de api.js)
   Sem dados mockados: tudo passa pelo window.AmoAPI, que fala com o
   backend Flask real. O token de admin é lido de sessionStorage, do
   mesmo jeito que o dashboard.js já faz — quando a tela de login
   existir, basta ela gravar 'amo_admin_token' que tudo aqui já funciona. */
(function () {
    'use strict';

    const $ = (sel, ctx) => (ctx || document).querySelector(sel);
    const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));
    const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
    const LOW_STOCK_THRESHOLD = 5;
    const PAGE_SIZE = 12;

    // O token de admin agora é gerenciado pelo auth-dashboard.js: ele cuida de
    // ler o sessionStorage, checar expiração e, se preciso, abrir o popup de
    // login antes de liberar a ação. getToken() continua existindo só para
    // não quebrar os ~15 call sites abaixo — mas agora é assíncrona.
    async function getToken(reasonText) {
        return window.AmoAdminAuth.ensureAuth(reasonText);
    }

    /* ── Estado da tela ── */
    const state = {
        page: 1,
        filters: { q: '', line: '', cat: '', status: '', stock: '' },
        lines: [],
        categories: [],
        needs: [],
        lastListResult: null,
        searchDebounce: null,
        // Queridinhos da semana (weekly_picks): ids em curadoria no momento.
        // Carregado sob demanda ao abrir o modal (GET /api/weekly-picks, público).
        weeklyPickIds: null   // null = ainda não carregado; Set<number> depois
    };

    const WEEKLY_PICKS_MAX = 8; // mesmo limite do backend (WeeklyPickSetIn)

    /* ── Estado do formulário em edição (produto atual do modal) ── */
    const formState = {
        editingSlug: null,   // null = criando; string = editando esse slug
        comboMode: false,    // true = formulário está criando/editando um combo
        wasWeeklyPick: false, // true = o produto em edição já estava nos queridinhos
        mainImageUrl: '',
        gallery: [],          // [{ url }]
        variants: [],         // [{ id?, variant_group_label, name, price, old_price, stock_quantity, display_order }]
        benefits: [],         // [string]
        comboItems: [],       // [{ slug, name, main_image_url }]
        pendingNeeds: [],     // [{ tempSlug, name }] — criadas no botão "+", mas só viram reais no POST/PUT do produto
        // Prateleiras da home escolhidas no menu em cascata (só produtos avulsos):
        // subconjunto de ['mais-vendidos', 'ofertas']. Combo é sempre ['combos'].
        // Vai no payload como home_shelves; a persistência fica para o backend.
        homeShelves: []
    };

    /* ════════════════════ Resumo (cards do topo) ════════════════════ */
    async function loadSummary() {
        try {
            const token = await getToken('Entre para ver o resumo de produtos.');
            if (!token) return; // popup cancelado — tela permanece, sem dados de resumo
            const summary = await window.AmoAPI.getProductSummary(token);
            Object.entries(summary).forEach(([key, value]) => {
                $$('[data-summary="' + key + '"]').forEach((el) => { el.textContent = value; });
            });
        } catch (err) {
            console.error('Falha ao carregar resumo de produtos', err);
        }
    }

    /* ════════════════════ Filtros auxiliares (linhas/categorias/needs) ════════════════════ */
    async function loadFilterData() {
        const [lines, categories, needs] = await Promise.all([
            window.AmoAPI.listLines(),
            window.AmoAPI.listCategories(),
            window.AmoAPI.listNeeds()
        ]);
        state.lines = lines;
        state.categories = categories;
        state.needs = needs;

        const lineSelect = $('#filterLine');
        lines.forEach((line) => {
            const opt = document.createElement('option');
            opt.value = line.slug;
            opt.textContent = line.name;
            lineSelect.append(opt);
        });

        renderCategoryFilterOptions();
        renderCategorySelectInForm();
        renderNeedsSelect();
    }

    function renderCategoryFilterOptions(lineSlug) {
        const select = $('#filterCategory');
        select.innerHTML = '<option value="">Todas as categorias</option>';
        state.categories
            .filter((c) => !lineSlug || c.line_slug === lineSlug)
            .forEach((c) => {
                const opt = document.createElement('option');
                opt.value = c.slug;
                opt.textContent = c.name;
                select.append(opt);
            });
    }

    /* ── Seletor de categoria ──
       No painel, "categoria" = linha (product_lines) e "subcategoria" = categories.
       creating: null | 'nova-linha' | slug da linha que recebe a nova subcategoria. */
    const catPicker = { open: false, creating: null };

    /** Chamado quando as listas são (re)carregadas: mantém o campo em sincronia. */
    function renderCategorySelectInForm() {
        setCategory($('#fCategory').value);
        if (catPicker.open) renderCatPanel();
    }

    /** Define a subcategoria escolhida (id vazio limpa o campo). */
    function setCategory(id) {
        const cat = state.categories.find((c) => String(c.id) === String(id));
        $('#fCategory').value = cat ? cat.id : '';
        // categoria em cinza + subcategoria em destaque (ou o placeholder)
        const text = $('#catTriggerText');
        text.textContent = '';
        text.classList.toggle('is-placeholder', !cat);
        if (cat) {
            const line = document.createElement('small');
            line.textContent = cat.line_name + ' ›';
            text.append(line, ' ' + cat.name);
        } else {
            text.textContent = 'Selecione…';
        }
        $('#catTrigger').classList.remove('is-invalid');
    }

    function toggleCatPanel(open) {
        catPicker.open = open;
        catPicker.creating = null;
        $('#catPanel').hidden = !open;
        $('#catTrigger').setAttribute('aria-expanded', String(open));
        if (open) renderCatPanel();
    }

    /** Linha "+ nova ...": vira um campo de texto quando é a que está sendo criada. */
    function newRowHtml(target, label, placeholder) {
        if (catPicker.creating === target) {
            return '<input type="text" class="cat-new" maxlength="80" placeholder="' + placeholder + '">';
        }
        return '<button type="button" class="cat-add" data-target="' + escapeAttr(target) + '">' + label + '</button>';
    }

    function renderCatPanel() {
        const term = $('#catSearch').value.trim().toLowerCase();
        const box = $('#catPanelList');
        box.innerHTML = '';
        state.lines.forEach((line) => {
            const subs = state.categories.filter((c) =>
                c.line_slug === line.slug && (!term || c.name.toLowerCase().includes(term)));
            if (term && !subs.length) return;
            box.insertAdjacentHTML('beforeend', '<div class="cat-group">' + escapeHtml(line.name) + '</div>');
            subs.forEach((c) => {
                const selected = String(c.id) === $('#fCategory').value ? ' is-selected' : '';
                box.insertAdjacentHTML('beforeend',
                    '<button type="button" class="cat-opt' + selected + '" role="option" data-id="' + c.id + '">' +
                    escapeHtml(c.name) + '<small>' + (c.product_count || 0) + '</small></button>');
            });
            box.insertAdjacentHTML('beforeend',
                newRowHtml(line.slug, '+ Nova subcategoria', 'Nome da subcategoria + Enter'));
        });
        if (term && !box.children.length) {
            box.innerHTML = '<p class="cat-empty">Nenhuma subcategoria encontrada.</p>';
        }

        // "+ Nova categoria" fica fixo no rodapé do painel, fora da lista rolável
        $('#catPanelFooter').innerHTML = newRowHtml('nova-linha', '+ Nova categoria', 'Nome da categoria + Enter');

        const input = $('#catPanel .cat-new');
        if (input) input.focus();
    }

    /** Recarrega só linhas e categorias (os filtros da listagem atualizam ao recarregar a página). */
    async function refreshCategoryData() {
        const [lines, categories] = await Promise.all([
            window.AmoAPI.listLines(),
            window.AmoAPI.listCategories()
        ]);
        state.lines = lines;
        state.categories = categories;
    }

    /** Enter no campo "+ nova ...": cria a categoria ou a subcategoria na hora. */
    async function submitNewCategory(input) {
        const name = input.value.trim();
        if (!name) return;
        input.disabled = true;
        clearFormError();
                try {
            const token = await getToken('Entre para criar uma nova categoria.');
            if (!token) { input.disabled = false; return; }
            if (catPicker.creating === 'nova-linha') {
                const line = await window.AmoAPI.createLine({ name }, token);
                await refreshCategoryData();
                catPicker.creating = line.slug; // já pede a subcategoria dentro da nova categoria
                renderCatPanel();
            } else {
                const cat = await window.AmoAPI.createCategory({ name, line_slug: catPicker.creating }, token);
                await refreshCategoryData();
                setCategory(cat.id);
                toggleCatPanel(false);
            }
        } catch (err) {
            console.error(err);
            input.disabled = false;
            showFormError(err.status === 409
                ? 'Já existe uma subcategoria com esse nome em outra categoria.'
                : 'Não foi possível criar. Tente novamente.');
        }
    }

    function initCategoryPicker() {
        const picker = $('#catPicker');

        $('#catTrigger').addEventListener('click', () => toggleCatPanel(!catPicker.open));
        $('#catSearch').addEventListener('input', renderCatPanel);

        picker.addEventListener('click', (e) => {
            const opt = e.target.closest('.cat-opt');
            const add = e.target.closest('.cat-add');
            if (opt) {
                setCategory(opt.dataset.id);
                toggleCatPanel(false);
            } else if (add) {
                catPicker.creating = add.dataset.target;
                renderCatPanel();
            }
        });

        picker.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
                e.preventDefault(); // não deixa o Enter avançar a etapa do formulário
                if (e.target.classList.contains('cat-new')) submitNewCategory(e.target);
            }
            if (e.key === 'Escape' && catPicker.open) {
                e.stopPropagation();
                toggleCatPanel(false);
            }
        });

        // clique fora fecha (composedPath, pois o clique pode ter re-renderizado o alvo)
        document.addEventListener('click', (e) => {
            if (catPicker.open && !e.composedPath().includes(picker)) toggleCatPanel(false);
        });
    }

    function renderNeedsSelect() {
        // select oculto continua existindo e é quem o resto do código lê/escreve
        const select = $('#fNeeds');
        const selectedSlugs = new Set($$('#fNeeds option:checked').map((opt) => opt.value));
        select.innerHTML = '';
        state.needs.forEach((need) => {
            const opt = document.createElement('option');
            opt.value = need.slug;
            opt.textContent = need.name;
            opt.selected = selectedSlugs.has(need.slug);
            select.append(opt);
        });
        // renderNeedsCheckboxes() recria as <option> das pendentes em seguida,
        // então não precisamos duplicá-las aqui.
        renderNeedsCheckboxes();
    }

    function renderNeedsCheckboxes() {
        const container = $('#needsCheckboxList');
        const select = $('#fNeeds');
        const selectedSlugs = new Set($$('#fNeeds option:checked').map((opt) => opt.value));

        // garante que toda necessidade pendente tenha uma <option> correspondente
        // no select oculto (sem isso, o :checked e o payload não a enxergam)
        formState.pendingNeeds.forEach((pending) => {
            if (!$('#fNeeds option[value="' + CSS.escape(pending.tempSlug) + '"]')) {
                const opt = document.createElement('option');
                opt.value = pending.tempSlug;
                opt.textContent = pending.name;
                select.append(opt);
            }
        });

        container.innerHTML = '';

        const renderOne = (slug, name, isPending) => {
            const checked = selectedSlugs.has(slug);
            const label = document.createElement('label');
            label.className = 'need-checkbox' + (checked ? ' is-checked' : '') + (isPending ? ' is-pending' : '');
            label.dataset.slug = slug;
            label.innerHTML =
                '<input type="checkbox" value="' + escapeAttr(slug) + '"' + (checked ? ' checked' : '') + '>' +
                '<span>' + escapeHtml(name) + '</span>' +
                (isPending ? '<small class="need-pending-tag" title="Só é criada de verdade ao salvar o produto">nova</small>' : '');
            const checkbox = $('input', label);
            checkbox.addEventListener('change', () => {
                const opt = $('#fNeeds option[value="' + CSS.escape(slug) + '"]');
                if (opt) opt.selected = checkbox.checked;
                label.classList.toggle('is-checked', checkbox.checked);
            });
            container.append(label);
        };

        state.needs.forEach((need) => renderOne(need.slug, need.name, false));
        formState.pendingNeeds.forEach((pending) => renderOne(pending.tempSlug, pending.name, true));
    }

    // Necessidade criada pelo "+" não vai pro banco agora — fica só no
    // formState.pendingNeeds até o produto ser realmente salvo (handleSubmit
    // é quem chama createNeed() de verdade, uma a uma, antes de montar o
    // payload). Assim, se o modal for fechado sem salvar o produto, nenhuma
    // necessidade "lixo" sobra no banco.
    function handleCreateNeed() {
        const input = $('#newNeedInput');
        const name = input.value.trim();
        if (!name) return;

        // evita duplicar (comparando com o que já existe de verdade e com outras pendentes)
        const alreadyExists = state.needs.some((n) => n.name.toLowerCase() === name.toLowerCase())
            || formState.pendingNeeds.some((n) => n.name.toLowerCase() === name.toLowerCase());
        if (alreadyExists) {
            showFormError('Já existe uma necessidade com esse nome.');
            input.value = '';
            return;
        }

        const tempSlug = 'temp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
        formState.pendingNeeds.push({ tempSlug, name });

        renderNeedsCheckboxes();
        // já marca a necessidade recém-criada (ela só existe no <select> via opção injetada em renderNeedsCheckboxes)
        const opt = $('#fNeeds option[value="' + CSS.escape(tempSlug) + '"]');
        if (opt) opt.selected = true;
        $$('.need-checkbox', $('#needsCheckboxList')).forEach((label) => {
            if (label.dataset.slug === tempSlug) label.classList.add('is-checked');
        });

        input.value = '';
        $('#newNeedRow').hidden = true;
    }

    /* ════════════════════ Listagem / tabela ════════════════════ */
    function buildListParams() {
        return {
            q: state.filters.q || undefined,
            line: state.filters.line || undefined,
            cat: state.filters.cat || undefined,
            page: state.page,
            page_size: PAGE_SIZE,
            sort: 'name',
            include_inactive: true // admin precisa ver ativos e inativos; o backend só obedece com token de admin
        };
    }

    /* sale_only e price_max não cobrem status/estoque — esses dois filtros
       são aplicados no cliente sobre a página recebida, já que o backend
       hoje não expõe ?status= nem ?stock=. Fica documentado aqui para,
       se o volume crescer, migrarmos esse filtro para query params novos
       no backend (ver app.py: ProductListQuery). */
    function applyClientSideFilters(items) {
        return items.filter((p) => {
            if (state.filters.status === 'active' && !p.is_active) return false;
            if (state.filters.status === 'inactive' && p.is_active) return false;
            if (state.filters.stock === 'low' && !(p.stock_quantity > 0 && p.stock_quantity <= LOW_STOCK_THRESHOLD)) return false;
            if (state.filters.stock === 'out' && p.stock_quantity !== 0) return false;
            return true;
        });
    }

    async function loadProducts() {
        const status = $('#status');
        status.hidden = false;
        status.textContent = 'Carregando…';
        try {
            const token = await getToken('Entre para ver a lista de produtos.');
            if (!token) { status.textContent = 'Entre para ver os produtos.'; return; }
            const result = await window.AmoAPI.listProducts(buildListParams(), token);
            state.lastListResult = result;
            const filtered = applyClientSideFilters(result.items || []);
            renderTable(filtered);
            renderPagination(result.pagination);
            status.hidden = true;
        } catch (err) {
            console.error(err);
            status.hidden = false;
            // getToken() já valida com o backend antes de chegar aqui, então um
            // 401 nesse ponto é raridade (ex.: token revogado no meio da requisição).
            status.textContent = err.status === 401
                ? 'Sua sessão expirou. Entre novamente.'
                : 'Não foi possível carregar os produtos. Recarregue a página.';
        }
    }

    function renderTable(items) {
        const tbody = $('#productsTbody');
        const empty = $('#tableEmpty');
        tbody.innerHTML = '';

        if (!items.length) {
            empty.hidden = false;
            return;
        }
        empty.hidden = true;

        items.forEach((p) => {
            const tr = document.createElement('tr');

            const stockClass = p.stock_quantity === 0 ? 'is-out' : (p.stock_quantity <= LOW_STOCK_THRESHOLD ? 'is-low' : '');
            const stockLabel = p.stock_quantity === 0 ? 'Esgotado' : p.stock_quantity + ' un.';

            tr.innerHTML =
                '<td class="col-image"><img class="product-thumb" src="' + escapeAttr(p.main_image_url) + '" alt="' + escapeAttr(p.name) + '"></td>' +
                '<td class="product-name-cell"><strong>' + escapeHtml(p.name) + '</strong><small>' + escapeHtml(p.brand) + '</small></td>' +
                '<td>' + escapeHtml(p.category) + '</td>' +
                '<td class="price-cell">' + money.format(p.price) +
                    (p.old_price ? '<s>' + money.format(p.old_price) + '</s>' : '') + '</td>' +
                '<td class="stock-cell ' + stockClass + '">' + stockLabel + '</td>' +
                '<td></td>' +
                '<td class="row-actions-table"></td>';

            const statusCell = tr.children[5];
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'status-pill ' + (p.is_active ? 'status-pill--active' : 'status-pill--inactive');
            pill.textContent = p.is_active ? 'Ativo' : 'Inativo';
            pill.addEventListener('click', () => toggleStatus(p));
            statusCell.append(pill);

            const actionsCell = tr.children[6];
            const editBtn = iconButton('Editar produto', '<path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M14 6l4 4"/>');
            editBtn.addEventListener('click', () => openEditModal(p.slug));
            const deleteBtn = iconButton('Excluir produto', '<path d="M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M7 7l1 13a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-13"/>');
            deleteBtn.classList.add('icon-btn--remove');
            deleteBtn.addEventListener('click', () => openDeleteConfirm(p));
            actionsCell.append(editBtn, deleteBtn);

            tbody.append(tr);
        });
    }

    function iconButton(label, pathsHtml) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'icon-btn';
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.innerHTML = '<svg viewBox="0 0 24 24">' + pathsHtml + '</svg>';
        return btn;
    }

    function renderPagination(pagination) {
        const wrap = $('#pagination');
        wrap.innerHTML = '';
        if (!pagination || pagination.total_pages <= 1) return;

        const makeBtn = (label, page, disabled, active) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.disabled = !!disabled;
            if (active) btn.classList.add('is-active');
            btn.addEventListener('click', () => { state.page = page; loadProducts(); });
            return btn;
        };

        wrap.append(makeBtn('‹', Math.max(1, pagination.page - 1), pagination.page === 1, false));
        for (let i = 1; i <= pagination.total_pages; i++) {
            wrap.append(makeBtn(String(i), i, false, i === pagination.page));
        }
        wrap.append(makeBtn('›', Math.min(pagination.total_pages, pagination.page + 1), pagination.page === pagination.total_pages, false));
    }

    async function toggleStatus(product) {
        try {
            const token = await getToken('Entre para alterar o status do produto.');
            if (!token) return;
            await window.AmoAPI.toggleProductStatus(product.slug, !product.is_active, token);
            loadProducts();
            loadSummary();
        } catch (err) {
            console.error(err);
            alert('Não foi possível alterar o status do produto.');
        }
    }

    /* ════════════════════ Exclusão ════════════════════ */
    let productPendingDelete = null;

    function openDeleteConfirm(product) {
        productPendingDelete = product;
        cancelHold(); // garante o botão "zerado" ao (re)abrir
        $('#confirmDeleteText').textContent = 'Tem certeza que deseja excluir "' + product.name + '"? Esta ação não pode ser desfeita.';
        $('#confirmDeleteOverlay').hidden = false;
    }

    function closeDeleteConfirm() {
        productPendingDelete = null;
        cancelHold();
        $('#confirmDeleteOverlay').hidden = true;
    }

    /* ── Exclusão por "segurar o botão" ──
       Em vez de um clique, o admin segura o botão por HOLD_MS. O preenchimento
       (.hold-fill) mostra o progresso; soltar/sair antes de completar cancela.
       Protege contra exclusão acidental com um clique. */
    const HOLD_MS = 1500;
    const holdState = { timer: null, active: false };

    function startHold() {
        if (holdState.active || !productPendingDelete) return;
        holdState.active = true;
        const btn = $('#btnConfirmDelete');
        const fill = $('.hold-fill', btn);
        if (fill) fill.style.transitionDuration = HOLD_MS + 'ms';
        btn.classList.add('is-holding');
        // o segundo frame garante que a transição de width (0 → 100%) dispare
        requestAnimationFrame(() => {
            if (holdState.active) btn.classList.add('is-filling');
        });
        holdState.timer = setTimeout(() => {
            cancelHold();
            confirmDelete();
        }, HOLD_MS);
    }

    function cancelHold() {
        holdState.active = false;
        clearTimeout(holdState.timer);
        holdState.timer = null;
        const btn = $('#btnConfirmDelete');
        if (!btn) return;
        btn.classList.remove('is-holding', 'is-filling');
        // volta o preenchimento rápido (sem a duração longa do hold)
        const fill = $('.hold-fill', btn);
        if (fill) fill.style.transitionDuration = '';
    }

    function initHoldToDelete() {
        const btn = $('#btnConfirmDelete');
        if (!btn) return;
        // Ponteiro (mouse/touch/caneta): segura para preencher, solta para cancelar
        btn.addEventListener('pointerdown', (e) => { e.preventDefault(); startHold(); });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach((evt) => {
            btn.addEventListener(evt, cancelHold);
        });
        // Teclado: Espaço/Enter mantidos pressionados contam como "segurar"
        btn.addEventListener('keydown', (e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startHold(); }
        });
        btn.addEventListener('keyup', (e) => {
            if (e.key === ' ' || e.key === 'Enter') cancelHold();
        });
        btn.addEventListener('blur', cancelHold);
    }

    async function confirmDelete() {
        if (!productPendingDelete) return;
        try {
            const token = await getToken('Entre para excluir o produto.');
            if (!token) return;
            await window.AmoAPI.deleteProduct(productPendingDelete.slug, token);
            closeDeleteConfirm();
            loadProducts();
            loadSummary();
        } catch (err) {
            console.error(err);
            if (err.status === 409) {
                alert('Este produto compõe um combo e não pode ser excluído. Remova-o do combo primeiro.');
            } else {
                alert('Não foi possível excluir o produto.');
            }
        }
    }

    /* ════════════════════ Modal: abrir / fechar / abas ════════════════════ */
    /* Carrega (uma vez) os ids que estão nos Queridinhos da semana, para o
       checkbox saber se o produto já faz parte da curadoria. Rota pública. */
    async function ensureWeeklyPickIds(force) {
        if (state.weeklyPickIds && !force) return state.weeklyPickIds;
        try {
            const picks = await window.AmoAPI.listWeeklyPicks();
            state.weeklyPickIds = new Set(
                (picks || []).map((p) => p.product && p.product.id).filter(Boolean)
            );
        } catch (err) {
            console.error('Falha ao carregar queridinhos da semana', err);
            state.weeklyPickIds = new Set();
        }
        return state.weeklyPickIds;
    }

    /* Liga/desliga o modo combo: revela a composição do combo, esconde a seção
       de variantes e ajusta o rótulo. Um combo continua sendo um produto normal
       no backend — só carrega os itens que o compõem (combo_item_slugs). */
    function setComboMode(on) {
        formState.comboMode = on;
        $('#productForm').classList.toggle('is-combo', on);
        // em combo, a posição ordena a seção de combos da home
        $('#fDisplayOrderLabel').textContent = on ? 'Posição na seção de combos' : 'Posição na vitrine';
        // o combo tem um fluxo de etapas próprio (enxuto) — reconstrói o stepper
        // e reinicia na primeira etapa, pois a sequência mudou.
        buildStepper();
        showStep(1, true);
        renderShelfTrigger();
        renderPositionPreview();
    }

    /* ── Referência de posição dentro do menu de edição ──
       Para a "Posição" não ser um número no escuro: busca a lista atual (uma vez
       por abertura do modal) e mostra a ordem da seção, com este item encaixado
       na posição digitada. Em combo mostra a seção de combos; em produto mostra
       os que já têm posição fixada. */
    async function loadPositionPreview() {
        if (!state.positionList) {
            try {
                const res = await window.AmoAPI.listProducts({ page_size: 100 });
                state.positionList = res.items || [];
            } catch (err) {
                console.error('Falha ao carregar a ordem da seção', err);
                state.positionList = [];
            }
        }
        renderPositionPreview();
    }

    function rankByPos(a, b) {
        const ra = a.pos > 0 ? a.pos : Infinity;
        const rb = b.pos > 0 ? b.pos : Infinity;
        return (ra - rb) || (b.popularity - a.popularity || 0);
    }

    function renderPositionPreview() {
        const box = $('#positionPreview');
        if (!box || $('#productModalOverlay').hidden || !state.positionList) return;

        // grupo de referência conforme o modo
        const group = formState.comboMode
            ? { label: 'Ordem atual da seção de combos', items: state.positionList.filter((p) => p.line === 'combos') }
            : { label: 'Produtos com posição fixada', items: state.positionList.filter((p) => (p.display_order || 0) > 0) };

        const typed = Number($('#fDisplayOrder').value) || 0;
        if (!group.items.length && !typed) { box.hidden = true; box.innerHTML = ''; return; }

        // outros itens + este item (na posição digitada), tudo reordenado por posição
        const rows = group.items
            .filter((p) => p.slug !== formState.editingSlug)
            .map((p) => ({ name: p.name, pos: p.display_order || 0, popularity: p.popularity || 0, self: false }));
        rows.push({ name: $('#fName').value.trim() || 'Este item', pos: typed, popularity: Infinity, self: true });
        rows.sort(rankByPos);

        box.hidden = false;
        box.innerHTML =
            '<p class="position-preview-title">' + escapeHtml(group.label) + '</p>' +
            '<ol class="position-preview-list">' +
            rows.map((it, i) =>
                '<li class="' + (it.self ? 'is-self' : '') + '">' +
                '<b>' + (i + 1) + 'º</b>' +
                '<span>' + escapeHtml(it.name) + '</span>' +
                '<small>' + (it.pos > 0 ? 'pos ' + it.pos : 'auto') + '</small></li>'
            ).join('') +
            '</ol>';
    }

    function openCreateModal() {
        resetForm();
        $('#productModalTitle').textContent = 'Novo produto';
        ensureWeeklyPickIds();
        $('#productModalOverlay').hidden = false;
        loadPositionPreview();
        showStep(1, true);
    }

    function openCreateComboModal() {
        resetForm();
        setComboMode(true);
        $('#productModalTitle').textContent = 'Novo combo';
        ensureWeeklyPickIds();
        // Já começa na categoria da linha "Combos" quando ela existir, para o
        // combo cair na vitrine certa do catálogo. (A home lista combos por
        // isCombo de qualquer jeito, mas manter a linha correta é mais limpo.)
        const comboCat = state.categories.find((c) => c.line_slug === 'combos');
        if (comboCat) setCategory(comboCat.id);
        $('#productModalOverlay').hidden = false;
        loadPositionPreview();
        showStep(1, true);
    }

    async function openEditModal(slug) {
        resetForm();
        $('#productModalTitle').textContent = 'Editar produto';
        $('#productModalOverlay').hidden = false;
        showStep(1, true);

        const picks = await ensureWeeklyPickIds();
        try {
            const product = await window.AmoAPI.getProduct(slug);
            fillFormWithProduct(product);
            const isCombo = Array.isArray(product.items) && product.items.length > 0;
            setComboMode(isCombo);
            $('#productModalTitle').textContent = isCombo ? 'Editar combo' : 'Editar produto';
            // marca o checkbox se o produto já está nos queridinhos da semana
            formState.wasWeeklyPick = picks.has(product.id);
            $('#fIsWeeklyPick').checked = formState.wasWeeklyPick;
            loadPositionPreview();
        } catch (err) {
            console.error(err);
            showFormError('Não foi possível carregar os dados do produto.');
        }
    }

    function closeModal() {
        $('#productModalOverlay').hidden = true;
    }

    /* ════════════════════ Wizard: etapas do modal ════════════════════ */
    const STEP_ANIMATION_MS = 380;

    /* A sequência de etapas muda conforme o modo. Cada etapa referencia um ou
       mais painéis (data-pane) exibidos juntos.
       - Produto: 7 etapas, uma por painel.
       - Combo: 5 etapas enxutas. Começa pelos PRODUTOS DO COMBO (o mais
         importante), junta "nome + fotos" e "estoque + categoria/destaque", e
         deixa de fora variantes e necessidades (não fazem sentido em combo). */
    const PRODUCT_FLOW = [
        { label: 'Nome e descrição', panes: ['info'] },
        { label: 'Fotos', panes: ['photos'] },
        { label: 'Preço', panes: ['price'] },
        { label: 'Peso e dimensões', panes: ['shipping'] },
        { label: 'Inventário', panes: ['stock'] },
        { label: 'Categoria e destaque', panes: ['publish'] },
        { label: 'Necessidades e benefícios', panes: ['needs'] }
    ];
    const COMBO_FLOW = [
        { label: 'Produtos do combo', panes: ['combo'] },
        { label: 'Nome e fotos', panes: ['info', 'photos'] },
        { label: 'Preço', panes: ['price'] },
        { label: 'Peso e dimensões', panes: ['shipping'] },
        { label: 'Publicação', panes: ['stock', 'publish'] }
    ];

    const wizard = { current: 1, cleanupTimer: null };
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const ANIMATION_CLASSES = ['is-leaving', 'slide-in-next', 'slide-in-prev', 'slide-out-next', 'slide-out-prev'];

    function activeFlow() {
        return formState.comboMode ? COMBO_FLOW : PRODUCT_FLOW;
    }
    function stepCount() {
        return activeFlow().length;
    }
    /** Elementos de painel de uma etapa (1-based) do fluxo atual. */
    function panesOfStep(step) {
        const def = activeFlow()[step - 1];
        if (!def) return [];
        return def.panes.map((key) => $('.form-pane[data-pane="' + key + '"]')).filter(Boolean);
    }

    /** Desenha o stepper conforme o fluxo atual (produto ou combo) e religa os cliques. */
    function buildStepper() {
        const ol = $('#stepper');
        ol.innerHTML = activeFlow().map((def, i) =>
            '<li data-step="' + (i + 1) + '">' +
            '<button type="button" class="step">' +
            '<span class="step-num">' + (i + 1) + '</span>' +
            '<span class="step-label">' + escapeHtml(def.label) + '</span>' +
            '</button></li>'
        ).join('');
        $$('.step', ol).forEach((btn) => {
            btn.addEventListener('click', () => goToStep(Number(btn.closest('li').dataset.step)));
        });
    }

    function updateWizardUi() {
        const step = wizard.current;
        const total = stepCount();
        $$('.stepper li').forEach((li) => {
            const n = Number(li.dataset.step);
            li.classList.toggle('is-active', n === step);
            li.classList.toggle('is-done', n < step);
            const btn = $('.step', li);
            if (n === step) btn.setAttribute('aria-current', 'step');
            else btn.removeAttribute('aria-current');
        });
        const def = activeFlow()[step - 1];
        $('#stepCaption').textContent = 'Etapa ' + step + ' de ' + total + (def ? ' — ' + def.label : '');
        $('#btnPrevStep').hidden = step === 1;
        $('#btnNextStep').hidden = step === total;
        $('#btnSaveProduct').hidden = step !== total;
    }

    /* Só troca o painel na tela (não valida). Avançar = painel novo entra pela
       direita; voltar = entra pela esquerda. `instant` pula a animação (abrir o modal). */
    function showStep(target, instant) {
        const total = stepCount();
        target = Math.max(1, Math.min(total, target));
        const from = wizard.current;
        const fromPanes = panesOfStep(from);
        const toPanes = panesOfStep(target);

        // encerra qualquer animação anterior que ainda esteja rodando
        clearTimeout(wizard.cleanupTimer);
        $$('.form-pane').forEach((p) => p.classList.remove(...ANIMATION_CLASSES));

        const animate = !instant && !reducedMotion.matches && from !== target;
        const dir = target > from ? 'next' : 'prev';

        // mostra só os painéis da etapa-alvo (pode ser mais de um)
        $$('.form-pane').forEach((p) => p.classList.toggle('is-active', toPanes.includes(p)));
        // etapa com mais de um painel: o viewport rola como um todo (modo "is-multi")
        $('#stepsViewport').classList.toggle('is-multi', toPanes.length > 1);
        toPanes.forEach((p) => { p.scrollTop = 0; });

        if (animate) {
            toPanes.forEach((p) => p.classList.add('slide-in-' + dir));
            // a saída animada (painel absoluto por cima) só vale quando sai de UM
            // painel para OUTRO painel único — com vários painéis eles se
            // sobreporiam. Nesse caso o painel que entra desliza e o anterior
            // some sem animação de saída.
            if (fromPanes.length === 1 && toPanes.length === 1 && !toPanes.includes(fromPanes[0])) {
                fromPanes[0].classList.add('is-leaving', 'slide-out-' + dir);
            }
            wizard.cleanupTimer = setTimeout(() => {
                $$('.form-pane').forEach((p) => p.classList.remove(...ANIMATION_CLASSES));
            }, STEP_ANIMATION_MS);
        }

        wizard.current = target;
        updateWizardUi();
    }

    /* Valida os campos da etapa usando as regras do próprio HTML (required, min, max, pattern)
       e mais algumas regras que o HTML não cobre. */
    /* Regras específicas por painel (as que o HTML não cobre). Retornam
       null quando está tudo certo, ou { field, message } com o problema. */
    const paneChecks = {
        photos() {
            if (!formState.mainImageUrl) {
                return { field: $('#mainImageDropzone'), message: 'Envie a imagem principal do produto.' };
            }
            return null;
        },
        price() {
            const vendaValue = moneyValue($('#fOldPrice'));
            const promoValue = moneyValue($('#fPrice'));
            if (!vendaValue) return { field: $('#fOldPrice'), message: 'Informe o preço de venda.' };
            if (promoValue > 0 && promoValue >= vendaValue) {
                return { field: $('#fPrice'), message: 'Preço promocional precisa ser menor que o preço de venda (ou deixe vazio).' };
            }
            return null;
        },
        shipping() {
            const weight = Number($('#fWeight').value);
            if (!weight || weight < 1 || weight > 30000) {
                return { field: $('#fWeight'), message: 'Peso embalado: informe um valor entre 1 e 30000 g.' };
            }
            if (shippingDimsSum() > 200) {
                return { field: $('#fLength'), message: 'A soma de comprimento + largura + altura não pode passar de 200 cm (hoje: ' + shippingDimsSum() + ' cm).' };
            }
            return null;
        },
        publish() {
            // a categoria vem de um campo hidden (seletor customizado), checagem manual
            if (!$('#fCategory').value) {
                return { field: $('#catTrigger'), message: 'Categoria: selecione ou crie uma.' };
            }
            return null;
        },
        combo() {
            if (formState.comboItems.length < 2) {
                return { field: $('#comboSearchInput'), message: 'Um combo precisa de pelo menos 2 produtos. Adicione os itens do combo.' };
            }
            return null;
        }
    };

    /* Ignora, na validação genérica do HTML, campos que pertencem a blocos
       escondidos pelo modo atual (seção só-combo fora do combo, ou seção que o
       combo esconde) — eles não devem bloquear o avanço. */
    function fieldAppliesToMode(field) {
        if (!formState.comboMode && field.closest('[data-combo-only]')) return false;
        if (formState.comboMode && field.closest('[data-combo-hide]')) return false;
        return true;
    }

    /* Valida uma etapa: regras do HTML (required/pattern/min/max) em todos os
       painéis da etapa + as regras específicas de cada painel. */
    function validateStep(step) {
        const panes = panesOfStep(step);

        for (const pane of panes) {
            const fields = $$('input, select, textarea', pane)
                .filter((f) => f.type !== 'file' && f.type !== 'hidden' && fieldAppliesToMode(f));
            for (const field of fields) {
                if (!field.checkValidity()) {
                    const block = field.closest('.field-block');
                    const span = block && block.querySelector('span');
                    const name = (span ? span.textContent : field.placeholder || 'Campo').replace('*', '').trim();
                    return { ok: false, field, message: name + ': ' + field.validationMessage };
                }
            }
        }

        for (const pane of panes) {
            const check = paneChecks[pane.dataset.pane];
            if (check) {
                const problem = check();
                if (problem) return { ok: false, field: problem.field, message: problem.message };
            }
        }

        return { ok: true };
    }

    function flagInvalid(result) {
        showFormError(result.message);
        if (result.field) {
            result.field.classList.add('is-invalid');
            // espera o painel terminar de deslizar para focar o campo
            setTimeout(() => result.field.focus(), STEP_ANIMATION_MS * 0.6);
        }
    }

    function validateAllSteps() {
        const total = stepCount();
        for (let s = 1; s <= total; s++) {
            const result = validateStep(s);
            if (!result.ok) {
                if (s !== wizard.current) showStep(s);
                flagInvalid(result);
                return false;
            }
        }
        return true;
    }

    /* Navegação com trava: para frente, só passa se as etapas intermediárias forem válidas.
       Para trás é livre. */
    function goToStep(target) {
        target = Math.max(1, Math.min(stepCount(), target));
        if (target === wizard.current) return;
        clearFormError();

        if (target > wizard.current) {
            for (let s = wizard.current; s < target; s++) {
                const result = validateStep(s);
                if (!result.ok) {
                    if (s !== wizard.current) showStep(s);
                    flagInvalid(result);
                    return;
                }
            }
        }
        showStep(target);
    }

    /* Navega até a etapa que contém determinado painel (data-pane), seja qual
       for o fluxo atual. Útil para levar a pessoa ao campo com erro vindo da API. */
    function goToPane(key) {
        const flow = activeFlow();
        const idx = flow.findIndex((def) => def.panes.includes(key));
        if (idx !== -1) showStep(idx + 1);
    }

    /* ── Resumo de frete (soma das medidas e peso cúbico) ── */
    /* Máscaras simples de digitação — mantêm o valor "limpo" (ponto decimal, só dígitos)
       para que Number(input.value) continue funcionando sem mudanças no resto do código. */
    function maskInteger(input) {
        input.value = input.value.replace(/\D/g, '').slice(0, 5); // até 30000 (5 dígitos)
    }

    function maskDecimal(input) {
        let v = input.value.replace(/[^\d.]/g, '');
        const firstDot = v.indexOf('.');
        if (firstDot !== -1) {
            v = v.slice(0, firstDot + 1) + v.slice(firstDot + 1).replace(/\./g, '');
        }
        const [intPart, decPart] = v.split('.');
        input.value = decPart !== undefined
            ? intPart.slice(0, 3) + '.' + decPart.slice(0, 1)
            : intPart.slice(0, 3);
    }

    function maskDigitsOnly(input, maxLen) {
        input.value = input.value.replace(/\D/g, '').slice(0, maxLen);
    }

    function maskSku(input) {
        input.value = input.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 60);
    }

    /* Máscara de dinheiro: exibe "1.234,56" mas mantém um dataset.rawValue
       numérico ("1234.56") para o resto do código consumir via moneyValue(). */
    function maskMoney(input) {
        let digits = input.value.replace(/\D/g, '').slice(0, 9); // até 9 dígitos (R$ 9.999.999,99)
        const cents = digits ? parseInt(digits, 10) : 0;
        // "0" (ou qualquer sequência de zeros) conta como campo vazio: sem
        // isso, o usuário apaga o valor e fica preso em "0,00" sem conseguir
        // limpar o campo de verdade.
        if (!cents) {
            input.value = '';
            input.dataset.rawValue = '';
            return;
        }
        const raw = (cents / 100).toFixed(2);
        input.dataset.rawValue = raw;
        input.value = (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function moneyValue(input) {
        return input.dataset.rawValue ? Number(input.dataset.rawValue) : 0;
    }

    function setMoneyValue(input, value) {
        if (value === null || value === undefined || value === '') {
            input.value = '';
            input.dataset.rawValue = '';
            return;
        }
        const num = Number(value);
        input.dataset.rawValue = num.toFixed(2);
        input.value = num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function shippingDimsSum() {
        const sum = ['#fLength', '#fWidth', '#fHeight']
            .reduce((total, sel) => total + (Number($(sel).value) || 0), 0);
        return Math.round(sum * 10) / 10;
    }

    function updateShippingSummary() {
        const l = Number($('#fLength').value) || 0;
        const w = Number($('#fWidth').value) || 0;
        const h = Number($('#fHeight').value) || 0;
        const realKg = (Number($('#fWeight').value) || 0) / 1000;
        const cubicKg = (l * w * h) / 6000; // coeficiente de cubagem usado nos cálculos de frete
        const fmtKg = (kg) => kg ? kg.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' kg' : '—';
        const sum = shippingDimsSum();

        $('#shipSum').textContent = sum ? sum.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' cm' : '—';
        $('#shipCubic').textContent = fmtKg(cubicKg);
        $('#shipBilled').textContent = fmtKg(Math.max(realKg, cubicKg));
        $('#shippingSummary').classList.toggle('is-warning', sum > 200);
    }

    // Única fonte de verdade para resolver o que vai pro banco a partir dos
    // dois campos visuais: #fOldPrice = "Preço de venda" (sempre preenchido,
    // é o preço cheio) e #fPrice = "Preço promocional" (opcional, é o que o
    // cliente paga quando há oferta). Sem promoção, o preço de venda vira o
    // próprio price enviado ao banco e old_price fica null (nada riscado).
    function resolvePriceFields() {
        const vendaValue = moneyValue($('#fOldPrice'));
        const promoValue = moneyValue($('#fPrice'));
        const hasPromo = promoValue > 0;
        return {
            finalPrice: hasPromo ? promoValue : vendaValue,
            finalOldPrice: hasPromo ? vendaValue : null
        };
    }

    // Única fonte de verdade para resolver o que vai pro banco a partir dos
    // dois campos visuais: #fOldPrice = "Preço de venda" (sempre preenchido,
    // é o preço cheio) e #fPrice = "Preço promocional" (opcional, é o que o
    // cliente paga quando há oferta). Sem promoção, o preço de venda vira o
    // próprio price enviado ao banco e old_price fica null (nada riscado).
    function resolvePriceFields() {
        const vendaValue = moneyValue($('#fOldPrice'));
        const promoValue = moneyValue($('#fPrice'));
        const hasPromo = promoValue > 0;
        return {
            finalPrice: hasPromo ? promoValue : vendaValue,
            finalOldPrice: hasPromo ? vendaValue : null
        };
    }

    function updatePricePreview() {
        const resolved = resolvePriceFields();
        const oldEl = $('#pricePreviewOld');
        const newEl = $('#pricePreviewNew');

        if (!resolved.finalPrice) {
            newEl.textContent = '—';
            oldEl.hidden = true;
            return;
        }
        newEl.textContent = money.format(resolved.finalPrice);
        if (resolved.finalOldPrice && resolved.finalOldPrice > resolved.finalPrice) {
            oldEl.textContent = money.format(resolved.finalOldPrice);
            oldEl.hidden = false;
        } else {
            oldEl.hidden = true;
        }
    }

    function showFormError(message) {
        const el = $('#formError');
        el.textContent = message;
        el.hidden = false;
    }

    function clearFormError() {
        $('#formError').hidden = true;
    }

    /* ════════════════════ Form: reset e preenchimento ════════════════════ */
    function resetForm() {
        formState.editingSlug = null;
        formState.wasWeeklyPick = false;
        formState.mainImageUrl = '';
        formState.gallery = [];
        formState.variants = [];
        formState.benefits = [];
        formState.comboItems = [];
        formState.pendingNeeds = [];
        formState.homeShelves = [];

        $('#productForm').reset();
        // fecha e zera o menu em cascata de prateleiras
        const shelfCascade = $('#shelfCascade');
        if (shelfCascade) {
            shelfCascade.hidden = true;
            $('#shelfLeaves').hidden = true;
            $('#shelfTrigger').setAttribute('aria-expanded', 'false');
            $('#shelfBranch').setAttribute('aria-expanded', 'false');
        }
        setComboMode(false);
        $('#fProductId').value = '';
        $('#fOriginalSlug').value = '';
        $('#fMainImageUrl').value = '';
        $('#fPrice').dataset.rawValue = '';
        $('#fOldPrice').dataset.rawValue = '';
        $('#fIsActive').checked = true;
        $('#fIsFeatured').checked = false;
        $('#fDisplayOrder').value = '';
        state.positionList = null; // recarrega a referência de ordem a cada abertura
        const posPreview = $('#positionPreview');
        if (posPreview) { posPreview.hidden = true; posPreview.innerHTML = ''; }
        $('#fIsWeeklyPick').checked = false;
        const weeklyNote = $('#weeklyPickNote');
        if (weeklyNote) { weeklyNote.hidden = true; weeklyNote.textContent = ''; }
        const comboSug = $('#comboSuggestions');
        if (comboSug) { comboSug.hidden = true; comboSug.innerHTML = ''; }
        setCategory('');
        toggleCatPanel(false);
        clearFormError();
        updateShippingSummary();
        updatePricePreview();

        $('#mainImageEmpty').hidden = false;
        $('#mainImagePreview').hidden = true;
        $('#mainImageProgress').hidden = true;

        renderGalleryList();
        renderVariantsList();
        renderBenefitsList();
        renderComboItemsList();
        $$('#fNeeds option').forEach((opt) => { opt.selected = false; });
    }

    function fillFormWithProduct(product) {
        formState.editingSlug = product.slug;
        $('#fProductId').value = product.id;
        $('#fOriginalSlug').value = product.slug;
        $('#fName').value = product.name;
        $('#fSlug').value = product.slug;
        $('#fBrand').value = product.brand;
        setCategory(findCategoryId(product.category, product.line));
        // Se o produto tem old_price salvo (maior que price), ele estava em
        // promoção: old_price vira "Preço de venda" e price vira "Preço
        // promocional". Sem old_price, o próprio price é o preço de venda,
        // e o campo promocional fica vazio.
        if (product.old_price && Number(product.old_price) > Number(product.price)) {
            setMoneyValue($('#fOldPrice'), product.old_price);
            setMoneyValue($('#fPrice'), product.price);
        } else {
            setMoneyValue($('#fOldPrice'), product.price);
            setMoneyValue($('#fPrice'), null);
        }
        $('#fStock').value = product.stock_quantity;
        $('#fContentSize').value = product.content_size || '';
        $('#fSku').value = product.sku || '';
        $('#fBarcode').value = product.barcode || '';
        $('#fWeight').value = product.weight_grams || '';
        $('#fLength').value = product.length_cm || '';
        $('#fWidth').value = product.width_cm || '';
        $('#fHeight').value = product.height_cm || '';
        $('#fHandlingDays').value = product.handling_days ?? 1;
        $('#fIsActive').checked = product.is_active !== false;
        $('#fIsFeatured').checked = product.is_featured === true;
        $('#fDisplayOrder').value = product.display_order ? product.display_order : '';
        $('#fTags').value = product.tags || '';
        updateShippingSummary();
        updatePricePreview();
        $('#fShortDesc').value = product.short_description;
        $('#fFullDesc').value = product.full_description || '';
        $('#fHowToUse').value = product.how_to_use || '';

        if (typeof product.is_active === 'boolean') {
            $('#fIsActive').checked = product.is_active;
        }

        formState.mainImageUrl = product.main_image_url;
        setMainImagePreview(product.main_image_url);

        formState.gallery = (product.gallery || []).map((url) => ({ url }));
        renderGalleryList();

        formState.variants = (product.variants || []).map((v) => ({
            id: v.id,
            variant_group_label: v.variant_group_label,
            name: v.name,
            price: v.price,
            old_price: v.old_price,
            stock_quantity: v.stock_quantity,
            display_order: 0
        }));
        renderVariantsList();

        formState.benefits = (product.benefits || []).slice();
        renderBenefitsList();

        const needSlugs = new Set(product.needs || []);
        $$('#fNeeds option').forEach((opt) => { opt.selected = needSlugs.has(opt.value); });

        formState.comboItems = (product.items || []).map((i) => ({
            slug: i.slug, name: i.name, main_image_url: i.main_image_url
        }));
        renderComboItemsList();

        // Prateleiras: como o backend ainda não guarda a escolha, deduzimos a
        // partir do comportamento atual da home — avulso aparece em "Mais
        // vendidos" e, se tiver preço promocional, também em "Em oferta".
        const prodOnSale = product.old_price && Number(product.old_price) > Number(product.price);
        const prodIsCombo = Array.isArray(product.items) && product.items.length > 0;
        formState.homeShelves = prodIsCombo ? [] : ['mais-vendidos'].concat(prodOnSale ? ['ofertas'] : []);
        renderShelfTrigger();
    }

    function findCategoryId(categoryName, lineSlug) {
        const match = state.categories.find((c) => c.name === categoryName && c.line_slug === lineSlug);
        return match ? match.id : '';
    }

    /* ════════════════════ Slug automático a partir do nome ════════════════════ */
    function slugify(text) {
        return text
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    /* ════════════════════ Upload (imagem principal e galeria) ════════════════════ */
    function setMainImagePreview(url) {
        $('#mainImagePreviewImg').src = url;
        $('#mainImageEmpty').hidden = true;
        $('#mainImagePreview').hidden = false;
        $('#fMainImageUrl').value = url;
    }

    function clearMainImage() {
        formState.mainImageUrl = '';
        $('#fMainImageUrl').value = '';
        $('#mainImageEmpty').hidden = false;
        $('#mainImagePreview').hidden = true;
    }

    async function handleMainImageFile(file) {
        if (!file) return;
        const progress = $('#mainImageProgress');
        progress.hidden = false;
        progress.value = 30;
        try {
            const token = await getToken('Entre para enviar a imagem do produto.');
            if (!token) { progress.hidden = true; progress.value = 0; return; }
            const { url } = await window.AmoAPI.uploadProductImage(file, token);
            progress.value = 100;
            formState.mainImageUrl = url;
            setMainImagePreview(url);
        } catch (err) {
            console.error(err);
            showFormError('Falha ao enviar a imagem principal. Tente novamente.');
        } finally {
            setTimeout(() => { progress.hidden = true; progress.value = 0; }, 400);
        }
    }

    function renderGalleryList() {
        const list = $('#galleryList');
        list.innerHTML = '';
        formState.gallery.forEach((item, index) => {
            const li = document.createElement('li');
            li.innerHTML = '<img src="' + escapeAttr(item.url) + '" alt="Foto da galeria">' +
                '<button type="button" aria-label="Remover foto"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
            li.querySelector('button').addEventListener('click', () => {
                formState.gallery.splice(index, 1);
                renderGalleryList();
            });
            list.append(li);
        });
    }

    async function handleGalleryFiles(fileList) {
        const files = Array.from(fileList || []);
        // um único popup de login para o lote inteiro, não um por arquivo
        const token = await getToken('Entre para enviar as imagens da galeria.');
        if (!token) return;
        for (const file of files) {
            try {
                const { url } = await window.AmoAPI.uploadProductImage(file, token);
                formState.gallery.push({ url });
            } catch (err) {
                console.error(err);
                showFormError('Falha ao enviar uma das imagens da galeria.');
            }
        }
        renderGalleryList();
    }

    function initDropzone(dropzoneEl, inputEl, onFiles, multiple) {
        dropzoneEl.addEventListener('click', () => inputEl.click());
        dropzoneEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputEl.click(); }
        });
        inputEl.addEventListener('change', () => {
            onFiles(multiple ? inputEl.files : inputEl.files[0]);
            inputEl.value = '';
        });
        ['dragenter', 'dragover'].forEach((evt) => {
            dropzoneEl.addEventListener(evt, (e) => {
                e.preventDefault();
                dropzoneEl.classList.add('is-dragover');
            });
        });
        ['dragleave', 'drop'].forEach((evt) => {
            dropzoneEl.addEventListener(evt, (e) => {
                e.preventDefault();
                dropzoneEl.classList.remove('is-dragover');
            });
        });
        dropzoneEl.addEventListener('drop', (e) => {
            const files = e.dataTransfer.files;
            if (!files || !files.length) return;
            onFiles(multiple ? files : files[0]);
        });
    }

    /* ════════════════════ Variantes (lista dinâmica) ════════════════════ */
    function renderVariantsList() {
        const list = $('#variantsList');
        list.innerHTML = '';
        formState.variants.forEach((variant, index) => {
            const li = document.createElement('li');
            li.className = 'variant-row';
            li.innerHTML =
                '<input type="text" placeholder="Grupo (ex: Tamanho)" value="' + escapeAttr(variant.variant_group_label || '') + '" data-field="variant_group_label">' +
                '<input type="text" placeholder="Nome (ex: 120 ml)" value="' + escapeAttr(variant.name || '') + '" data-field="name">' +
                '<input type="number" placeholder="Preço" min="0" step="0.01" value="' + (variant.price ?? '') + '" data-field="price">' +
                '<input type="number" placeholder="Preço antigo" min="0" step="0.01" value="' + (variant.old_price ?? '') + '" data-field="old_price">' +
                '<input type="number" placeholder="Estoque" min="0" step="1" value="' + (variant.stock_quantity ?? 0) + '" data-field="stock_quantity">' +
                '<button type="button" class="icon-btn icon-btn--remove" aria-label="Remover variante"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';

            $$('input', li).forEach((input) => {
                input.addEventListener('input', () => {
                    const field = input.dataset.field;
                    const raw = input.value;
                    formState.variants[index][field] = (field === 'price' || field === 'old_price' || field === 'stock_quantity')
                        ? (raw === '' ? (field === 'old_price' ? null : 0) : Number(raw))
                        : raw;
                });
            });
            $('button', li).addEventListener('click', () => {
                formState.variants.splice(index, 1);
                renderVariantsList();
            });
            list.append(li);
        });
    }

    function addVariant() {
        formState.variants.push({ variant_group_label: '', name: '', price: 0, old_price: null, stock_quantity: 0, display_order: formState.variants.length });
        renderVariantsList();
    }

    /* ════════════════════ Prateleiras da home (menu em cascata) ════════════════════
       Nível 1: "Vitrines da home" › Nível 2: Mais vendidos / Em oferta.
       A escolha fica em formState.homeShelves e vai no payload (home_shelves).
       Combo não usa o seletor: a seção mostra uma trava (data-combo-only) e o
       payload manda ['combos']. ►► A persistência e o uso pela home são backend. */
    const SHELF_LABELS = { 'mais-vendidos': 'Mais vendidos', 'ofertas': 'Em oferta' };

    function toggleShelfCascade(open) {
        $('#shelfCascade').hidden = !open;
        $('#shelfTrigger').setAttribute('aria-expanded', String(open));
        // ao abrir a cascata, já revela o nível 2 (um clique a menos)
        setShelfBranchOpen(open);
    }

    function setShelfBranchOpen(open) {
        $('#shelfLeaves').hidden = !open;
        $('#shelfBranch').setAttribute('aria-expanded', String(open));
        $('#shelfBranch').classList.toggle('is-open', open);
    }

    /** Atualiza o texto do gatilho e marca os checkboxes conforme formState.homeShelves. */
    function renderShelfTrigger() {
        const text = $('#shelfTriggerText');
        if (!text) return;
        const names = formState.homeShelves.map((s) => SHELF_LABELS[s]).filter(Boolean);
        text.textContent = names.length ? names.join(', ') : 'Nenhuma vitrine selecionada';
        text.classList.toggle('is-placeholder', !names.length);
        $$('#shelfLeaves input[data-shelf]').forEach((cb) => {
            cb.checked = formState.homeShelves.includes(cb.value);
            cb.closest('.shelf-leaf').classList.toggle('is-checked', cb.checked);
        });
    }

    function initShelfPicker() {
        const picker = $('#shelfPicker');
        if (!picker) return;

        $('#shelfTrigger').addEventListener('click', (e) => {
            e.stopPropagation();
            toggleShelfCascade($('#shelfCascade').hidden);
        });
        $('#shelfBranch').addEventListener('click', () => setShelfBranchOpen($('#shelfLeaves').hidden));

        $$('#shelfLeaves input[data-shelf]').forEach((cb) => {
            cb.addEventListener('change', () => {
                const set = new Set(formState.homeShelves);
                if (cb.checked) set.add(cb.value); else set.delete(cb.value);
                formState.homeShelves = Array.from(set);
                renderShelfTrigger();
            });
        });

        // clique fora fecha a cascata
        document.addEventListener('click', (e) => {
            if (!$('#shelfCascade').hidden && !e.composedPath().includes(picker)) toggleShelfCascade(false);
        });
    }

    /* ════════════════════ Benefícios (lista dinâmica) ════════════════════ */
    function renderBenefitsList() {
        const list = $('#benefitsList');
        list.innerHTML = '';
        formState.benefits.forEach((text, index) => {
            const li = document.createElement('li');
            li.className = 'benefit-row';
            li.innerHTML =
                '<input type="text" placeholder="Ex: Hidrata profundamente" value="' + escapeAttr(text) + '">' +
                '<button type="button" class="icon-btn icon-btn--remove" aria-label="Remover benefício"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
            const input = $('input', li);
            input.addEventListener('input', (e) => { formState.benefits[index] = e.target.value; });
            input.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                e.stopPropagation();
                if (!input.value.trim()) return;
                const isLast = index === formState.benefits.length - 1;
                if (isLast) {
                    addBenefit();
                    requestAnimationFrame(() => {
                        const inputs = $$('#benefitsList input');
                        inputs[inputs.length - 1]?.focus();
                    });
                }
            });
            $('button', li).addEventListener('click', () => {
                formState.benefits.splice(index, 1);
                renderBenefitsList();
            });
            list.append(li);
        });
    }

    function addBenefit() {
        formState.benefits.push('');
        renderBenefitsList();
    }

    /* ════════════════════ Combo (busca + lista de itens) ════════════════════ */
    let comboSearchDebounce = null;

    async function handleComboSearch(term) {
        clearTimeout(comboSearchDebounce);
        const suggestions = $('#comboSuggestions');
        if (!suggestions) return;
        if (!term || term.length < 2) {
            suggestions.hidden = true;
            suggestions.innerHTML = '';
            return;
        }
        comboSearchDebounce = setTimeout(async () => {
            try {
                const result = await window.AmoAPI.listProducts({ q: term, page_size: 8 });
                const existingSlugs = new Set(formState.comboItems.map((i) => i.slug));
                const options = (result.items || []).filter((p) => p.slug !== formState.editingSlug && !existingSlugs.has(p.slug));
                suggestions.innerHTML = '';
                if (!options.length) {
                    suggestions.hidden = true;
                    return;
                }
                options.forEach((p) => {
                    const li = document.createElement('li');
                    li.textContent = p.name + ' — ' + p.brand;
                    li.addEventListener('click', () => {
                        formState.comboItems.push({ slug: p.slug, name: p.name, main_image_url: p.main_image_url });
                        renderComboItemsList();
                        suggestions.hidden = true;
                        const comboInput = $('#comboSearchInput');
                        if (comboInput) comboInput.value = '';
                    });
                    suggestions.append(li);
                });
                suggestions.hidden = false;
            } catch (err) {
                console.error(err);
            }
        }, 300);
    }

    function renderComboItemsList() {
        const list = $('#comboItemsList');
        if (!list) return;
        const hint = $('#comboEmptyHint');
        if (hint) hint.hidden = formState.comboItems.length > 0;
        list.innerHTML = '';
        formState.comboItems.forEach((item, index) => {
            const li = document.createElement('li');
            li.className = 'combo-item-row';
            li.innerHTML =
                '<img src="' + escapeAttr(item.main_image_url || '') + '" alt="">' +
                '<strong>' + escapeHtml(item.name) + '</strong>' +
                '<button type="button" class="icon-btn icon-btn--remove" aria-label="Remover do combo"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
            $('button', li).addEventListener('click', () => {
                formState.comboItems.splice(index, 1);
                renderComboItemsList();
            });
            list.append(li);
        });
    }

    /* Sincroniza o produto com a curadoria "Queridinhos da semana" (weekly_picks).
       - marcado e fora da lista: adiciona (respeitando o teto de 8);
       - desmarcado e dentro da lista: remove.
       Devolve uma mensagem de aviso quando não dá para adicionar (limite atingido
       ou erro), ou null quando correu tudo bem. Não desfaz o save do produto. */
    async function syncWeeklyPick(productId, wantPick, token) {
        if (!productId) return null;
        try {
            const picks = await window.AmoAPI.listWeeklyPicks();
            const ids = (picks || []).map((p) => p.product && p.product.id).filter(Boolean);
            const already = ids.includes(productId);

            if (wantPick && !already) {
                if (ids.length >= WEEKLY_PICKS_MAX) {
                    return 'Produto salvo. Os Queridinhos da semana já têm ' + WEEKLY_PICKS_MAX +
                        ' produtos — remova um antes de incluir este.';
                }
                await window.AmoAPI.setWeeklyPicks(ids.concat(productId), token);
            } else if (!wantPick && already) {
                await window.AmoAPI.removeWeeklyPick(productId, token);
            }
            state.weeklyPickIds = null; // invalida o cache; o próximo modal relê do servidor
            return null;
        } catch (err) {
            console.error('Falha ao sincronizar queridinhos da semana', err);
            return 'Produto salvo, mas não foi possível atualizar os Queridinhos da semana agora.';
        }
    }

    /* ════════════════════ Submit do formulário ════════════════════ */
    async function handleSubmit(e) {
        e.preventDefault();
        clearFormError();

        // submissão implícita (Enter) antes da última etapa só avança
        if (wizard.current < stepCount()) {
            goToStep(wizard.current + 1);
            return;
        }

        // na última etapa revalida tudo; se algo estiver errado, volta para a etapa
        // com problema (inclui o mínimo de 2 produtos do combo, via paneChecks.combo)
        if (!validateAllSteps()) return;

        // garante o token uma única vez para toda a submissão (needs pendentes
        // + salvar o produto), em vez de um popup por chamada se expirar no meio
        const authToken = await getToken('Entre para salvar o produto.');
        if (!authToken) return;

        const saveBtnEarly = $('#btnSaveProduct');
        const selectedSlugs = $$('#fNeeds option:checked').map((opt) => opt.value);

        // Necessidades pendentes (criadas no "+" mas ainda não gravadas) que
        // continuam marcadas: só agora, na hora de salvar o produto de
        // verdade, é que criamos elas no banco uma a uma e trocamos o slug
        // temporário pelo slug real antes de montar need_slugs.
        const pendingToCreate = formState.pendingNeeds.filter((p) => selectedSlugs.includes(p.tempSlug));
        if (pendingToCreate.length) {
            saveBtnEarly.disabled = true;
            saveBtnEarly.textContent = 'Criando necessidades…';
            try {
                for (const pending of pendingToCreate) {
                    const created = await window.AmoAPI.createNeed({ name: pending.name }, authToken);
                    const idx = selectedSlugs.indexOf(pending.tempSlug);
                    if (idx !== -1) selectedSlugs[idx] = created.slug;
                    state.needs.push(created); // passa a existir "de verdade" no estado também
                }
                formState.pendingNeeds = formState.pendingNeeds.filter((p) => !pendingToCreate.includes(p));
            } catch (err) {
                console.error('Falha ao criar necessidade pendente', err);
                saveBtnEarly.disabled = false;
                saveBtnEarly.textContent = 'Salvar produto';
                showStep(stepCount());
                showFormError('Não foi possível criar uma das novas necessidades. Tente novamente.');
                return;
            }
        }

        const selectedNeeds = selectedSlugs;

        const resolvedPrices = resolvePriceFields();

        const payload = {
            slug: $('#fSlug').value.trim() || slugify($('#fName').value),
            name: $('#fName').value.trim(),
            brand: $('#fBrand').value.trim(),
            category_id: Number($('#fCategory').value),
            // Preço de venda (#fOldPrice, sempre preenchido) é o preço cheio.
            // Preço promocional (#fPrice, opcional) é o que o cliente paga quando há oferta.
            // Sem promoção: price = o próprio preço de venda, old_price = null (nada riscado).
            // Com promoção: price = o valor promocional, old_price = o preço de venda (riscado).
            price: resolvedPrices.finalPrice,
            old_price: resolvedPrices.finalOldPrice,
            short_description: $('#fShortDesc').value.trim(),
            full_description: $('#fFullDesc').value.trim() || null,
            how_to_use: $('#fHowToUse').value.trim() || null,
            content_size: $('#fContentSize').value.trim() || null,
            main_image_url: formState.mainImageUrl,
            stock_quantity: Number($('#fStock').value),
            sku: $('#fSku').value.trim() || null,
            barcode: $('#fBarcode').value.trim() || null,
            weight_grams: Number($('#fWeight').value),
            length_cm: Number($('#fLength').value),
            width_cm: Number($('#fWidth').value),
            height_cm: Number($('#fHeight').value),
            handling_days: Number($('#fHandlingDays').value || 0),
            is_active: $('#fIsActive').checked,
            is_featured: $('#fIsFeatured').checked,
            display_order: Number($('#fDisplayOrder').value) || 0,
            tags: $('#fTags').value.trim() || null,
            need_slugs: selectedNeeds,
            benefits: formState.benefits.filter((b) => b.trim() !== ''),
            gallery: formState.gallery.map((g) => g.url),
            variants: formState.variants
                .filter((v) => v.variant_group_label.trim() && v.name.trim())
                .map((v) => ({
                    id: v.id,
                    variant_group_label: v.variant_group_label.trim(),
                    name: v.name.trim(),
                    price: v.price,
                    old_price: v.old_price,
                    stock_quantity: v.stock_quantity,
                    display_order: v.display_order || 0
                })),
            combo_item_slugs: formState.comboItems.map((i) => i.slug),
            // Prateleiras da home escolhidas no menu em cascata. Combo é sempre
            // ['combos'] (só aparece na seção de combos); produto avulso manda o
            // que o admin marcou. ►► O backend ainda não persiste este campo —
            // hoje as vitrines da home são automáticas (ver js/produtos.js).
            home_shelves: formState.comboMode ? ['combos'] : formState.homeShelves.slice()
        };

        const saveBtn = $('#btnSaveProduct');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando…';

        try {
            const saved = formState.editingSlug
                ? await window.AmoAPI.updateProduct(formState.editingSlug, payload, authToken)
                : await window.AmoAPI.createProduct(payload, authToken);

            // Sincroniza "Queridinho da semana" (weekly_picks). O produto já foi
            // salvo; se a sincronização falhar, avisamos mas não desfazemos o save.
            const savedId = (saved && saved.id) || Number($('#fProductId').value) || null;
            const weeklyWarn = await syncWeeklyPick(savedId, $('#fIsWeeklyPick').checked, authToken);

            closeModal();
            loadProducts();
            loadSummary();
            if (weeklyWarn) $('#status').textContent = weeklyWarn;
        } catch (err) {
            console.error(err);
            const details = err.message || 'Não foi possível salvar o produto.';
            const code = err.data && err.data.error;
            if (code === 'product_sku_already_exists') {
                goToPane('shipping'); // o SKU fica no painel de peso e dimensões
                showFormError('Já existe um produto com esse SKU. Use outro código.');
            } else if (err.status === 409) {
                goToPane('info'); // o slug fica no painel de nome e descrição
                showFormError('Já existe um produto com esse slug. Ajuste o slug e tente novamente.');
            } else if (err.status === 400) {
                showFormError('Dados inválidos. Confira os campos obrigatórios em cada aba.');
            } else {
                showFormError(details);
            }
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Salvar produto';
        }
    }

    /* ════════════════════ Helpers de escape (XSS-safe ao montar HTML via string) ════════════════════ */
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : String(str);
        return div.innerHTML;
    }
    function escapeAttr(str) {
        return escapeHtml(str).replace(/"/g, '&quot;');
    }

    /* ════════════════════ Navbar superior (topnav compartilhado do painel, mesmo
       comportamento de dashboard.js; duplicado aqui pois produtos.html não
       compartilha runtime com dashboard.js) ════════════════════ */
    function initTopnav() {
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
    }

    /* ════════════════════ Gerenciador de categorias/subcategorias (popover) ════════════════════
       Menu único na toolbar. Tela 1 mostra a árvore categoria › subcategoria; tela 2 cria
       uma categoria (linha) ou subcategoria — e, se for subcategoria, escolhe a categoria-mãe.
       Reaproveita os endpoints createLine e createCategory. Nada de backend novo. */
    const catMgr = { open: false, view: 'tree', type: 'line' };

    function openCatManager(open) {
        catMgr.open = open;
        $('#catManagerPanel').hidden = !open;
        $('#btnGerenciarCategorias').setAttribute('aria-expanded', String(open));
        $('#catManager').classList.toggle('is-open', open);
        if (open) {
            showCatMgrView('tree');
            $('#catMgrSearch').value = '';
            renderCatTree();
            setTimeout(() => $('#catMgrSearch').focus(), 60);
        }
    }

    /** Alterna entre a árvore e o formulário de criação dentro do popover. */
    function showCatMgrView(view) {
        catMgr.view = view;
        $$('.catmgr-view', $('#catManagerPanel')).forEach((v) => {
            v.hidden = v.dataset.view !== view;
        });
        hideCatMgrError();
    }

    function showCatMgrError(message) {
        const el = $('#catMgrError');
        el.textContent = message;
        el.hidden = false;
    }

    function hideCatMgrError() {
        const el = $('#catMgrError');
        if (el) el.hidden = true;
    }

    /** Conta de produtos de uma categoria (linha) = soma das suas subcategorias. */
    function lineProductCount(lineSlug) {
        return state.categories
            .filter((c) => c.line_slug === lineSlug)
            .reduce((total, c) => total + (c.product_count || 0), 0);
    }

    /** Botões de editar/excluir de um nó da árvore (categoria ou subcategoria). */
    function treeActionsHtml() {
        return '<span class="tree-actions">' +
            '<button type="button" class="icon-btn tree-edit" aria-label="Renomear" title="Renomear">' +
            '<svg viewBox="0 0 24 24"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg></button>' +
            '<button type="button" class="icon-btn icon-btn--remove tree-del" aria-label="Excluir" title="Excluir">' +
            '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M7 7l1 13a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-13"/></svg></button>' +
            '</span>';
    }

    /** Desenha a árvore categoria › subcategoria (com busca) e os botões de ação. */
    function renderCatTree() {
        hideCatMgrTreeError();
        const term = $('#catMgrSearch').value.trim().toLowerCase();
        const tree = $('#catMgrTree');
        tree.innerHTML = '';
        let any = false;
        state.lines.forEach((line) => {
            const subs = state.categories.filter((c) =>
                c.line_slug === line.slug && (!term || c.name.toLowerCase().includes(term)));
            const lineMatches = !term || line.name.toLowerCase().includes(term);
            if (term && !subs.length && !lineMatches) return;
            any = true;

            const node = document.createElement('div');
            node.className = 'tree-cat';
            node.innerHTML =
                '<div class="tree-node tree-node--cat" data-type="line" data-slug="' + escapeAttr(line.slug) +
                '" data-name="' + escapeAttr(line.name) + '">' +
                '<svg class="tree-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>' +
                '<span class="tree-name">' + escapeHtml(line.name) + '</span>' +
                '<small>' + lineProductCount(line.slug) + '</small>' +
                treeActionsHtml() + '</div>';

            if (subs.length) {
                const ul = document.createElement('ul');
                ul.className = 'tree-children';
                subs.forEach((c) => {
                    const li = document.createElement('li');
                    li.className = 'tree-node tree-node--sub';
                    li.dataset.type = 'sub';
                    li.dataset.slug = c.slug;
                    li.dataset.name = c.name;
                    li.innerHTML =
                        '<span class="tree-guide" aria-hidden="true"></span>' +
                        '<span class="tree-name">' + escapeHtml(c.name) + '</span>' +
                        '<small>' + (c.product_count || 0) + '</small>' +
                        treeActionsHtml();
                    ul.append(li);
                });
                node.append(ul);
            } else {
                node.insertAdjacentHTML('beforeend', '<p class="tree-empty">Sem subcategorias ainda.</p>');
            }
            tree.append(node);
        });
        if (!any) {
            tree.innerHTML = '<p class="cat-empty">Nenhuma categoria ou subcategoria encontrada.</p>';
        }
    }

    /* ── Erro da tela de árvore (editar/excluir categoria) ── */
    function showCatMgrTreeError(message) {
        const el = $('#catMgrTreeError');
        if (el) { el.textContent = message; el.hidden = false; }
    }
    function hideCatMgrTreeError() {
        const el = $('#catMgrTreeError');
        if (el) el.hidden = true;
    }

    /* ── Editar (renomear) categoria ou subcategoria, inline na árvore ── */
    function beginCatEdit(btn) {
        const node = btn.closest('.tree-node');
        if (!node || node.classList.contains('is-editing')) return;
        hideCatMgrTreeError();
        node.classList.add('is-editing');
        const type = node.dataset.type;
        const slug = node.dataset.slug;
        const original = node.dataset.name;
        const nameEl = $('.tree-name', node);
        nameEl.innerHTML = '<input type="text" class="tree-edit-input" maxlength="80" value="' + escapeAttr(original) + '">';
        const input = $('.tree-edit-input', nameEl);
        input.focus();
        input.select();

        let settled = false;
        const finish = (commit) => {
            if (settled) return;
            settled = true;
            const newName = input.value.trim();
            if (!commit || !newName || newName === original) { renderCatTree(); return; }
            saveCatRename(type, slug, newName);
        };
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
    }

    async function saveCatRename(type, slug, newName) {
        try {
            const token = await getToken(type === 'line'
                ? 'Entre para renomear a categoria.'
                : 'Entre para renomear a subcategoria.');
            if (!token) { renderCatTree(); return; }
            if (type === 'line') await window.AmoAPI.updateLine(slug, { name: newName }, token);
            else await window.AmoAPI.updateCategory(slug, { name: newName }, token);
            await refreshCategoryData();
            rebuildLineFilterOptions();
            renderCatTree();
        } catch (err) {
            console.error(err);
            renderCatTree();
            showCatMgrTreeError(err.status === 409
                ? 'Já existe um item com esse nome.'
                : 'Não foi possível renomear agora. Verifique se a rota existe no servidor e tente novamente.');
        }
    }

    /* ── Excluir categoria ou subcategoria, com confirmação inline na linha ── */
    function beginCatDelete(btn) {
        const node = btn.closest('.tree-node');
        if (!node || $('.tree-confirm', node)) return;
        hideCatMgrTreeError();
        const type = node.dataset.type;
        const slug = node.dataset.slug;
        const actions = $('.tree-actions', node);
        if (actions) actions.hidden = true;

        const confirm = document.createElement('span');
        confirm.className = 'tree-confirm';
        confirm.innerHTML =
            '<span class="tree-confirm-q">Excluir?</span>' +
            '<button type="button" class="tree-confirm-yes">Sim</button>' +
            '<button type="button" class="tree-confirm-no">Não</button>';
        node.appendChild(confirm);

        $('.tree-confirm-no', confirm).addEventListener('click', (e) => { e.stopPropagation(); renderCatTree(); });
        $('.tree-confirm-yes', confirm).addEventListener('click', (e) => { e.stopPropagation(); saveCatDelete(type, slug); });
    }

    async function saveCatDelete(type, slug) {
        try {
            const token = await getToken(type === 'line'
                ? 'Entre para excluir a categoria.'
                : 'Entre para excluir a subcategoria.');
            if (!token) { renderCatTree(); return; }
            if (type === 'line') await window.AmoAPI.deleteLine(slug, token);
            else await window.AmoAPI.deleteCategory(slug, token);
            await refreshCategoryData();
            rebuildLineFilterOptions();
            renderCatTree();
        } catch (err) {
            console.error(err);
            renderCatTree();
            if (err.status === 409) {
                showCatMgrTreeError(type === 'line'
                    ? 'Não dá para excluir: esta categoria ainda tem subcategorias ou produtos.'
                    : 'Não dá para excluir: esta subcategoria ainda tem produtos.');
            } else {
                showCatMgrTreeError('Não foi possível excluir agora. Verifique se a rota existe no servidor e tente novamente.');
            }
        }
    }

    /** Abre a tela de criação: começa no tipo "Categoria". */
    function openCatMgrCreate() {
        $('#catMgrName').value = '';
        populateCatMgrParent();
        setCatMgrType('line');
        showCatMgrView('create');
        setTimeout(() => $('#catMgrName').focus(), 60);
    }

    /** Preenche o select de categoria-mãe (usado quando é subcategoria). */
    function populateCatMgrParent() {
        const select = $('#catMgrParent');
        select.innerHTML = '<option value="">Selecione a categoria…</option>';
        state.lines.forEach((line) => {
            const opt = document.createElement('option');
            opt.value = line.slug;
            opt.textContent = line.name;
            select.append(opt);
        });
    }

    /** Alterna o tipo (categoria/subcategoria) e mostra/esconde a categoria-mãe. */
    function setCatMgrType(type) {
        catMgr.type = type;
        const isSub = type === 'sub';
        $('#segCatLine').classList.toggle('is-active', !isSub);
        $('#segCatSub').classList.toggle('is-active', isSub);
        $('#segCatLine').setAttribute('aria-selected', String(!isSub));
        $('#segCatSub').setAttribute('aria-selected', String(isSub));
        $('#catMgrParentBlock').hidden = !isSub;
        $('#catMgrNameLabel').textContent = isSub ? 'Nome da subcategoria *' : 'Nome da categoria *';
        $('#catMgrName').placeholder = isSub ? 'Ex: Shampoos' : 'Ex: Capilares';
        hideCatMgrError();
    }

    /** Cria a categoria ou subcategoria a partir da tela de criação. */
    async function submitCatMgrCreate() {
        const isSub = catMgr.type === 'sub';
        const name = $('#catMgrName').value.trim();
        hideCatMgrError();
        if (!name) {
            showCatMgrError('Informe o nome.');
            $('#catMgrName').focus();
            return;
        }
        let parentSlug = '';
        if (isSub) {
            parentSlug = $('#catMgrParent').value;
            if (!parentSlug) {
                showCatMgrError('Escolha a categoria onde a subcategoria vai entrar.');
                $('#catMgrParent').focus();
                return;
            }
        }
        const btn = $('#btnCatMgrCreate');
        btn.disabled = true;
        try {
            const token = await getToken(isSub
                ? 'Entre para criar uma subcategoria.'
                : 'Entre para criar uma categoria.');
            if (!token) { btn.disabled = false; return; }
            if (isSub) {
                await window.AmoAPI.createCategory({ name, line_slug: parentSlug }, token);
            } else {
                await window.AmoAPI.createLine({ name }, token);
            }
            await refreshCategoryData();
            rebuildLineFilterOptions();
            showCatMgrView('tree');
            renderCatTree();
        } catch (err) {
            console.error(err);
            showCatMgrError(err.status === 409
                ? 'Já existe um item com esse nome.'
                : 'Não foi possível criar agora. Tente novamente.');
        } finally {
            btn.disabled = false;
        }
    }

    /** Recria o select de linhas (filtro) — loadFilterData só popula uma vez. */
    function rebuildLineFilterOptions() {
        const lineSelect = $('#filterLine');
        const current = lineSelect.value;
        lineSelect.innerHTML = '<option value="">Todas as linhas</option>';
        state.lines.forEach((line) => {
            const opt = document.createElement('option');
            opt.value = line.slug;
            opt.textContent = line.name;
            lineSelect.append(opt);
        });
        lineSelect.value = current;
        renderCategoryFilterOptions(current);
        $('#filterCategory').value = state.filters.cat || '';
        renderCategorySelectInForm();
    }

    function initCategoryManager() {
        const manager = $('#catManager');
        const panel = $('#catManagerPanel');

        $('#btnGerenciarCategorias').addEventListener('click', (e) => {
            e.stopPropagation();
            openCatManager(!catMgr.open);
        });

        // Tela 1 (árvore): busca + botão que leva à criação
        $('#catMgrSearch').addEventListener('input', renderCatTree);
        $('#btnCatMgrNew').addEventListener('click', openCatMgrCreate);

        // Editar/excluir categoria e subcategoria (delegação na árvore)
        $('#catMgrTree').addEventListener('click', (e) => {
            const editBtn = e.target.closest('.tree-edit');
            const delBtn = e.target.closest('.tree-del');
            if (editBtn) { e.stopPropagation(); beginCatEdit(editBtn); }
            else if (delBtn) { e.stopPropagation(); beginCatDelete(delBtn); }
        });

        // Tela 2 (criação): voltar/cancelar, alternar tipo e criar
        $('#btnCatMgrBack').addEventListener('click', () => showCatMgrView('tree'));
        $('#btnCatMgrCancel').addEventListener('click', () => showCatMgrView('tree'));
        $('#segCatLine').addEventListener('click', () => setCatMgrType('line'));
        $('#segCatSub').addEventListener('click', () => setCatMgrType('sub'));
        $('#btnCatMgrCreate').addEventListener('click', submitCatMgrCreate);
        $('#catMgrName').addEventListener('input', hideCatMgrError);
        $('#catMgrName').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); submitCatMgrCreate(); }
        });

        // Esc: na criação volta para a árvore; na árvore fecha o popover
        panel.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && catMgr.open) {
                e.stopPropagation();
                if (catMgr.view === 'create') showCatMgrView('tree');
                else openCatManager(false);
            }
        });

        // Clique fora fecha o popover
        document.addEventListener('click', (e) => {
            if (catMgr.open && !e.composedPath().includes(manager)) openCatManager(false);
        });
    }

    /* ════════════════════ Listeners ════════════════════ */
    function initEvents() {
        initCategoryPicker();
        initCategoryManager();
        initShelfPicker();
        $('#btnNovoProduto').addEventListener('click', openCreateModal);
        $('#btnNovoCombo').addEventListener('click', openCreateComboModal);
        $('#btnCloseModal').addEventListener('click', closeModal);
        $('#btnCancelModal').addEventListener('click', closeModal);
        $('#productModalOverlay').addEventListener('click', (e) => { if (e.target.id === 'productModalOverlay') closeModal(); });

        $('#btnCancelDelete').addEventListener('click', closeDeleteConfirm);
        initHoldToDelete(); // exclusão por "segurar o botão" (substitui o clique simples)
        $('#confirmDeleteOverlay').addEventListener('click', (e) => { if (e.target.id === 'confirmDeleteOverlay') closeDeleteConfirm(); });

        // Etapas do modal: os botões do stepper são gerados em buildStepper(),
        // que já religa o clique de cada etapa ao desenhar.
        $('#btnNextStep').addEventListener('click', () => goToStep(wizard.current + 1));
        $('#btnPrevStep').addEventListener('click', () => goToStep(wizard.current - 1));

        // tirar a borda vermelha assim que a pessoa mexe no campo
        $('#productForm').addEventListener('input', (e) => e.target.classList.remove('is-invalid'));

        // Enter num campo nunca salva o produto: só avança de etapa
        $('#productForm').addEventListener('keydown', (e) => {
            const t = e.target;
            if (e.key !== 'Enter' || t.tagName !== 'INPUT' || t.type === 'checkbox') return;
            e.preventDefault();
            if (!t.closest('.variant-row, .benefit-row') && wizard.current < stepCount()) {
                goToStep(wizard.current + 1);
            }
        });

        $('#fPrice').addEventListener('input', (e) => {
            maskMoney(e.target);
            updatePricePreview();
        });
        $('#fOldPrice').addEventListener('input', (e) => {
            maskMoney(e.target);
            updatePricePreview();
        });

        $('#fWeight').addEventListener('input', (e) => {
            maskInteger(e.target);
            updateShippingSummary();
        });
        ['#fLength', '#fWidth', '#fHeight'].forEach((sel) => {
            $(sel).addEventListener('input', (e) => {
                maskDecimal(e.target);
                updateShippingSummary();
            });
        });
        $('#fSku').addEventListener('input', (e) => { maskSku(e.target); });
        $('#fBarcode').addEventListener('input', (e) => { maskDigitsOnly(e.target, 14); });

        $('#productForm').addEventListener('submit', handleSubmit);

        $('#fName').addEventListener('input', (e) => {
            if (!formState.editingSlug) $('#fSlug').value = slugify(e.target.value);
            renderPositionPreview();
        });

        // atualiza a referência de ordem ao mudar o número da posição
        $('#fDisplayOrder').addEventListener('input', renderPositionPreview);

        // Imagem principal
        initDropzone($('#mainImageDropzone'), $('#mainImageInput'), handleMainImageFile, false);
        $('#btnRemoveMainImage').addEventListener('click', (e) => { e.stopPropagation(); clearMainImage(); });

        // Galeria
        initDropzone($('#galleryDropzone'), $('#galleryInput'), handleGalleryFiles, true);

        $('#btnAddVariant').addEventListener('click', addVariant);
        $('#btnAddBenefit').addEventListener('click', addBenefit);

        // Busca de produtos para compor o combo (modo combo do formulário)
        const comboSearchInput = $('#comboSearchInput');
        if (comboSearchInput) {
            comboSearchInput.addEventListener('input', (e) => handleComboSearch(e.target.value.trim()));
        }

        $('#btnAddNeed').addEventListener('click', () => {
            const row = $('#newNeedRow');
            row.hidden = !row.hidden;
            if (!row.hidden) $('#newNeedInput').focus();
        });
        $('#btnConfirmNewNeed').addEventListener('click', handleCreateNeed);
        $('#newNeedInput').addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            e.stopPropagation();
            handleCreateNeed();
        });

        // Filtros
        $('#filterSearch').addEventListener('input', (e) => {
            clearTimeout(state.searchDebounce);
            state.searchDebounce = setTimeout(() => {
                state.filters.q = e.target.value.trim();
                state.page = 1;
                loadProducts();
            }, 350);
        });
        $('#filterLine').addEventListener('change', (e) => {
            state.filters.line = e.target.value;
            renderCategoryFilterOptions(e.target.value);
            state.filters.cat = '';
            state.page = 1;
            loadProducts();
        });
        $('#filterCategory').addEventListener('change', (e) => {
            state.filters.cat = e.target.value;
            state.page = 1;
            loadProducts();
        });
        $('#filterStatus').addEventListener('change', (e) => {
            state.filters.status = e.target.value;
            state.page = 1;
            loadProducts();
        });
        $('#filterStock').addEventListener('change', (e) => {
            state.filters.stock = e.target.value;
            state.page = 1;
            loadProducts();
        });
        $('#btnClearFilters').addEventListener('click', () => {
            state.filters = { q: '', line: '', cat: '', status: '', stock: '' };
            $('#filterSearch').value = '';
            $('#filterLine').value = '';
            $('#filterCategory').value = '';
            $('#filterStatus').value = '';
            $('#filterStock').value = '';
            renderCategoryFilterOptions();
            state.page = 1;
            loadProducts();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (!$('#productModalOverlay').hidden) closeModal();
                if (!$('#confirmDeleteOverlay').hidden) closeDeleteConfirm();
                if (catMgr.open) openCatManager(false);
            }
        });
    }

    async function init() {
        initTopnav();
        initEvents();
        await loadFilterData();
        await Promise.all([loadSummary(), loadProducts()]);
    }

    init();
})();