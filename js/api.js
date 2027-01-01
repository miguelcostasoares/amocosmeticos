/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — CLIENTE DA API (backend Flask)

   Camada única de acesso ao backend. Espelha as rotas de app.py:

     GET  /api/products            → lista com filtros/paginação (line, cat, need, brand, q, preço, ofertas, ordenação)
     GET  /api/products/<slug>     → detalhe de um produto (inclui needs e, se for combo, items)
     POST /api/products            → cria produto (►► JWT, ainda 501 no backend)
     GET  /api/categories          → categorias com contagem e linha (line_slug/line_name)
     GET  /api/lines               → linhas de produto com suas categorias e contagem
     GET  /api/needs               → necessidades em uso, com contagem
     GET  /api/health              → healthcheck

   Este arquivo é só TRANSPORTE: devolve o JSON cru da API, do jeito
   que o backend manda (slug / category / main_image_url / ...). Quem
   traduz esse formato para o shape usado nas telas é o produtos.js
   (adaptApiProduct). Mantê-los separados deixa o backend trocável sem
   mexer no resto do front.

   Deve ser carregado ANTES de produtos.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ══════════════════════════════════════════════════════════════
     ►►►►►  AQUI VAI A URL DA API  ◄◄◄◄◄

     É o ÚNICO lugar do front que precisa saber onde o backend roda.
     A resolução segue esta ordem de prioridade (a primeira que existir vence):

       1. window.AMO_API_URL
          Defina no HTML, ANTES de carregar este script, para fixar a URL
          em produção sem editar código. Exemplo:
              <script>window.AMO_API_URL = 'https://api.amocosmeticos.com.br/api';</script>

       2. <meta name="amo-api-url" content="https://.../api">
          Mesma ideia, porém via <meta> no <head>.

       3. Fallback automático por ambiente:
          - localhost / 127.0.0.1  → http://localhost:5000/api   (desenvolvimento)
          - qualquer outro domínio → /api                        (mesma origem, produção)

     ►► Para apontar para um backend fixo, o mais simples é preencher
        DEFAULT_PROD_URL abaixo (ou usar o window.AMO_API_URL no HTML).
     ══════════════════════════════════════════════════════════════ */

  // Deixe '' para usar '/api' (mesma origem). Preencha com a URL completa
  // se o backend ficar em outro domínio/subdomínio. Ex.: 'https://api.amocosmeticos.com.br/api'
  const DEFAULT_PROD_URL = '';

  const DEV_URL = 'http://localhost:5000/api';

  /** Descobre a URL base da API conforme a ordem de prioridade acima. */
  function resolveBaseUrl() {
    if (typeof window.AMO_API_URL === 'string' && window.AMO_API_URL.trim()) {
      return trimEnd(window.AMO_API_URL.trim());
    }

    const meta = document.querySelector('meta[name="amo-api-url"]');
    if (meta && meta.content.trim()) {
      return trimEnd(meta.content.trim());
    }

    const host = location.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '';
    if (isLocal) return DEV_URL;

    return DEFAULT_PROD_URL ? trimEnd(DEFAULT_PROD_URL) : '/api';
  }

  /** Remove a barra final para a concatenação das rotas ficar previsível. */
  function trimEnd(url) {
    return url.replace(/\/+$/, '');
  }

  const BASE_URL = resolveBaseUrl();

  /* ──────────────── helpers de requisição ──────────────── */

  /** Monta a query string só com os parâmetros que têm valor de fato. */
  function buildQuery(params) {
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach((key) => {
      const value = params[key];
      if (value !== undefined && value !== null && value !== '') {
        q.set(key, value);
      }
    });
    const qs = q.toString();
    return qs ? '?' + qs : '';
  }

  /**
   * Faz a requisição e devolve o JSON já parseado.
   * Lança Error em resposta não-OK, para quem chama decidir o fallback.
   */
  async function request(path, options) {
    const res = await fetch(BASE_URL + path, options);
    if (!res.ok) {
      const err = new Error('API respondeu ' + res.status + ' em ' + path);
      err.status = res.status;
      try { err.data = JSON.parse(await res.text()); } catch (e) { err.data = null; }
      throw err;
    }
    // 204/healthcheck podem vir sem corpo JSON
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  /* ──────────────── rotas (espelham app.py) ──────────────── */

  /**
   * GET /api/products
   * @param {object} params  line, cat, need, brand, q, price_max, sale_only, featured_only, exclude_combos, sort, page, page_size
   * @returns {Promise<{items: Array, pagination: object}>}  JSON cru da API
   */
  function listProducts(params, token) {
    params = params || {};
    const query = {
      line: params.line,
      cat: params.cat,
      need: params.need,
      brand: params.brand,
      q: params.q,
      price_max: params.price_max,
      sort: params.sort,
      page: params.page,
      page_size: params.page_size
    };
    // O backend aceita ?ofertas=1 (mesmo nome do catalogo.js) para filtrar ofertas.
    if (params.sale_only) query.ofertas = '1';
    // O backend aceita ?destaque=1 para filtrar só os produtos marcados como destaque.
    if (params.featured_only) query.destaque = '1';
    // "Mais vendidos" e "Em oferta" da home usam isto para não trazer combos.
    if (params.exclude_combos) query.exclude_combos = '1';
    // Só faz efeito no backend se o token (abaixo) for de admin de verdade.
    if (params.include_inactive) query.include_inactive = '1';

    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    return request('/products' + buildQuery(query), { headers });
  }

  /**
   * GET /api/products/<slug>
   * @param {string} slug  identificador do produto (o `id` do front)
   * @returns {Promise<object>}  detalhe cru (ProductDetailOut do backend)
   */
  function getProduct(slug) {
    return request('/products/' + encodeURIComponent(slug));
  }

  /**
   * GET /api/categories
   * @returns {Promise<Array>}  categorias com { id, name, slug, line_slug, line_name, product_count }
   */
  function listCategories() {
    return request('/categories');
  }

  /**
   * GET /api/lines
   * @returns {Promise<Array>}  linhas com { id, slug, name, blurb, categories: [{ id, name, slug, product_count }] }
   */
  function listLines() {
    return request('/lines');
  }

  /**
   * GET /api/needs
   * @returns {Promise<Array>}  necessidades em uso, com { id, slug, name, tone, hint, product_count }
   */
  function listNeeds() {
    return request('/needs');
  } 

  /**
   * POST /api/products  (►► JWT)
   * Cria um produto completo (needs, benefits, galeria, variantes e,
   * se for o caso, itens de combo vão juntos no mesmo payload).
   * @param {object} payload  dados do produto a criar
   * @param {string} [token]  token de autenticação (Bearer)
   */
  function createProduct(payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/products', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * PUT /api/products/<slug>  (►► JWT)
   * Edição completa do produto — mesmo shape de payload da criação.
   * @param {string} slug
   * @param {object} payload
   * @param {string} [token]
   */
  function updateProduct(slug, payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/products/' + encodeURIComponent(slug), {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * DELETE /api/products/<slug>  (►► JWT)
   * @param {string} slug
   * @param {string} [token]
   * @param {object} [opts] - { keepalive } para concluir a exclusão mesmo ao
   *        fechar a página (usado pela janela de "desfazer" do painel).
   */
  function deleteProduct(slug, token, opts) {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    const options = { method: 'DELETE', headers };
    if (opts && opts.keepalive) options.keepalive = true;
    return request('/products/' + encodeURIComponent(slug), options);
  }

  /**
   * PATCH /api/products/<slug>/status  (►► JWT)
   * Ativa/desativa sem reenviar o produto inteiro.
   * @param {string} slug
   * @param {boolean} isActive
   * @param {string} [token]
   */
  function toggleProductStatus(slug, isActive, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/products/' + encodeURIComponent(slug) + '/status', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ is_active: isActive })
    });
  }

  /**
   * GET /api/products/admin/summary  (►► JWT)
   * Agregados para os cards de resumo da tela de Produtos.
   * @param {string} [token]
   */
  function getProductSummary(token) {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    return request('/products/admin/summary', { headers });
  }

  /**
   * POST /api/uploads  (►► JWT, multipart/form-data)
   * Sobe um arquivo de imagem e devolve { url }. NÃO usa a função
   * request() genérica porque o corpo é FormData, não JSON — não dá
   * pra setar Content-Type manualmente (o browser precisa gerar o
   * boundary do multipart sozinho).
   * @param {File} file
   * @param {string} [token]
   * @returns {Promise<{url: string}>}
   */
  async function uploadProductImage(file, token) {
    const form = new FormData();
    form.append('file', file);
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    const res = await fetch(BASE_URL + '/uploads', {
      method: 'POST',
      headers,
      body: form
    });
    if (!res.ok) {
      const err = new Error('Upload falhou com status ' + res.status);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  /**
   * POST /api/lines  (►► JWT)
   * Criação rápida de categoria (linha). Se o nome já existir, devolve a existente.
   * @param {{name:string}} payload
   * @param {string} [token]
   */
  function createLine(payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/lines', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * POST /api/categories  (►► JWT)
   * Criação rápida de subcategoria dentro de uma linha existente.
   * @param {{name:string,line_slug:string}} payload
   * @param {string} [token]
   */
  function createCategory(payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/categories', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * PUT /api/lines/<slug>  (►► JWT)  ►► rota ainda não implementada no backend.
   * Renomeia uma categoria (linha de produto).
   * @param {string} slug
   * @param {{name:string}} payload
   * @param {string} [token]
   */
  function updateLine(slug, payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/lines/' + encodeURIComponent(slug), {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * DELETE /api/lines/<slug>  (►► JWT)  ►► rota ainda não implementada no backend.
   * Exclui uma categoria (linha). O backend deve recusar (409) se ainda houver
   * subcategorias ou produtos ligados a ela.
   * @param {string} slug
   * @param {string} [token]
   */
  function deleteLine(slug, token) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/lines/' + encodeURIComponent(slug), { method: 'DELETE', headers });
  }

  /**
   * PUT /api/categories/<slug>  (►► JWT)  ►► rota ainda não implementada no backend.
   * Renomeia uma subcategoria.
   * @param {string} slug
   * @param {{name:string}} payload
   * @param {string} [token]
   */
  function updateCategory(slug, payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/categories/' + encodeURIComponent(slug), {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * DELETE /api/categories/<slug>  (►► JWT)  ►► rota ainda não implementada no backend.
   * Exclui uma subcategoria. O backend deve recusar (409) se ainda houver
   * produtos ligados a ela.
   * @param {string} slug
   * @param {string} [token]
   */
  function deleteCategory(slug, token) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/categories/' + encodeURIComponent(slug), { method: 'DELETE', headers });
  }

  /**
   * POST /api/needs  (►► JWT)
   * Criação rápida de necessidade pelo formulário de produto. Se o
   * nome já existir, o backend devolve a existente (200) em vez de
   * duplicar. Nasce sempre com tone="n" — ajustar h/r é manual, por
   * enquanto, direto no banco.
   * @param {{name:string}} payload
   * @param {string} [token]
   */
  function createNeed(payload, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return request('/needs', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * GET /api/health
   * @returns {Promise<{status: string, service: string}>}
   */
  function health() {
    return request('/health');
  }

  /**
   * GET /api/admin/dashboard  (►► JWT — rota ainda não existe no backend)
   * @param {string} [token]  token de autenticação (Bearer)
   */
  function getAdminDashboard(token) {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    return request('/admin/dashboard', { headers });
  }

  /* ──────────────── Queridinhos da semana (espelha weekly_picks_bp/admin_bp) ──────────────── */

  /**
   * GET /api/weekly-picks
   * Seleção vigente da curadoria "Queridinhos da semana", já no shape
   * de card (ProductCardOut) + rank. Pública — sem token.
   * @returns {Promise<Array<{product:object, rank:number, week_start:string}>>}
   */
  function listWeeklyPicks() {
    return request('/weekly-picks');
  }

  /**
   * PUT /api/admin/weekly-picks  (►► JWT admin obrigatório)
   * Substitui a seleção vigente inteira pela lista de product_id, na
   * ordem desejada (vira o rank). Usado pelo painel admin de Queridinhos.
   * @param {number[]} productIds  até 8 ids, sem repetição
   * @param {string} token
   */
  function setWeeklyPicks(productIds, token) {
    return request('/admin/weekly-picks', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ product_ids: productIds || [] })
    });
  }

  /**
   * DELETE /api/admin/weekly-picks/<productId>  (►► JWT admin obrigatório)
   * Remove um produto da seleção vigente. Some da home na hora.
   * @param {number|string} productId
   * @param {string} token
   */
  function removeWeeklyPick(productId, token) {
    return request('/admin/weekly-picks/' + encodeURIComponent(productId), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /* ──────────────── autenticação (espelha auth_bp de app.py) ──────────────── */

  /**
   * POST /api/auth/register
   * Espelha o blueprint auth_bp do backend. Hoje o cadastro no servidor é
   * voltado a usuários administrativos (username + role); a camada de conta
   * do cliente (js/auth.js) só chama esta rota quando o modo backend estiver
   * ligado. Enquanto não houver endpoint de cliente, auth.js opera em sessão
   * local. NÃO inventamos resposta de servidor aqui.
   * @param {{username:string,email:string,password:string,role?:string}} payload
   */
  function authRegister(payload) {
    return request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * POST /api/auth/login
   * Valida credenciais no backend e devolve { access_token, user }.
   * @param {{username:string,password:string}} payload
   */
  function authLogin(payload) {
    return request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
  }

  /* ──────────────── conta do cliente (espelha account_bp de app.py) ──────────────── */

  /**
   * GET /api/account/me  (►► JWT obrigatório)
   * @param {string} token
   * @returns {Promise<{id:number, username:string, email:string, full_name:?string, phone:?string, cpf:?string}>}
   */
  function getAccount(token) {
    return request('/account/me', {
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * PUT /api/account/me  (►► JWT obrigatório)
   * Salva nome completo, telefone e CPF de verdade no banco.
   * @param {{full_name:string, phone?:string, cpf?:string}} payload
   * @param {string} token
   */
  function updateAccount(payload, token) {
    return request('/account/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * GET /api/account/addresses  (►► JWT obrigatório)
   * @param {string} token
   * @returns {Promise<Array>}
   */
  function listAddresses(token) {
    return request('/account/addresses', {
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * POST /api/account/addresses  (►► JWT obrigatório)
   * @param {object} payload  { label, cep, street, number, complement, district, city, uf, is_default }
   * @param {string} token
   */
  function createAddress(payload, token) {
    return request('/account/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * PUT /api/account/addresses/<id>  (►► JWT obrigatório)
   * @param {number|string} id
   * @param {object} payload
   * @param {string} token
   */
  function updateAddress(id, payload, token) {
    return request('/account/addresses/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * DELETE /api/account/addresses/<id>  (►► JWT obrigatório)
   * @param {number|string} id
   * @param {string} token
   */
  function deleteAddress(id, token) {
    return request('/account/addresses/' + encodeURIComponent(id), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * PATCH /api/account/addresses/<id>/default  (►► JWT obrigatório)
   * @param {number|string} id
   * @param {string} token
   */
  function setDefaultAddress(id, token) {
    return request('/account/addresses/' + encodeURIComponent(id) + '/default', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * POST /api/account/password  (►► JWT obrigatório)
   * Troca a senha do usuário logado. O backend confere a senha atual
   * antes de gravar a nova (401 se não bater).
   * @param {{current_password:string, new_password:string}} payload
   * @param {string} token
   */
  function changePassword(payload, token) {
    return request('/account/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * GET /api/account/favorites  (►► JWT obrigatório)
   * @param {string} token
   * @returns {Promise<Array<{product:object, favorited_at:?string}>>}
   */
  function listFavorites(token) {
    return request('/account/favorites', {
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * POST /api/account/favorites/<productId>  (►► JWT obrigatório)
   * Idempotente: favoritar de novo não duplica nem dá erro.
   * @param {number|string} productId
   * @param {string} token
   */
  function addFavorite(productId, token) {
    return request('/account/favorites/' + encodeURIComponent(productId), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * DELETE /api/account/favorites/<productId>  (►► JWT obrigatório)
   * @param {number|string} productId
   * @param {string} token
   */
  function removeFavorite(productId, token) {
    return request('/account/favorites/' + encodeURIComponent(productId), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /* ──────────────── sacola / carrinho (espelha cart_bp de app.py) ──────────────── */

  /**
   * GET /api/cart  (►► JWT obrigatório)
   * @param {string} token
   * @returns {Promise<Array<{id:number, product:object, variant:?object, quantity:number}>>}
   */
  function getCart(token) {
    return request('/cart', {
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * POST /api/cart  (►► JWT obrigatório)
   * Adiciona um item. Se já existir linha para o mesmo produto/variante,
   * o backend SOMA a quantidade em vez de duplicar.
   * @param {{product_id:number, variant_id?:number, quantity?:number}} payload
   * @param {string} token
   */
  function addCartItem(payload, token) {
    return request('/cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload || {})
    });
  }

  /**
   * PUT /api/cart/<itemId>  (►► JWT obrigatório)
   * Atualiza a quantidade de uma linha (id da linha, não do produto).
   * @param {number|string} itemId
   * @param {number} quantity
   * @param {string} token
   */
  function updateCartItem(itemId, quantity, token) {
    return request('/cart/' + encodeURIComponent(itemId), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ quantity })
    });
  }

  /**
   * DELETE /api/cart/<itemId>  (►► JWT obrigatório)
   * @param {number|string} itemId
   * @param {string} token
   */
  function removeCartItem(itemId, token) {
    return request('/cart/' + encodeURIComponent(itemId), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * DELETE /api/cart  (►► JWT obrigatório)
   * Esvazia a sacola inteira (ex.: depois de finalizar a compra).
   * @param {string} token
   */
  function clearCart(token) {
    return request('/cart', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token }
    });
  }

  /**
   * GET /api/settings/payment  (pública, sem token)
   * Desconto do Pix e formas de pagamento aceitas, configurados pelo
   * admin (ainda sem tela própria — ver nota em app.py). Sem nenhuma
   * configuração cadastrada, devolve pix_discount: null e
   * payment_methods: [].
   * @returns {Promise<{pix_discount: ?object, payment_methods: Array}>}
   */
  function getPaymentSettings() {
    return request('/settings/payment');
  }

  /* ──────────────── API pública ──────────────── */
  window.AmoAPI = {
    BASE_URL,          // útil para debug no console
    listProducts,
    getProduct,
    listCategories,
    listLines,
    listNeeds,
    createProduct,
    updateProduct,
    deleteProduct,
    toggleProductStatus,
    getProductSummary,
    uploadProductImage,
    createLine,
    createCategory,
    updateLine,
    deleteLine,
    updateCategory,
    deleteCategory,
    createNeed,
    authRegister,
    authLogin,
    getAccount,
    updateAccount,
    listAddresses,
    createAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
    changePassword,
    listFavorites,
    addFavorite,
    removeFavorite,
    listWeeklyPicks,
    setWeeklyPicks,
    removeWeeklyPick,
    getCart,
    addCartItem,
    updateCartItem,
    removeCartItem,
    clearCart,
    getPaymentSettings,
    health,
    getAdminDashboard
  };
})();