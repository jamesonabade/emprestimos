/**
 * Empréstimos — servicinho intermediário (Google Apps Script)
 *
 * Segurança:
 * - Executa como o dono (Jameson). A planilha e as pastas continuam privadas.
 * - Amigo só lê o próprio relatório com código secreto longo, validado
 *   pelo hash SHA-256. O código também fica em claro numa coluna da
 *   planilha privada, para o admin recuperar o link na página; ele só é
 *   retornado em ações administrativas autenticadas.
 * - Escrita exige o código de administrador (hash nas Propriedades do
 *   Script). Código de amigo nunca escreve.
 * - Nenhum segredo neste arquivo. IDs abaixo são só endereços, não senhas,
 *   mas mesmo assim ficam como marcadores: preencha na sua cópia.
 */
var CONFIG = {
  SPREADSHEET_ID: 'COLE_AQUI_O_ID_DA_PLANILHA_MESTRE',
  COMPROVANTES_FOLDER_ID: 'COLE_AQUI_O_ID_DA_PASTA_COMPROVANTES',
  TIME_ZONE: 'America/Bahia'
};

var SHEETS = {
  LOANS: '_sistema_emprestimos',
  PAYMENTS: '_sistema_pagamentos',
  PEOPLE: '_sistema_pessoas',
  FREEZES: '_sistema_congelamentos'
};
var HEADERS = {
  LOANS: ['id', 'pessoa', 'data', 'principal', 'taxaMensal', 'criadoEm', 'dataPlanejada', 'observacao'],
  PAYMENTS: ['id', 'emprestimoId', 'data', 'valor', 'observacao', 'comprovanteUrl', 'criadoEm'],
  PEOPLE: ['pessoa', 'codigoHash', 'codigoCriadoEm', 'revogado', 'codigo'],
  FREEZES: ['id', 'emprestimoId', 'inicio', 'fim', 'criadoEm']
};

/* ============================ entrada HTTP ============================ */

