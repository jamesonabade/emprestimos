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
const btnNovo = document.getElementById("btnNovo");
const clientesExpandidos = new Set();
let pessoasConhecidas = [];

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
  caixa.append(el("div", null, "Relatório de " + pessoaNome + " (envie só para essa pessoa):"));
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
  btnNovo.classList.add("oculto");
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
function emprestimoEl(emp, timelineAberta) {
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
  if (timelineAberta) {
    box.append(el("h3", null, "Linha do tempo"));
    box.append(timelineEl(emp.timeline));
  } else {
    const det = el("details");
    det.append(el("summary", null, "Linha do tempo"));
    det.append(timelineEl(emp.timeline));
    box.append(det);
  }
  return box;
}

/* ---------------- relatório do amigo (link fixo) ---------------- */
async function telaAmigo() {
  btnNovo.classList.add("oculto");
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
  document.getElementById("subtitulo").textContent = "";
  btnNovo.classList.add("oculto");
  if (!apiUrl) return telaConfigurarApi();
  if (!adminCode) return telaLoginAdmin();
  let data;
  try { data = await admin("listar"); }
  catch (e) {
    if (/administrador/i.test(e.message)) { adminCode = ""; sessionStorage.removeItem("emprestimos_admin_code"); return telaLoginAdmin(e.message); }
    return erro(e.message);
  }
  pessoasConhecidas = data.pessoas.map(p => p.pessoa);
  btnNovo.classList.remove("oculto");
  btnNovo.onclick = () => abrirModalNovoEmprestimo();

  const frag = document.createDocumentFragment();
  const topo = el("div", "resumo-discreto");
  topo.append(el("span", null, "Total a receber"));
  topo.append(el("strong", null, money(data.totalGeral)));
  frag.append(topo);

  // Alertas de data planejada (só visual, sem notificação externa).
  for (const pessoa of data.pessoas) {
    for (const emp of pessoa.emprestimos) {
      const a = alertaPlanejada(emp);
      if (a && a.nivel !== "normal") {
        frag.append(el("div", "alerta " + a.nivel, pessoa.pessoa + ": " + a.texto));
      }
    }
  }

  for (const pessoa of data.pessoas) {
    frag.append(clienteEl(pessoa));
  }
  if (!data.pessoas.length) {
    frag.append(el("section", "card", "Nenhum cliente ainda. Toque no + para cadastrar um empréstimo."));
  }
  app.replaceChildren(frag);
}

