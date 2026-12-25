# Modelo de segurança — Empréstimos

Em linguagem simples: a página no GitHub é só a vitrine. Os dados ficam
na sua planilha privada e nas suas pastas privadas do Drive. Quem decide
o que cada pessoa pode ver é o servicinho no seu Google (Apps Script),
nunca a página.

## O que protege o quê

1. **Nenhum segredo no GitHub.** O repositório só tem código da tela.
   Nenhuma senha, código, dado de empréstimo ou comprovante vai para lá.
   Mesmo com o repositório público, ninguém descobre valores nem nomes
   a partir dele.
2. **Link de cada amigo tem um código secreto longo** (64 caracteres
   aleatórios). O servicinho confere o código no servidor e devolve
   **somente** os empréstimos daquela pessoa. Código errado, revogado
   ou inventado recebe sempre a mesma resposta genérica, sem confirmar
   se a pessoa existe.
3. **Código do amigo guardado na planilha privada.** Para você conseguir
   recuperar o link de cada pessoa na sua página, o código dela fica
   guardado em texto puro numa coluna da planilha mestre privada, além
   do hash usado na conferência. Ele só é mostrado na sua área, depois
   de entrar com o código de administrador. O tradeoff honesto: quem
   tiver acesso à sua planilha ou ao seu Drive consegue ver os links
   dos amigos. Por isso a planilha continua privada, sem
   compartilhamento. Já o seu código de administrador continua só como
   hash: ele não fica salvo em texto puro em lugar nenhum.
4. **Escrita só com código de administrador.** Cadastrar empréstimo,
   registrar/excluir pagamento, editar empréstimo, anexar/listar/excluir
   comprovante, gerar ou revogar link:
   tudo exige o seu código de administrador, conferido no servidor a
   cada ação. O código do amigo **nunca** escreve nada, só lê o próprio
   relatório.
5. **Dados continuam privados no Drive.** A planilha mestre e as pastas
   de comprovantes não são compartilhadas com ninguém. O servicinho
   roda na sua conta e lê/grava por você; o amigo nunca acessa o Drive.
6. **Validação no servidor.** Valores, datas, taxas, tamanhos e tipos
   de arquivo são conferidos no Apps Script, não só na tela. Pagamento
   maior que o saldo é recusado. Comprovante só aceita foto
   (JPG/PNG/WebP) ou PDF até ~8 MB.
7. **Tela protegida contra injeção (XSS).** Tudo que vem do servidor é
   exibido como texto puro, nunca como HTML, e a página tem uma
   política de segurança (CSP) que só permite falar com o Apps Script.

## O que você precisa guardar

- **Código de administrador**: aparece uma única vez ao rodar
  `configurar()`. Guarde num lugar seguro (gerenciador de senhas).
  Quem tiver esse código controla o sistema. Para trocá-lo, rode
  `trocarCodigoAdmin()` no editor do Apps Script; o antigo morre na hora.
- **Link de cada amigo**: envie só para aquela pessoa, de preferência
  em conversa privada. Quem tiver o link vê o relatório daquela pessoa
  (e só dela). Se vazar, gere um link novo no app ou revogue: o antigo
  para de funcionar imediatamente.

## Limites honestos

- O link do amigo é uma "chave": não pede senha extra, para ser fácil
  de usar no celular. A proteção é o código longo e aleatório, que não
  dá para adivinhar, e a possibilidade de revogar a qualquer momento.
- O Apps Script tem cotas gratuitas do Google (execuções por dia).
  Para o seu volume, sobra muito.
- A página no GitHub Pages é pública como código; isso é seguro porque
  não há segredo nem dado nela. A URL do Apps Script também não é
  segredo: sem código válido, ela não entrega nada.