function doGet(e) {
  try {
    var action = String((e && e.parameter && e.parameter.action) || '');
    if (action === 'relatorio') {
      return json_(reportForCode_(String(e.parameter.codigo || '')));
    }
    if (action === 'ping') return json_({ ok: true });
    return json_({ ok: false, error: 'Ação inválida.' });
  } catch (err) {
    return json_({ ok: false, error: safeError_(err) });
  }
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(body.action || '');
    if (action === 'relatorio') return json_(reportForCode_(String(body.codigo || '')));
    if (action === 'verComprovante') return json_(viewReceiptForCode_(String(body.codigo || ''), String(body.fileId || '')));
    // Tudo abaixo é escrita/leitura administrativa: exige código de admin.
    requireAdmin_(String(body.adminCode || ''));
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    var escrita = ['criarEmprestimo', 'registrarPagamento', 'anexarComprovante',
      'gerarCodigo', 'revogarCodigo', 'congelar', 'descongelar',
      'editarEmprestimo', 'excluirEmprestimo', 'excluirPagamento',
      'excluirComprovante'].indexOf(action) !== -1;
    try {
      if (action === 'listar') return json_({ ok: true, data: adminData_() });
      if (action === 'criarEmprestimo') return json_({ ok: true, data: createLoan_(body) });
      if (action === 'registrarPagamento') return json_({ ok: true, data: createPayment_(body) });
      if (action === 'anexarComprovante') return json_({ ok: true, data: attachReceipt_(body) });
      if (action === 'gerarCodigo') return json_({ ok: true, data: rotateCode_(body) });
      if (action === 'revogarCodigo') return json_({ ok: true, data: revokeCode_(body) });
      if (action === 'congelar') return json_({ ok: true, data: freezeLoan_(body) });
      if (action === 'descongelar') return json_({ ok: true, data: unfreezeLoan_(body) });
      if (action === 'editarEmprestimo') return json_({ ok: true, data: editLoan_(body) });
      if (action === 'excluirEmprestimo') return json_({ ok: true, data: deleteLoan_(body) });
      if (action === 'excluirPagamento') return json_({ ok: true, data: deletePayment_(body) });
      if (action === 'listarComprovantes') return json_({ ok: true, data: listReceipts_(body) });
      if (action === 'verComprovanteAdmin') return json_({ ok: true, data: viewReceiptAdmin_(body) });
      if (action === 'excluirComprovante') return json_({ ok: true, data: deleteReceipt_(body) });
      return json_({ ok: false, error: 'Ação inválida.' });
    } finally {
      // Qualquer escrita invalida o cache computado (mesmo se falhar no
      // meio): a próxima leitura recalcula e volta a cachear.
      if (escrita) invalidarCache_();
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: safeError_(err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function safeError_(err) {
  var msg = String((err && err.message) || err || 'Erro inesperado.');
  // Não vaza detalhes internos (IDs, pilha) para quem chama.
  if (/COLE_AQUI|Spreadsheet|DriveApp|Exception/i.test(msg)) {
    return 'Sistema ainda não configurado. Fale com o Jameson.';
  }
  return msg.slice(0, 300);
}

/* ============================ autenticação ============================ */

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    var v = (b + 256) % 256;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}
function timingSafeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function requireAdmin_(adminCode) {
  var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_CODE_HASH') || '';
  if (!expected) throw new Error('Sistema ainda não configurado. Rode a função configurar() uma vez.');
  if (!adminCode || adminCode.length < 20 || !timingSafeEqual_(sha256Hex_(adminCode), expected)) {
    throw new Error('Código de administrador inválido.');
  }
}
function newSecretCode_() {
  // 32 bytes de entropia do UUID + aleatório, em base36 legível para link.
  var raw = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  return raw; // 64 caracteres hexadecimais
}

/* ============================ configuração ============================ */

/**
 * Rode UMA vez no editor do Apps Script (botão Executar).
 * Cria as abas do sistema, importa os empréstimos da aba Controle,
 * gera o código de administrador e um código por pessoa.
 * O código de administrador aparece UMA vez no registro: copie e guarde
 * (dele só fica o hash). O código de cada pessoa fica também na coluna
 * `codigo` da planilha privada, para o admin recuperar o link na página.
 */
function configurar() {
  var ss = spreadsheet_();
  ensureSheet_(ss, SHEETS.LOANS, HEADERS.LOANS);
  ensureSheet_(ss, SHEETS.PAYMENTS, HEADERS.PAYMENTS);
  ensureSheet_(ss, SHEETS.PEOPLE, HEADERS.PEOPLE);
  ensureSheet_(ss, SHEETS.FREEZES, HEADERS.FREEZES);

  var loans = readRows_(SHEETS.LOANS);
  if (!loans.length) {
    var controle = ss.getSheetByName('Controle');
    if (controle) {
      var values = controle.getDataRange().getValues();
      for (var i = 1; i < values.length; i++) {
        var nome = String(values[i][0] || '').trim();
        var data = values[i][1];
        var principal = Number(values[i][2]);
        var taxa = Number(values[i][3]);
        if (!nome || !(data instanceof Date) || !(principal > 0)) continue;
        appendRow_(SHEETS.LOANS, [Utilities.getUuid(), nome, fmtDate_(data), principal,
          taxa > 0 ? taxa : 0.05, new Date().toISOString()]);
      }
    }
  }

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_CODE_HASH')) {
    var adminCode = newSecretCode_();
    props.setProperty('ADMIN_CODE_HASH', sha256Hex_(adminCode));
    Logger.log('CÓDIGO DE ADMINISTRADOR (copie agora, não será mostrado de novo): ' + adminCode);
  } else {
    Logger.log('Código de administrador já existia; mantido.');
  }

  var people = {};
  readRows_(SHEETS.LOANS).forEach(function (l) { people[l.pessoa] = true; });
  Object.keys(people).forEach(function (nome) {
    var existing = findPerson_(nome);
    if (!existing || !existing.codigoHash) {
      var code = newSecretCode_();
      upsertPerson_(nome, sha256Hex_(code), false, code);
      Logger.log('CÓDIGO DE ' + nome + ' (copie agora): ' + code);
    }
  });
  Logger.log('Configuração concluída. Agora implante como aplicativo da web.');
}

/** Gera um novo código de administrador e invalida o anterior. */
function trocarCodigoAdmin() {
  var code = newSecretCode_();
  PropertiesService.getScriptProperties().setProperty('ADMIN_CODE_HASH', sha256Hex_(code));
  Logger.log('NOVO CÓDIGO DE ADMINISTRADOR (copie agora): ' + code);
}

/* ============================ dados ============================ */

/* Cache curto (120s) da computação comum: empréstimos calculados e
   metadados de comprovantes. Nunca guarda código/link de cliente nem o
   relatório pronto de ninguém: a autenticação (admin e amigo, com
   revogação/expiração do link) é conferida fresca a cada chamada, e os
   códigos só entram na resposta do admin depois, fora do cache.
   A chave leva a data do dia (juros proporcionais mudam por dia) e uma
   "geração" que muda a cada escrita, invalidando tudo de uma vez.
   Se o CacheService falhar, o sistema segue sem cache. */
var CACHE_TTL_SEGUNDOS = 120;
var cacheGenMemo_ = null;
function cacheGen_() {
  if (cacheGenMemo_) return cacheGenMemo_;
  try {
    var cache = CacheService.getScriptCache();
    var gen = cache.get('emprestimos_cache_gen');
    if (!gen) {
      gen = Utilities.getUuid();
      cache.put('emprestimos_cache_gen', gen, 21600);
    }
    cacheGenMemo_ = gen;
    return gen;
  } catch (e) {
    return null;
  }
}
function invalidarCache_() {
  cacheGenMemo_ = Utilities.getUuid();
  try {
    CacheService.getScriptCache().put('emprestimos_cache_gen', cacheGenMemo_, 21600);
  } catch (e) { /* sem cache: a próxima leitura recalcula de qualquer forma */ }
}
function cacheLer_(chave) {
  try {
    var bruto = CacheService.getScriptCache().get(chave);
    return bruto ? JSON.parse(bruto) : null;
  } catch (e) {
    return null;
  }
}
function cacheGuardar_(chave, valor) {
  try {
    var bruto = JSON.stringify(valor);
    // Limite do CacheService é 100 KB por chave; acima disso, sem cache.
    if (bruto.length > 95000) return;
    CacheService.getScriptCache().put(chave, bruto, CACHE_TTL_SEGUNDOS);
  } catch (e) { /* segue sem cache */ }
}
var spreadsheetMemo_ = null;
function spreadsheet_() {
  if (spreadsheetMemo_) return spreadsheetMemo_;
  if (CONFIG.SPREADSHEET_ID.indexOf('COLE_AQUI') === 0) {
    throw new Error('Configure SPREADSHEET_ID no Code.gs.');
  }
  spreadsheetMemo_ = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  return spreadsheetMemo_;
}
function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
  } else {
    // Migração: acrescenta cabeçalhos novos sem mexer nos existentes.
    var atuais = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
    headers.forEach(function (h) {
      if (atuais.indexOf(h) === -1) {
        atuais.push(h);
        sh.getRange(1, atuais.length).setValue(h);
      }
    });
  }
  sh.hideSheet();
  return sh;
}
function ensureHeaders_(name) {
  var key = Object.keys(SHEETS).filter(function (k) { return SHEETS[k] === name; })[0];
  if (key) ensureSheet_(spreadsheet_(), name, HEADERS[key]);
}
function columnIndex_(name, header) {
  ensureHeaders_(name);
  var sh = sheet_(name);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  return headers.indexOf(header) + 1; // 1-based; 0 se não existir
}
function setCellByHeader_(name, row, header, value) {
  var col = columnIndex_(name, header);
  if (col > 0) sheet_(name).getRange(row, col).setValue(value);
}
function sheet_(name) {
  var ss = spreadsheet_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    var key = Object.keys(SHEETS).filter(function (k) { return SHEETS[k] === name; })[0];
    if (key) sh = ensureSheet_(ss, name, HEADERS[key]);
  }
  if (!sh) throw new Error('Sistema ainda não configurado. Rode configurar().');
  return sh;
}
function readRows_(name) {
  var sh = sheet_(name);
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(String);
  var out = [];
  for (var i = 1; i < values.length; i++) {
    if (values[i].join('') === '') continue;
    var obj = { _row: i + 1 };
    headers.forEach(function (h, j) { obj[h] = values[i][j]; });
    out.push(obj);
  }
  return out;
}
function appendRow_(name, row) { sheet_(name).appendRow(row); }

