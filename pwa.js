/*
 * Nostos · Gestão Fiscal — comportamento de app (PWA) e versão celular
 *  - registra o service worker (offline);
 *  - menu lateral deslizante, barra inferior e título da tela no celular;
 *  - botão "Instalar app" quando o navegador oferece a instalação.
 */
(function () {
  'use strict';
  var app = document.querySelector('.app');
  if (!app) return;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- Service worker ----------
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('[pwa] SW', e); });
    });
  }

  // ---------- Menu lateral ----------
  function abrirMenu() { app.classList.add('m-open'); }
  function fecharMenu() { app.classList.remove('m-open'); }
  $('mMenuBtn').addEventListener('click', abrirMenu);
  $('mBackdrop').addEventListener('click', fecharMenu);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') fecharMenu(); });

  // Navegação: ao trocar de tela pelo menu, fecha o menu e atualiza título e barra inferior
  function telaAtual() {
    var a = document.querySelector('.nav-item.active');
    return a ? a.dataset.view : 'dashboard';
  }
  function atualizarBarra() {
    var v = telaAtual(), a = document.querySelector('.nav-item.active');
    $('mViewTitle').textContent = a ? a.textContent.trim() : '';
    var tabs = $('mTabs').querySelectorAll('button[data-mv]'), achou = false;
    tabs.forEach(function (b) { var on = b.dataset.mv === v; b.classList.toggle('on', on); if (on) achou = true; });
    if (!achou) $('mTabs').querySelector('[data-mv="menu"]').classList.add('on');
  }
  document.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      fecharMenu();
      setTimeout(atualizarBarra, 0);
      var main = document.querySelector('.main'); if (main) main.scrollTop = 0;
    });
  });
  $('mTabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-mv]'); if (!b) return;
    if (b.dataset.mv === 'menu') { abrirMenu(); return; }
    var alvo = document.querySelector('.nav-item[data-view="' + b.dataset.mv + '"]');
    if (alvo) alvo.click();
  });
  atualizarBarra();

  // Gestos: arrastar da borda esquerda abre; arrastar para a esquerda fecha
  var x0 = null, y0 = null;
  document.addEventListener('touchstart', function (e) { var t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (x0 === null) return;
    var t = e.changedTouches[0], dx = t.clientX - x0, dy = Math.abs(t.clientY - y0);
    if (dy < 50) {
      if (!app.classList.contains('m-open') && x0 < 24 && dx > 60) abrirMenu();
      else if (app.classList.contains('m-open') && dx < -60) fecharMenu();
    }
    x0 = null;
  }, { passive: true });

  // ---------- Indicador de sincronização na barra superior ----------
  function espelharSync() {
    var d = document.querySelector('.sidebar .gfs-dot'), m = $('mSyncDot');
    if (d && m) m.className = d.className;
  }
  new MutationObserver(espelharSync).observe(document.querySelector('.sidebar'), { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  espelharSync();
  $('mSyncBtn').addEventListener('click', function () { var f = document.querySelector('.gfs-foot'); if (f) f.click(); });

  // ---------- Instalação ----------
  var pedido = null, btn = $('pwaInstall');
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); pedido = e; btn.classList.add('show'); });
  btn.addEventListener('click', function () {
    if (!pedido) return;
    pedido.prompt();
    pedido.userChoice.finally(function () { pedido = null; btn.classList.remove('show'); });
  });
  window.addEventListener('appinstalled', function () { btn.classList.remove('show'); });
})();
