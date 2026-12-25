"use strict";
// Testa a lógica real do Code.gs (não uma cópia), com stubs mínimos.
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const sandbox = {
  console,
  Utilities: {
    Charset: { UTF_8: "UTF-8" },
    DigestAlgorithm: { SHA_256: "SHA_256" },
    computeDigest: () => [],
    getUuid: () => "00000000-0000-0000-0000-000000000000",
    formatDate: (d) => {
      const p = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    },
    base64Decode: () => [],
    newBlob: () => ({})
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => "", setProperty: () => {} }) },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  ContentService: { MimeType: { JSON: "JSON" }, createTextOutput: (t) => ({ setMimeType: () => t }) },
  SpreadsheetApp: {}, DriveApp: {}, Logger: { log: () => {} }
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8"), sandbox);

const { computeLoan_, parseDate_ } = sandbox;
let falhas = 0;
function confere(nome, obtido, esperado) {
  const ok = obtido === esperado;
  console.log(`${ok ? "OK " : "FALHOU"} ${nome}: ${obtido} (esperado ${esperado})`);
  if (!ok) falhas++;
}

const hoje = parseDate_("2026-12-25");
const net = computeLoan_({ id: "1", pessoa: "Net", data: "2026-02-14", principal: 3300, taxaMensal: 0.05 }, [], hoje);
confere("Net meses", net.mesesDecorridos, 10);
// 10 meses cheios (R$ 1.650) + 11/31 dias do mês atual (R$ 58,55).
confere("Net juros", net.jurosEmAberto, 1708.55);
confere("Net valor atual", net.valorAtual, 5008.55);

const fab = computeLoan_({ id: "2", pessoa: "Fabrício", data: "2026-09-28", principal: 1200, taxaMensal: 0.05 }, [], hoje);
confere("Fabrício meses", fab.mesesDecorridos, 2);
// 2 meses cheios (R$ 120) + 27/30 dias do mês atual (R$ 54).
confere("Fabrício juros", fab.jurosEmAberto, 174);
confere("Fabrício valor atual", fab.valorAtual, 1374);

// Pagamento parcial: R$ 1.000 em 14/06/2026 (4 meses, juros R$ 660).
// Abate R$ 660 de juros + R$ 340 de principal -> principal R$ 2.960.
// Até 25/12: mais 6 meses de juros sobre 2.960 = 6 x 148 = R$ 888,
// mais 11/31 dias do mês atual = R$ 52,52. Valor atual = R$ 3.900,52.
const parcial = computeLoan_(
  { id: "1", pessoa: "Net", data: "2026-02-14", principal: 3300, taxaMensal: 0.05 },
  [{ data: "2026-06-14", valor: 1000, observacao: "parcial" }],
  hoje
);
confere("Parcial principal restante", parcial.principalRestante, 2960);
confere("Parcial juros em aberto", parcial.jurosEmAberto, 940.52);
confere("Parcial valor atual", parcial.valorAtual, 3900.52);
confere("Parcial total pago", parcial.totalPago, 1000);

// Quitação exata no aniversário de 10 meses.
const quitado = computeLoan_(
  { id: "1", pessoa: "Net", data: "2026-02-14", principal: 3300, taxaMensal: 0.05 },
  [{ data: "2026-12-14", valor: 4950, observacao: "" }],
  hoje
);
confere("Quitado valor atual", quitado.valorAtual, 0);
confere("Quitado status", quitado.status, "Quitado");

// Taxa diferente: 3% sobre R$ 1.000 por 3 meses = R$ 1.090.
const taxa3 = computeLoan_(
  { id: "3", pessoa: "Teste", data: "2026-09-25", principal: 1000, taxaMensal: 0.03 },
  [], hoje
);
confere("Taxa 3% valor atual", taxa3.valorAtual, 1090);

// Congelado desde 01/12: 2 meses cheios + 3/30 dias = R$ 126 de juros.
const congelado = computeLoan_(
  { id: "2", pessoa: "Fabrício", data: "2026-09-28", principal: 1200, taxaMensal: 0.05 },
  [], hoje, [{ inicio: "2026-12-01", fim: "" }]
);
confere("Congelado valor atual", congelado.valorAtual, 1326);
confere("Congelado status", congelado.status, "Congelado");

console.log(falhas ? `\n${falhas} teste(s) falharam` : "\nTodos os testes passaram");
process.exit(falhas ? 1 : 0);