function findPerson_(nome) {
  var rows = readRows_(SHEETS.PEOPLE);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].pessoa).trim().toLowerCase() === String(nome).trim().toLowerCase()) return rows[i];
  }
  return null;
}
function upsertPerson_(nome, codigoHash, revogado, codigo) {
  ensureHeaders_(SHEETS.PEOPLE);
  var existing = findPerson_(nome);
  var sh = sheet_(SHEETS.PEOPLE);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var values = {
    pessoa: nome, codigoHash: codigoHash,
    codigoCriadoEm: new Date().toISOString(),
    revogado: revogado ? 'sim' : 'não',
    codigo: codigo != null ? codigo : (existing ? String(existing.codigo || '') : '')
  };
  var row = headers.map(function (h) { return values[h] != null ? values[h] : ''; });
  if (existing) sh.getRange(existing._row, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
}

/* ============================ cálculo ============================ */

function parseDate_(s) {
  if (s instanceof Date) s = fmtDate_(s);
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').slice(0, 10));
  if (!m) throw new Error('Data inválida. Use AAAA-MM-DD.');
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) {
    throw new Error('Data inválida.');
  }
  return d;
}
function fmtDate_(d) {
  return Utilities.formatDate(d, CONFIG.TIME_ZONE, 'yyyy-MM-dd');
}
function addMonths_(d, n) {
  var day = d.getDate();
  var target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}
