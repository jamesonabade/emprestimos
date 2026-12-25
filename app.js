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
const clientesExpandidos = new Set(JSON.parse(localStorage.getItem("emprestimos_clientes_expandidos") || "[]"));
const emprestimosExpandidos = new Set(JSON.parse(localStorage.getItem("emprestimos_emprestimos_expandidos") || "[]"));
function salvarExpansoes() {
  localStorage.setItem("emprestimos_clientes_expandidos", JSON.stringify([...clientesExpandidos]));
  localStorage.setItem("emprestimos_emprestimos_expandidos", JSON.stringify([...emprestimosExpandidos]));
}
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
  const btn = el("button", "primario btn-link-cliente", "🔗 Link do cliente");
  btn.type = "button";
  btn.title = "Copiar link de " + pessoaNome;
  btn.onclick = async () => {
    try { await navigator.clipboard.writeText(link); }
    catch (_) {
      const campo = input("text", link, { readonly: "readonly" });
      document.body.append(campo); campo.select();
      document.execCommand("copy"); campo.remove();
    }
    btn.textContent = "✓ Link copiado";
    setTimeout(() => { btn.textContent = "🔗 Link do cliente"; }, 2500);
  };
  return btn;
}
function iconeExcluir(titulo, aoClicar) {
  const btn = el("button", "icone-excluir", "🗑");
  btn.type = "button";
  btn.title = titulo;
  btn.setAttribute("aria-label", titulo);
  btn.onclick = aoClicar;
  return btn;
}

