/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — FAIXAS DE PRODUTO (carrossel)

   Transforma uma vitrine em faixa com rolagem horizontal: setas no
   desktop, swipe no celular, fades indicando que há mais para o lado e
   um card "ver mais produtos" no fim, que leva ao catálogo.

   Marcação esperada:
     <div class="prod-rail" data-rail>
       <button data-rail-prev>…</button>
       <div class="rail-view" data-rail-view>
         <div class="prod-grid prod-grid--rail" data-vitrine="…"></div>
         <a class="rail-end">…</a>
       </div>
       <button data-rail-next>…</button>
     </div>

   Precisa de js/produtos.js carregado antes (usa window.Amo).
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  const $  = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

  if (!window.Amo) return;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ══════════════ ESTADO DAS FAIXAS ══════════════ */

  /**
   * Esconde a faixa que ficou sem nenhum produto e tira o card do fim
   * junto. data-total é preenchido por renderVitrines(), em produtos.js.
   */
  function atualizarFaixas() {
    $$('[data-vitrine]').forEach((grid) => {
      /* produtos.js preenche data-total/data-rendered de forma assíncrona
         (depois do fetch da taxonomia). Enquanto a vitrine ainda não foi
         desenhada, não dá para julgar se está vazia — esconder aqui faria
         a faixa sumir antes mesmo de os produtos chegarem. Então só mexe
         em faixa já renderizada; o reajuste final vem pelo evento
         'amo:vitrines', disparado ao fim do desenho. */
      if (grid.dataset.rendered !== '1') return;

      const total = parseInt(grid.dataset.total, 10) || 0;

      const faixa = grid.closest('.prod-sub');
      if (faixa) faixa.hidden = total === 0;

      const rail = grid.closest('[data-rail]');
      if (!rail) return;
      /* o card do fim é a porta para o catálogo: fica sempre no final da
         faixa e só sai de cena quando não há produto nenhum */
      const fim = $('.rail-end', rail);
      if (fim) fim.hidden = total === 0;
    });
  }

  /* ══════════════ CARROSSEL ══════════════ */

  /** Liga setas, fades e teclado de uma faixa. */
  function initRail(rail) {
    const view = $('[data-rail-view]', rail);
    if (!view) return;

    const prev = $('[data-rail-prev]', rail);
    const next = $('[data-rail-next]', rail);

    const rolar = (dir) => {
      view.scrollBy({
        left: dir * Math.max(240, view.clientWidth * 0.8),
        behavior: prefersReduced ? 'auto' : 'smooth'
      });
    };

    if (prev) prev.addEventListener('click', () => rolar(-1));
    if (next) next.addEventListener('click', () => rolar(1));

    /* setas do teclado rolam a faixa quando o foco está dentro dela */
    view.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      rolar(e.key === 'ArrowRight' ? 1 : -1);
    });

    view.addEventListener('scroll', () => marcarBordas(rail, view), { passive: true });
    window.addEventListener('resize', () => marcarBordas(rail, view));

    /* A faixa precisa começar no primeiro produto. O card "ver mais" já
       está no HTML quando a página monta, e os cards entram depois, por
       JS — nesse meio-tempo o navegador escolhe o card final como ponto
       de referência e abre a faixa rolada até o fim. */
    view.scrollLeft = 0;
    marcarBordas(rail, view);
  }

  /**
   * Marca em que ponto da rolagem a faixa está: as classes controlam os
   * fades das laterais e desativam a seta que não tem mais para onde ir.
   */
  function marcarBordas(rail, view) {
    const max = view.scrollWidth - view.clientWidth;
    const x = view.scrollLeft;
    const rolavel = max > 2;

    rail.classList.toggle('is-scrollable', rolavel);
    rail.classList.toggle('is-start', x <= 2);
    rail.classList.toggle('is-end', x >= max - 2);

    const prev = $('[data-rail-prev]', rail);
    const next = $('[data-rail-next]', rail);
    if (prev) prev.disabled = !rolavel || x <= 2;
    if (next) next.disabled = !rolavel || x >= max - 2;
  }

  /**
   * Leva a faixa de volta ao primeiro produto e remede setas e fades.
   *
   * Por que é preciso: no primeiro layout a faixa só tem o card "ver mais",
   * que vira o ponto de snap ativo (scroll-snap-type em vitrines.css).
   * Quando os cards chegam, o navegador refaz o snap para continuar nesse
   * mesmo alvo — e a faixa abre no fim. Ler/escrever scrollLeft força o
   * layout (e esse re-snap) antes de zerar; o segundo zero, no próximo
   * frame, cobre o navegador que só refaz o snap depois da pintura.
   */
  function voltarAoInicio(rail) {
    const view = $('[data-rail-view]', rail);
    if (!view) return;
    view.scrollLeft = 0;
    marcarBordas(rail, view);
    requestAnimationFrame(() => {
      view.scrollLeft = 0;
      marcarBordas(rail, view);
    });
  }

  /* ══════════════ INÍCIO ══════════════ */
  function init() {
    atualizarFaixas();
    $$('[data-rail]').forEach(initRail);
  }

  /* produtos.js desenha as vitrines de forma assíncrona (espera o fetch da
     taxonomia) e, ao terminar, dispara 'amo:vitrines'. Aí sim dá para
     esconder as faixas que ficaram vazias e pôr cada faixa no primeiro
     produto — sem este reajuste as faixas somem (data-total=0 no primeiro
     init) ou abrem roladas até o card "ver mais". */
  document.addEventListener('amo:vitrines', () => {
    atualizarFaixas();
    $$('[data-rail]').forEach(voltarAoInicio);
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();