function clienteEl(pessoa) {
  const det = el("details", "card cliente");
  if (clientesExpandidos.has(pessoa.pessoa)) det.open = true;
  const sum = el("summary", "cliente-resumo");
  sum.append(el("strong", null, pessoa.pessoa));
  sum.append(el("span", "valor", money(pessoa.totalAtual)));
  det.append(sum);

  const conteudo = el("div", "cliente-conteudo");

  // 1) Link do cliente, bem visível logo ao expandir.
  conteudo.append(el("h3", null, "Link do cliente"));
  if (pessoa.codigo) {
    conteudo.append(caixaLink(pessoa.pessoa, pessoa.codigo));
  } else if (pessoa.linkRevogado) {
    conteudo.append(el("p", "muted", "Link revogado. Gere um novo para compartilhar de novo."));
  } else {
    conteudo.append(el("p", "muted", "Ainda não há link acessível aqui. Gere um link e ele fica salvo nesta página."));
  }
  const botoesLink = el("div", "botoes");
  const btnCodigo = el("button", "secundario",
    pessoa.codigo || pessoa.linkRevogado ? "Gerar novo link" : "Gerar link");
  if (!pessoa.codigo) btnCodigo.classList.add("unico");
  btnCodigo.onclick = async () => {
    if (pessoa.codigo && !confirm("Gerar um link novo invalida o link anterior de " + pessoa.pessoa + ". Continuar?")) return;
    btnCodigo.disabled = true;
    try {
      await admin("gerarCodigo", { pessoa: pessoa.pessoa });
      // Mantém o cliente aberto: o link novo (vindo do servidor) aparece na hora.
      clientesExpandidos.add(pessoa.pessoa);
      telaAdmin();
    } catch (e) { btnCodigo.disabled = false; alert(e.message); }
  };
  botoesLink.append(btnCodigo);
  if (pessoa.codigo) {
    const btnRevogar = el("button", "perigo", "Revogar link");
    btnRevogar.onclick = async () => {
      if (!confirm("Revogar o link de " + pessoa.pessoa + "? Ele para de funcionar na hora.")) return;
      try {
        await admin("revogarCodigo", { pessoa: pessoa.pessoa });
        clientesExpandidos.add(pessoa.pessoa);
        telaAdmin();
      } catch (e) { alert(e.message); }
    };
    botoesLink.append(btnRevogar);
  }
  conteudo.append(botoesLink);

  // 2) Empréstimos, cada um expansível separadamente.
  conteudo.append(el("h3", null, "Empréstimos"));
  for (const emp of pessoa.emprestimos) conteudo.append(emprestimoAdminEl(emp));

  // 3) Comprovantes, carregando sozinhos ao expandir o cliente.
  const comprovantes = comprovantesEl(pessoa.pessoa);
  conteudo.append(comprovantes.secao);
  det.append(conteudo);

  let comprovantesCarregados = false;
  function carregarComprovantesUmaVez() {
    if (comprovantesCarregados) return;
    comprovantesCarregados = true;
    comprovantes.carregar();
  }
  det.addEventListener("toggle", () => {
    if (det.open) {
      clientesExpandidos.add(pessoa.pessoa);
      carregarComprovantesUmaVez();
    } else {
      clientesExpandidos.delete(pessoa.pessoa);
    }
  });
  if (det.open) carregarComprovantesUmaVez();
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
  det.append(emprestimoEl(emp, true));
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
  const secao = el("section");
  secao.append(el("h3", null, "Comprovantes"));
  const lista = el("div");
  lista.append(el("p", "muted", "Carregando comprovantes..."));
  secao.append(lista);
  const pastaBox = el("div");
  secao.append(pastaBox);

  function renderizar(r) {
    lista.replaceChildren();
    const arquivos = (r && r.arquivos) || [];
    if (!arquivos.length) lista.append(el("p", "muted", "Nenhum comprovante salvo ainda."));
    for (const arq of arquivos) {
      const item = el("div", "comprovante");
      const linha = el("div", "linha");
      const link = el("a", null, arq.nome);
      link.href = arq.url; link.target = "_blank"; link.rel = "noopener noreferrer";
      linha.append(link);
      linha.append(el("span", "muted", dataBR(arq.data) + " · " + Math.max(1, Math.round(arq.tamanho / 1024)) + " KB"));
      item.append(linha);
      const btn = el("button", "perigo pequeno", "Excluir comprovante");
      btn.onclick = async () => {
        if (!confirm("Excluir o comprovante " + arq.nome + "? Ele vai para a lixeira do Drive.")) return;
        btn.disabled = true;
        try {
          const atualizado = await admin("excluirComprovante", { pessoa: pessoaNome, fileId: arq.id });
          renderizar(atualizado);
        } catch (e) { btn.disabled = false; alert(e.message); }
      };
      item.append(btn);
      lista.append(item);
    }
    pastaBox.replaceChildren();
    if (r && r.pastaUrl) {
      const linkPasta = el("a", "pasta-comprovantes", "Abrir pasta de comprovantes no Drive");
      linkPasta.href = r.pastaUrl;
      linkPasta.target = "_blank";
      linkPasta.rel = "noopener noreferrer";
      pastaBox.append(linkPasta);
    }
  }
  async function carregar() {
    try {
      renderizar(await admin("listarComprovantes", { pessoa: pessoaNome }));
    } catch (e) {
      lista.replaceChildren(el("div", "erro", e.message));
    }
  }
  secao.append(formComprovante(pessoaNome, renderizar));
  return { secao, carregar };
}
function abrirModalNovoEmprestimo() {
  if (document.querySelector(".modal-fundo")) return;
  const fundo = el("div", "modal-fundo");
  const modal = el("section", "modal");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "Novo empréstimo");
  const cabecalho = el("div", "modal-cabecalho");
  cabecalho.append(el("h2", null, "Novo empréstimo"));
  const btnFechar = el("button", "btn-fechar", "×");
  btnFechar.type = "button";
  btnFechar.setAttribute("aria-label", "Fechar");
  cabecalho.append(btnFechar);
  modal.append(cabecalho);

  const nome = input("text", "", { placeholder: "Nome da pessoa", autocomplete: "off" });
  if (pessoasConhecidas.length) {
    const dl = document.createElement("datalist");
    dl.id = "pessoas";
    pessoasConhecidas.forEach(p => { const o = document.createElement("option"); o.value = p; dl.append(o); });
    nome.setAttribute("list", "pessoas");
    modal.append(dl);
  }
  const data = input("date", new Date().toISOString().slice(0, 10));
  const valor = input("number", "", { min: "0.01", step: "0.01", inputmode: "decimal", placeholder: "Ex.: 1000" });
  const taxa = input("number", "5", { min: "0", max: "20", step: "0.1", inputmode: "decimal" });
  const planejada = input("date", "");
  const obs = input("text", "", { placeholder: "Observação (opcional)", maxlength: 200 });
  modal.append(campo("Pessoa (nova ou já cadastrada)", nome), campo("Data", data),
    campo("Valor emprestado (R$)", valor), campo("Taxa ao mês (%)", taxa),
    campo("Data planejada para pagamento (opcional)", planejada), campo("Observação", obs));
  modal.append(el("p", "muted", "A data planejada gera só um alerta visual nesta página."));

  const acoes = el("div", "modal-acoes");
  const btnCancelar = el("button", "secundario", "Cancelar");
  const btnSalvar = el("button", null, "Salvar empréstimo");
  acoes.append(btnCancelar, btnSalvar);
  modal.append(acoes);

  const sair = el("button", "sair-discreto", "Sair da área do Jameson");
  sair.onclick = () => {
    fechar();
    adminCode = "";
    sessionStorage.removeItem("emprestimos_admin_code");
    clientesExpandidos.clear();
    telaLoginAdmin();
  };
  modal.append(sair);

  function fechar() {
    fundo.remove();
    document.removeEventListener("keydown", aoTeclar);
  }
  function aoTeclar(e) { if (e.key === "Escape") fechar(); }
  btnFechar.onclick = fechar;
  btnCancelar.onclick = fechar;
  fundo.onclick = e => { if (e.target === fundo) fechar(); };
  document.addEventListener("keydown", aoTeclar);
  btnSalvar.onclick = async () => {
    if (!nome.value.trim()) return alert("Informe o nome da pessoa.");
    if (!(Number(valor.value) > 0)) return alert("Informe o valor emprestado.");
    btnSalvar.disabled = true;
    btnSalvar.textContent = "Salvando...";
    try {
      await admin("criarEmprestimo", {
        pessoa: nome.value, data: data.value,
        principal: Number(valor.value), taxaMensal: Number(taxa.value) / 100,
        dataPlanejada: planejada.value || "", observacao: obs.value
      });
      clientesExpandidos.add(nome.value.trim().replace(/\s+/g, " "));
      fechar();
      telaAdmin();
    } catch (e) {
      btnSalvar.disabled = false;
      btnSalvar.textContent = "Salvar empréstimo";
      alert(e.message);
    }
  };
  fundo.append(modal);
  document.body.append(fundo);
  nome.focus();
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
  const box = el("div", "anexar-comprovante");
  const arquivo = input("file", null, { accept: "image/jpeg,image/png,image/webp,application/pdf" });
  box.append(campo("Anexar comprovante (foto ou PDF)", arquivo));
  const btn = el("button", "secundario", "Enviar comprovante para o Drive");
  btn.onclick = async () => {
    const file = arquivo.files && arquivo.files[0];
    if (!file) return alert("Escolha um arquivo.");
    if (file.size > 8 * 1024 * 1024) return alert("Arquivo muito grande (máximo 8 MB).");
    btn.disabled = true;
    btn.textContent = "Enviando...";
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
      arquivo.value = "";
      alert("Comprovante salvo no Drive: " + r.nome);
      if (aoEnviar) aoEnviar(r);
    } catch (e) { alert(e.message); }
    btn.disabled = false;
    btn.textContent = "Enviar comprovante para o Drive";
  };
  box.append(btn);
  return box;
}
function telaLoginAdmin(msg) {
  btnNovo.classList.add("oculto");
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
  btnNovo.classList.add("oculto");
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
