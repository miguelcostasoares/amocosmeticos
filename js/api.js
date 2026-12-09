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
      throw err;
    }
    // 204/healthcheck podem vir sem corpo JSON
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  /* ──────────────── rotas (espelham app.py) ──────────────── */

  /**
   * GET /api/products
   * @param {object} params  line, cat, need, brand, q, price_max, sale_only, sort, page, page_size
   * @returns {Promise<{items: Array, pagination: object}>}  JSON cru da API
   */
  function listProducts(params) {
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

    return request('/products' + buildQuery(query));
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
   * POST /api/products  (►► JWT — hoje o backend ainda devolve 501)
   * Preparado para a futura tela de administração do catálogo.
   * @param {object} payload  dados do produto a criar
   * @param {string} [token]  token de autenticação (Bearer), quando existir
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

  /* ──────────────── API pública ──────────────── */
  window.AmoAPI = {
    BASE_URL,          // útil para debug no console
    listProducts,
    getProduct,
    listCategories,
    listLines,
    listNeeds,
    createProduct,
    authRegister,
    authLogin,
    health,
    getAdminDashboard
  };
})();