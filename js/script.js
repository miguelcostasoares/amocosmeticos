/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — SCRIPT
   ══════════════════════════════════════════════ */

(function () {
  'use strict';

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $  = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  /* ════════════════════════════════════════════
     1. HERO — slider lateral com dots e partículas festivas
     Transição horizontal (translateX). Dots clicáveis.
     Partículas de ano novo + inauguração descendo.
     ════════════════════════════════════════════ */
  function initHero() {
    const hero   = $('#hero');
    if (!hero) return;

    const slider = $('#heroSlider');
    const slides = $$('.hero-slide', hero);
    const total  = slides.length;
    if (!total) return;

    const dotsWrap = $('#heroDots');
    const DURATION = 6000;
    let current = 0, paused = false, elapsed = 0, last = 0, rafId = null;

    /* ── Criar dots ── */
    slides.forEach((_, i) => {
      const dot = document.createElement('button');
      dot.className = 'hero-dot' + (i === 0 ? ' active' : '');
      dot.setAttribute('aria-label', `Slide ${i + 1}`);
      dot.addEventListener('click', () => goTo(i));
      dotsWrap.appendChild(dot);
    });
    const dots = $$('.hero-dot', dotsWrap);

    /* ── Movimentar slider (translateX) ── */
    function render(i) {
      current = ((i % total) + total) % total;
      slider.style.transform = `translateX(-${current * 100}%)`;
      dots.forEach((d, idx) => d.classList.toggle('active', idx === current));
    }

    function goTo(i) { elapsed = 0; render(i); }
    function next()  { goTo(current + 1); }
    function prev()  { goTo(current - 1); }

    function tick(now) {
      if (!last) last = now;
      const dt = now - last;
      last = now;
      if (!paused) {
        elapsed += dt;
        if (elapsed >= DURATION) { elapsed = 0; render(current + 1); }
      }
      rafId = requestAnimationFrame(tick);
    }

    function start() {
      if (prefersReduced) return;
      if (rafId) return;
      last = 0;
      rafId = requestAnimationFrame(tick);
    }

    // pausa quando a aba perde o foco
    document.addEventListener('visibilitychange', () => {
      paused = document.hidden;
      last = 0;
    });

    // teclado
    document.addEventListener('keydown', (e) => {
      const r = hero.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft')  prev();
    });

    /* ── Arrastar para trocar de slide (somente mobile) ──
       O slide acompanha o dedo em tempo real e dá "snap" ao soltar.
       Fica restrito a telas de mobile (onde o site já vira mobile)
       e a gestos de toque/caneta — no desktop vale dots + autoplay. */
    const mqMobile = window.matchMedia('(max-width: 960px)');

    let dragging = false;   // arraste horizontal ativo
    let startX = 0, startY = 0, deltaX = 0;
    let heroWidth = 1;      // largura da hero para converter px → %
    let axis = null;        // 'x' (nosso arraste) | 'y' (rolagem da página)
    let activePointer = null;

    // encerra o arraste sem trocar de slide (ex.: virou rolagem vertical)
    function cancelDrag() {
      if (!dragging && axis === null) return;
      slider.style.transition = '';
      render(current);               // volta ao slide atual
      dragging = false;
      axis = null;
      paused = false;
      if (activePointer !== null) {
        try { hero.releasePointerCapture(activePointer); } catch (_) {}
        activePointer = null;
      }
    }

    hero.addEventListener('pointerdown', (e) => {
      if (!mqMobile.matches) return;            // só no mobile
      if (e.pointerType === 'mouse') return;    // dedo/caneta apenas
      startX = e.clientX;
      startY = e.clientY;
      deltaX = 0;
      axis = null;
      heroWidth = hero.clientWidth || 1;
      activePointer = e.pointerId;
    });

    hero.addEventListener('pointermove', (e) => {
      if (activePointer === null || e.pointerId !== activePointer) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      // decide a direção do gesto só uma vez
      if (axis === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return; // ainda indefinido
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (axis === 'y') { activePointer = null; return; } // deixa rolar
        // começou o arraste horizontal
        dragging = true;
        paused = true;                      // pausa o autoplay
        slider.style.transition = 'none';   // acompanha o dedo
        try { hero.setPointerCapture(activePointer); } catch (_) {}
      }

      if (!dragging) return;
      deltaX = dx;
      const pct = (deltaX / heroWidth) * 100;
      slider.style.transform = `translateX(calc(-${current * 100}% + ${pct}%))`;
    });

    function endDrag(e) {
      if (!dragging) { activePointer = null; return; }
      slider.style.transition = '';          // reativa a animação (snap) do CSS
      // limiar: 18% da largura ou 50px, o que for maior
      const threshold = Math.max(50, heroWidth * 0.18);
      if (deltaX <= -threshold)      render(current + 1);
      else if (deltaX >= threshold)  render(current - 1);
      else                           render(current);   // volta ao atual
      elapsed = 0;
      dragging = false;
      axis = null;
      paused = false;
      if (activePointer !== null) {
        try { hero.releasePointerCapture(activePointer); } catch (_) {}
        activePointer = null;
      }
    }

    hero.addEventListener('pointerup', endDrag);
    hero.addEventListener('pointercancel', cancelDrag);

    render(0);
    start();

  }

  /* ════════════════════════════════════════════
     2. NAVBAR — encolhe ao rolar, esconde ao descer
     e reaparece ao subir. Menu mobile com drawer.
     ════════════════════════════════════════════ */
  function initNav() {
    const nav = $('#nav');
    if (!nav) return;

    const toggle = $('#navToggle');
    const center = $('#navCenter');
    let lastY = window.scrollY;
    let ticking = false;

    function onScroll() {
      const y = window.scrollY;
      nav.classList.toggle('scrolled', y > 50);

      // TRAVA DA SACOLA: se houver item no carrinho (cart.js marca
      // body.cart-has-items), a navbar NÃO some ao descer — só encolhe.
      // Sem item, mantém o comportamento original (esconde ao descer).
      const cartLocked = document.body.classList.contains('cart-has-items');

      if (cartLocked) {
        nav.classList.remove('nav-hidden');
      } else if (!nav.classList.contains('nav-open')) {
        if (y > lastY && y > 320) nav.classList.add('nav-hidden');
        else                      nav.classList.remove('nav-hidden');
      }
      lastY = y;
      ticking = false;
    }

    window.addEventListener('scroll', () => {
      if (!ticking) { requestAnimationFrame(onScroll); ticking = true; }
    }, { passive: true });

    // menu mobile ────────────────────────────
    function closeMenu() {
      nav.classList.remove('nav-open');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }

    if (toggle && center) {
      toggle.addEventListener('click', () => {
        const open = nav.classList.toggle('nav-open');
        toggle.setAttribute('aria-expanded', String(open));
        if (open) nav.classList.remove('nav-hidden');
      });

      $$('a', center).forEach(a => a.addEventListener('click', closeMenu));

      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
      document.addEventListener('click', (e) => {
        if (nav.classList.contains('nav-open') && !nav.contains(e.target)) closeMenu();
      });
      window.addEventListener('resize', () => { if (window.innerWidth > 960) closeMenu(); });
    }
  }

  /* ════════════════════════════════════════════
     2b. DROPDOWN "CATEGORIAS"
     Monta o mega-menu a partir de window.Amo
     (linhas, subcategorias e necessidades) e o liga
     à página de catálogo com o filtro já aplicado.
     - passar o cursor abre o menu (desktop);
     - clicar no botão só abre/fecha o menu.
     ════════════════════════════════════════════ */
  const CATALOGO = '/catalogo.html';

  /* monta o endereço do catálogo com o filtro desejado */
  function catalogoURL(params) {
    const q = new URLSearchParams(params);
    return CATALOGO + '?' + q.toString();
  }

  /* desenha o conteúdo do menu com base nos dados de produtos.js */
  function buildCategoriasMenu(menu, Amo) {
    const esc = Amo.esc || ((s) => s);

    const cols = Amo.LINES.map((line) => {
      const titleHref = catalogoURL({ linha: line.id });

      // linhas com subcategorias (capilar, corporal, acessórios)
      if (line.subs && line.subs.length) {
        const subs = line.subs.map((sub) => {
          const href = catalogoURL({ linha: line.id, cat: sub });
          return `<li><a class="mm-link" role="menuitem" href="${href}">${esc(sub)}</a></li>`;
        }).join('');
        return `
          <div class="mm-col">
            <a class="mm-col-title" role="menuitem" href="${titleHref}">${esc(line.name)}
              <svg class="mm-col-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
            </a>
            <ul class="mm-subs">${subs}</ul>
          </div>`;
      }

      // linha sem subcategorias (combos): só o título + texto de apoio
      return `
        <div class="mm-col">
          <a class="mm-col-title" role="menuitem" href="${titleHref}">${esc(line.name)}
            <svg class="mm-col-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </a>
          <p class="mm-col-note">${esc(line.blurb || 'Ver todos')}</p>
        </div>`;
    }).join('');

    // necessidades: versão compacta, em forma de chips
    const needs = (Amo.NEEDS || []).map((need) => {
      const href = catalogoURL({ necessidade: need.id });
      return `<li><a class="mm-chip" role="menuitem" href="${href}">${esc(need.name)}</a></li>`;
    }).join('');

    const needsBlock = needs
      ? `<div class="mm-needs">
           <span class="mm-needs-title">Por necessidade</span>
           <ul class="mm-chips">${needs}</ul>
         </div>`
      : '';

    menu.innerHTML = `<div class="nav-megamenu-inner">${cols}${needsBlock}</div>`;
  }

  /* liga as interações do menu (hover, clique, Esc, clique-fora, scroll) */
  function wireCategoriasMenu(item, trigger, menu) {
    const nav = $('#nav');
    const canHover = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches
                        && window.innerWidth > 960;

    function openMenu() {
      item.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
    }
    function closeMenu() {
      item.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
    }
    function toggleMenu() {
      item.classList.contains('is-open') ? closeMenu() : openMenu();
    }

    // clicar no botão só abre/fecha o menu
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      toggleMenu();
    });

    // abrir ao passar o cursor (desktop com mouse)
    item.addEventListener('mouseenter', () => { if (canHover()) openMenu(); });
    item.addEventListener('mouseleave', () => { if (canHover()) closeMenu(); });

    // fecha com Esc (e devolve o foco ao botão)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && item.classList.contains('is-open')) {
        closeMenu();
        trigger.focus();
      }
    });

    // fecha ao clicar fora
    document.addEventListener('click', (e) => {
      if (item.classList.contains('is-open') && !item.contains(e.target)) closeMenu();
    });

    // ao escolher uma categoria, fecha o menu (e o painel mobile da navbar)
    menu.addEventListener('click', (e) => {
      if (e.target.closest('a')) {
        closeMenu();
        if (nav) nav.classList.remove('nav-open');
      }
    });

    // rolar a página ou esconder a navbar fecha o menu aberto
    window.addEventListener('scroll', () => {
      if (item.classList.contains('is-open') && canHover()) closeMenu();
    }, { passive: true });

    // trocar de layout (desktop/mobile) recolhe o menu
    window.addEventListener('resize', closeMenu);
  }

  function initCategoriasMenu() {
    const item    = $('#navCategoriasItem');
    const trigger = $('#navCatTrigger');
    const menu    = $('#navCatMenu');
    if (!item || !trigger || !menu) return;

    const Amo = window.Amo;

    // sem o produtos.js o botão vira um link simples para o catálogo
    if (!Amo) {
      trigger.addEventListener('click', () => { location.href = CATALOGO; });
      return;
    }

    // As linhas/necessidades vêm do backend de forma assíncrona (ver boot/
    // loadTaxonomy em produtos.js). Esperamos ficarem prontas — dados reais
    // ou fallback estático — antes de montar o menu, senão ele sairia vazio.
    const ready = (typeof Amo.whenReady === 'function') ? Amo.whenReady() : Promise.resolve();

    ready.catch(() => {}).then(() => {
      // sem nenhuma linha (nem fallback): botão vira link para o catálogo
      if (!Array.isArray(Amo.LINES) || !Amo.LINES.length) {
        trigger.addEventListener('click', () => { location.href = CATALOGO; });
        return;
      }
      buildCategoriasMenu(menu, Amo);
      menu.hidden = false;   // a partir daqui a visibilidade é controlada por CSS (.is-open)
      wireCategoriasMenu(item, trigger, menu);
    });
  }

  /* ════════════════════════════════════════════
     3. TIPOS DE CABELO — painéis que se expandem
     Abre o guia do tipo escolhido, preenche os
     produtos indicados, liga o WhatsApp e o teste
     rápido de duas perguntas.
     ════════════════════════════════════════════ */
  const HAIR_ACCORDION_QUERY = '(max-width: 900px)';

  function initHairGuide() {
    const stage = $('#hairStage');
    if (!stage) return;
    const panels = $$('.hair-panel', stage);
    if (!panels.length) return;

    initHairInitialState(panels);
    fillHairPicks(panels);
    wireHairWhatsapp(panels);

    panels.forEach((panel) => {
      const btn = $('.hair-toggle', panel);
      btn.addEventListener('click', () => {
        const isAccordion = window.matchMedia(HAIR_ACCORDION_QUERY).matches;
        if (isAccordion && panel.classList.contains('is-active')) closeHairPanel(panel);
        else openHairPanel(panels, panel);
      });
      btn.addEventListener('keydown', (e) => moveHairFocus(e, panels, panel));
    });

    /* setas de navegação fora dos cards */
    const prevBtn = $('[data-hair-prev]');
    const nextBtn = $('[data-hair-next]');
    if (prevBtn) prevBtn.addEventListener('click', () => stepHairPanel(panels, -1));
    if (nextBtn) nextBtn.addEventListener('click', () => stepHairPanel(panels, 1));

    initHairQuiz(panels);
  }

  /* estado inicial: no mobile (acordeão vertical, mesmo breakpoint do CSS)
     todos começam fechados; no desktop vale o painel aberto do HTML */
  function initHairInitialState(panels) {
    const mqAccordion = window.matchMedia(HAIR_ACCORDION_QUERY);
    const defaultPanel = panels.find((p) => p.classList.contains('is-active')) || panels[0];

    if (mqAccordion.matches) {
      panels.forEach((panel) => {
        panel.classList.remove('is-active');
        $('.hair-toggle', panel).setAttribute('aria-expanded', 'false');
      });
    }

    /* se a tela passar de mobile para desktop com tudo fechado,
       reabre o painel padrão (o layout horizontal precisa de um aberto) */
    mqAccordion.addEventListener('change', (e) => {
      if (e.matches) return;
      if (panels.some((p) => p.classList.contains('is-active'))) return;
      openHairPanel(panels, defaultPanel);
    });
  }

  /* abre um painel e fecha os demais */
  function openHairPanel(panels, target) {
    if (target.classList.contains('is-active')) return;
    panels.forEach((panel) => {
      const wasOpen = panel.classList.contains('is-active');
      const open = panel === target;
      panel.classList.toggle('is-active', open);
      panel.classList.remove('is-just-opened', 'is-just-closed');
      if (open) panel.classList.add('is-just-opened');
      if (wasOpen && !open) panel.classList.add('is-just-closed');
      $('.hair-toggle', panel).setAttribute('aria-expanded', String(open));
    });
  }

  /* fecha um painel (usado só no acordeão mobile) */
  function closeHairPanel(panel) {
    panel.classList.remove('is-active', 'is-just-opened');
    panel.classList.add('is-just-closed');
    $('.hair-toggle', panel).setAttribute('aria-expanded', 'false');
  }

  /* avança ou volta um painel pelas setas externas */
  function stepHairPanel(panels, dir) {
    const current = panels.findIndex((p) => p.classList.contains('is-active'));
    const next = (current + dir + panels.length) % panels.length;
    openHairPanel(panels, panels[next]);
  }

  /* setas do teclado passam de um tipo para o outro */
  function moveHairFocus(e, panels, panel) {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const i = (panels.indexOf(panel) + keys[e.key] + panels.length) % panels.length;
    $('.hair-toggle', panels[i]).focus();
  }

  /* produtos indicados: lê os ids do HTML e busca em produtos.js */
  function fillHairPicks(panels) {
    const A = window.Amo;
    const all = window.AMO_PRODUCTS;
    if (!A || !Array.isArray(all)) return;

    panels.forEach((panel) => {
      const box = $('.hair-picks', panel);
      const list = box && $('.hair-picks-list', box);
      if (!list) return;
      const ids = (box.dataset.products || '').split(',').map((s) => s.trim());
      const items = ids.map((id) => all.find((p) => p.id === id)).filter(Boolean);
      if (!items.length) return;
      list.innerHTML = items.map(hairPickHTML).join('');
      box.hidden = false;
    });
  }

  function hairPickHTML(p) {
    const A = window.Amo;
    return `
      <li>
        <a class="hair-pick" href="${A.url(p)}">
          <img src="${A.esc(p.img)}" alt="${A.esc(p.name)}" loading="lazy" width="52" height="52">
          <span>
            <span class="hair-pick-name">${A.esc(p.name)}</span>
            <span class="hair-pick-price">${A.BRL(p.price)}</span>
          </span>
        </a>
      </li>`;
  }

  /* link do WhatsApp já com o tipo de cabelo na mensagem */
  function wireHairWhatsapp(panels) {
    const number = window.Amo && window.Amo.WHATSAPP;
    panels.forEach((panel) => {
      const link = $('[data-hair-wa]', panel);
      if (!link) return;
      if (!number) { link.remove(); return; }
      const tipo = panel.dataset.hairName.toLowerCase();
      const msg = encodeURIComponent(`Olá! Meu cabelo é ${tipo} e quero ajuda para escolher os produtos.`);
      link.href = `https://wa.me/${number}?text=${msg}`;
    });
  }

  /* teste rápido: duas perguntas que abrem o painel certo */
  function initHairQuiz(panels) {
    const quiz = $('#hairQuiz');
    if (!quiz) return;
    const steps = $$('.hair-quiz-step', quiz);
    const resultEl = $('.hair-quiz-result', quiz);

    function showStep(name) {
      steps.forEach((step) => {
        const on = step.dataset.quizStep === name;
        step.hidden = !on;
        step.classList.toggle('is-current', on);
      });
    }

    function showResult(slug) {
      const panel = panels.find((p) => p.dataset.hair === slug);
      if (!panel) return;
      resultEl.textContent = panel.dataset.hairName;
      showStep('result');
      $('.hair-quiz-reset', quiz).focus({ preventScroll: true });
      openHairPanel(panels, panel);
      panel.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' });
    }

    quiz.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-quiz-go]');
      if (opt) {
        const go = opt.dataset.quizGo;
        if (/^\d+$/.test(go)) {
          showStep(go);
          $('.hair-quiz-opt', steps.find((s) => s.dataset.quizStep === go)).focus();
        } else {
          showResult(go);
        }
        return;
      }
      if (e.target.closest('.hair-quiz-reset')) {
        showStep('1');
        $('.hair-quiz-opt', quiz).focus();
      }
    });
  }

  /* ════════════════════════════════════════════
     3b. ASSISTENTE VIRTUAL — "chatbot" visual

     Nova lógica de aparição, controlada por um contador de
     fechamentos e temporizadores (em memória, zera ao recarregar):
       • 1º fechamento → reaparece após 30s, com mensagem diferente.
       • 2º fechamento → reaparece após 60s, com outra mensagem.
       • 3º fechamento → fica fechada até a página ser recarregada.
     Cancela temporizadores anteriores a cada fechamento (sem timers
     duplicados) e não reaparece enquanto o usuário interage com ela.
     ════════════════════════════════════════════ */
  function initChatbot() {
    const chatbot = $('#chatbot');
    if (!chatbot) return;

    const full      = $('#chatbotFull');
    const peek      = $('#chatbotPeek');
    const closeBtn  = $('#chatbotClose');
    const peekClose = $('#chatbotPeekClose');
    if (!full) return;

    const bubbleText = full.querySelector('.chatbot-bubble > span');

    // A nova lógica usa só o estado "em pé" (full). O peek fica recolhido.
    const hide = (el) => el && el.classList.add('chatbot-hidden');
    const show = (el) => el && el.classList.remove('chatbot-hidden');
    hide(peek);

    // Tempos de reaparição por nº de fechamentos e mensagens de cada volta.
    const REAPPEAR = [30000, 60000];   // 1º: 30s · 2º: 60s · 3º: não volta
    const MESSAGES = [
      'Psiu! 💜 Use o cupom <b>BEMVINDO10</b> e ganhe 10% na primeira compra.',
      'Ainda em dúvida? Faça o teste e veja os produtos ideais para o seu cabelo. 👀'
    ];

    let closeCount = 0;   // em memória: reinicia a cada recarregamento
    let timer = null;     // temporizador de reaparição
    let hideTimer = null; // temporizador que oculta após a animação de saída
    let interacting = false;

    const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };

    function reopenWith(html) {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } // cancela ocultação pendente
      if (html && bubbleText) bubbleText.innerHTML = html;
      full.style.opacity = '';
      full.style.transform = '';
      full.style.transition = '';
      full.style.animation = prefersReduced ? 'none' : 'chatbot-enter 0.4s cubic-bezier(.2,.8,.2,1) both';
      show(full);
    }

    function scheduleReappear() {
      clearTimer();                       // evita múltiplos temporizadores
      if (closeCount >= 3) return;        // 3º fechamento: permanece fechada
      const delay = REAPPEAR[closeCount - 1];
      if (delay == null) return;
      const message = MESSAGES[closeCount - 1];
      timer = setTimeout(function tick() {
        // não reaparece enquanto o usuário estiver interagindo com ela
        if (interacting) { timer = setTimeout(tick, 3000); return; }
        reopenWith(message);
        timer = null;
      }, delay);
    }

    function closeFull(e) {
      if (e) e.stopPropagation();
      clearTimer();
      interacting = false;                // fechada = não está em interação
      closeCount += 1;
      full.style.animation = 'none';
      full.style.opacity = '0';
      full.style.transform = 'translateY(40px)';
      full.style.transition = 'opacity 0.3s, transform 0.3s';
      hideTimer = setTimeout(() => { hide(full); hideTimer = null; }, 300);
      scheduleReappear();
    }

    if (closeBtn) closeBtn.addEventListener('click', closeFull);
    // o peek não reaparece sozinho; se existir, seu "fechar" apenas o recolhe
    if (peekClose) peekClose.addEventListener('click', (e) => { e.stopPropagation(); hide(peek); });

    // pausa a reaparição enquanto o mouse/toque está sobre a assistente
    full.addEventListener('mouseenter', () => { interacting = true; });
    full.addEventListener('mouseleave', () => { interacting = false; });
    full.addEventListener('touchstart', () => { interacting = true; }, { passive: true });
    full.addEventListener('touchend', () => { interacting = false; }, { passive: true });
  }

  /* ════════════════════════════════════════════
     4. NOSSA HISTÓRIA — entrada no scroll +
     parallax/tilt sutil da foto (só desktop com mouse)
     ════════════════════════════════════════════ */
  function initBrandStory() {
    const section = $('.story');
    const visual  = $('#storyVisual');
    if (!section) return;

    /* ── entrada no scroll ── */
    section.classList.add('is-armed');
    if (prefersReduced || !('IntersectionObserver' in window)) {
      section.classList.add('is-in');
    } else {
      const io = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
          section.classList.add('is-in');
          io.disconnect();
        }
      }, { threshold: 0.2, rootMargin: '0px 0px -8% 0px' });
      io.observe(section);
    }

    /* ── parallax das camadas + tilt contido da foto ── */
    if (!visual || prefersReduced) return;

    const fine = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 961px)');
    let rafId = null, tx = 0, ty = 0;

    function apply() {
      visual.style.setProperty('--px', tx.toFixed(3));
      visual.style.setProperty('--py', ty.toFixed(3));
      rafId = null;
    }

    visual.addEventListener('pointermove', (e) => {
      if (!fine.matches || e.pointerType !== 'mouse') return;
      const r = visual.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width  - 0.5) * 2;
      ty = ((e.clientY - r.top)  / r.height - 0.5) * 2;
      if (!rafId) rafId = requestAnimationFrame(apply);
    });

    visual.addEventListener('pointerleave', () => {
      tx = 0;
      ty = 0;
      if (!rafId) rafId = requestAnimationFrame(apply);
    });
  }

    /* ════════════════════════════════════════════
     5. PRODUTOS — troca de abas (queridinhos/vendidos/ofertas)
     ════════════════════════════════════════════ */
  function initProductTabs() {
    const section = $('.products');
    if (!section) return;
    const tabs   = $$('.prod-tab', section);
    const panels = $$('.prod-panel', section);
    if (!tabs.length) return;

    function activate(name) {
      tabs.forEach((t) => {
        const on = t.dataset.tab === name;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      panels.forEach((p) => {
        const on = p.dataset.panel === name;
        p.classList.toggle('is-active', on);
        p.hidden = !on;
      });
    }
    tabs.forEach((t) => t.addEventListener('click', () => activate(t.dataset.tab)));
  }

  /* ════════════════════════════════════════════
     6. QUERIDINHOS — contagem regressiva semanal
     Conta até a próxima segunda 00h e reinicia sozinha.
     ════════════════════════════════════════════ */
  function initWeekCountdown() {
    const root = $('[data-countdown]');
    if (!root) return;
    const out = { d: $('[data-cd="d"]', root), h: $('[data-cd="h"]', root), m: $('[data-cd="m"]', root), s: $('[data-cd="s"]', root) };
    const pad = (n) => String(n).padStart(2, '0');

    function nextMonday() {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      const add = ((8 - d.getDay()) % 7) || 7;
      d.setDate(d.getDate() + add);
      return d;
    }
    let target = nextMonday();

    function tick() {
      let diff = target - Date.now();
      if (diff <= 0) { target = nextMonday(); diff = target - Date.now(); }
      const s = Math.floor(diff / 1000);
      if (out.d) out.d.textContent = pad(Math.floor(s / 86400));
      if (out.h) out.h.textContent = pad(Math.floor((s % 86400) / 3600));
      if (out.m) out.m.textContent = pad(Math.floor((s % 3600) / 60));
      if (out.s) out.s.textContent = pad(s % 60);
    }
    tick();
    setInterval(tick, 1000);
  }

  /* ════════════════════════════════════════════
     7. Barra de popularidade/estoque — anima ao carregar
     ════════════════════════════════════════════ */
  function initStockBars() {
    $$('[data-fill]').forEach((bar) => {
      const pct = Math.max(0, Math.min(100, parseFloat(bar.dataset.fill) || 0));
      requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + '%'; }));
    });
  }

  /* ════════════════════════════════════════════
     8. Favoritar (coração) nos cards
     ════════════════════════════════════════════ */
  function initProductFav() {
    $$('.pcard-fav').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        btn.classList.toggle('is-fav');
      });
    });
  }

    /* ════════════════════════════════════════════
     9. QUERIDINHOS: palco interativo
     Clique (ou seta do teclado) troca o produto em destaque.
     Avança sozinho a cada 7s e pausa com o mouse em cima.

     Os dados saem da base única: cada botão .fav-pick carrega só o
     data-id, e Amo.renderFavStage() preenche o palco. Montagem dos
     botões: renderQueridinhos(), em js/produtos.js.
     ════════════════════════════════════════════ */
  function initFavorites() {
    const root = $('#favStage');
    if (!root || !window.Amo) return;

    // os botões .fav-pick só existem depois que produtos.js termina o boot
    // (fetch de /api/lines e /api/needs → desenharTudo); liga o carrossel aí
    const ready = (typeof Amo.whenReady === 'function') ? Amo.whenReady() : Promise.resolve();
    ready.catch(() => {}).then(() => wireFavorites(root));
  }

  function wireFavorites(root) {
    const main  = $('#favMain', root);
    const picks = $$('.fav-pick', root);
    if (!main || !picks.length) return;

    let current = 0;
    let swapTimer = null;

    /* troca o produto do palco, respeitando a preferência por menos movimento */
    function goTo(i) {
      if (i === current || i < 0 || i >= picks.length) return;

      marcarAtivo(current, false);
      current = i;
      marcarAtivo(current, true);

      clearTimeout(swapTimer);
      if (prefersReduced) { pintar(); return; }
      main.classList.add('is-swapping');
      swapTimer = setTimeout(() => {
        pintar();
        main.classList.remove('is-swapping');
      }, 260);
    }

    function pintar() {
      const btn = picks[current];
      Amo.renderFavStage(Amo.find(btn.dataset.id), current + 1);
    }

    function marcarAtivo(i, on) {
      const btn = picks[i];
      if (!btn) return;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
      btn.setAttribute('aria-current', String(on));
      btn.tabIndex = on ? 0 : -1;
    }

    picks.forEach((p, i) => p.addEventListener('click', () => goTo(i)));

    /* navegação por teclado no seletor (padrão de abas) */
    const seletor = $('#favPicks', root);
    if (seletor) seletor.addEventListener('keydown', (e) => {
      const passo = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      let alvo = null;
      if (passo) alvo = (current + passo + picks.length) % picks.length;
      else if (e.key === 'Home') alvo = 0;
      else if (e.key === 'End') alvo = picks.length - 1;
      if (alvo === null) return;
      e.preventDefault();
      goTo(alvo);
      picks[current].focus();
    });

    // a barra de progresso (CSS) termina → próximo produto
    root.addEventListener('animationend', (e) => {
      if (e.animationName === 'favProgress') goTo((current + 1) % picks.length);
    });

    // só roda o autoplay enquanto a seção está visível
    if (!prefersReduced && 'IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        root.classList.toggle('is-playing', entries[0].isIntersecting);
      }, { threshold: 0.35 }).observe(root);
    }
  }

  /* ════════════════════════════════════════════
     10. INSTAGRAM — entrada escalonada, parallax suave
     das colunas e microinteração magnética nos posts
     ════════════════════════════════════════════ */
  function initInstagram() {
    const section = $('#instagram');
    if (!section) return;

    section.classList.add('is-armed');
    if (prefersReduced || !('IntersectionObserver' in window)) {
      section.classList.add('is-in');
      return;
    }

    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        section.classList.add('is-in');
        io.disconnect();
      }
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
    io.observe(section);

    /* ── parallax suave entre as colunas ── */
    const feed = $('#instaFeed', section);
    if (feed) {
      let inView = false;
      let ticking = false;

      const update = () => {
        ticking = false;
        const r  = feed.getBoundingClientRect();
        const vh = window.innerHeight || 1;
        const p  = ((r.top + r.height / 2) - vh / 2) / vh;
        feed.style.setProperty('--par', Math.max(-1, Math.min(1, p)).toFixed(3));
      };

      const onScroll = () => {
        if (!inView || ticking) return;
        ticking = true;
        requestAnimationFrame(update);
      };

      new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        if (inView) update();
      }, { rootMargin: '20% 0px' }).observe(feed);

      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
    }

    /* ── microinteração magnética (somente mouse) ── */
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');

    $$('.insta-post', section).forEach((post) => {
      let rafId = null, mx = 0, my = 0;

      const apply = () => {
        post.style.setProperty('--mx', mx.toFixed(3));
        post.style.setProperty('--my', my.toFixed(3));
        rafId = null;
      };

      post.addEventListener('pointermove', (e) => {
        if (!fine.matches || e.pointerType !== 'mouse') return;
        const r = post.getBoundingClientRect();
        mx = ((e.clientX - r.left) / r.width  - 0.5) * 2;
        my = ((e.clientY - r.top)  / r.height - 0.5) * 2;
        if (!rafId) rafId = requestAnimationFrame(apply);
      });

      post.addEventListener('pointerleave', () => {
        mx = 0;
        my = 0;
        if (!rafId) rafId = requestAnimationFrame(apply);
      });
    });

    /* ── toque (celular): enquanto o card está na tela (CSS: .is-peek) a
       logo do Instagram "pisca" a cada ciclo; ao sair da tela, para ── */
    if (window.matchMedia('(hover: none)').matches) {
      const peek = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.intersectionRatio >= 0.6) entry.target.classList.add('is-peek');
          else if (entry.intersectionRatio < 0.2) entry.target.classList.remove('is-peek');
        });
      }, { threshold: [0.2, 0.6] });

      $$('.insta-post', section).forEach((post) => peek.observe(post));
    }
  }

  /* ════════════════════════════════════════════
     Barra de cupom — copia o código ao clicar
     Mostra "Copiar" no hover e "Copiado!" ao copiar.
     ════════════════════════════════════════════ */
  function initCouponCopy() {
    const btn = $('#couponBtn');
    if (!btn) return;

    const label = $('.coupon-btn-back-label', btn);
    const codigo = btn.dataset.coupon || '';
    let resetId = null;

    async function copiar(texto) {
      // caminho moderno; cai para o método antigo se indisponível
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        return;
      }
      const area = document.createElement('textarea');
      area.value = texto;
      area.setAttribute('readonly', '');
      area.style.position = 'absolute';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }

    btn.addEventListener('click', async () => {
      try {
        await copiar(codigo);
        btn.classList.add('is-copied');
        if (label) label.textContent = 'Copiado!';
        clearTimeout(resetId);
        resetId = setTimeout(() => {
          btn.classList.remove('is-copied');
          if (label) label.textContent = 'Copiar';
        }, 1800);
      } catch (err) {
        if (label) label.textContent = 'Erro ao copiar';
      }
    });
  }

  /* ── bootstrap ── */
  function init() {
    initHero();
    initNav();
    initCategoriasMenu();
    initHairGuide();
    initChatbot();
    initBrandStory();
    initWeekCountdown();
    initStockBars();
    initProductFav();
    initFavorites();
    initInstagram();
    initCouponCopy();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();