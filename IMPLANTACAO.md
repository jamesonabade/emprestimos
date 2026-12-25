# Implantação — passo a passo

São duas peças: a página (GitHub Pages) e o servicinho (Apps Script na
sua conta Google). A segunda precisa da sua autorização no Google;
ninguém pode fazer essa parte por você, e você não deve passar senha
nem código para ninguém.

## 1. Servicinho no seu Google (Apps Script) — ~5 minutos

1. Abra https://script.google.com e clique em **Novo projeto**.
2. Apague o conteúdo do arquivo `Code.gs` e cole o conteúdo de
   `apps-script/Code.gs` deste pacote.
3. No topo do código, preencha os dois IDs em `CONFIG`:
   `SPREADSHEET_ID` (planilha mestre Empréstimos) e
   `COMPROVANTES_FOLDER_ID` (pasta Comprovantes). Os valores estão no
   arquivo `CONFIGURACAO-PRIVADA.md` guardado na pasta Empréstimos do
   seu Drive (não vão para o GitHub).
4. (Opcional, recomendado) Em **Configurações do projeto**, marque
   "Mostrar arquivo de manifesto appsscript.json no editor", abra o
   `appsscript.json` e cole o conteúdo de `apps-script/appsscript.json`.
5. No editor, selecione a função **`configurar`** e clique em
   **Executar**. O Google pede autorização: revise e autorize (é o seu
   próprio script acessando sua planilha e seu Drive).
6. Abra **Registro de execução** e copie:
   - o **código de administrador** (guarde em lugar seguro);
   - o código inicial de cada pessoa (ele também fica guardado na
     planilha privada e aparece na sua página, no cliente expandido).
   O código de administrador aparece uma única vez; dele só fica o hash.
7. Clique em **Implantar → Nova implantação → Aplicativo da web**:
   - Executar como: **Eu** (sua conta);
   - Quem pode acessar: **Qualquer pessoa** (é o código secreto que
     protege; sem código válido nada é entregue).
8. Copie a **URL do aplicativo da web** (termina em `/exec`).

## 2. Página no GitHub Pages

1. No repositório `emprestimos`, edite `config.js` e cole a URL do
   passo 1.8 em `API_URL`. (Essa URL não é segredo.)
2. Em **Settings → Pages**, publique a partir da branch principal,
   pasta raiz. O endereço fica
   `https://jamesonabade.github.io/emprestimos/`.
3. Abra o endereço no celular, entre com o código de administrador e
   confira Net e Fabrício.
4. Toque num cliente para expandir: o link atual dele aparece com
   botão **Copiar link**. Envie só para aquela pessoa. O mesmo link
   atualiza sozinho para sempre; gerar um novo invalida o anterior.
   Links criados antes desta versão não ficaram guardados: gere um
   novo uma vez e ele passa a aparecer na página.

## Atualizações futuras

- Mudou a página? Commit no GitHub e o Pages atualiza.
- Mudou o `Code.gs`? Cole no editor e implante **nova versão** na mesma
  implantação (Implantar → Gerenciar implantações → editar → Nova
  versão), para a URL continuar a mesma.