function completeMonths_(start, end) {
  if (end <= start) return 0;
  var months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  if (addMonths_(start, months) > end) months--;
  return Math.max(0, months);
}
function round2_(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

/**
 * Juros simples. Meses completos contam o juro cheio do mês e o mês
 * atual conta proporcional aos dias já passados dentro dele.
 * Períodos congelados não geram juros. Pagamento abate juros primeiro,
 * depois o principal; juros seguintes incidem sobre o principal restante.
 */
function computeLoan_(loan, payments, asOf, freezes) {
  var start = parseDate_(loan.data);
  var rate = Number(loan.taxaMensal);
  var principal = round2_(Number(loan.principal));
  var unpaidInterest = 0;
  var monthsAccrued = 0;
  var lastAccrual = start;
  var totalPaid = 0;
  var timeline = [{
    data: fmtDate_(start), tipo: 'emprestimo',
    descricao: 'Empréstimo de ' + money_(principal) + ' a ' + pct_(rate) + ' ao mês',
    valor: principal, saldo: principal
  }];
  var freezeList = (freezes || []).map(function (f) {
    return { inicio: parseDate_(f.inicio), fim: f.fim ? parseDate_(f.fim) : null };
  }).sort(function (a, b) { return a.inicio - b.inicio; });
  function frozenOn(date) {
    return freezeList.some(function (f) {
      return date >= f.inicio && (!f.fim || date < f.fim);
    });
  }

  function accrueUntil(date) {
    while (principal > 0 && lastAccrual < date) {
      var periodStart = addMonths_(start, monthsAccrued);
      var periodEnd = addMonths_(start, monthsAccrued + 1);
      var boundary = date < periodEnd ? date : periodEnd;
      // Não atravessa início/fim de congelamento num segmento só.
      freezeList.forEach(function (f) {
        [f.inicio, f.fim].forEach(function (d) {
          if (d && d > lastAccrual && d < boundary) boundary = d;
        });
      });
      var days = Math.round((boundary - lastAccrual) / 86400000);
      if (days > 0 && !frozenOn(lastAccrual)) {
        var periodDays = Math.round((periodEnd - periodStart) / 86400000);
        var interest = round2_(principal * rate * days / periodDays);
        unpaidInterest = round2_(unpaidInterest + interest);
        if (boundary.getTime() === periodEnd.getTime()) {
          timeline.push({
            data: fmtDate_(periodEnd), tipo: 'juros',
            descricao: 'Juros do mês ' + (monthsAccrued + 1) + ' (' + pct_(rate) + ' sobre ' + money_(principal) + ')',
            valor: interest, saldo: round2_(principal + unpaidInterest)
          });
        } else if (boundary.getTime() === date.getTime()) {
          timeline.push({
            data: fmtDate_(date), tipo: 'juros',
            descricao: 'Juros proporcionais de ' + days + (days === 1 ? ' dia' : ' dias') +
              ' do mês atual (' + pct_(rate) + ' sobre ' + money_(principal) + ')',
            valor: interest, saldo: round2_(principal + unpaidInterest)
          });
        }
      }
      lastAccrual = boundary;
      if (boundary.getTime() === periodEnd.getTime()) monthsAccrued++;
    }
  }

  var events = [];
  payments.forEach(function (p) { events.push({ data: parseDate_(p.data), tipo: 'pagamento', p: p }); });
  freezeList.forEach(function (f) {
    events.push({ data: f.inicio, tipo: 'congelar' });
    if (f.fim) events.push({ data: f.fim, tipo: 'descongelar' });
  });
  events.sort(function (a, b) { return a.data - b.data; });
  events.forEach(function (ev) {
    if (ev.data > asOf) return;
    accrueUntil(ev.data);
    if (ev.tipo === 'congelar') {
      timeline.push({ data: fmtDate_(ev.data), tipo: 'congelamento',
        descricao: 'Juros congelados a partir desta data', valor: 0,
        saldo: round2_(principal + unpaidInterest) });
      return;
    }
    if (ev.tipo === 'descongelar') {
      timeline.push({ data: fmtDate_(ev.data), tipo: 'descongelamento',
        descricao: 'Juros voltaram a correr a partir desta data', valor: 0,
        saldo: round2_(principal + unpaidInterest) });
      return;
    }
    var p = ev.p;
    var amount = round2_(Number(p.valor));
    var balanceBefore = round2_(principal + unpaidInterest);
    var applied = Math.min(amount, balanceBefore);
    var interestPaid = Math.min(applied, unpaidInterest);
    unpaidInterest = round2_(unpaidInterest - interestPaid);
    principal = round2_(principal - (applied - interestPaid));
    totalPaid = round2_(totalPaid + applied);
    timeline.push({
      data: fmtDate_(ev.data), tipo: principal <= 0 && unpaidInterest <= 0 ? 'quitacao' : 'pagamento',
      descricao: (principal <= 0 && unpaidInterest <= 0 ? 'Quitação de ' : 'Pagamento de ') + money_(applied) +
        (p.observacao ? ' — ' + String(p.observacao).slice(0, 120) : ''),
      valor: -applied, saldo: round2_(principal + unpaidInterest),
      pagamentoId: p.id ? String(p.id) : null
    });
  });
  accrueUntil(asOf);

  var balance = round2_(principal + unpaidInterest);
  var congelado = balance > 0 && frozenOn(asOf);
  return {
    id: String(loan.id), pessoa: String(loan.pessoa), data: fmtDate_(start),
    principalInicial: round2_(Number(loan.principal)), taxaMensal: rate,
    mesesDecorridos: completeMonths_(start, asOf),
    principalRestante: principal, jurosEmAberto: unpaidInterest,
    valorAtual: balance, totalPago: totalPaid, congelado: congelado,
    dataPlanejada: loan.dataPlanejada ? (loan.dataPlanejada instanceof Date ? fmtDate_(loan.dataPlanejada) : String(loan.dataPlanejada).slice(0, 10)) : null,
    observacao: String(loan.observacao || ''),
    status: balance <= 0 ? 'Quitado' : (congelado ? 'Congelado' : 'Em aberto'),
    timeline: timeline
  };
}
function money_(n) {
  return 'R$ ' + Number(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function pct_(rate) {
  return String(round2_(rate * 100)).replace('.', ',') + '%';
}

function allLoansComputed_() {
  var gen = cacheGen_();
  var chaveCache = gen ? 'emprestimos_loans_' + gen + '_' + fmtDate_(new Date()) : null;
  if (chaveCache) {
    var emCache = cacheLer_(chaveCache);
    if (emCache) return emCache;
  }
  var computed = allLoansComputedSemCache_();
  if (chaveCache) cacheGuardar_(chaveCache, computed);
  return computed;
}
function allLoansComputedSemCache_() {
  var asOf = parseDate_(fmtDate_(new Date()));
  var payments = readRows_(SHEETS.PAYMENTS);
  var freezes = readRows_(SHEETS.FREEZES);
  var loans = readRows_(SHEETS.LOANS);
  // Lista os comprovantes uma vez por pessoa (não por empréstimo) e
  // monta o índice de vínculos pelo marcador no nome do arquivo:
  // emprestimo-<id>-inicial_... / emprestimo-<id>-pagamento-<pagId>_...
  var indicePorPessoa = {};
  loans.forEach(function (loan) {
    var chave = String(loan.pessoa).trim().toLowerCase();
    if (!indicePorPessoa[chave]) indicePorPessoa[chave] = receiptsIndex_(String(loan.pessoa));
  });
  return loans.map(function (loan) {
    var own = payments.filter(function (p) { return String(p.emprestimoId) === String(loan.id); });
    var ownFreezes = freezes.filter(function (f) { return String(f.emprestimoId) === String(loan.id); });
    var computed = computeLoan_(loan, own, asOf, ownFreezes);
    computed.pagamentos = own.map(function (p) {
      return { id: String(p.id), data: String(p.data), valor: Number(p.valor), observacao: String(p.observacao || '') };
    });
    var indice = indicePorPessoa[String(loan.pessoa).trim().toLowerCase()] || {};
    computed.comprovanteInicialId = indice['inicial:' + String(loan.id)] || null;
    computed.timeline.forEach(function (ev) {
      if (ev.tipo === 'emprestimo' && computed.comprovanteInicialId) {
        ev.comprovanteId = computed.comprovanteInicialId;
      }
      if ((ev.tipo === 'pagamento' || ev.tipo === 'quitacao') && ev.pagamentoId) {
        var cid = indice['pagamento:' + ev.pagamentoId];
        if (cid) ev.comprovanteId = cid;
      }
    });
    return computed;
  });
}
function receiptsIndex_(pessoa) {
  var folder = personFolder_(pessoa);
  var indice = {};
  if (!folder) return indice;
  var arquivos = [];
  var it = folder.getFiles();
  while (it.hasNext()) {
    var file = it.next();
    if (!file.isTrashed()) arquivos.push(file);
  }
  // Mais novo primeiro: se substituir o comprovante, vale o último anexado.
  arquivos.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  var re = /^emprestimo-([0-9a-fA-F-]{36})-(inicial|pagamento)(?:-([0-9a-fA-F-]{36}))?_/;
  arquivos.forEach(function (file) {
    var m = re.exec(file.getName());
    if (!m) return;
    var chave = m[2] === 'inicial' ? 'inicial:' + m[1] : (m[3] ? 'pagamento:' + m[3] : null);
    if (chave && !indice[chave]) indice[chave] = file.getId();
  });
  return indice;
}
function groupByPerson_(loans) {
  var map = {};
  loans.forEach(function (l) {
    if (!map[l.pessoa]) map[l.pessoa] = { pessoa: l.pessoa, totalAtual: 0, emprestimos: [] };
    map[l.pessoa].emprestimos.push(l);
    map[l.pessoa].totalAtual = round2_(map[l.pessoa].totalAtual + l.valorAtual);
  });
  return Object.keys(map).sort().map(function (k) { return map[k]; });
}

/* ============================ relatório do amigo ============================ */

function linkExpirado_(person) {
  var criado = person && person.codigoCriadoEm ? new Date(person.codigoCriadoEm) : null;
  if (!criado || isNaN(criado.getTime())) return true;
  return Date.now() - criado.getTime() > 24 * 60 * 60 * 1000;
}
function personByCode_(code) {
  if (!code || code.length < 32 || code.length > 128) return null;
  var hash = sha256Hex_(code);
  var people = readRows_(SHEETS.PEOPLE);
  var person = null;
  for (var i = 0; i < people.length; i++) {
    if (people[i].codigoHash && timingSafeEqual_(String(people[i].codigoHash), hash)) person = people[i];
  }
  if (!person || String(person.revogado).toLowerCase() === 'sim') return null;
  if (linkExpirado_(person)) return null;
  return person;
}
function reportForCode_(code) {
  // Resposta idêntica para código errado/revogado: não confirma quem existe.
  var denied = { ok: false, error: 'Link inválido ou revogado. Peça um novo link ao Jameson.' };
  var person = personByCode_(code);
  if (!person) return denied;
  var loans = allLoansComputed_().filter(function (l) {
    return l.pessoa.trim().toLowerCase() === String(person.pessoa).trim().toLowerCase();
  });
  var total = loans.reduce(function (s, l) { return round2_(s + l.valorAtual); }, 0);
  return {
    ok: true,
    data: {
      pessoa: String(person.pessoa), totalAtual: total,
      atualizadoEm: fmtDate_(new Date()), emprestimos: loans,
      // Só metadados: sem URL do Drive. O arquivo continua privado e
      // só é entregue pela ação verComprovante, com o código do amigo.
      comprovantes: receiptsMetadata_(String(person.pessoa))
    }
  };
}
function receiptsMetadata_(pessoa) {
  var gen = cacheGen_();
  var chaveCache = gen
    ? 'emprestimos_recibos_' + gen + '_' + sha256Hex_(String(pessoa).trim().toLowerCase()).slice(0, 24)
    : null;
  if (chaveCache) {
    var emCache = cacheLer_(chaveCache);
    if (emCache) return emCache;
  }
  var arquivos = receiptsMetadataSemCache_(pessoa);
  if (chaveCache) cacheGuardar_(chaveCache, arquivos);
  return arquivos;
}
function receiptsMetadataSemCache_(pessoa) {
  var folder = personFolder_(pessoa);
  var arquivos = [];
  if (!folder) return arquivos;
  var it = folder.getFiles();
  while (it.hasNext()) {
    var file = it.next();
    if (file.isTrashed()) continue;
    arquivos.push({
      id: file.getId(), nome: file.getName(),
      data: fmtDate_(file.getDateCreated()), tamanho: file.getSize(),
      mimeType: file.getMimeType()
    });
  }
  arquivos.sort(function (a, b) { return a.data < b.data ? 1 : -1; });
  return arquivos;
}
function viewReceiptForCode_(code, fileId) {
  // Mesma resposta genérica do relatório para código inválido/revogado
  // ou arquivo fora da pasta da pessoa: não confirma o que existe.
  var denied = { ok: false, error: 'Link inválido ou revogado. Peça um novo link ao Jameson.' };
  var person = personByCode_(code);
  if (!person) return denied;
  if (!/^[\w-]{10,}$/.test(fileId)) return denied;
  var folder = personFolder_(String(person.pessoa));
  if (!folder) return denied;
  var file;
  try { file = DriveApp.getFileById(fileId); } catch (e) { return denied; }
  if (file.isTrashed()) return denied;
  var parents = file.getParents();
  var dentro = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) dentro = true;
  }
  if (!dentro) return denied;
  var mime = file.getMimeType();
  var allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (allowed.indexOf(mime) === -1) {
    return { ok: false, error: 'Este comprovante não pode ser exibido aqui. Fale com o Jameson.' };
  }
  if (file.getSize() > 8 * 1024 * 1024) {
    return { ok: false, error: 'Comprovante muito grande para abrir aqui. Fale com o Jameson.' };
  }
  return {
    ok: true,
    data: {
      nome: file.getName(), mimeType: mime, tamanho: file.getSize(),
      base64: Utilities.base64Encode(file.getBlob().getBytes())
    }
  };
}

/* ============================ ações do admin ============================ */

function adminData_() {
  var people = groupByPerson_(allLoansComputed_());
  // Uma leitura só de _sistema_pessoas (antes era uma por cliente).
  var porNome = {};
  readRows_(SHEETS.PEOPLE).forEach(function (row) {
    porNome[String(row.pessoa).trim().toLowerCase()] = row;
  });
  people.forEach(function (p) {
    var person = porNome[String(p.pessoa).trim().toLowerCase()] || null;
    var revogado = person && String(person.revogado).toLowerCase() === 'sim';
    var expirado = !!(person && person.codigo && linkExpirado_(person));
    p.codigo = (!revogado && !expirado && person && person.codigo) ? String(person.codigo) : null;
    p.linkRevogado = !!revogado;
    p.linkExpirado = expirado;
  });
  var total = people.reduce(function (s, p) { return round2_(s + p.totalAtual); }, 0);
  return { pessoas: people, totalGeral: total, atualizadoEm: fmtDate_(new Date()) };
}

function cleanName_(name) {
  var n = String(name || '').trim().replace(/\s+/g, ' ');
  if (n.length < 1 || n.length > 60) throw new Error('Nome inválido.');
  if (/[<>"'&]/.test(n)) throw new Error('Nome com caracteres não permitidos.');
  return n;
}
function cleanAmount_(value, label) {
  var n = Number(value);
  if (!isFinite(n) || n <= 0 || n > 1000000) throw new Error(label + ' inválido.');
  return round2_(n);
}

function cleanPlannedDate_(value) {
  if (!value) return '';
  return fmtDate_(parseDate_(value));
}
function appendByHeaders_(name, values) {
  ensureHeaders_(name);
  var sh = sheet_(name);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  sh.appendRow(headers.map(function (h) { return values[h] != null ? values[h] : ''; }));
}
function validateLoanFields_(body) {
  var pessoa = cleanName_(body.pessoa);
  var data = parseDate_(body.data);
  if (data > new Date()) throw new Error('A data do empréstimo não pode ser futura.');
  var principal = cleanAmount_(body.principal, 'Valor');
  var taxa = Number(body.taxaMensal);
  if (!isFinite(taxa) || taxa < 0 || taxa > 0.2) throw new Error('Taxa inválida (0% a 20% ao mês).');
  return {
    pessoa: pessoa, data: fmtDate_(data), principal: principal, taxaMensal: taxa,
    dataPlanejada: cleanPlannedDate_(body.dataPlanejada),
    observacao: String(body.observacao || '').trim().slice(0, 200)
  };
}
function createLoan_(body) {
  var f = validateLoanFields_(body);
  var id = Utilities.getUuid();
  appendByHeaders_(SHEETS.LOANS, {
    id: id, pessoa: f.pessoa, data: f.data, principal: f.principal,
    taxaMensal: f.taxaMensal, criadoEm: new Date().toISOString(),
    dataPlanejada: f.dataPlanejada, observacao: f.observacao
  });
  if (!findPerson_(f.pessoa)) upsertPerson_(f.pessoa, '', false, '');
  ensurePersonFolder_(f.pessoa);
  var data = adminData_();
  data.emprestimoId = id;
  return data;
}
function editLoan_(body) {
  var loanId = String(body.id || '');
  var loan = readRows_(SHEETS.LOANS).filter(function (l) { return String(l.id) === loanId; })[0];
  if (!loan) throw new Error('Empréstimo não encontrado.');
  var f = validateLoanFields_(body);
  ['pessoa', 'data', 'principal', 'taxaMensal', 'dataPlanejada', 'observacao'].forEach(function (h) {
    setCellByHeader_(SHEETS.LOANS, loan._row, h, f[h]);
  });
  if (!findPerson_(f.pessoa)) upsertPerson_(f.pessoa, '', false, '');
  ensurePersonFolder_(f.pessoa);
  return adminData_();
}
function deleteLoan_(body) {
  var loanId = String(body.id || '');
  var loan = readRows_(SHEETS.LOANS).filter(function (l) { return String(l.id) === loanId; })[0];
  if (!loan) throw new Error('Empréstimo não encontrado.');
  // Comprovantes vinculados vão para a lixeira do Drive.
  var folder = personFolder_(String(loan.pessoa));
  if (folder) {
    var it = folder.getFiles();
    while (it.hasNext()) {
      var file = it.next();
      if (file.getName().indexOf('emprestimo-' + loanId + '-') === 0) file.setTrashed(true);
    }
  }
  // Pagamentos e congelamentos do empréstimo, de baixo para cima.
  [SHEETS.PAYMENTS, SHEETS.FREEZES].forEach(function (nome) {
    readRows_(nome)
      .filter(function (r) { return String(r.emprestimoId) === loanId; })
      .sort(function (a, b) { return b._row - a._row; })
      .forEach(function (r) { sheet_(nome).deleteRow(r._row); });
  });
  sheet_(SHEETS.LOANS).deleteRow(loan._row);
  return adminData_();
}

function deletePayment_(body) {
  var paymentId = String(body.pagamentoId || '');
  var payment = readRows_(SHEETS.PAYMENTS).filter(function (p) {
    return String(p.id) === paymentId;
  })[0];
  if (!payment) throw new Error('Pagamento não encontrado.');
  sheet_(SHEETS.PAYMENTS).deleteRow(payment._row);
  return adminData_();
}

function createPayment_(body) {
  var loanId = String(body.emprestimoId || '');
  var loan = readRows_(SHEETS.LOANS).filter(function (l) { return String(l.id) === loanId; })[0];
  if (!loan) throw new Error('Empréstimo não encontrado.');
  var data = parseDate_(body.data);
  if (data < parseDate_(loan.data)) throw new Error('Pagamento antes da data do empréstimo.');
  if (data > new Date()) throw new Error('A data do pagamento não pode ser futura.');
  var valor = cleanAmount_(body.valor, 'Valor do pagamento');
  var payments = readRows_(SHEETS.PAYMENTS).filter(function (p) {
    return String(p.emprestimoId) === loanId;
  });
  var loanFreezes = readRows_(SHEETS.FREEZES).filter(function (f) {
    return String(f.emprestimoId) === loanId;
  });
  var balanceAtDate = computeLoan_(loan, payments, data, loanFreezes).valorAtual;
  if (valor > balanceAtDate + 0.01) {
    throw new Error('Pagamento maior que o saldo na data (' + money_(balanceAtDate) + ').');
  }
  var obs = String(body.observacao || '').trim().slice(0, 200);
  var pagamentoId = Utilities.getUuid();
  appendRow_(SHEETS.PAYMENTS, [pagamentoId, loanId, fmtDate_(data), valor, obs, '',
    new Date().toISOString()]);
  var resultado = adminData_();
  resultado.pagamentoId = pagamentoId;
  return resultado;
}

var pastaRaizMemo_ = null;
function pastaRaiz_() {
  if (pastaRaizMemo_) return pastaRaizMemo_;
  if (CONFIG.COMPROVANTES_FOLDER_ID.indexOf('COLE_AQUI') === 0) return null;
  pastaRaizMemo_ = DriveApp.getFolderById(CONFIG.COMPROVANTES_FOLDER_ID);
  return pastaRaizMemo_;
}
function ensurePersonFolder_(pessoa) {
  var root = pastaRaiz_();
  if (!root) return null;
  var it = root.getFoldersByName(pessoa);
  return it.hasNext() ? it.next() : root.createFolder(pessoa);
}

function attachReceipt_(body) {
  var pessoa = cleanName_(body.pessoa);
  var fileName = String(body.fileName || 'comprovante').replace(/[^\w.\- ]/g, '_').slice(0, 80);
  var mime = String(body.mimeType || '');
  var allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (allowed.indexOf(mime) === -1) throw new Error('Envie foto (JPG/PNG/WebP) ou PDF.');
  var base64 = String(body.base64 || '');
  if (!base64 || base64.length > 11000000) throw new Error('Arquivo muito grande (máximo ~8 MB).');
  // Vínculo opcional com empréstimo/pagamento, gravado como marcador no
  // nome do arquivo para a linha do tempo achar o comprovante depois.
  var emprestimoId = String(body.emprestimoId || '');
  var pagamentoId = String(body.pagamentoId || '');
  var tipo = String(body.tipo || '');
  var uuid = /^[0-9a-fA-F-]{36}$/;
  if (tipo && tipo !== 'inicial' && tipo !== 'pagamento') throw new Error('Tipo de comprovante inválido.');
  if (emprestimoId && !uuid.test(emprestimoId)) throw new Error('Empréstimo inválido.');
  if (pagamentoId && !uuid.test(pagamentoId)) throw new Error('Pagamento inválido.');
  if (tipo && !emprestimoId) throw new Error('Comprovante vinculado exige o empréstimo.');
  if (tipo === 'pagamento' && !pagamentoId) throw new Error('Comprovante de pagamento exige o pagamento.');
  if (emprestimoId) {
    var loan = readRows_(SHEETS.LOANS).filter(function (l) {
      return String(l.id) === emprestimoId;
    })[0];
    if (!loan || String(loan.pessoa).trim().toLowerCase() !== pessoa.toLowerCase()) {
      throw new Error('Empréstimo não encontrado para esta pessoa.');
    }
    if (pagamentoId) {
      var payment = readRows_(SHEETS.PAYMENTS).filter(function (pay) {
        return String(pay.id) === pagamentoId && String(pay.emprestimoId) === emprestimoId;
      })[0];
      if (!payment) throw new Error('Pagamento não encontrado neste empréstimo.');
    }
  }
  var folder = ensurePersonFolder_(pessoa);
  if (!folder) throw new Error('Pasta de comprovantes não configurada.');
  var stamp = Utilities.formatDate(new Date(), CONFIG.TIME_ZONE, 'yyyy-MM-dd_HHmmss');
  var marcador = '';
  if (emprestimoId && tipo === 'inicial') marcador = 'emprestimo-' + emprestimoId + '-inicial_';
  if (emprestimoId && tipo === 'pagamento') {
    marcador = 'emprestimo-' + emprestimoId + '-pagamento-' + pagamentoId + '_';
  }
  var blob = Utilities.newBlob(Utilities.base64Decode(base64), mime,
    marcador + stamp + '_' + fileName);
  var file = folder.createFile(blob);
  // Arquivo continua privado: nenhum compartilhamento é criado aqui.
  var lista = listReceipts_({ pessoa: pessoa });
  lista.nome = file.getName();
  lista.pasta = pessoa;
  lista.fileId = file.getId();
  lista.emprestimoId = emprestimoId || null;
  lista.tipo = tipo || null;
  return lista;
}

function viewReceiptAdmin_(body) {
  var pessoa = cleanName_(body.pessoa);
  var fileId = String(body.fileId || '');
  if (!/^[\w-]{10,}$/.test(fileId)) throw new Error('Arquivo inválido.');
  var folder = personFolder_(pessoa);
  if (!folder) throw new Error('Pasta de comprovantes não encontrada.');
  var file = DriveApp.getFileById(fileId);
  if (file.isTrashed()) throw new Error('Comprovante excluído.');
  var parents = file.getParents();
  var dentro = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) dentro = true;
  }
  if (!dentro) throw new Error('Arquivo não está na pasta desta pessoa.');
  var mime = file.getMimeType();
  var allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (allowed.indexOf(mime) === -1) throw new Error('Este comprovante não pode ser exibido aqui.');
  if (file.getSize() > 8 * 1024 * 1024) throw new Error('Comprovante muito grande para abrir aqui.');
  return {
    nome: file.getName(), mimeType: mime, tamanho: file.getSize(),
    base64: Utilities.base64Encode(file.getBlob().getBytes())
  };
}

function personFolder_(pessoa) {
  var root = pastaRaiz_();
  if (!root) return null;
  var it = root.getFoldersByName(pessoa);
  return it.hasNext() ? it.next() : null;
}
function listReceipts_(body) {
  var pessoa = cleanName_(body.pessoa);
  // Cria a pasta se ainda não existir, para o link da pasta sempre existir.
  var folder = ensurePersonFolder_(pessoa);
  var arquivos = [];
  if (folder) {
    var it = folder.getFiles();
    while (it.hasNext()) {
      var file = it.next();
      arquivos.push({
        id: file.getId(), nome: file.getName(),
        data: fmtDate_(file.getDateCreated()), tamanho: file.getSize(),
        mimeType: file.getMimeType(), url: file.getUrl()
      });
    }
    arquivos.sort(function (a, b) { return a.data < b.data ? 1 : -1; });
  }
  return {
    pessoa: pessoa, arquivos: arquivos,
    pastaUrl: folder ? folder.getUrl() : null,
    pastaNome: folder ? folder.getName() : pessoa
  };
}
function deleteReceipt_(body) {
  var pessoa = cleanName_(body.pessoa);
  var fileId = String(body.fileId || '');
  if (!/^[\w-]{10,}$/.test(fileId)) throw new Error('Arquivo inválido.');
  var folder = personFolder_(pessoa);
  if (!folder) throw new Error('Pasta de comprovantes não encontrada.');
  var file = DriveApp.getFileById(fileId);
  var parents = file.getParents();
  var dentro = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) dentro = true;
  }
  if (!dentro) throw new Error('Arquivo não está na pasta desta pessoa.');
  file.setTrashed(true);
  return listReceipts_({ pessoa: pessoa });
}

