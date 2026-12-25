"use strict";
/* Página estática: nenhum segredo aqui. Dados vêm do Apps Script,
   que valida o código secreto no servidor. Todo texto vindo do
   servidor é inserido com textContent (sem HTML), contra XSS. */
const app = document.getElementById("app");
const params = new URLSearchParams(location.search);
const codigoAmigo = params.get("codigo") || "";
let apiUrl = (window.EMPRESTIMOS_CONFIG && window.EMPRESTIMOS_CONFIG.API_URL) ||
  localStorage.getItem("emprestimos_api_url") || "";
let adminCode = sessionStorage.getItem("emprestimos_admin_code") || "";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function money(n) {
  return Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function dataBR(iso) {
  const [a, m, d] = String(iso).split("-");
  return `${d}/${m}/${a}`;
}
function pct(taxa) { return String(Math.round(taxa * 10000) / 100).replace(".", ",") + "%"; }
function diasAte(iso) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const [a, m, d] = String(iso).split("-").map(Number);
  return Math.round((new Date(a, m - 1, d) - hoje) / 86400000);
}
function alertaPlanejada(emp) {
  if (!emp.dataPlanejada || emp.status === "Quitado") return null;
  const dias = diasAte(emp.dataPlanejada);
  if (dias < 0) return { texto: "Data planejada vencida há " + (-dias) + (dias === -1 ? " dia" : " dias") + " (" + dataBR(emp.dataPlanejada) + ")", nivel: "vencida" };
  if (dias === 0) return { texto: "Data planejada é hoje (" + dataBR(emp.dataPlanejada) + ")", nivel: "proxima" };
  if (dias <= 7) return { texto: "Data planejada em " + dias + (dias === 1 ? " dia" : " dias") + " (" + dataBR(emp.dataPlanejada) + ")", nivel: "proxima" };
  return { texto: "Data planejada: " + dataBR(emp.dataPlanejada), nivel: "normal" };
}
function linkDaPessoa(codigo) {
  return location.origin + location.pathname + "?codigo=" + encodeURIComponent(codigo);
}
function caixaLink(pessoaNome, codigo) {
  const link = linkDaPessoa(codigo);
  const caixa = el("div", "aviso");
  caixa.append(el("div", null, "Link do relatório de " + pessoaNome + " (envie só para essa pessoa):"));
  const campoLink = input("text", link, { readonly: "readonly" });
  campoLink.onclick = () => campoLink.select();
  caixa.append(campoLink);
  const btnCopiar = el("button", "primario", "Copiar link");
  btnCopiar.onclick = async () => {
    try { await navigator.clipboard.writeText(link); }
    catch (_) { campoLink.select(); document.execCommand("copy"); }
    btnCopiar.textContent = "Link copiado";
    setTimeout(() => { btnCopiar.textContent = "Copiar link"; }, 2500);
  };
  caixa.append(btnCopiar);
  if (navigator.share) {
    const btnCompartilhar = el("button", "secundario", "Compartilhar");
    btnCompartilhar.onclick = () => navigator.share({ title: "Relatório do empréstimo", url: link }).catch(() => {});
    caixa.append(btnCompartilhar);
  }
  return caixa;
}
function erro(msg) {
  app.replaceChildren(el("div", "erro", msg));
}
async function chamar(corpo) {
  if (!apiUrl) throw new Error("Sistema ainda não configurado.");
  const resp = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(corpo),
    redirect: "follow"
  });
  const json = await resp.json();
  if (!json.ok) throw new Error(json.error || "Erro inesperado.");
  return json.data;
}
function timelineEl(timeline) {
  const ul = el("ul", "timeline");
  for (const ev of timeline) {
    const li = el("li");
    li.append(el("div", "data", dataBR(ev.data)));
    li.append(el("div", null, ev.descricao));
    const saldo = el("div", "saldo", "Saldo: " + money(ev.saldo));
    li.append(saldo);
    ul.append(li);
  }
  return ul;
}
function emprestimoEl(emp, mostrarPessoa) {
  const box = el("section", "emprestimo");
  const linhas = [
    ["Empréstimo de", dataBR(emp.data)],
    ["Valor inicial", money(emp.principalInicial)],
    ["Taxa", pct(emp.taxaMensal) + " ao mês"],
    ["Meses decorridos", String(emp.mesesDecorridos)],
    ["Principal restante", money(emp.principalRestante)],
    ["Juros em aberto", money(emp.jurosEmAberto)],
    ["Já pago", money(emp.totalPago)],
    ["Situação", emp.status],
    ["Valor atual", money(emp.valorAtual)]
  ];
  for (const [k, v] of linhas) {
    const l = el("div", "linha");
    l.append(el("span", null, k), el("strong", null, v));
    box.append(l);
  }
  const alerta = alertaPlanejada(emp);
  if (alerta) box.append(el("div", "alerta " + alerta.nivel, alerta.texto));
  else if (emp.dataPlanejada) box.append(el("p", "muted", "Data combinada para pagamento: " + dataBR(emp.dataPlanejada)));
  if (emp.observacao) box.append(el("p", "muted", "Observação: " + emp.observacao));
  const det = el("details");
  det.append(el("summary", null, "Linha do tempo"));
  det.append(timelineEl(emp.timeline));
  box.append(det);
  return box;
}