const MIMES_COMPROVANTE = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
function validarComprovante(file) {
  if (!file) return "";
  if (!MIMES_COMPROVANTE.includes(file.type)) return "Envie foto (JPG/PNG/WebP) ou PDF.";
  if (file.size > 8 * 1024 * 1024) return "Arquivo muito grande (máximo 8 MB).";
  return "";
}
function lerArquivoBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
function blobDeBase64(base64, mimeType) {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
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
/* Cache local (stale-while-revalidate): desenha na hora com a última
   resposta salva e busca dados novos em segundo plano. O cache do admin
   NUNCA guarda o código/link dos clientes (só marca que ele existe, para
   mostrar um botão de espera); o link de verdade só vem do servidor.
   O cache do amigo não guarda o código dele: a chave é um hash do código. */
const CHAVE_CACHE_ADMIN = "emprestimos_cache_admin_v1";
function lerCache(chave) {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return null;
    const cache = JSON.parse(bruto);
    if (!cache || !cache.dados || !cache.salvoEm) return null;
    return cache;
  } catch (_) { return null; }
}
function guardarCache(chave, dados) {
  try {
    localStorage.setItem(chave, JSON.stringify({ salvoEm: Date.now(), dados }));
  } catch (_) { /* sem espaço/sem permissão: segue sem cache */ }
}
function apagarCache(chave) {
  try { localStorage.removeItem(chave); } catch (_) {}
}
function sanitizarCacheAdmin(data) {
  const copia = JSON.parse(JSON.stringify(data));
  for (const pessoa of copia.pessoas || []) {
    pessoa.codigoPendente = !!pessoa.codigo;
    pessoa.codigo = null;
  }
  return copia;
}
async function chaveCacheAmigo() {
  // Hash do código só para separar caches no mesmo aparelho, sem guardar
  // o código em claro. Se crypto.subtle não existir, um hash simples basta
  // para esse fim (não é usado para segurança, quem valida é o servidor).
  try {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codigoAmigo));
    const hex = [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
    return "emprestimos_cache_amigo_v1_" + hex.slice(0, 24);
  } catch (_) {
    let h = 5381;
    for (let i = 0; i < codigoAmigo.length; i++) h = ((h << 5) + h + codigoAmigo.charCodeAt(i)) >>> 0;
    return "emprestimos_cache_amigo_v1_" + h.toString(16);
  }
}
function avisoAtualizacao(estado, cache) {
  // estado: "atualizando" | "desatualizado" | null
  if (!estado) return null;
  if (estado === "atualizando") {
    return el("div", "aviso-atualizacao", "Atualizando...");
  }
  const quando = cache ? new Date(cache.salvoEm) : null;
  const hora = quando
    ? quando.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "";
  return el("div", "aviso-atualizacao aviso-desatualizado",
    "Sem conexão com o servidor agora. Mostrando os dados salvos" +
    (hora ? " de " + hora : "") + ", que podem estar desatualizados.");
}
function timelineEl(timeline, abrirComprovante) {
  const ul = el("ul", "timeline");
  for (const ev of timeline) {
    const li = el("li");
    li.append(el("div", "data", dataBR(ev.data)));
    const descricao = el("div", "timeline-descricao");
    descricao.append(el("span", null, ev.descricao));
    if (ev.comprovanteId && abrirComprovante) {
      const btn = el("button", "icone-comprovante", "🧾");
      btn.type = "button";
      btn.title = "Ver comprovante";
      btn.setAttribute("aria-label", "Ver comprovante");
      btn.onclick = () => abrirComprovante(ev, btn);
      descricao.append(btn);
    }
    li.append(descricao);
    const saldo = el("div", "saldo", "Saldo: " + money(ev.saldo));
    li.append(saldo);
    ul.append(li);
  }
  return ul;
}
function emprestimoEl(emp, timelineAberta, abrirComprovante, ehCliente) {
  const box = el("section", "emprestimo");
  const linhas = [
    ["Empréstimo de", dataBR(emp.data)],
    ["Valor inicial", money(emp.principalInicial)],
    ["Taxa", pct(emp.taxaMensal) + " ao mês"],
    ["Juros por mês", money(emp.principalRestante * emp.taxaMensal)],
    ["Meses decorridos", String(emp.mesesDecorridos)],
    ["Principal restante", money(emp.principalRestante)],
    ...(ehCliente ? [] : [["Juros em aberto", money(emp.jurosEmAberto)]]),
    ["Já pago", money(emp.totalPago)],
    ["Situação", emp.status],
    ...(ehCliente ? [] : [["Valor atual", money(emp.valorAtual)]])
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
  const chaveTimeline = "emprestimos_timeline_" + emp.id;
  const estadoSalvo = localStorage.getItem(chaveTimeline);
  det.open = estadoSalvo === null ? true : estadoSalvo === "aberta";
  det.addEventListener("toggle", () => {
    localStorage.setItem(chaveTimeline, det.open ? "aberta" : "fechada");
  });
  det.append(el("summary", null, "Linha do tempo"));
  det.append(timelineEl(emp.timeline, abrirComprovante));
  box.append(det);
  return box;
}


function fecharComTransicao(fundo, aoFechar) {
  if (fundo.classList.contains("fechando")) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    fundo.remove();
    if (aoFechar) aoFechar();
    return;
  }
  fundo.classList.add("fechando");
  setTimeout(() => {
    fundo.remove();
    if (aoFechar) aoFechar();
  }, 180);
}
function abrirComprovanteAmigo(arq, btn) {
  abrirComprovante(arq, btn, { action: "verComprovante", codigo: codigoAmigo, fileId: arq.id });
}
function abrirComprovanteAdmin(pessoa, fileId, btn) {
  abrirComprovante({ id: fileId }, btn,
    { action: "verComprovanteAdmin", adminCode, pessoa, fileId });
}
function abrirComprovante(arq, btn, corpo) {
  btn.disabled = true;
  btn.classList.add("carregando-comprovante");
  btn.setAttribute("aria-busy", "true");
  btn.title = "Carregando comprovante...";
  chamar(corpo)
    .then(r => {
      if (!MIMES_COMPROVANTE.includes(r.mimeType)) throw new Error("Tipo de arquivo não suportado.");
      const url = URL.createObjectURL(blobDeBase64(r.base64, r.mimeType));
      const fundo = el("div", "modal-fundo");
      const modal = el("section", "modal comprovante-modal");
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-label", "Comprovante");
      const cabecalho = el("div", "modal-cabecalho");
      cabecalho.append(el("h2", null, r.nome));
      const btnFechar = el("button", "btn-fechar", "×");
      btnFechar.type = "button";
      btnFechar.setAttribute("aria-label", "Fechar");
      cabecalho.append(btnFechar);
      modal.append(cabecalho);
      if (r.mimeType === "application/pdf") {
        const abrir = el("a", "abrir-pdf", "Abrir PDF");
        abrir.href = url;
        abrir.target = "_blank";
        abrir.rel = "noopener noreferrer";
        modal.append(abrir);
      } else {
        const img = document.createElement("img");
        img.className = "comprovante-imagem";
        img.src = url;
        img.alt = r.nome;
        modal.append(img);
      }
      const baixar = el("a", "baixar-comprovante", "Baixar comprovante");
      baixar.href = url;
      baixar.download = r.nome;
      modal.append(baixar);
      function fechar() {
        document.removeEventListener("keydown", aoTeclar);
        fecharComTransicao(fundo, () => URL.revokeObjectURL(url));
      }
      function aoTeclar(e) {
        const fundos = document.querySelectorAll(".modal-fundo");
        if (e.key === "Escape" && fundos[fundos.length - 1] === fundo) fechar();
      }
      btnFechar.onclick = fechar;
      fundo.onclick = e => { if (e.target === fundo) fechar(); };
      document.addEventListener("keydown", aoTeclar);
      fundo.append(modal);
      document.body.append(fundo);
    })
    .catch(e => alert("Não foi possível abrir o comprovante. " + e.message))
    .finally(() => {
      btn.disabled = false;
      btn.classList.remove("carregando-comprovante");
      btn.removeAttribute("aria-busy");
      btn.title = "Ver comprovante";
    });
}
/* ---------------- relatório do amigo (link fixo) ---------------- */
async function telaAmigo() {
  btnNovo.classList.add("oculto");
  document.getElementById("subtitulo").textContent = "Seu relatório, atualizado automaticamente";
  const chave = await chaveCacheAmigo();
  const cache = lerCache(chave);
  if (cache) renderAmigo(cache.dados, "atualizando", cache);
  try {
    const data = await chamar({ action: "relatorio", codigo: codigoAmigo });
    guardarCache(chave, data);
    renderAmigo(data, null, null);
  } catch (e) {
    if (cache && !/inválido|revogado/i.test(e.message)) {
      renderAmigo(cache.dados, "desatualizado", cache);
    } else {
      apagarCache(chave);
      erro(e.message);
    }
  }
}
function renderAmigo(data, estado, cache) {
    document.getElementById("titulo").textContent = "Olá, " + data.pessoa;
    const frag = document.createDocumentFragment();
    const aviso = avisoAtualizacao(estado, cache);
    if (aviso) frag.append(aviso);
    const topo = el("section", "card");
    topo.append(el("div", "rotulo", "Débito atual"));
    topo.append(el("div", "total", money(data.totalAtual)));
    topo.append(el("p", "muted", "Atualizado em " + dataBR(data.atualizadoEm) +
      ". Guarde este link: ele sempre mostra os valores de hoje."));
    const linhaPix = el("div", "linha-pix");
    linhaPix.append(el("span", "chave-pix", "PIX: jamesonabade@gmail.com"));
    const btnPix = el("button", "btn-copiar-pix", "Copiar");
    btnPix.type = "button";
    btnPix.title = "Copiar chave PIX";
    btnPix.onclick = async () => {
      try { await navigator.clipboard.writeText("jamesonabade@gmail.com"); }
      catch (_) {
        const campo = input("text", "jamesonabade@gmail.com", { readonly: "readonly" });
        document.body.append(campo); campo.select();
        document.execCommand("copy"); campo.remove();
      }
      btnPix.textContent = "✓ Copiado";
      setTimeout(() => { btnPix.textContent = "Copiar"; }, 2500);
    };
    linhaPix.append(btnPix);
    topo.append(linhaPix);
    frag.append(topo);
    const emprestimosOrdenados = data.emprestimos.slice()
      .sort((a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
    for (const emp of emprestimosOrdenados) {
      const det = el("details", "card emprestimo-bloco");
      const chaveCliente = "emprestimos_cliente_" + emp.id;
      const estadoCliente = localStorage.getItem(chaveCliente);
      det.open = estadoCliente === null ? true : estadoCliente === "aberto";
      det.addEventListener("toggle", () => {
        localStorage.setItem(chaveCliente, det.open ? "aberto" : "fechado");
      });
      const sum = el("summary", "emprestimo-resumo");
      sum.append(el("span", null, dataBR(emp.data) + " · " + money(emp.principalInicial)));
      det.append(sum);
      det.append(emprestimoEl(emp, false,
        (ev, btn) => abrirComprovanteAmigo({ id: ev.comprovanteId }, btn), true));
      frag.append(det);
    }
    if (!data.emprestimos.length) frag.append(el("section", "card", "Nenhum empréstimo em aberto."));
    app.replaceChildren(frag);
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
  const resultado = await chamar(Object.assign({ action, adminCode }, extra || {}));
  if (action !== "listar") {
    // A maioria das escritas devolve a lista nova: ela vira o cache, para
    // a tela seguinte desenhar na hora já com o dado certo. As que não
    // devolvem (gerar código, anexar/excluir comprovante) apagam o cache,
    // para nunca mostrar estado anterior à escrita.
    if (resultado && Array.isArray(resultado.pessoas)) {
      guardarCache(CHAVE_CACHE_ADMIN, sanitizarCacheAdmin(resultado));
    } else {
      apagarCache(CHAVE_CACHE_ADMIN);
    }
  }
  return resultado;
}

async function telaAdmin() {
  salvarExpansoes();
  document.getElementById("titulo").textContent = "Empréstimos";
  document.getElementById("subtitulo").textContent = "";
  btnNovo.classList.add("oculto");
  if (!apiUrl) return telaConfigurarApi();
  if (!adminCode) return telaLoginAdmin();
  const cache = lerCache(CHAVE_CACHE_ADMIN);
  if (cache) renderAdmin(cache.dados, "atualizando", cache);
  let data;
  try { data = await admin("listar"); }
  catch (e) {
    if (/administrador/i.test(e.message)) {
      adminCode = "";
      sessionStorage.removeItem("emprestimos_admin_code");
      apagarCache(CHAVE_CACHE_ADMIN);
      return telaLoginAdmin(e.message);
    }
    if (cache) return renderAdmin(cache.dados, "desatualizado", cache);
    return erro(e.message);
  }
  guardarCache(CHAVE_CACHE_ADMIN, sanitizarCacheAdmin(data));
  renderAdmin(data, null, null);
}
function renderAdmin(data, estado, cache) {
  pessoasConhecidas = data.pessoas.map(p => p.pessoa);
  btnNovo.classList.remove("oculto");
  btnNovo.onclick = () => abrirModalNovoEmprestimo();

  const frag = document.createDocumentFragment();
  const aviso = avisoAtualizacao(estado, cache);
  if (aviso) frag.append(aviso);
  const topo = el("div", "resumo-discreto");
  topo.append(el("span", null, "Total a receber"));
  topo.append(el("strong", null, money(data.totalGeral)));
  frag.append(topo);
  frag.append(relatorioAdminEl(data));

  // Alertas de data planejada (só visual, sem notificação externa).
  for (const pessoa of data.pessoas) {
    for (const emp of pessoa.emprestimos) {
      const a = alertaPlanejada(emp);
      if (a && a.nivel !== "normal") {
        frag.append(el("div", "alerta " + a.nivel, pessoa.pessoa + ": " + a.texto));
      }
    }
  }

  data.pessoas.forEach((pessoa, i) => {
    frag.append(clienteEl(pessoa, i));
  });
  if (!data.pessoas.length) {
    frag.append(el("section", "card", "Nenhum cliente ainda. Toque no + para cadastrar um empréstimo."));
  }
  app.replaceChildren(frag);
}

function relatorioAdminEl(data) {
  const emprestimos = data.pessoas.flatMap(p => p.emprestimos);
  const soma = f => emprestimos.reduce((t, e) => t + f(e), 0);
  const totalEmprestado = soma(e => e.principalInicial);
  const totalRecebido = soma(e => e.totalPago);
  const principalRestante = soma(e => e.principalRestante);
  const principalRecebido = totalEmprestado - principalRestante;
  const lucroRealizado = Math.max(0, totalRecebido - principalRecebido);
  const jurosAReceber = soma(e => e.jurosEmAberto);
  const ativos = emprestimos.filter(e => e.status !== "Quitado");
  const quitados = emprestimos.filter(e => e.status === "Quitado");
  const congelados = emprestimos.filter(e => e.status === "Congelado");
  const vencidos = ativos.filter(e => e.dataPlanejada && diasAte(e.dataPlanejada) < 0);
  const taxaMedia = totalEmprestado
    ? soma(e => e.principalInicial * e.taxaMensal) / totalEmprestado : 0;
  const maior = data.pessoas.slice().sort((a, b) => b.totalAtual - a.totalAtual)[0];
  const proximos = ativos
    .filter(e => e.dataPlanejada && diasAte(e.dataPlanejada) >= 0)
    .sort((a, b) => a.dataPlanejada < b.dataPlanejada ? -1 : 1)
    .slice(0, 3);

  const det = el("section", "card relatorio-destaque");
  det.append(el("h3", null, "📊 Relatório"));
  const grade = el("div", "relatorio-grade");
  for (const [rotulo, valor] of [
    ["Já emprestei", money(totalEmprestado)],
    ["Já recebi", money(totalRecebido)],
    ["Lucro realizado", money(lucroRealizado)],
    ["A receber", money(data.totalGeral)]
  ]) {
    const item = el("div", "relatorio-item");
    item.append(el("div", "rotulo", rotulo));
    item.append(el("div", "relatorio-valor", valor));
    grade.append(item);
  }
  det.append(grade);
  return det;
}

function clienteEl(pessoa, indice) {
  const det = el("details", "card cliente " + (indice % 2 ? "cliente-b" : "cliente-a"));
  if (clientesExpandidos.has(pessoa.pessoa)) det.open = true;
  const sum = el("summary", "cliente-resumo");
  sum.append(el("strong", null, pessoa.pessoa));
  sum.append(el("span", "valor", money(pessoa.totalAtual)));
  det.append(sum);

  const conteudo = el("div", "cliente-conteudo");

  // 1) Link do cliente, bem visível logo ao expandir.
  if (pessoa.codigo) {
    const linhaLink = el("div", "linha-link-cliente");
    linhaLink.append(caixaLink(pessoa.pessoa, pessoa.codigo));
    linhaLink.append(iconeExcluir("Excluir link de " + pessoa.pessoa, async () => {
      if (!confirm("Excluir o link de " + pessoa.pessoa + "? Ele para de funcionar na hora.")) return;
      try {
        await admin("revogarCodigo", { pessoa: pessoa.pessoa });
        clientesExpandidos.add(pessoa.pessoa);
        telaAdmin();
      } catch (e) { alert(e.message); }
    }));
    conteudo.append(linhaLink);
  } else if (pessoa.codigoPendente) {
    const btnEspera = el("button", "secundario", "🔗 Link do cliente · atualizando...");
    btnEspera.type = "button";
    btnEspera.disabled = true;
    conteudo.append(btnEspera);
  } else {
    const btnCodigo = el("button", "secundario", pessoa.linkExpirado ? "Link expirado · Gerar novo link" : "Gerar link");
    btnCodigo.onclick = async () => {
      btnCodigo.disabled = true;
      try {
        await admin("gerarCodigo", { pessoa: pessoa.pessoa });
        clientesExpandidos.add(pessoa.pessoa);
        telaAdmin();
      } catch (e) { btnCodigo.disabled = false; alert(e.message); }
    };
    conteudo.append(btnCodigo);
  }

  // 2) Empréstimos, cada um expansível separadamente.
  const emprestimosOrdenados = pessoa.emprestimos.slice()
    .sort((a, b) => a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  for (const emp of emprestimosOrdenados) conteudo.append(emprestimoAdminEl(emp));

  det.append(conteudo);
  det.addEventListener("toggle", () => {
    if (det.open) clientesExpandidos.add(pessoa.pessoa);
    else clientesExpandidos.delete(pessoa.pessoa);
    salvarExpansoes();
  });
  return det;
}
function criarJanela(titulo) {
  if (document.querySelector(".modal-fundo")) return null;
  const fundo = el("div", "modal-fundo");
  const modal = el("section", "modal");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", titulo);
  const cabecalho = el("div", "modal-cabecalho");
  cabecalho.append(el("h2", null, titulo));
  const btnFechar = el("button", "btn-fechar", "×");
  btnFechar.type = "button";
  btnFechar.setAttribute("aria-label", "Fechar");
  cabecalho.append(btnFechar);
  modal.append(cabecalho);
  function fechar() {
    document.removeEventListener("keydown", aoTeclar);
    fecharComTransicao(fundo);
  }
  function aoTeclar(e) {
    const fundos = document.querySelectorAll(".modal-fundo");
    if (e.key === "Escape" && fundos[fundos.length - 1] === fundo) fechar();
  }
  btnFechar.onclick = fechar;
  fundo.onclick = e => { if (e.target === fundo) fechar(); };
  document.addEventListener("keydown", aoTeclar);
  fundo.append(modal);
  document.body.append(fundo);
  return { modal, fechar };
}
function acoesJanela(janela, textoSalvar) {
  const acoes = el("div", "modal-acoes");
  const btnCancelar = el("button", "secundario", "Cancelar");
  btnCancelar.onclick = janela.fechar;
  const btnSalvar = el("button", null, textoSalvar);
  acoes.append(btnCancelar, btnSalvar);
  janela.modal.append(acoes);
  return btnSalvar;
}
function emprestimoAdminEl(emp) {
  const det = el("details", "emprestimo-bloco");
  if (emprestimosExpandidos.has(emp.id)) det.open = true;
  det.addEventListener("toggle", () => {
    if (det.open) emprestimosExpandidos.add(emp.id);
    else emprestimosExpandidos.delete(emp.id);
    salvarExpansoes();
  });
  const sum = el("summary", "emprestimo-resumo");
  sum.append(el("span", null, dataBR(emp.data) + " · " + money(emp.principalInicial)));
  det.append(sum);
  det.append(emprestimoEl(emp, false,
    (ev, btn) => abrirComprovanteAdmin(emp.pessoa, ev.comprovanteId, btn)));
  if (emp.pagamentos && emp.pagamentos.length) det.append(pagamentosEl(emp));
  const botoes = el("div", "acoes-emprestimo");
  if (emp.status !== "Quitado") {
    const btnPagamento = el("button", null, "Registrar pagamento");
    btnPagamento.onclick = () => abrirModalPagamento(emp);
    const btnCongelar = el("button", "secundario",
      emp.status === "Congelado" ? "Descongelar juros" : "Congelar juros");
    btnCongelar.onclick = () => abrirModalCongelar(emp);
    botoes.append(btnPagamento, btnCongelar);
  }
  const btnEditar = el("button", "secundario", "Editar");
  btnEditar.onclick = () => abrirModalEditarEmprestimo(emp);
  botoes.append(btnEditar);
  det.append(botoes);
  return det;
}
function pagamentosEl(emp) {
  const box = el("section");
  box.append(el("h3", null, "Pagamentos registrados"));
  for (const pag of emp.pagamentos) {
    const linha = el("div", "linha");
    linha.append(el("span", null, dataBR(pag.data) + (pag.observacao ? " — " + pag.observacao : "")));
    linha.append(el("strong", null, money(pag.valor)));
    if (pag.id) {
      linha.append(iconeExcluir("Excluir pagamento de " + money(pag.valor), async () => {
        if (!confirm("Excluir o pagamento de " + money(pag.valor) + " de " + dataBR(pag.data) + "? O saldo volta a contar esse valor.")) return;
        try {
          await admin("excluirPagamento", { pagamentoId: pag.id });
          clientesExpandidos.add(emp.pessoa);
          telaAdmin();
        } catch (e) { alert(e.message); }
      }));
    }
    box.append(linha);
  }
  return box;
}
function abrirModalEditarEmprestimo(emp) {
  const janela = criarJanela("Editar empréstimo");
  if (!janela) return;
  const nome = input("text", emp.pessoa, { autocomplete: "off" });
  const data = input("date", emp.data);
  const valor = input("number", String(emp.principalInicial), { min: "0.01", step: "0.01", inputmode: "decimal" });
  const taxa = input("number", String(Math.round(emp.taxaMensal * 10000) / 100), { min: "0", max: "20", step: "0.1", inputmode: "decimal" });
  const planejada = input("date", emp.dataPlanejada || "");
  const obs = input("text", emp.observacao || "", { placeholder: "Observação (opcional)", maxlength: 200 });
  const arquivo = input("file", null, { accept: "image/jpeg,image/png,image/webp,application/pdf" });
  janela.modal.append(campo("Pessoa", nome), campo("Data do empréstimo", data),
    campo("Valor emprestado (R$)", valor), campo("Taxa ao mês (%)", taxa),
    campo("Data planejada para pagamento (opcional)", planejada), campo("Observação", obs));
  if (emp.comprovanteInicialId) {
    const linha = el("div", "linha-comprovante");
    linha.append(el("span", null, "Comprovante"));
    const btnVer = el("button", "icone-comprovante", "🧾");
    btnVer.type = "button";
    btnVer.title = "Ver comprovante";
    btnVer.setAttribute("aria-label", "Ver comprovante");
    btnVer.onclick = () => abrirComprovanteAdmin(emp.pessoa, emp.comprovanteInicialId, btnVer);
    linha.append(btnVer);
    linha.append(iconeExcluir("Excluir comprovante", async () => {
      if (!confirm("Excluir o comprovante? Ele vai para a lixeira do Drive.")) return;
      try {
        await admin("excluirComprovante", { pessoa: emp.pessoa, fileId: emp.comprovanteInicialId });
        clientesExpandidos.add(emp.pessoa);
        janela.fechar();
        telaAdmin();
      } catch (e) { alert(e.message); }
    }));
    janela.modal.append(linha);
  } else {
    janela.modal.append(campo("Comprovante", arquivo));
  }
  const btnExcluirEmprestimo = el("button", "perigo btn-excluir-emprestimo", "🗑 Excluir empréstimo");
  btnExcluirEmprestimo.type = "button";
  btnExcluirEmprestimo.onclick = async () => {
    if (!confirm("Excluir este empréstimo de " + money(emp.principalInicial) + " de " +
      dataBR(emp.data) + "? Pagamentos, congelamentos e comprovantes dele também serão excluídos.")) return;
    btnExcluirEmprestimo.disabled = true;
    try {
      await admin("excluirEmprestimo", { id: emp.id });
      clientesExpandidos.add(emp.pessoa);
      janela.fechar();
      telaAdmin();
    } catch (e) { btnExcluirEmprestimo.disabled = false; alert(e.message); }
  };
  janela.modal.append(btnExcluirEmprestimo);
  const btnSalvar = acoesJanela(janela, "Salvar alterações");
  btnSalvar.onclick = async () => {
    const file = emp.comprovanteInicialId ? null : (arquivo.files && arquivo.files[0]);
    const problema = validarComprovante(file);
    if (problema) return alert(problema);
    btnSalvar.disabled = true;
    btnSalvar.textContent = "Salvando...";
    let base64 = "";
    try {
      if (file) base64 = await lerArquivoBase64(file);
      await admin("editarEmprestimo", {
        id: emp.id, pessoa: nome.value, data: data.value,
        principal: Number(valor.value), taxaMensal: Number(taxa.value) / 100,
        dataPlanejada: planejada.value || "", observacao: obs.value
      });
    } catch (e) {
      btnSalvar.disabled = false;
      btnSalvar.textContent = "Salvar alterações";
      return alert(e.message);
    }
    if (file) {
      btnSalvar.textContent = "Enviando comprovante...";
      try {
        await admin("anexarComprovante", {
          pessoa: nome.value.trim().replace(/\s+/g, " "),
          emprestimoId: emp.id, tipo: "inicial",
          fileName: file.name, mimeType: file.type, base64
        });
      } catch (e) {
        alert("Edição salva, mas o comprovante NÃO foi anexado: " + e.message +
          " Não edite de novo só por isso; anexe em Editar, no campo Comprovante.");
      }
    }
    clientesExpandidos.add(nome.value.trim().replace(/\s+/g, " "));
    janela.fechar();
    telaAdmin();
  };
  nome.focus();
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
  const arquivoInicial = input("file", null, { accept: "image/jpeg,image/png,image/webp,application/pdf" });
  modal.append(campo("Pessoa (nova ou já cadastrada)", nome), campo("Data", data),
    campo("Valor emprestado (R$)", valor), campo("Taxa ao mês (%)", taxa),
    campo("Data planejada para pagamento (opcional)", planejada), campo("Observação", obs),
    campo("Comprovante (opcional, foto ou PDF)", arquivoInicial));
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
    apagarCache(CHAVE_CACHE_ADMIN);
    clientesExpandidos.clear();
    telaLoginAdmin();
  };
  modal.append(sair);

  function fechar() {
    document.removeEventListener("keydown", aoTeclar);
    fecharComTransicao(fundo);
  }
  function aoTeclar(e) {
    const fundos = document.querySelectorAll(".modal-fundo");
    if (e.key === "Escape" && fundos[fundos.length - 1] === fundo) fechar();
  }
  btnFechar.onclick = fechar;
  btnCancelar.onclick = fechar;
  fundo.onclick = e => { if (e.target === fundo) fechar(); };
  document.addEventListener("keydown", aoTeclar);
  btnSalvar.onclick = async () => {
    if (!nome.value.trim()) return alert("Informe o nome da pessoa.");
    if (!(Number(valor.value) > 0)) return alert("Informe o valor emprestado.");
    const fileInicial = arquivoInicial.files && arquivoInicial.files[0];
    const problemaInicial = validarComprovante(fileInicial);
    if (problemaInicial) return alert(problemaInicial);
    btnSalvar.disabled = true;
    btnSalvar.textContent = "Salvando...";
    let criado;
    let base64Inicial = "";
    try {
      if (fileInicial) base64Inicial = await lerArquivoBase64(fileInicial);
      criado = await admin("criarEmprestimo", {
        pessoa: nome.value, data: data.value,
        principal: Number(valor.value), taxaMensal: Number(taxa.value) / 100,
        dataPlanejada: planejada.value || "", observacao: obs.value
      });
    } catch (e) {
      btnSalvar.disabled = false;
      btnSalvar.textContent = "Salvar empréstimo";
      return alert(e.message);
    }
    if (fileInicial) {
      btnSalvar.textContent = "Enviando comprovante...";
      try {
        await admin("anexarComprovante", {
          pessoa: nome.value.trim().replace(/\s+/g, " "),
          emprestimoId: criado.emprestimoId, tipo: "inicial",
          fileName: fileInicial.name, mimeType: fileInicial.type, base64: base64Inicial
        });
      } catch (e) {
        alert("Empréstimo salvo, mas o comprovante NÃO foi anexado: " + e.message +
          " Não cadastre o empréstimo de novo; anexe em Editar, no campo Comprovante.");
      }
    }
    clientesExpandidos.add(nome.value.trim().replace(/\s+/g, " "));
    fechar();
    telaAdmin();
  };
  fundo.append(modal);
  document.body.append(fundo);
  nome.focus();
}
function abrirModalPagamento(emp) {
  const janela = criarJanela("Registrar pagamento");
  if (!janela) return;
  const data = input("date", new Date().toISOString().slice(0, 10));
  const valor = input("number", "", { min: "0.01", step: "0.01", inputmode: "decimal", placeholder: "Valor pago" });
  const obs = input("text", "", { placeholder: "Observação (opcional)", maxlength: 200 });
  const arquivo = input("file", null, { accept: "image/jpeg,image/png,image/webp,application/pdf" });
  janela.modal.append(campo("Data do pagamento", data), campo("Valor pago (R$)", valor),
    campo("Observação", obs), campo("Comprovante (opcional, foto ou PDF)", arquivo));
  const btnSalvar = acoesJanela(janela, "Registrar pagamento");
  btnSalvar.onclick = async () => {
    const file = arquivo.files && arquivo.files[0];
    // Valida e lê o arquivo ANTES de registrar: se o comprovante estiver
    // inválido, nada é gravado e não sobra pagamento sem comprovante.
    const problema = validarComprovante(file);
    if (problema) return alert(problema);
    btnSalvar.disabled = true;
    btnSalvar.textContent = "Registrando...";
    let base64 = "";
    let pagamento = null;
    try {
      if (file) base64 = await lerArquivoBase64(file);
      pagamento = await admin("registrarPagamento", {
        emprestimoId: emp.id, data: data.value, valor: Number(valor.value), observacao: obs.value
      });
    } catch (e) {
      btnSalvar.disabled = false;
      btnSalvar.textContent = "Registrar pagamento";
      return alert(e.message);
    }
    if (file) {
      btnSalvar.textContent = "Enviando comprovante...";
      try {
        const valorNome = Number(valor.value).toFixed(2).replace(".", "-");
        await admin("anexarComprovante", {
          pessoa: emp.pessoa, emprestimoId: emp.id, tipo: "pagamento",
          pagamentoId: pagamento && pagamento.pagamentoId,
          fileName: "pagamento-" + data.value + "-RS" + valorNome + "-" + file.name,
          mimeType: file.type, base64
        });
      } catch (e) {
        alert("Pagamento registrado, mas o comprovante NÃO foi anexado: " + e.message +
          " Não registre o pagamento de novo só por isso.");
      }
    }
    clientesExpandidos.add(emp.pessoa);
    janela.fechar();
    telaAdmin();
  };
  valor.focus();
}
function abrirModalCongelar(emp) {
  const congelado = emp.status === "Congelado";
  const janela = criarJanela(congelado ? "Descongelar juros" : "Congelar juros");
  if (!janela) return;
  const data = input("date", new Date().toISOString().slice(0, 10));
  janela.modal.append(campo(congelado ? "Juros voltam a correr a partir de" : "Congelar a partir de", data));
  janela.modal.append(el("p", "muted", congelado
    ? "Enquanto congelado, o valor não aumenta."
    : "A partir dessa data os juros param de correr, até você descongelar."));
  const btnSalvar = acoesJanela(janela, congelado ? "Descongelar" : "Congelar juros");
  btnSalvar.onclick = async () => {
    btnSalvar.disabled = true;
    try {
      await admin(congelado ? "descongelar" : "congelar", { emprestimoId: emp.id, data: data.value });
      clientesExpandidos.add(emp.pessoa);
      janela.fechar();
      telaAdmin();
    } catch (e) {
      btnSalvar.disabled = false;
      alert(e.message);
    }
  };
  data.focus();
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

// Fechamento suave dos expansíveis (cliente, empréstimo e linha do
// tempo): anima o conteúdo saindo antes de fechar o details nativo.
// A abertura é animada pelo CSS. O estado guardado continua o mesmo,
// porque o evento toggle dispara normalmente ao fechar de verdade.
document.addEventListener("click", e => {
  const sum = e.target.closest("summary");
  if (!sum) return;
  const det = sum.parentElement;
  if (!det || det.tagName !== "DETAILS" || !det.open) return;
  if (det.classList.contains("fechando")) { e.preventDefault(); return; }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  e.preventDefault();
  det.classList.add("fechando");
  setTimeout(() => {
    det.classList.remove("fechando");
    det.open = false;
  }, 170);
});

if (codigoAmigo) telaAmigo(); else telaAdmin();
