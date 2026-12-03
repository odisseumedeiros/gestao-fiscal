/*
 * Sincronização automática com GitHub — Gestão Fiscal
 * ------------------------------------------------------------------
 * O app guarda tudo no localStorage (chaves "bd_*"). Este módulo:
 *  - intercepta toda gravação em "bd_*" e envia, após 1,5 s sem novas
 *    alterações, um dados.json para um repositório PRIVADO (Contents API);
 *  - ao abrir o app (e ao voltar para a aba), busca a versão da nuvem e,
 *    se for mais nova, aplica e recarrega a tela.
 * O token fica só no navegador deste computador (localStorage "gf_sync_cfg").
 * O dados.json tem o mesmo formato do backup do app, então também pode ser
 * restaurado manualmente pela aba Backup.
 */
(function () {
  'use strict';

  var PREFIX = 'bd_';
  var CFG_KEY = 'gf_sync_cfg';
  var META_KEY = 'gf_sync_meta';
  var API = 'https://api.github.com';
  var DEBOUNCE_MS = 1500;
  var FOCUS_PULL_MS = 30000;

  var origSet = Storage.prototype.setItem;
  var origRemove = Storage.prototype.removeItem;
  var origGet = Storage.prototype.getItem;

  var suppress = false;
  var pushTimer = null;
  var busy = false;
  var pendingAfterBusy = false;
  var lastPullAt = 0;
  var status = { state: 'off', msg: 'Sincronização desativada' };

  /* ---------- config / meta ---------- */
  function readJSON(key, dflt) {
    try { var v = JSON.parse(origGet.call(localStorage, key)); return v || dflt; }
    catch (e) { return dflt; }
  }
  function writeJSON(key, val) { origSet.call(localStorage, key, JSON.stringify(val)); }
  function cfg() { return readJSON(CFG_KEY, null); }
  function meta() { return readJSON(META_KEY, { sha: null, dirty: false, lastSync: null }); }
  function setMeta(patch) {
    var m = meta();
    for (var k in patch) m[k] = patch[k];
    writeJSON(META_KEY, m);
    return m;
  }
  function configured() {
    var c = cfg();
    return !!(c && c.owner && c.repo && c.token);
  }

  /* ---------- intercepta gravações do app ---------- */
  function isData(key) { return typeof key === 'string' && key.indexOf(PREFIX) === 0; }

  Storage.prototype.setItem = function (key, value) {
    var before = isData(key) && this === localStorage ? origGet.call(this, key) : null;
    origSet.call(this, key, value);
    if (!suppress && this === localStorage && isData(key) && before !== String(value)) markDirty();
  };
  Storage.prototype.removeItem = function (key) {
    origRemove.call(this, key);
    if (!suppress && this === localStorage && isData(key)) markDirty();
  };

  function markDirty() {
    setMeta({ dirty: true });
    if (!configured()) return;
    setStatus('pending', 'Alterações a enviar…');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { push(); }, DEBOUNCE_MS);
  }

  /* ---------- snapshot local ---------- */
  function localKeys() {
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (isData(k)) keys.push(k);
    }
    return keys.sort();
  }
  function localData() {
    var out = {};
    localKeys().forEach(function (k) {
      var raw = origGet.call(localStorage, k);
      try { out[k] = JSON.parse(raw); } catch (e) { out[k] = raw; }
    });
    return out;
  }
  function localHasData() {
    var d = localData();
    return Object.keys(d).some(function (k) {
      var v = d[k];
      return Array.isArray(v) ? v.length > 0 : v != null;
    });
  }
  function dataOnly(obj) {
    var out = {};
    Object.keys(obj || {}).sort().forEach(function (k) { if (isData(k)) out[k] = obj[k]; });
    return out;
  }
  function sameData(a, b) { return JSON.stringify(dataOnly(a)) === JSON.stringify(dataOnly(b)); }

  function applyRemote(remote) {
    suppress = true;
    try {
      var incoming = dataOnly(remote);
      localKeys().forEach(function (k) { if (!(k in incoming)) origRemove.call(localStorage, k); });
      Object.keys(incoming).forEach(function (k) {
        var v = incoming[k];
        origSet.call(localStorage, k, typeof v === 'string' ? v : JSON.stringify(v));
      });
    } finally { suppress = false; }
  }

  /* ---------- base64 UTF-8 ---------- */
  function toB64(str) {
    var bytes = new TextEncoder().encode(str), bin = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(bin);
  }
  function fromB64(b64) {
    var bin = atob(b64.replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------- GitHub API ---------- */
  function contentsUrl(c) {
    var path = (c.path || 'dados.json').split('/').map(encodeURIComponent).join('/');
    return API + '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) + '/contents/' + path;
  }
  function headers(c, accept) {
    return {
      'Authorization': 'Bearer ' + c.token,
      'Accept': accept || 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }
  function apiError(res, body) {
    var msg = (body && body.message) || ('HTTP ' + res.status);
    if (res.status === 401) msg = 'Token inválido ou expirado';
    else if (res.status === 403) msg = 'Token sem permissão de escrita (Contents: Read and write)';
    else if (res.status === 404) msg = 'Repositório não encontrado ou sem acesso';
    var e = new Error(msg); e.status = res.status; return e;
  }

  // Retorna {sha, data} ou null se o arquivo ainda não existe.
  function fetchRemote(c) {
    var ref = c.branch ? '?ref=' + encodeURIComponent(c.branch) : '';
    return fetch(contentsUrl(c) + ref, { headers: headers(c), cache: 'no-store' }).then(function (res) {
      if (res.status === 404) {
        // Distingue "arquivo não existe" de "repo inacessível"
        return fetch(API + '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo), { headers: headers(c) })
          .then(function (r2) { if (r2.ok) return null; return r2.json().catch(function () { return {}; }).then(function (b) { throw apiError(r2, b); }); });
      }
      return res.json().then(function (body) {
        if (!res.ok) throw apiError(res, body);
        if (body.encoding === 'base64' && body.content) {
          return { sha: body.sha, data: JSON.parse(fromB64(body.content)) };
        }
        // Arquivos > 1 MB: baixa o conteúdo bruto
        return fetch(contentsUrl(c) + ref, { headers: headers(c, 'application/vnd.github.raw'), cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw apiError(r, null); return r.text(); })
          .then(function (txt) { return { sha: body.sha, data: JSON.parse(txt) }; });
      });
    });
  }

  function putRemote(c, data, sha) {
    var payload = { geradoEm: new Date().toISOString(), origem: navigator.userAgent.slice(0, 120) };
    var d = dataOnly(data);
    for (var k in d) payload[k] = d[k];
    var body = {
      message: 'Sincronização ' + new Date().toLocaleString('pt-BR'),
      content: toB64(JSON.stringify(payload, null, 1))
    };
    if (sha) body.sha = sha;
    if (c.branch) body.branch = c.branch;
    return fetch(contentsUrl(c), { method: 'PUT', headers: headers(c), body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (b) {
          if (!res.ok) throw apiError(res, b);
          return b.content.sha;
        });
      });
  }

  /* ---------- fluxo de sincronização ---------- */
  function withLock(fn) {
    if (busy) { pendingAfterBusy = true; return Promise.resolve(); }
    busy = true;
    return Promise.resolve().then(fn).catch(function (e) {
      console.error('[sync]', e);
      if (!navigator.onLine || e instanceof TypeError) setStatus('pending', 'Sem internet: envia quando a conexão voltar');
      else setStatus('error', e.message || 'Falha na sincronização');
    }).then(function () {
      busy = false;
      if (pendingAfterBusy) { pendingAfterBusy = false; if (meta().dirty) push(); }
    });
  }

  function push() {
    if (!configured()) return Promise.resolve();
    clearTimeout(pushTimer);
    return withLock(function () {
      var c = cfg(), m = meta();
      if (!m.dirty) return;
      setStatus('busy', 'Enviando…');
      var snapshot = localData();
      return putRemote(c, snapshot, m.sha).then(function (sha) {
        var stillSame = sameData(snapshot, localData());
        setMeta({ sha: sha, dirty: !stillSame, lastSync: new Date().toISOString() });
        if (!stillSame) pendingAfterBusy = true;
        setStatus('ok', 'Salvo na nuvem');
      }, function (err) {
        // 409/422 = outro computador gravou antes. Busca e resolve.
        if (err.status === 409 || err.status === 422) return reconcile(c, true);
        throw err;
      });
    });
  }

  function pull(opts) {
    opts = opts || {};
    if (!configured()) return Promise.resolve();
    lastPullAt = Date.now();
    return withLock(function () {
      setStatus('busy', 'Verificando nuvem…');
      return reconcile(cfg(), false, opts);
    });
  }

  // Compara local x nuvem e decide o que fazer.
  function reconcile(c, fromConflict, opts) {
    opts = opts || {};
    return fetchRemote(c).then(function (remote) {
      var m = meta();

      if (!remote) { // nada na nuvem ainda
        if (localHasData()) {
          setMeta({ dirty: true, sha: null });
          setStatus('busy', 'Criando dados.json…');
          return putRemote(c, localData(), null).then(function (sha) {
            setMeta({ sha: sha, dirty: false, lastSync: new Date().toISOString() });
            setStatus('ok', 'Salvo na nuvem');
          });
        }
        setMeta({ sha: null, dirty: false });
        setStatus('ok', 'Conectado · nuvem vazia');
        return;
      }

      if (remote.sha === m.sha && !fromConflict) {
        if (m.dirty) {
          return putRemote(c, localData(), m.sha).then(function (sha) {
            setMeta({ sha: sha, dirty: false, lastSync: new Date().toISOString() });
            setStatus('ok', 'Salvo na nuvem');
          });
        }
        setMeta({ lastSync: new Date().toISOString() });
        setStatus('ok', 'Sincronizado');
        return;
      }

      // A nuvem mudou (ou é a primeira conexão deste computador)
      if (sameData(remote.data, localData())) {
        setMeta({ sha: remote.sha, dirty: false, lastSync: new Date().toISOString() });
        setStatus('ok', 'Sincronizado');
        return;
      }

      var localChanged = m.dirty || (m.sha === null && localHasData());
      var keepLocal = false;
      if (localChanged) {
        keepLocal = window.confirm(
          'Gestão Fiscal — conflito de sincronização\n\n' +
          'Os dados deste computador e os da nuvem (GitHub) são diferentes.\n' +
          'Nuvem atualizada em: ' + (remote.data.geradoEm ? new Date(remote.data.geradoEm).toLocaleString('pt-BR') : '—') + '\n\n' +
          'OK = manter os dados DESTE computador e enviá-los para a nuvem\n' +
          'Cancelar = substituir pelos dados da NUVEM'
        );
      }
      if (keepLocal) {
        return putRemote(c, localData(), remote.sha).then(function (sha) {
          setMeta({ sha: sha, dirty: false, lastSync: new Date().toISOString() });
          setStatus('ok', 'Salvo na nuvem');
        });
      }
      applyRemote(remote.data);
      setMeta({ sha: remote.sha, dirty: false, lastSync: new Date().toISOString() });
      setStatus('ok', 'Dados atualizados da nuvem');
      if (!opts.noReload) setTimeout(function () { location.reload(); }, 300);
    });
  }

  /* ---------- interface ---------- */
  var CSS = '' +
    '.gfs-foot{display:flex;align-items:center;gap:8px;cursor:pointer;border-radius:8px;padding:8px 10px;margin:0 -2px;transition:background .15s}' +
    '.gfs-foot:hover{background:#ECEEF3}' +
    '.gfs-dot{width:9px;height:9px;border-radius:50%;flex-shrink:0;background:#8A93A6}' +
    '.gfs-dot.ok{background:#1E7B4A}.gfs-dot.pending,.gfs-dot.busy{background:#E8681E}.gfs-dot.busy{animation:gfsPulse 1s infinite}.gfs-dot.error{background:#C0392B}' +
    '@keyframes gfsPulse{50%{opacity:.35}}' +
    '.gfs-txt{display:flex;flex-direction:column;line-height:1.3;min-width:0}' +
    '.gfs-txt b{font-size:11.5px;color:#1A2949;font-weight:700}' +
    '.gfs-txt span{font-size:10.5px;color:#5D667A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.gfs-ov{position:fixed;inset:0;background:rgba(26,41,73,.55);display:none;align-items:center;justify-content:center;z-index:9999;padding:16px}' +
    '.gfs-ov.open{display:flex}' +
    '.gfs-md{background:#fff;border-radius:12px;width:100%;max-width:520px;box-shadow:0 20px 50px rgba(0,0,0,.25);overflow:hidden;font-family:Arial,sans-serif;color:#1D2433}' +
    '.gfs-hd{background:#1A2949;color:#fff;padding:16px 20px;border-top:5px solid #E8681E}' +
    '.gfs-hd h3{margin:0;font-size:17px}.gfs-hd p{margin:4px 0 0;font-size:12px;color:#CFD9EE}' +
    '.gfs-bd{padding:18px 20px;display:grid;gap:12px;max-height:70vh;overflow:auto}' +
    '.gfs-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}' +
    '.gfs-bd label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:#5D667A;text-transform:uppercase;letter-spacing:.02em}' +
    '.gfs-bd input{font:inherit;font-size:14px;text-transform:none;letter-spacing:0;font-weight:400;color:#1D2433;border:1px solid #C9D1E3;border-radius:7px;padding:8px 10px;outline:none}' +
    '.gfs-bd input:focus{border-color:#1A2949;box-shadow:0 0 0 3px rgba(26,41,73,.12)}' +
    '.gfs-note{background:#F4F5F9;border-left:3px solid #1A2949;padding:10px 12px;font-size:12.5px;line-height:1.5;color:#5D667A;border-radius:0 6px 6px 0}' +
    '.gfs-note a{color:#002884}' +
    '.gfs-st{font-size:12.5px;padding:9px 12px;border-radius:7px;background:#F4F5F9;color:#5D667A}' +
    '.gfs-st.ok{background:#EAF5EF;color:#1E7B4A}.gfs-st.error{background:#FBEDEB;color:#C0392B}.gfs-st.busy,.gfs-st.pending{background:#FFF4EC;color:#B4500F}' +
    '.gfs-ft{display:flex;gap:8px;justify-content:space-between;padding:14px 20px;border-top:1px solid #E6E9F1;background:#FAFBFD;flex-wrap:wrap}' +
    '.gfs-ft div{display:flex;gap:8px}' +
    '.gfs-btn{font:inherit;font-size:13px;font-weight:700;border-radius:7px;padding:8px 14px;cursor:pointer;border:1px solid #C9D1E3;background:#fff;color:#1A2949}' +
    '.gfs-btn:hover{background:#ECEEF3}' +
    '.gfs-btn.pri{background:#1A2949;border-color:#1A2949;color:#fff}.gfs-btn.pri:hover{background:#24365f}' +
    '.gfs-btn.dng{color:#C0392B;border-color:#E9C2BD}';

  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

  var foot, modal;

  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function setStatus(state, msg) {
    status = { state: state, msg: msg };
    render();
  }

  function render() {
    if (!foot) return;
    var on = configured();
    var c = cfg();
    var m = meta();
    var st = on ? status.state : 'off';
    foot.querySelector('.gfs-dot').className = 'gfs-dot ' + st;
    foot.querySelector('b').textContent = on ? 'GitHub · ' + c.repo : 'Somente neste navegador';
    foot.querySelector('span').textContent = on
      ? (status.msg + (st === 'ok' && m.lastSync ? ' · ' + fmtTime(m.lastSync) : ''))
      : 'Clique para ativar a sincronização';
    foot.title = on ? 'Sincronização com ' + c.owner + '/' + c.repo + ' — clique para configurar' : 'Ativar sincronização com GitHub';
    if (modal) {
      var box = modal.querySelector('.gfs-st');
      box.className = 'gfs-st ' + st;
      box.textContent = on ? status.msg + (m.lastSync ? ' (último: ' + fmtTime(m.lastSync) + ')' : '') : 'Sincronização desativada — dados apenas neste navegador.';
    }
  }

  function buildUI() {
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var host = document.querySelector('.sidebar-foot');
    foot = el('<div class="gfs-foot"><i class="gfs-dot"></i><div class="gfs-txt"><b></b><span></span></div></div>');
    if (host) { host.textContent = ''; host.appendChild(foot); }
    else { foot.style.cssText += 'position:fixed;left:12px;bottom:12px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.15);z-index:9000'; document.body.appendChild(foot); }
    foot.addEventListener('click', openModal);

    modal = el(
      '<div class="gfs-ov"><div class="gfs-md">' +
      '<div class="gfs-hd"><h3>Sincronização com GitHub</h3><p>Os dados ficam salvos num repositório privado e abrem iguais em qualquer computador.</p></div>' +
      '<div class="gfs-bd">' +
      '<div class="gfs-st"></div>' +
      '<div class="gfs-row"><label>Usuário / organização<input id="gfsOwner" placeholder="odisseumedeiros"></label>' +
      '<label>Repositório de dados<input id="gfsRepo" placeholder="gestao-fiscal-dados"></label></div>' +
      '<div class="gfs-row"><label>Arquivo<input id="gfsPath" placeholder="dados.json"></label>' +
      '<label>Branch (opcional)<input id="gfsBranch" placeholder="padrão do repositório"></label></div>' +
      '<label>Token de acesso (fine-grained)<input id="gfsToken" type="password" placeholder="github_pat_…" autocomplete="off"></label>' +
      '<div class="gfs-note">Crie o token em <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → Settings → Fine-grained tokens</a>: ' +
      '<b>Repository access</b> → <i>Only select repositories</i> → só o repositório de dados; <b>Permissions</b> → <i>Contents: Read and write</i>. ' +
      'O token fica guardado apenas neste navegador e nunca vai para o repositório.</div>' +
      '</div>' +
      '<div class="gfs-ft"><button class="gfs-btn dng" id="gfsOff">Desconectar</button>' +
      '<div><button class="gfs-btn" id="gfsNow">Sincronizar agora</button><button class="gfs-btn" id="gfsClose">Fechar</button><button class="gfs-btn pri" id="gfsSave">Salvar e conectar</button></div></div>' +
      '</div></div>'
    );
    document.body.appendChild(modal);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    modal.querySelector('#gfsClose').addEventListener('click', closeModal);
    modal.querySelector('#gfsSave').addEventListener('click', saveCfg);
    modal.querySelector('#gfsNow').addEventListener('click', function () {
      if (!configured()) return;
      (meta().dirty ? push() : pull());
    });
    modal.querySelector('#gfsOff').addEventListener('click', function () {
      if (!confirm('Desconectar este navegador do GitHub? Os dados locais continuam aqui; o token é apagado.')) return;
      origRemove.call(localStorage, CFG_KEY);
      setMeta({ sha: null });
      setStatus('off', 'Sincronização desativada');
      fillForm();
    });
    render();
  }

  function fillForm() {
    var c = cfg() || {};
    modal.querySelector('#gfsOwner').value = c.owner || 'odisseumedeiros';
    modal.querySelector('#gfsRepo').value = c.repo || 'gestao-fiscal-dados';
    modal.querySelector('#gfsPath').value = c.path || 'dados.json';
    modal.querySelector('#gfsBranch').value = c.branch || '';
    modal.querySelector('#gfsToken').value = c.token || '';
  }
  function openModal() { fillForm(); render(); modal.classList.add('open'); }
  function closeModal() { modal.classList.remove('open'); }

  function saveCfg() {
    var c = {
      owner: modal.querySelector('#gfsOwner').value.trim(),
      repo: modal.querySelector('#gfsRepo').value.trim(),
      path: modal.querySelector('#gfsPath').value.trim().replace(/^\/+/, '') || 'dados.json',
      branch: modal.querySelector('#gfsBranch').value.trim(),
      token: modal.querySelector('#gfsToken').value.trim()
    };
    if (!c.owner || !c.repo || !c.token) { setStatus('error', 'Preencha usuário, repositório e token.'); return; }
    var prev = cfg();
    var changedTarget = !prev || prev.owner !== c.owner || prev.repo !== c.repo || prev.path !== c.path || (prev.branch || '') !== c.branch;
    writeJSON(CFG_KEY, c);
    if (changedTarget) setMeta({ sha: null });
    pull();
  }

  /* ---------- inicialização ---------- */
  function init() {
    buildUI();
    if (configured()) pull();
    window.addEventListener('focus', function () {
      if (configured() && !meta().dirty && Date.now() - lastPullAt > FOCUS_PULL_MS) pull();
    });
    // Voltou a internet: envia o que ficou pendente ou busca novidades
    window.addEventListener('online', function () {
      if (!configured()) return;
      if (meta().dirty) push(); else pull();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && configured() && meta().dirty) push();
    });
    window.addEventListener('beforeunload', function (e) {
      if (configured() && meta().dirty) { push(); e.preventDefault(); e.returnValue = ''; }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.GestaoFiscalSync = { push: push, pull: pull, status: function () { return status; } };
})();