/* ---------------- relatório do amigo (link fixo) ---------------- */
async function telaAmigo() {
  document.getElementById("subtitulo").textContent = "Seu relatório, atualizado automaticamente";
  try {
    const data = await chamar({ action: "relatorio", codigo: codigoAmigo });
    document.getElementById("titulo").textContent = "Olá, " + data.pessoa;
    const frag = document.createDocumentFragment();
    const topo = el("section", "card");
    topo.append(el("div", "rotulo", "Débito atual"));
    topo.append(el("div", "total", money(data.totalAtual)));
    topo.append(el("p", "muted", "Atualizado em " + dataBR(data.atualizadoEm) +
      ". Guarde este link: ele sempre mostra os valores de hoje."));
    frag.append(topo);
    for (const emp of data.emprestimos) {
      const card = el("section", "card");
      card.append(emprestimoEl(emp));
      frag.append(card);
    }
    if (!data.emprestimos.length) frag.append(el("section", "card", "Nenhum empréstimo em aberto."));
    app.replaceChildren(frag);
  } catch (e) { erro(e.message); }
}

/* ---------------- área do Jameson ---------------- */
function campo(label, input) {
  const wrap = document.createElement("div");
  const l = el("label", null, label);
  l.append(input);
  wrap.append(l);
  return wrap;
}
function input(tipo, valor, attrs) {
  const i = document.createElement("input");
  i.type = tipo;
  if (valor != null) i.value = valor;
  Object.assign(i, attrs || {});
  return i;
}
async function admin(action, extra) {
  return chamar(Object.assign({ action, adminCode }, extra || {}));
}

async function telaAdmin() {
  document.getElementById("titulo").textContent = "Empréstimos";
  document.getElementById("subtitulo").textContent = "Área do Jameson";
  if (!apiUrl) return telaConfigurarApi();
  if (!adminCode) return telaLoginAdmin();
  let data;
  try { data = await admin("listar"); }
  catch (e) {
    if (/administrador/i.test(e.message)) { adminCode = ""; sessionStorage.removeItem("emprestimos_admin_code"); return telaLoginAdmin(e.message); }
    return erro(e.message);
  }
  const frag = document.createDocumentFragment();
  const topo = el("section", "card");
  topo.append(el("div", "rotulo", "Total a receber"));
  topo.append(el("div", "total", money(data.totalGeral)));
  topo.append(el("p", "muted", "Atualizado em " + dataBR(data.atualizadoEm) +
    ". Toque num cliente para ver os empréstimos dele."));
  frag.append(topo);

  // Alertas de data planejada (só visual, sem notificação externa).
  const alertas = [];
  for (const pessoa of data.pessoas) {
    for (const emp of pessoa.emprestimos) {
      const a = alertaPlanejada(emp);
      if (a && a.nivel !== "normal") alertas.push(pessoa.pessoa + ": " + a.texto);
    }
  }
  if (alertas.length) {
    const caixa = el("section", "card");
    caixa.append(el("h2", null, "Alertas de data planejada"));
    for (const texto of alertas) caixa.append(el("div", "alerta proxima", texto));
    caixa.append(el("p", "muted", "Alerta só visual nesta página."));
    frag.append(caixa);
  }

  for (const pessoa of data.pessoas) {
    frag.append(clienteEl(pessoa));
  }
  frag.append(formNovoEmprestimo(data.pessoas.map(p => p.pessoa)));
  const sair = el("button", "secundario", "Sair");
  sair.onclick = () => { adminCode = ""; sessionStorage.removeItem("emprestimos_admin_code"); telaLoginAdmin(); };
  frag.append(sair);
  app.replaceChildren(frag);
}

