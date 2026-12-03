/*
 * Motor de cálculo do Simples Nacional — Gestão Fiscal
 * ------------------------------------------------------------------
 * Tabelas dos Anexos I a V da LC 123/2006:
 *   - até 2026: redação da LC 155/2016 (vigente desde 1º/1/2018);
 *   - 2027 e 2028: redação da LC 214/2025 (Anexos XVIII a XXII), com CBS/IBS na partilha;
 *   - 2029 em diante: alíquotas nominais e deduções da LC 214 (iguais às da LC 155).
 *     A partilha muda ano a ano até 2033 e ainda não está cadastrada aqui: o valor do DAS
 *     fica correto, mas a divisão entre os tributos usa a partilha de 2027–2028 (marcada como
 *     "estimada").
 *
 * Fórmulas (LC 123, art. 18, §§ 1º, 1º-A e 1º-B):
 *   alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12
 *   percentual de cada tributo = alíquota efetiva × percentual de repartição da faixa
 *   ISS limitado a 5% (excedente redistribuído proporcionalmente aos demais tributos da faixa)
 *   Fator R = folha de salários 12 meses ÷ RBT12; ≥ 28% → Anexo III, senão Anexo V (§§ 5º-J, 5º-M)
 *   Serviços de comunicação (§ 5º-E): Anexo III sem a parcela do ISS + parcela do ICMS do Anexo I
 *   RBT12 acima de R$ 3,6 mi (sublimite): ICMS e ISS saem do DAS e são apurados à parte.
 */
