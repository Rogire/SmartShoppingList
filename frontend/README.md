# SmartShoppingList

Frontend de uma lista de compras: o usuário cria listas, adiciona links de anúncios de
lojas online e vê o preço (e a foto, quando disponível) de cada item. A tela segue os
protótipos em `mockup/Components.pdf` e `mockup/Pages.pdf`.

## Estado atual

- React + TypeScript + Vite + Tailwind CSS.
- Lista de itens vinculada a cada lista, com total automático.
- Persistência em `localStorage` enquanto não houver backend.
- Extração de preço/foto desacoplada: quando `VITE_API_URL` estiver definida, o app
  chama `POST /api/extract`; caso contrário ele preenche o formulário a partir do link
  (título e loja) e permite edição manual.
- **Backend Node.js e banco SQLite não foram implementados**, conforme pedido.

## Rodar o projeto

```bash
cd frontend
npm install
npm run dev
```

Abra `http://localhost:5173`. Para build de produção:

```bash
npm run build
npm run preview
```

## Estrutura

```
frontend/
  index.html
  vite.config.ts
  src/
    App.tsx                 # rotas e estado global (localStorage)
    pages/
      HomePage.tsx          # listas e criação de lista
      ListPage.tsx          # itens de uma lista, total e ações
    components/
      AddItemModal.tsx      # link do anúncio + preenchimento manual
      CreateListModal.tsx
      Item.tsx              # card de item (imagem, título, loja, preço, atualização)
      ListItem.tsx          # card de lista (nome, data, itens, total)
      ViewSelectedList.tsx  # tela de detalhe da lista
      Button.tsx
      ProductImage.tsx      # imagem com fallback ilustrado
    lib/
      extract.ts            # integração opcional com o backend
      format.ts             # moeda, data e tempo relativo
      storage.ts            # leitura/escrita no localStorage
    data/seed.ts            # listas de exemplo na primeira execução
    types.ts
```

## Integração futura (backend)

Quando o backend Node.js existir, defina a variável `VITE_API_URL` (por exemplo em
`.env`) e o frontend chamará:

```
POST /api/extract
Content-Type: application/json

{ "url": "https://loja.exemplo/produto/123" }
```

Resposta esperada:

```json
{
  "title": "Cafeteira",
  "store": "Loja Exemplo",
  "price": 129.9,
  "imageUrl": "https://loja.exemplo/foto.jpg"
}
```

Enquanto o backend não existir, o fluxo continua funcionando com preenchimento manual.
