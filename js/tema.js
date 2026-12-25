/**
 * tema.js — Amo Cosméticos · Painel
 * ----------------------------------------------------------------------------
 * Motor de tema (claro/escuro/sistema) e tamanho de fonte do painel.
 *
 * Carrega no <head> SEM defer: a preferência é aplicada ao <html> antes do
 * corpo pintar, evitando o "flash" de tema claro ao abrir no escuro.
 *
 * Fonte única de verdade: o mesmo objeto de configuração salvo em
 * localStorage por painel-configuracoes.js (chave "amo_painel_config").
 * Assim a página de Configurações e a navbar nunca divergem.
 */
(function () {
  'use strict';

  var CHAVE = 'amo_painel_config';
  var raiz = document.documentElement;

  /* ───────── Leitura da configuração salva (tolerante a dados vazios) ───────── */
  function lerConfig() {
    try {
      return JSON.parse(localStorage.getItem(CHAVE)) || {};
    } catch (e) {
      return {};
    }
  }
  function prefInterface() {
    var cfg = lerConfig();
    return (cfg && cfg.interface) || {};
  }
  function temaPreferido() { return prefInterface().tema || 'sistema'; }
  function fontePreferida() { return prefInterface().fonte || 'padrao'; }

  /* Resolve "sistema" para o que o SO pede neste momento. */
  function temaEfetivo(pref) {
    if (pref === 'claro' || pref === 'escuro') return pref;
    var prefereEscuro = window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    return prefereEscuro ? 'escuro' : 'claro';
  }

  /* ───────── Aplicação ao documento ───────── */
  function aplicarTema() {
    var efetivo = temaEfetivo(temaPreferido());
    raiz.setAttribute('data-theme', efetivo === 'escuro' ? 'dark' : 'light');
  }
  function aplicarFonte() {
    raiz.setAttribute('data-font', fontePreferida());
  }

  /* Aplicação imediata (antes do corpo existir) — previne flash. */
  aplicarTema();
  aplicarFonte();

  /**
   * Reaplica tema + fonte com uma transição curta de cor (apenas em troca
   * deliberada do usuário). Respeita prefers-reduced-motion via CSS.
   */
  function reaplicar(comAnimacao) {
    if (comAnimacao) {
      raiz.classList.add('tema-anim');
      window.setTimeout(function () { raiz.classList.remove('tema-anim'); }, 320);
    }
    aplicarTema();
    aplicarFonte();
  }

  /* Alterna claro ↔ escuro e persiste. Usado pelo botão da navbar. */
  function alternarTema() {
    var atual = temaEfetivo(temaPreferido());
    var novo = atual === 'escuro' ? 'claro' : 'escuro';
    var cfg = lerConfig();
    cfg.interface = cfg.interface || {};
    cfg.interface.tema = novo;
    try { localStorage.setItem(CHAVE, JSON.stringify(cfg)); } catch (e) { /* storage cheio/bloqueado */ }
    reaplicar(true);
    sincronizarBotao();
    document.dispatchEvent(new CustomEvent('tema:mudou', { detail: { tema: novo } }));
    return novo;
  }

  /* ───────── Botão de tema na navbar (injetado para ficar igual em todas as páginas) ───────── */
  var SOL = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.4M12 19.6V22M4.2 4.2l1.7 1.7M18.1 18.1l1.7 1.7M2 12h2.4M19.6 12H22M4.2 19.8l1.7-1.7M18.1 5.9l1.7-1.7"/></svg>';
  var LUA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.3 6.3 0 0 0 10.5 10.5Z"/></svg>';

  function sincronizarBotao() {
    var btn = document.getElementById('navThemeBtn');
    if (!btn) return;
    var escuro = temaEfetivo(temaPreferido()) === 'escuro';
    btn.innerHTML = escuro ? SOL : LUA;
    btn.setAttribute('aria-label', escuro ? 'Mudar para tema claro' : 'Mudar para tema escuro');
    btn.setAttribute('title', escuro ? 'Tema claro' : 'Tema escuro');
  }

  function injetarBotao() {
    var direita = document.querySelector('.topnav-right');
    if (!direita || document.getElementById('navThemeBtn')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'navThemeBtn';
    btn.className = 'nav-theme';
    var ancora = direita.querySelector('.nav-user') || direita.querySelector('.nav-toggle');
    direita.insertBefore(btn, ancora || null);
    btn.addEventListener('click', alternarTema);
    sincronizarBotao();
  }

  /* ───────── Reação à troca de tema do SO (só quando a preferência é "sistema") ───────── */
  if (window.matchMedia) {
    var consultaSO = window.matchMedia('(prefers-color-scheme: dark)');
    var aoMudarSO = function () {
      if (temaPreferido() === 'sistema') { reaplicar(true); sincronizarBotao(); }
    };
    if (consultaSO.addEventListener) consultaSO.addEventListener('change', aoMudarSO);
    else if (consultaSO.addListener) consultaSO.addListener(aoMudarSO);
  }

  /* ───────── API pública (usada por painel-configuracoes.js) ───────── */
  window.AmoTema = {
    aplicar: function () { reaplicar(true); sincronizarBotao(); },
    alternar: alternarTema,
    temaEfetivo: function () { return temaEfetivo(temaPreferido()); },
    temaPreferido: temaPreferido,
    fontePreferida: fontePreferida
  };

  /* Injeta o botão quando o DOM estiver pronto. */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injetarBotao);
  } else {
    injetarBotao();
  }
})();