(function (root) {
  'use strict';

  var LIMITES = [180000, 360000, 720000, 1800000, 3600000, 4800000];
  var SUBLIMITE = 3600000;
  var LIMITE = 4800000;
  var TETO_ISS = 5; // % da receita

  // Ordem de exibição dos tributos
  var ORDEM = ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CBS', 'CPP', 'IPI', 'ICMS', 'ISS', 'IBS'];

  function T(nominais, deducoes, cols, linhas) {
    return { nominais: nominais, deducoes: deducoes, cols: cols, rep: linhas };
  }

  /* ---------------- LC 155/2016 (2018 a 2026) ---------------- */
  var LC155 = {
    I: T([4, 7.3, 9.5, 10.7, 14.3, 19], [0, 5940, 13860, 22500, 87300, 378000],
      ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ICMS'], [
        [5.5, 3.5, 12.74, 2.76, 41.5, 34],
        [5.5, 3.5, 12.74, 2.76, 41.5, 34],
        [5.5, 3.5, 12.74, 2.76, 42, 33.5],
        [5.5, 3.5, 12.74, 2.76, 42, 33.5],
        [5.5, 3.5, 12.74, 2.76, 42, 33.5],
        [13.5, 10, 28.27, 6.13, 42.1, 0]]),
    II: T([4.5, 7.8, 10, 11.2, 14.7, 30], [0, 5940, 13860, 22500, 85500, 720000],
      ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'IPI', 'ICMS'], [
        [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
        [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
        [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
        [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
        [5.5, 3.5, 11.51, 2.49, 37.5, 7.5, 32],
        [8.5, 7.5, 20.96, 4.54, 23.5, 35, 0]]),
    III: T([6, 11.2, 13.5, 16, 21, 33], [0, 9360, 17640, 35640, 125640, 648000],
      ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ISS'], [
        [4, 3.5, 12.82, 2.78, 43.4, 33.5],
        [4, 3.5, 14.05, 3.05, 43.4, 32],
        [4, 3.5, 13.64, 2.96, 43.4, 32.5],
        [4, 3.5, 13.64, 2.96, 43.4, 32.5],
        [4, 3.5, 12.82, 2.78, 43.4, 33.5],
        [35, 15, 16.03, 3.47, 30.5, 0]]),
    IV: T([4.5, 9, 10.2, 14, 22, 33], [0, 8100, 12420, 39780, 183780, 828000],
      ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'ISS'], [
        [18.8, 15.2, 17.67, 3.83, 44.5],
        [19.8, 15.2, 20.55, 4.45, 40],
        [20.8, 15.2, 19.73, 4.27, 40],
        [17.8, 19.2, 18.9, 4.1, 40],
        [18.8, 19.2, 18.08, 3.92, 40],
        [53.5, 21.5, 20.55, 4.45, 0]]),
    V: T([15.5, 18, 19.5, 20.5, 23, 30.5], [0, 4500, 9900, 17100, 62100, 540000],
      ['IRPJ', 'CSLL', 'COFINS', 'PIS', 'CPP', 'ISS'], [
        [25, 15, 14.1, 3.05, 28.85, 14],
        [23, 15, 14.1, 3.05, 27.85, 17],
        [24, 15, 14.92, 3.23, 23.85, 19],
        [21, 15, 15.74, 3.41, 23.85, 21],
        [23, 12.5, 14.1, 3.05, 23.85, 23.5],
        [35, 15.5, 16.44, 3.56, 29.5, 0]])
  };

  /* ---------------- LC 214/2025 — anos-calendário 2027 e 2028 ---------------- */
  var LC214_2027 = {
    I: T([4, 7.3, 9.5, 10.7, 14.3, 18.9], LC155.I.deducoes,
      ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ICMS', 'IBS'], [
        [5.5, 3.5, 15.33, 41.5, 34, 0.17],
        [5.5, 3.5, 15.33, 41.5, 34, 0.17],
        [5.5, 3.5, 15.33, 42, 33.5, 0.17],
        [5.5, 3.5, 15.33, 42, 33.5, 0.17],
        [5.5, 3.5, 15.33, 42, 33.5, 0.17],
        [13.58, 10.06, 34.02, 42.34, 0, 0]]),
    II: T([4.5, 7.8, 10, 11.2, 14.7, 29.9], LC155.II.deducoes,
      ['IRPJ', 'CSLL', 'CBS', 'CPP', 'IPI', 'ICMS', 'IBS'], [
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [5.5, 3.5, 13.85, 37.5, 7.5, 32, 0.15],
        [8.53, 7.53, 25.22, 23.59, 35.13, 0, 0]]),
    III: T([6, 11.2, 13.5, 16, 21, 32.9], LC155.III.deducoes,
      ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ISS', 'IBS'], [
        [4, 3.5, 15.43, 43.4, 33.5, 0.17],
        [4, 3.5, 16.91, 43.4, 32, 0.19],
        [4, 3.5, 16.42, 43.4, 32.5, 0.19],
        [4, 3.5, 16.42, 43.4, 32.5, 0.19],
        [4, 3.5, 15.43, 43.4, 33.5, 0.17],
        [35.09, 15.04, 19.29, 30.58, 0, 0]]),
    IV: T([4.5, 9, 10.2, 14, 22, 32.9], LC155.IV.deducoes,
      ['IRPJ', 'CSLL', 'CBS', 'ISS', 'IBS'], [
        [18.8, 15.2, 21.26, 44.5, 0.24],
        [19.8, 15.2, 24.73, 40, 0.27],
        [20.8, 15.2, 23.74, 40, 0.26],
        [17.8, 19.2, 22.75, 40, 0.25],
        [18.8, 19.2, 21.76, 40, 0.24],
        [53.71, 21.59, 24.7, 0, 0]]),
    V: T([15.5, 18, 19.5, 20.5, 23, 30.4], LC155.V.deducoes,
      ['IRPJ', 'CSLL', 'CBS', 'CPP', 'ISS', 'IBS'], [
        [25, 15, 16.96, 28.85, 14, 0.19],
        [23, 15, 16.96, 27.85, 17, 0.19],
        [24, 15, 17.95, 23.85, 19, 0.2],
        [21, 15, 18.94, 23.85, 21, 0.21],
        [23, 12.5, 16.96, 23.85, 23.5, 0.19],
        [35.1, 15.54, 19.78, 29.58, 0, 0]])
  };

  /* 2029 em diante: nominais/deduções da LC 214 (= LC 155); partilha de 2027–2028 como estimativa */
  var LC214_2029 = {};
  Object.keys(LC214_2027).forEach(function (a) {
    LC214_2029[a] = T(LC155[a].nominais, LC155[a].deducoes, LC214_2027[a].cols, LC214_2027[a].rep);
  });

  function versao(ano) {
    if (ano <= 2026) return { id: 'LC155', nome: 'LC 123/2006 (redação LC 155/2016)', t: LC155, estimada: false };
    if (ano <= 2028) return { id: 'LC214_2027', nome: 'LC 123/2006 (redação LC 214/2025) — 2027/2028', t: LC214_2027, estimada: false };
    return { id: 'LC214_2029', nome: 'LC 123/2006 (redação LC 214/2025) — 2029+', t: LC214_2029, estimada: true };
  }

  var ANEXOS = {
    I: 'Anexo I — Comércio',
    II: 'Anexo II — Indústria',
    III: 'Anexo III — Serviços',
    III_COM: 'Anexo III — Comunicação (ICMS no lugar do ISS, § 5º-E)',
    IV: 'Anexo IV — Serviços (CPP fora do DAS)',
    V: 'Anexo V — Serviços',
    FATOR_R: 'Anexo III ou V conforme Fator R'
  };

  function faixaDe(rbt12) {
    for (var i = 0; i < LIMITES.length; i++) if (rbt12 <= LIMITES[i]) return i;
    return LIMITES.length - 1; // acima de 4,8 mi: usa a 6ª faixa (e sinaliza)
  }

  function aliqEfetiva(tab, f, rbt12) {
    var nom = tab.nominais[f] / 100;
    if (!(rbt12 > 0)) return nom;
    return Math.max(0, (rbt12 * nom - tab.deducoes[f]) / rbt12);
  }

  // Percentuais efetivos por tributo (em % da receita), com teto do ISS
  function partilha(tab, f, ef) {
    var row = tab.rep[f], out = {};
    tab.cols.forEach(function (c, i) { if (row[i]) out[c] = ef * 100 * row[i] / 100; });
    if (out.ISS !== undefined && out.ISS > TETO_ISS) {
      var excesso = out.ISS - TETO_ISS, outros = 0;
      Object.keys(out).forEach(function (k) { if (k !== 'ISS') outros += out[k]; });
      Object.keys(out).forEach(function (k) {
        if (k !== 'ISS') out[k] += excesso * out[k] / outros;
      });
      out.ISS = TETO_ISS;
    }
    return out;
  }

  /**
   * calcular({ anexo, rbt12, ano, folha12, receitaMes })
   *  anexo: 'I' | 'II' | 'III' | 'III_COM' | 'IV' | 'V' | 'FATOR_R'
   * Retorna { anexoEfetivo, faixa (1-6), aliqNominal (%), deducao, aliqEfetiva (%), percentuais {tributo: % da receita},
   *           aliqDas (%), foraDoDas [tributos], fatorR, tabela, estimada, avisos [] }
   */
  function calcular(p) {
    var ano = +p.ano || new Date().getFullYear();
    var v = versao(ano);
    var rbt12 = Math.max(0, +p.rbt12 || 0);
    var anexo = ANEXOS[p.anexo] ? p.anexo : 'III';
    var avisos = [];
    var fatorR = null;

    if (anexo === 'FATOR_R') {
      fatorR = rbt12 > 0 ? (+p.folha12 || 0) / rbt12 : 0;
      anexo = fatorR >= 0.28 ? 'III' : 'V';
    }
    var f = faixaDe(rbt12);
    var percentuais, ef, base = anexo === 'III_COM' ? 'III' : anexo, tab = v.t[base];

    ef = aliqEfetiva(tab, f, rbt12);
    if (anexo === 'III_COM') {
      // Anexo III sem a parcela do ISS + parcela do ICMS prevista no Anexo I (mesma faixa)
      var rowIII = v.t.III.rep[f];
      percentuais = {};
      v.t.III.cols.forEach(function (c, i) { if (rowIII[i] && c !== 'ISS') percentuais[c] = ef * rowIII[i]; });
      var icms = aliqEfetiva(v.t.I, f, rbt12) * v.t.I.rep[f][v.t.I.cols.indexOf('ICMS')];
      if (icms > 0) percentuais.ICMS = icms;
    } else {
      percentuais = partilha(tab, f, ef);
    }

    var foraDoDas = [];
    if (rbt12 > SUBLIMITE) {
      foraDoDas.push('ICMS', 'ISS');
      avisos.push('RBT12 acima do sublimite de R$ 3,6 mi: ICMS e ISS são apurados fora do DAS, pelas regras normais.');
    }
    if (rbt12 > LIMITE) avisos.push('RBT12 acima do limite de R$ 4,8 mi: verifique a exclusão do Simples Nacional.');
    if (anexo === 'IV') {
      foraDoDas.push('CPP');
      avisos.push('Anexo IV: a contribuição patronal (CPP, 20% + RAT + terceiros) é recolhida fora do DAS, sobre a folha.');
    }
    if (v.estimada) avisos.push('A partir de 2029 a partilha entre os tributos muda ano a ano; o total do DAS está correto, mas a divisão por tributo é estimada.');

    var aliqDas = 0;
    Object.keys(percentuais).forEach(function (k) { aliqDas += percentuais[k]; });

    return {
      anexoEfetivo: anexo,
      anexoNome: ANEXOS[anexo],
      faixa: f + 1,
      aliqNominal: (anexo === 'III_COM' ? v.t.III : tab).nominais[f],
      deducao: (anexo === 'III_COM' ? v.t.III : tab).deducoes[f],
      aliqEfetiva: aliqDas,
      percentuais: percentuais,
      aliqDas: aliqDas,
      foraDoDas: foraDoDas,
      fatorR: fatorR,
      tabela: v.nome,
      tabelaId: v.id,
      estimada: v.estimada,
      avisos: avisos
    };
  }

  root.SimplesNacional = {
    LIMITES: LIMITES, SUBLIMITE: SUBLIMITE, LIMITE: LIMITE, ORDEM: ORDEM, ANEXOS: ANEXOS,
    tabelas: function (ano) { return versao(ano); },
    calcular: calcular
  };
})(typeof window !== 'undefined' ? window : globalThis);