function rotateCode_(body) {
  var pessoa = cleanName_(body.pessoa);
  if (!findPerson_(pessoa)) throw new Error('Pessoa não encontrada.');
  var code = newSecretCode_();
  upsertPerson_(pessoa, sha256Hex_(code), false, code);
  return { pessoa: pessoa, codigo: code };
}
function revokeCode_(body) {
  var pessoa = cleanName_(body.pessoa);
  var person = findPerson_(pessoa);
  if (!person) throw new Error('Pessoa não encontrada.');
  upsertPerson_(pessoa, String(person.codigoHash || ''), true, '');
  return { pessoa: pessoa, revogado: true };
}

function freezeLoan_(body) {
  var loanId = String(body.emprestimoId || '');
  var loan = readRows_(SHEETS.LOANS).filter(function (l) { return String(l.id) === loanId; })[0];
  if (!loan) throw new Error('Empréstimo não encontrado.');
  var inicio = body.data ? parseDate_(body.data) : parseDate_(fmtDate_(new Date()));
  if (inicio < parseDate_(loan.data)) throw new Error('Congelamento antes da data do empréstimo.');
  var open = readRows_(SHEETS.FREEZES).filter(function (f) {
    return String(f.emprestimoId) === loanId && !f.fim;
  })[0];
  if (open) throw new Error('Este empréstimo já está congelado.');
  appendRow_(SHEETS.FREEZES, [Utilities.getUuid(), loanId, fmtDate_(inicio), '',
    new Date().toISOString()]);
  return adminData_();
}
function unfreezeLoan_(body) {
  var loanId = String(body.emprestimoId || '');
  var fim = body.data ? parseDate_(body.data) : parseDate_(fmtDate_(new Date()));
  var open = readRows_(SHEETS.FREEZES).filter(function (f) {
    return String(f.emprestimoId) === loanId && !f.fim;
  })[0];
  if (!open) throw new Error('Este empréstimo não está congelado.');
  if (fim < parseDate_(open.inicio)) throw new Error('Data de descongelar antes do congelamento.');
  sheet_(SHEETS.FREEZES).getRange(open._row, 4).setValue(fmtDate_(fim));
  return adminData_();
}
