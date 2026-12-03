/*
 * Nostos · Gestão Fiscal — app instalável (PWA)
 *  - registra o service worker (funciona offline);
 *  - no celular mostra só o Dashboard, para acompanhamento (sem lançamentos);
 *  - botão "Instalar" quando o navegador oferece a instalação.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('[pwa] SW', e); });
    });
  }

  // Celular: garante o Dashboard como tela ativa (e o redesenha para o tamanho certo)
  var mq = window.matchMedia('(max-width: 860px)');
  function modoCelular() {
    if (!mq.matches) return;
    var dash = document.querySelector('.nav-item[data-view="dashboard"]');
    if (dash && !dash.classList.contains('active')) dash.click();
  }
  if (mq.addEventListener) mq.addEventListener('change', modoCelular); else mq.addListener(modoCelular);
  modoCelular();

  // Indicador de sincronização na barra superior (toque abre a configuração do GitHub)
  function espelharSync() {
    var d = document.querySelector('.sidebar .gfs-dot'), m = $('mSyncDot');
    if (d && m) m.className = d.className;
  }
  var sb = document.querySelector('.sidebar');
  if (sb) new MutationObserver(espelharSync).observe(sb, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  espelharSync();
  $('mSyncBtn').addEventListener('click', function () { var f = document.querySelector('.gfs-foot'); if (f) f.click(); });

  // Instalação
  var pedido = null, botoes = [$('pwaInstall'), $('mInstall')].filter(Boolean);
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); pedido = e;
    botoes.forEach(function (b) { b.classList.add('show'); });
  });
  botoes.forEach(function (b) {
    b.addEventListener('click', function () {
      if (!pedido) return;
      pedido.prompt();
      pedido.userChoice.finally(function () { pedido = null; botoes.forEach(function (x) { x.classList.remove('show'); }); });
    });
  });
  window.addEventListener('appinstalled', function () { botoes.forEach(function (x) { x.classList.remove('show'); }); });
})();