function clienteEl(pessoa) {
  const abertos = pessoa.emprestimos.filter(e => e.status !== "Quitado");
  const congelados = abertos.filter(e => e.status === "Congelado").length;
  const det = el("details", "card cliente");
  const sum = el("summary", "cliente-resumo");
  const esquerda = el("span");
  esquerda.append(el("strong", null, pessoa.pessoa));
  esquerda.append(el("span", "muted", " · " + abertos.length +
    (abertos.length === 1 ? " empréstimo em aberto" : " empréstimos em aberto") +
    (congelados ? " · " + congelados + " congelado(s)" : "")));
  sum.append(esquerda, el("span", "valor", money(pessoa.totalAtual)));
  det.append(sum);
  // Link atual do cliente
  if (pessoa.codigo) {
    det.append(caixaLink(pessoa.pessoa, pessoa.codigo));
  } else if (pessoa.linkRevogado) {
    det.append(el("p", "muted", "Link revogado. Gere um novo para compartilhar de novo."));
  } else {
    det.append(el("p", "muted", "Este link foi criado antes de ficar acessível aqui. Gere um novo link uma vez e ele passa a aparecer nesta página."));
  }
  const btnCodigo = el("button", "secundario", "Gerar novo link de " + pessoa.pessoa);
  btnCodigo.onclick = async () => {
    if (!confirm("Gerar um link novo invalida o link anterior de " + pessoa.pessoa + ". Continuar?")) return;
    try { await admin("gerarCodigo", { pessoa: pessoa.pessoa }); telaAdmin(); }
    catch (e) { alert(e.message); }
  };
  det.append(btnCodigo);
  if (!pessoa.linkRevogado) {
    const btnRevogar = el("button", "perigo", "Revogar link de " + pessoa.pessoa);
    btnRevogar.onclick = async () => {
      if (!confirm("Revogar o link de " + pessoa.pessoa + "? Ele para de funcionar na hora.")) return;
      try { await admin("revogarCodigo", { pessoa: pessoa.pessoa }); telaAdmin(); }
      catch (e) { alert(e.message); }
    };
    det.append(btnRevogar);
  }
  for (const emp of pessoa.emprestimos) det.append(emprestimoAdminEl(emp));
  det.append(comprovantesEl(pessoa.pessoa));
  return det;
}
function emprestimoAdminEl(emp) {
  const det = el("details", "emprestimo-bloco");
  const sum = el("summary", "emprestimo-resumo");
  const alerta = alertaPlanejada(emp);
  sum.append(el("span", null, "Empréstimo de " + dataBR(emp.data) + " · " + emp.status +
    (alerta && alerta.nivel !== "normal" ? " · " + alerta.texto : "")));
  sum.append(el("span", "valor", money(emp.valorAtual)));
  det.append(sum);
  det.append(emprestimoEl(emp));
  if (emp.pagamentos && emp.pagamentos.length) det.append(pagamentosEl(emp));
  if (emp.status !== "Quitado") { det.append(formPagamento(emp)); det.append(formCongelar(emp)); }
  det.append(formEditarEmprestimo(emp));
  return det;
}
function pagamentosEl(emp) {
  const box = el("section");
  box.append(el("h3", null, "Pagamentos registrados"));
  for (const pag of emp.pagamentos) {
    const linha = el("div", "linha");
    linha.append(el("span", null, dataBR(pag.data) + (pag.observacao ? " — " + pag.observacao : "")));
    linha.append(el("strong", null, money(pag.valor)));
    box.append(linha);
    if (pag.id) {
      const btn = el("button", "perigo pequeno", "Excluir este pagamento");
      btn.onclick = async () => {
        if (!confirm("Excluir o pagamento de " + money(pag.valor) + " de " + dataBR(pag.data) + "? O saldo volta a contar esse valor.")) return;
        try { await admin("excluirPagamento", { pagamentoId: pag.id }); telaAdmin(); }
        catch (e) { alert(e.message); }
      };
      box.append(btn);
    }
  }
  return box;
}
function formEditarEmprestimo(emp) {
  const det = el("details");
  det.append(el("summary", null, "Editar empréstimo"));
  const nome = input("text", emp.pessoa, { autocomplete: "off" });
  const data = input("date", emp.data);
  const valor = input("number", String(emp.principalInicial), { min: "0.01", step: "0.01", inputmode: "decimal" });
  const taxa = input("number", String(Math.round(emp.taxaMensal * 10000) / 100), { min: "0", max: "20", step: "0.1", inputmode: "decimal" });
  const planejada = input("date", emp.dataPlanejada || "");
  const obs = input("text", emp.observacao || "", { placeholder: "Observação (opcional)", maxlength: 200 });
  det.append(campo("Pessoa", nome), campo("Data do empréstimo", data),
    campo("Valor emprestado (R$)", valor), campo("Taxa ao mês (%)", taxa),
    campo("Data planejada para pagamento (opcional)", planejada), campo("Observação", obs));
  det.append(el("p", "muted", "A data planejada gera só um alerta visual nesta página."));
  const btn = el("button", null, "Salvar alterações");
  btn.onclick = async () => {
    try {
      await admin("editarEmprestimo", {
        id: emp.id, pessoa: nome.value, data: data.value,
        principal: Number(valor.value), taxaMensal: Number(taxa.value) / 100,
        dataPlanejada: planejada.value || "", observacao: obs.value
      });
      telaAdmin();
    } catch (e) { alert(e.message); }
  };
  det.append(btn);
  return det;
}
function comprovantesEl(pessoaNome) {
  const det = el("details");
  det.append(el("summary", null, "Comprovantes de " + pessoaNome));
  const lista = el("div");
  det.append(lista);
  let carregado = false;
  async function carregar() {
    lista.replaceChildren(el("p", "muted", "Carregando comprovantes..."));
    try {
      const r = await admin("listarComprovantes", { pessoa: pessoaNome });
      lista.replaceChildren();
      if (!r.arquivos.length) lista.append(el("p", "muted", "Nenhum comprovante salvo ainda."));
      for (const arq of r.arquivos) {
        const linha = el("div", "linha");
        const link = el("a", null, arq.nome);
        link.href = arq.url; link.target = "_blank"; link.rel = "noopener noreferrer";
        linha.append(link);
        linha.append(el("span", "muted", dataBR(arq.data) + " · " + Math.max(1, Math.round(arq.tamanho / 1024)) + " KB"));
        lista.append(linha);
        const btn = el("button", "perigo pequeno", "Excluir comprovante");
        btn.onclick = async () => {
          if (!confirm("Excluir o comprovante " + arq.nome + "? Ele vai para a lixeira do Drive.")) return;
          try { await admin("excluirComprovante", { pessoa: pessoaNome, fileId: arq.id }); carregar(); }
          catch (e) { alert(e.message); }
        };
        lista.append(btn);
      }
    } catch (e) {
      lista.replaceChildren(el("div", "erro", e.message));
    }
  }
  det.addEventListener("toggle", () => {
    if (det.open && !carregado) { carregado = true; carregar(); }
  });
  det.append(formComprovante(pessoaNome, carregar));
  return det;
}
function formNovoEmprestimo(pessoas) {
  const card = el("section", "card");
  card.append(el("h2", null, "Novo empréstimo"));
  const nome = input("text", "", { placeholder: "Nome da pessoa", autocomplete: "off" });
  if (pessoas.length) {
    const dl = document.createElement("datalist");
    dl.id = "pessoas";
    pessoas.forEach(p => { const o = document.createElement("option"); o.value = p; dl.append(o); });
    nome.setAttribute("list", "pessoas");
    card.append(dl);
  }
  const data = input("date", new Date().toISOString().slice(0, 10));
  const valor = input("number", "", { min: "0.01", step: "0.01", inputmode: "decimal", placeholder: "Ex.: 1000" });
  const taxa = input("number", "5", { min: "0", max: "20", step: "0.1", inputmode: "decimal" });
  const planejada = input("date", "");
  const obs = input("text", "", { placeholder: "Observação (opcional)", maxlength: 200 });
  card.append(campo("Pessoa (nova ou já cadastrada)", nome), campo("Data", data),
    campo("Valor emprestado (R$)", valor), campo("Taxa ao mês (%)", taxa),
    campo("Data planejada para pagamento (opcional)", planejada), campo("Observação", obs));
  card.append(el("p", "muted", "A data planejada gera só um alerta visual nesta página."));
  const btn = el("button", null, "Cadastrar empréstimo");
  btn.onclick = async () => {
    try {
      await admin("criarEmprestimo", {
        pessoa: nome.value, data: data.value,
        principal: Number(valor.value), taxaMensal: Number(taxa.value) / 100,
        dataPlanejada: planejada.value || "", observacao: obs.value
      });
      telaAdmin();
    } catch (e) { alert(e.message); }
  };
  card.append(btn);
  return card;
}
function formPagamento(emp) {
  const det = el("details");
  det.append(el("summary", null, "Registrar pagamento"));
  const data = input("date", new Date().toISOString().slice(0, 10));
  const valor = input("number", "", { min: "0.01", step: "0.01", inputmode: "decimal", placeholder: "Valor pago" });
  const obs = input("text", "", { placeholder: "Observação (opcional)", maxlength: 200 });
  det.append(campo("Data do pagamento", data), campo("Valor pago (R$)", valor), campo("Observação", obs));
  const btn = el("button", null, "Registrar pagamento");
  btn.onclick = async () => {
    try {
      await admin("registrarPagamento", {
        emprestimoId: emp.id, data: data.value, valor: Number(valor.value), observacao: obs.value
      });
      telaAdmin();
    } catch (e) { alert(e.message); }
  };
  det.append(btn);
  return det;
}
function formCongelar(emp) {
  const det = el("details");
  const congelado = emp.status === "Congelado";
  det.append(el("summary", null, congelado ? "Descongelar juros" : "Congelar juros"));
  const data = input("date", new Date().toISOString().slice(0, 10));
  det.append(campo(congelado ? "Juros voltam a correr a partir de" : "Congelar a partir de", data));
  det.append(el("p", "muted", congelado
    ? "Enquanto congelado, o valor não aumenta."
    : "A partir dessa data os juros param de correr, até você descongelar."));
  const btn = el("button", null, congelado ? "Descongelar" : "Congelar juros");
  btn.onclick = async () => {
    try {
      await admin(congelado ? "descongelar" : "congelar", { emprestimoId: emp.id, data: data.value });
      telaAdmin();
    } catch (e) { alert(e.message); }
  };
  det.append(btn);
  return det;
}
function formComprovante(pessoa, aoEnviar) {
  const det = el("details");
  det.append(el("summary", null, "Anexar comprovante"));
  const arquivo = input("file", null, { accept: "image/jpeg,image/png,image/webp,application/pdf" });
  det.append(campo("Foto ou PDF do comprovante", arquivo));
  const btn = el("button", null, "Enviar para o Drive");
  btn.onclick = async () => {
    const file = arquivo.files && arquivo.files[0];
    if (!file) return alert("Escolha um arquivo.");
    if (file.size > 8 * 1024 * 1024) return alert("Arquivo muito grande (máximo 8 MB).");
    try {
      const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const r = await admin("anexarComprovante", {
        pessoa, fileName: file.name, mimeType: file.type, base64
      });
      alert("Comprovante salvo no Drive: " + r.nome);
      if (aoEnviar) aoEnviar();
    } catch (e) { alert(e.message); }
  };
  det.append(btn);
  return det;
}
function telaLoginAdmin(msg) {
  const card = el("section", "card");
  card.append(el("h2", null, "Área do Jameson"));
  if (msg) card.append(el("div", "erro", msg));
  const codigo = input("password", "", { autocomplete: "current-password", placeholder: "Código de administrador" });
  card.append(campo("Código de administrador", codigo));
  const btn = el("button", null, "Entrar");
  btn.onclick = () => {
    adminCode = codigo.value.trim();
    sessionStorage.setItem("emprestimos_admin_code", adminCode);
    telaAdmin();
  };
  card.append(btn);
  card.append(el("p", "muted", "O código fica só nesta aba do navegador e é conferido no servidor a cada ação."));
  app.replaceChildren(card);
}
function telaConfigurarApi() {
  const card = el("section", "card");
  card.append(el("h2", null, "Configurar sistema"));
  card.append(el("p", null, "Cole a URL do aplicativo da web do Apps Script (termina em /exec). Ela fica salva neste navegador; o ideal é colocá-la também no arquivo config.js do repositório."));
  const url = input("url", "", { placeholder: "https://script.google.com/macros/s/.../exec" });
  card.append(campo("URL do Apps Script", url));
  const btn = el("button", null, "Salvar e continuar");
  btn.onclick = () => {
    apiUrl = url.value.trim();
    localStorage.setItem("emprestimos_api_url", apiUrl);
    telaAdmin();
  };
  card.append(btn);
  app.replaceChildren(card);
}

if (codigoAmigo) telaAmigo(); else telaAdmin();
