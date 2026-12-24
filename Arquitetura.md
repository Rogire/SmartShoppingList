# Arquitetura — SmartShoppingList

Documento técnico do repositório no branch `test`, descrevendo os dois núcleos da aplicação — **backend** e **frontend** — e, em destaque, como os módulos de extração de preços funcionam na abordagem atual.

> Observação de manutenção: os `README.md` do repositório estão desatualizados em alguns pontos. Este documento reflete o código presente no working tree, não a descrição antiga do README. Em especial, o `frontend/README.md` ainda fala em backend inexistente e em arquivos que não existem mais; o `README.md` raiz descreve a ordem navegador/HTML estático corretamente, mas diz que o navegador abre uma “nova aba”, enquanto o código atual reutiliza a mesma aba persistente.

---

## 1. Visão geral

O SmartShoppingList é uma aplicação web para criar listas de compras e informar itens a partir de links de anúncios. O fluxo principal é:

1. O usuário cola uma URL de anúncio no frontend.
2. O frontend envia a URL para `POST /api/extract`.
3. O backend valida a URL, busca a página (navegador renderizado ou HTML estático), extrai título, loja, preço, moeda e imagem e canonicaliza a URL.
4. O backend grava o produto extraído em `extracted_products` e registra a tentativa em `extractions`.
5. O frontend recebe o produto e o adiciona à lista selecionada como um item.
6. Se a extração falhar por login/captcha/bloqueio ou por ausência de preço, o frontend oferece preenchimento manual; se o servidor estiver indisponível, o app pode continuar em modo local com `localStorage`.

```text
┌─────────────────────────────┐
│ Frontend — React + TypeScript│
│ pages/App.tsx               │
│ components/ViewList.tsx     │
│ services/api/client.ts      │
└──────────────┬──────────────┘
               │ HTTP/JSON (CORS)
               ▼
┌─────────────────────────────┐
│ Backend — Node ESM/Express  │
│ src/app.ts                 │
│   ├─ /api/extract          │
│   │    ├─ extract.ts       │
│   │    │    ├─ browser.ts  │
│   │    │    ├─ fetch.ts    │
│   │    │    ├─ sites.ts    │
│   │    │    ├─ verification.ts
│   │    │    └─ price.ts    │
│   │    └─ db.ts            │
│   └─ /api/lists, /api/items│
└──────────────┬──────────────┘
               │ SQLite (node:sqlite)
               ▼
        db/SSL.db
```

Dois núcleos independentes, mas conectados por uma contrato HTTP JSON:

- **Backend**: API de extração e CRUD de listas/itens, com persistência SQLite e automação de navegador.
- **Frontend**: SPA React que consome a API quando possível e mantém um modo local/residual com `localStorage`.

O backend não é uma fonte de verdade para o frontend em modo local: em `mode === 'api'`, a API é a fonte; em `mode === 'local'`, o `localStorage` é a fonte. A troca de modo acontece quando uma chamada à API falha.

---

## 2. Stack, estrutura e execução

### 2.1 Tecnologias

| Camada | Tecnologia | Observação |
|---|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 | SPA sem roteador na implementação atual |
| Backend | Node.js ESM, Express 4, TypeScript verificado por `node --experimental-strip-types` | Node `>=22.5.0` por causa de `node:sqlite` |
| HTML parsing | Cheerio 1.2 | Parsing server-side de HTML |
| Navegador | Playwright 1.66 + Chromium | Navegador persistente para login/captcha |
| Banco | SQLite via `node:sqlite` (`DatabaseSync`) | Arquivo `db/SSL.db` por padrão |
| HTTP | `cors`, `express` | CORS aberto no desenvolvimento |

`zod` e `dotenv` constam nas dependências do backend, mas não são usados no fluxo atual; a validação é feita manualmente em `app.ts`. `react-router-dom` também consta no frontend, mas não há importação de roteador: a navegação entre listas é feita por estado em `App.tsx`.

### 2.2 Estrutura relevante

```text
SmartShoppingList/
├─ db/SSL.db                     # banco por padrão
├─ backend/
│  ├─ schema.sql                 # tabelas SQLite
│  ├─ server.ts                  # entrypoint; exporta app/createApp/startServer
│  ├─ types/types.ts             # tipos de extração/canonicalização
│  └─ src/
│     ├─ app.ts                  # rotas Express, validação, upsert, logs
│     ├─ extract.ts              # orquestração de extração e merge de candidatos
│     ├─ browser.ts              # navegador persistente e autenticação manual
│     ├─ fetch.ts                # fetch estático e fetch headless genérico
│     ├─ sites.ts                # adapters por mercado e canonicalização de URL
│     ├─ verification.ts         # classificação de produto/login/captcha/bloqueio
│     ├─ price.ts                # parse de preço, moeda e parcelamento
│     ├─ url.ts                  # validação/segurança de URL
│     ├─ canonical.ts            # adaptador para canonicalizeUrl
│     ├─ db.ts                   # SQLite, schema e operações CRUD/log
│     ├─ errors.ts               # ExtractionError (hoje pouco usado no fluxo)
│     └─ server.ts
├─ frontend/
│  ├─ package.json
│  └─ src/
│     ├─ pages/App.tsx           # estado global, modo API/local e CRUD
│     ├─ components/
│     │  ├─ ViewList.tsx         # formulário de link + extração + manual
│     │  ├─ ListItem.tsx         # linha de item
│     │  ├─ SelectionItem.tsx    # linha de lista com total
│     │  ├─ Button.tsx           # modal de criação de lista
│     │  └─ ProductImage.tsx     # imagem com fallback por iniciais
│     ├─ services/api/
│     │  ├─ client.ts            # fetch, ApiError, wrappers, outcome
│     │  ├─ types.ts             # contratos HTTP
│     │  └─ index.ts             # reexportações
│     ├─ lib/
│     │  ├─ extract.ts           # sugestão a partir da URL e store por host
│     │  ├─ storage.ts           # localStorage/seeds
│     │  └─ format.ts            # moeda/data/tempo/parse de preço manual
│     ├─ types/
│     │  ├─ types.ts             # domínio frontend
│     │  └─ props.ts             # props dos componentes
│     └─ data/seed.ts
└─ mockup/                       # protótipos visuais, não são código executável
```

### 2.3 Comandos e ambiente

Backend:

```bash
cd backend
npm install
npm install:browser          # baixa o Chromium usado pelo Playwright
npm start                    # node server.ts, porta 3001 por padrão
npm test                     # suíte node:test
npm run test:browser         # RUN_BROWSER_TESTS=1 npm test
```

Frontend:

```bash
cd frontend
npm install
npm run dev                  # http://localhost:5173
npm run build
npm run preview
```

Variáveis relevantes:

| Variável | Efeito |
|---|---|
| `PORT` / `HOST` | Porta/host do backend (padrão `3001` / `127.0.0.1`) |
| `DB_PATH` | Caminho do SQLite (padrão `db/SSL.db`) |
| `BROWSER_HEADLESS=1` ou `true` | Usa Chromium headless; padrão é navegador visível |
| `VITE_API_URL` | URL base da API no build do frontend (padrão `http://localhost:3001`) |

O backend sobe em `127.0.0.1` por padrão; para expor em outra máquina é necessário ajustar `HOST` (e reconsiderar CORS/autenticação).

---

## 3. Backend

### 3.1 Composição e ciclo de vida

`backend/server.ts` exporta `app` e `createApp` e chama `startServer()` somente quando executado diretamente. `startServer` usa `app.listen(port, host)` e imprime a URL.

`backend/src/app.ts` contém a aplicação Express:

- `createApp(options)` aceita `dbPath` e um `extract` injetável. Em produção/testes, o padrão é `createAuthenticatedExtractor()`.
- Aplica `cors()` e `express.json({ limit: '256kb' })`.
- Expõe `/health` e as rotas `/api/extract`, `/api/lists`, `/api/lists/:id`, `/api/lists/:listId/items`, `/api/items/:id`.
- Trata JSON inválido com 400 e erros inesperados com 500.
- Abre o banco no bootstrap via `openDatabase(dbPath)`; as funções de `db.ts` normalmente abrem e fecham uma conexão por operação. Não há pool de conexões; cada operação reabre/fecha uma conexão SQLite curta.

A injeção de `extract` é útil para testes: a rota pode receber um adapter que devolva `ExtractionResult`, um `ExtractedProduct` ou `null`. `normalizeExtractionResult` converte esses formatos para `ExtractionResult` e trata `null` como falha `no_price`.

### 3.2 API de extração

Rota: `POST /api/extract` com corpo `{ "url": "https://..." }`.

Fluxo:

1. Valida que `url` é string; caso contrário, `400` com `{ error }`.
2. Passa a URL por `safeHttpUrl`; URL inválida/sem protocolo permitido/credenciais/porta não padrão/IP privado retorna `422` com `{ error, url }`.
3. Chama o extractor injetado (por padrão, o extractor autenticado).
4. Normaliza o resultado.
5. Se não houver produto:
   - registra em `extractions` com `status='error'`;
   - responde `422` com `error`, `url`, `status`, `reason`, `finalUrl`, `canonicalUrl`, `site`, `requiresManual: true` e `warnings`.
6. Se houver produto:
   - canonicaliza `product.canonicalUrl ?? urlOriginal`;
   - descobre `site` e `sourceId` a partir da canonical;
   - procura `extracted_products` por `canonical_url` ou `url`;
   - atualiza a linha existente ou insere uma nova;
   - registra em `extractions` com `status='success'` e o resultado JSON;
   - responde `200` se existia, `201` se inseriu, com o produto e metadados (`url`, `finalUrl`, `canonicalUrl`, `site`, `sourceId`, `status: 'success'`, `requiresManual: false`, `warnings`).
7. Erro inesperado no handler responde `500` com `{ error: 'Erro interno ao extrair o produto.' }`.

`/api/extract` é idempotente no nível do produto: a mesma canonical URL atualiza o registro em vez de duplicar. Ela não expõe `extracted_products` nem `extractions` em um endpoint de leitura; essas tabelas são cache/log internos.

Motivos de falha e tradução HTTP:

| `reason` | Significado | HTTP |
|---|---|---|
| `invalid_url` | URL inválida ou bloqueada pela segurança | 422 |
| `fetch_failed` | Não foi possível carregar a URL | 422 |
| `no_price` | Página carregou, mas não houve preço utilizável | 422 |
| `blocked` | Bloqueio/captcha persistente | 422 |
| `browser_unavailable` | Navegador indisponível/falha no login | 422 |
| `login_required` | Exigiu login e a sessão continuou em tela de login | 422 |
| `captcha` | Exigiu captcha e não resolveu | 422 |

O frontend trata `422` como falha estruturada e tenta o preenchimento manual; `requiresManual` sinaliza que o usuário deve completar os campos.

### 3.3 Núcleo de extração — destaque

A abordagem atual é **híbrida e orientada a fallback**: tenta primeiro um navegador que renderiza JavaScript; se não houver preço utilizável, tenta o HTML estático; se houver desafio de login/captcha, tenta autenticar em uma sessão de navegador persistente. A ordem está em `extractWithFallback` (`backend/src/extract.ts`).

```text
URL de entrada
   │
   ▼
safeHttpUrl ── inválida ──► failed/invalid_url
   │ válida
   ▼
1) Navegador (persistente na API; headless em helpers diretos)
   ├─ página de produto → parse → success
   └─ sem preço/desafio
   ▼
2) HTML estático
   ├─ produto → success (fallback)
   └─ sem preço/desafio
   ▼
3) Há desafio? (login/captcha/bloqueio)
   ├─ sim → autenticar com navegador persistente (até 180s)
   │        ├─ resolve produto → success
   │        └─ continua desafiado → blocked/captcha/login_required/browser_unavailable
   └─ não → falha no_price/fetch_failed
   ▼
4) Canonicalização + upsert em extracted_products + log em extractions
```

Detalhes importantes:

- **Navegador primeiro**: a razão é que muitos anúncios renderizam preço com JavaScript e os seletores de HTML estático podem não conter o valor. O navegador também é necessário para fluxos de login/captcha.
- **HTML estático como fallback**: é mais simples e evita abrir navegador quando o HTML já traz JSON-LD/meta/preço. Na prática, a ordem da API é navegador → estático, não o contrário.
- **Aceite do estático antes de autenticar**: se o navegador cair em login/captcha, mas o fetch estático trouxer um preço utilizável, o fluxo pode retornar sucesso com o estático antes de tentar login. Isso evita abrir sessão manualmente quando há dados já disponíveis.
- **Sempre classificar a página**: `inspectHtml` roda `extractFromHtml` e também `classifyPage`/`isVerificationPage`/`looksLikeBlocked`. A classificação decide se o próximo passo é autenticar ou falhar; ela não substitui a leitura do preço.

#### 3.3.1 Fontes de leitura e precedência

`extractFromHtml` não escolhe uma fonte única: ela gera candidatos a partir de várias estratégias e depois funde eles em `mergeCandidates`.

| Fonte | Módulo | O que lê | Confiança típica |
|---|---|---|---|
| Adapter do mercado | `sites.ts` | Seletores específicos de Mercado Livre, Amazon, AliExpress e Shopee | 0.85 com preço; 0.45 sem |
| JSON-LD | `extract.ts` | `script[type="application/ld+json"]`, objetos `Product`/`Offer`, `@graph`, `mainEntity`, `offers`, etc. | 0.90 com imagem; 0.80 sem |
| Meta tags | `extract.ts` | `og:title`, `og:site_name`, `og:image`, `product:price:amount`, `og:price:amount`, `twitter:*`, `<title>` | 0.75 com preço; 0.40 sem |
| Seletores genéricos | `extract.ts` | `h1`, `[itemprop="name"]`, `.price`, `#price`, `[data-testid="price"]`, `img[src]`, etc. | 0.65 com preço; 0.35 sem |

Ordem dos candidatos: **adapter do site → JSON-LD → meta → seletores**. O merge usa `priced[0]` como candidato de preço; portanto, a precedência é a **ordem da lista**, não a confiança numérica. Se o adapter não trouxer preço, o JSON-LD pode ser o primeiro com preço e passar a ser usado.

Detalhes por fonte:

- **Adapter do site**: `detectSite` identifica Mercado Livre (`meli.la`, `mercadolivre.com(.br)`), Amazon (`amazon.com(.br)`, `co.jp`, `de`, `fr`, `it`, `es`, `in`, `co.uk`), AliExpress (`aliexpress.com`) e Shopee (`shopee.com(.br)`, `shopee.*`). Cada adapter lê título e preço com seletores próprios; os quatro hardcodam moeda `BRL`. A Amazon combina `.a-offscreen`, `.a-price-whole`/`.decimal`/`.fraction`; o Mercado Livre usa `.price-tag__price .price-tag__amount`; AliExpress e Shopee usam seletores de preço/título mais genéricos. Os adapters de AliExpress/Shopee são os mais frágeis na prática, pois dependem de markup/estado JavaScript que pode mudar.
- **JSON-LD**: `collectJsonLdObjects` percorre o JSON e variantes aninhadas (`@graph`, `mainEntity`, `item`, `offers`, `hasOfferCatalog`, `brand`, `seller`, `publisher`). `candidateFromProduct` procura a primeira oferta com preço/`lowPrice`, lê `name`, imagem (`image`/`imageUrl`/`offer.image`), marca/vendedor/manufacturer/provider e moeda (`priceCurrency`/`currency`). Sem oferta com preço, não gera candidato.
- **Meta**: `firstMeta` procura `meta[property]`/`meta[name]`; preço vem de `product:price:amount`, `og:price:amount` ou `twitter:data1`; moeda de `product:price:currency`/`og:price:currency`, com fallback `BRL`. Se não houver título nem preço, retorna `null`.
- **Seletores**: títulos em `h1`, `[itemprop="name"]`, `[itemprop="headline"]`, `[itemprop="productName"]` e `h2`; loja em `[itemprop="brand"]`, `[itemprop="seller"]`, `.store`, `[data-testid="store"]`; preço em `[itemprop="price"]`, `[itemprop="priceAmount"]`, `.price`, `#price`, `[data-testid="price"]`, `[data-testid="price-value"]`; imagem em `og:image`/`twitter:image`, `img[src]` e `link[rel="image_src"]`.

Depois de montar os candidatos, `extractFromHtml` sobrescreve a loja com o nome derivado do **host** (`storeFromUrl`) quando a URL é de um mercado conhecido. Isso evita que um campo “Marca: PNY” ou um `og:site_name` incorreto vire “loja” na lista.

#### 3.3.2 Merge e semântica do resultado

`mergeCandidates` exige ao menos um candidato com preço e um com título. Regras:

- preço/currency/moeda vêm do candidato de preço (`priced[0]`);
- título vem do candidato de preço se tiver título; caso contrário, do primeiro candidato com título;
- imagem vem do candidato de título e, se ausente, do candidato de preço;
- `source` fica com a fonte do preço ou com `${fonte do preço}+${fonte do título}` quando vieram de fontes diferentes;
- `confidence` é o máximo entre os candidatos;
- avisos são deduplicados e unidos;
- se houver preços distintos (incluindo moeda), adiciona “Múltiplos preços distintos encontrados; confirme o preço escolhido.”;
- se título e preço vieram de fontes diferentes, adiciona “Título e preço vieram de fontes diferentes.”.

O resultado final é um `ExtractedProduct` com `title`, `store`, `price`, `currency`, `imageUrl?`, `source`, `confidence`, `warnings`, e opcionalmente `finalUrl`, `canonicalUrl`, `site`. A UI usa `title`, `store`, `price`, `imageUrl` e avisos; o backend usa `source`/`confidence` para log/cache.

#### 3.3.3 Fetch, navegador e autenticação

`backend/src/fetch.ts`:

- `fetchStaticHtml`: `fetch` com `redirect: 'manual'`, até 5 redirecionamentos, timeout de 15 s, headers de navegador e aceite de `text/html`/`application/xhtml+xml`. Redirecionamento para outro esquema HTTP(S) é seguido; resposta não-HTML ou HTTP não-ok gera erro.
- `fetchWithBrowser`: Chromium headless, contexto com `pt-BR`, `America/Sao_Paulo`, viewport 1366×900, navegação `domcontentloaded` com 30 s, espera até 8 s por JSON-LD/seletor de preço e 300 ms extras, depois `page.content()`. É um navegador descartável, criado a cada chamada.

`backend/src/browser.ts`:

- `createBrowserSession` abre um Chromium persistente com perfil em `~/.smart-shopping-list/browser-profile` (ou `userDataDir` customizado), visível por padrão; `BROWSER_HEADLESS=1/true` força headless. O perfil preserva cookies/sessão.
- `fetchWithPersistentBrowser` reutiliza a aba já aberta. Se a aba estiver na mesma origem em tela de login/captcha/bloqueio, não a redireciona para o produto (isso pode ser interpretado como acesso novo e dispare o anti-bot); caso contrário, navega e espera até 8 s por preço. A aba não é fechada.
- `fetchAuthenticated` é o loop de autenticação manual: navega até 30 s, mantém a aba na frente, observa a cada 500 ms e aguarda até 180 s para aparecer um produto. Se ficar em captcha, aguarda até 120 s (renovando o prazo em telas de login); se continuar bloqueado, retorna `blocked`; se continuar em login, retorna `requires_login`; se a sessão fechar, tenta recriar o contexto. Não cria uma aba nova para login/captcha — reutiliza a mesma, justamente para preservar o contexto anti-bot.
- `createAuthenticatedExtractor` mantém uma sessão por processo, recria o navegador se ele fechar e injeta `fetchHtml` (estático) e `browserFetch` (persistente) no `extractWithFallback`. O `authenticate` padrão chama `fetchAuthenticated`.

Consequência operacional: o login/captcha é manual e exige um navegador visível (ou headless apenas se o ambiente permitir resolver sem intervenção). O fluxo não faz automação de credenciais nem roda um bot de captcha. Em headless, o esperado é que o site não peça intervenção; se pedir, a extração termina em `requires_login`/`captcha`.

#### 3.3.4 Classificação de página

`backend/src/verification.ts` classifica HTML/final URL em `product`, `login`, `captcha`, `blocked` ou `unknown`, usando heurísticas de:

- caminho (`/login`, `/signin`, `/session`, `/autenticacao`, `/entrar`, `/verificacao`, `/account-verification`, `/captcha`, `/challenge`, etc.);
- texto (sem `<script>`/`<style>`/tags, com whitespace normalizado): “faça login”, “confirme sua conta”, “verifique você não é um robô”, “just a moment”, “acesso negado”, “too many requests”, etc.;
- marcação: formulários de login, `iframe`/`div` com captcha/recaptcha/hcaptcha/turnstile, parâmetros `recaptcha`, `hcaptcha`, `turnstile`, `scene=crawler_item`, etc.

A precedência prática é: captcha (sem formulário de login) → login/verificação → bloqueio → unknown. `looksLikeChallengePage` une captcha + verificação + texto de desafio e é usada para decidir se vale autenticar. A detecção é heurística e pode gerar falso positivo/negativo; ela não substitui validação semântica do conteúdo. Uma página de desafio que contenha um número “preço” qualquer pode ser interpretada como produto pelo parser; a classificação ajuda a escolher o próximo passo, mas não é um filtro absoluto antes de `extractFromHtml`.

#### 3.3.5 Preço, moeda e parcelamento

`backend/src/price.ts`:

- Detecta moeda pelo texto (`R$`, `US$`, `BRL`, `USD`, `EUR`, `GBP`, `€`, `£`, `¥`) ou usa a moeda fornecida; fallback `BRL`.
- Normaliza separadores: `1.234,56`, `1,234.56`, `1234.56`, `1,234` e variantes; trata grupos de três dígitos como milhar quando o padrão indica.
- Extrai o primeiro token numérico válido, ignorando valores negativos e textos sem número.
- Entende parcelamento no início (`12x de R$ 100,00`) e no meio do texto (`12x de ...`), escolhendo o valor após o “x de”; se houver múltiplos tokens e um “Nx” inicial, usa o token depois.
- Retorna `number` em unidades da moeda (ex.: `129.9`), não string formatada.

No backend, `parsePrice` é usado por adapters, JSON-LD, meta e seletores. Na API, `parsePriceInput` aceita número ou string e exige valor `> 0`. No frontend, o parse manual é mais simples (`lib/format.ts`) e só entende vírgula/ ponto como separadores; não replica toda a lógica de parcelamento/moeda do backend.

#### 3.3.6 Canonicalização e segurança de URL

`backend/src/sites.ts`:

- `detectSite` identifica o mercado pelo host.
- `extractSiteId` extrai IDs: `MLB...` no Mercado Livre, ASIN em `/dp/...`, `/gp/product/...` ou parâmetro `asin` na Amazon, `/item/<id>.html` ou `itemId` no AliExpress, e `/i.<id>.<shop>` / `item_id`+`shop_id` na Shopee.
- `canonicalizeUrl` remove parâmetros de rastreamento (lista explícita de parâmetros e prefixo `utm_`) e devolve URL canônica, site e sourceId. A canonical URL pode ainda conter parâmetros não rastreados; ela é usada para dedupe/upsert, não como URL original.
- `storeFromUrl` deriva a loja do host, evitando depender de texto da página.

`backend/src/url.ts` (`safeHttpUrl`):

- aceita apenas `http:`/`https:`;
- rejeita usuário/senha embutidos;
- rejeita portas diferentes de 80/443;
- rejeita `localhost`, `.localhost`, `.local`, `.internal`, `.home.arpa`, `metadata.google.internal` e IPs privados/loopback/link-local/CGNAT/multicast, incluindo IPv4-mapped IPv6;
- não é um proxy SSRF completo: não faz resolução DNS com pinning nem verifica o IP após redirecionamentos de forma tão rígida quanto um sandbox dedicado. Para uso público, adicione autenticação/autorização e, se necessário, egress controlado.

O fetch estático segue redirecionamentos manualmente e não valida novamente o alvo de cada salto com `safeHttpUrl` além de exigir HTTP(S). Isso é uma limitação de hardening: a validação inicial é no URL de entrada.

### 3.4 Banco de dados

`backend/schema.sql` define quatro tabelas:

| Tabela | Finalidade | Observações |
|---|---|---|
| `extracted_products` | Cache de produtos extraídos | `url` UNIQUE; `canonical_url`, `site`, `source_id`, `source`, `confidence`, `warnings` (JSON), preço/currency, imagem, timestamps |
| `lists` | Listas do usuário | `id` text PK, `title`, `image_url`, timestamps |
| `items` | Itens de uma lista | `list_id` FK com `ON DELETE CASCADE`; `url` UNIQUE global; preço/currency/imagem/link |
| `extractions` | Histórico/log de extrações | URL, resultado JSON, source, confidence, status (`success`/`error`), erro, timestamp |

Relacionamentos: `items.list_id → lists.id` com cascade; `extracted_products` e `extractions` não têm FK para listas/itens — são independentes. Ou seja, extrair um produto não cria item em lista; o frontend faz esse passo após receber o produto. `extracted_products.url` é único e `items.url` também é único globalmente.

`backend/src/db.ts`:

- usa `DatabaseSync` de `node:sqlite`, `PRAGMA foreign_keys = ON` e `busy_timeout = 5000`;
- carrega `schema.sql` e garante colunas legadas em `extracted_products` (`canonical_url`, `site`, `source_id`) com `ALTER TABLE ... ADD COLUMN` e índice, para migração de bancos antigos;
- `:memory:` é compartilhado por um mapa singleton (útil em testes);
- funil CRUD: `getAllLists`, `getList`, `createList`, `updateList`, `deleteList`, `getItemsByList`, `getItem`, `createItem`, `updateItem`, `deleteItem`, `logExtraction`;
- registros são convertidos de snake_case para camelCase na fronteira; `items` preserva `listId`, `currency`, `imageUrl`, `url`;
- `createItem` verifica a existência da lista e lança erro se não existir; o endpoint converte erro em 404.

Cuidado: como `items.url` é UNIQUE global, o mesmo link não pode existir em duas listas. Se o `INSERT` violar a unicidade, o `catch` do `POST /api/lists/:listId/items` responde 404 “Lista não encontrada.”, o que é uma mensagem enganosa. É um ponto de correção candidato (verificar `SQLITE_CONSTRAINT_UNIQUE` e responder conflito/409 ou permitir repetir).

### 3.5 Erros, testes e estado do backend

- `ExtractionError`/`extractionError` em `errors.ts` são utilitários de erro com status/warnings, mas o fluxo atual não os lança; o extractor devolve `ExtractionResult` estruturado. O handler trata exceções com 500.
- A suíte `node:test` tem **60 testes, 57 passando e 3 skipped** por padrão. Os skipped são fluxos de navegador/manual (login no navegador, reuso de página em login e fallback JS-injected), habilitados com `npm run test:browser`. Os testes usam fixtures sintéticos e adapters, não páginas reais; a cobertura de sites reais/variações de markup é limitada.
- O backend não tem teste de build TypeScript separado no `package.json`; `npm test` executa com stripping de tipos. O frontend passa em `npm run build` (`tsc -b` + Vite).

---

## 4. Frontend

### 4.1 Bootstrap, stack e navegação

`frontend/src/main.tsx` renderiza `<App />` dentro de `StrictMode`. Não há rotas: `App.tsx` mantém a lista selecionada em estado e renderiza `ViewList` para a lista atual. `react-router-dom` está nas dependências mas não é usado. A UI é uma única tela com barra lateral de listas e painel principal.

Stack: React 19, TypeScript, Vite 8, Tailwind CSS 4 (via `@tailwindcss/vite`), ESLint/TypeScript. O build roda `tsc -b && vite build` e passa no ambiente atual.

### 4.2 Estado e fluxo do App

`App.tsx`:

- Estado: `lists: ShoppingList[]`, `selectedId`, `mode: 'local' | 'api'`.
- Inicialização: `loadLists()` lê `localStorage` (`smartshoppinglist:lists:v1`) ou seeds; em seguida tenta `apiLists.list(true)`.
  - Se a API responde, mapeia `ApiList` → `ShoppingList`, define `mode='api'` e seleciona a lista atual se ainda existir, senão a primeira.
  - Se falhar, mantém as listas locais e `mode='local'`.
- Efeito de persistência: salva em `localStorage` apenas quando `mode === 'local'`. Em modo API, o servidor é a fonte; não há escrita local de listas.
- Criar lista: em API, `POST /api/lists`, prepara a lista nova e seleciona; em falha, muda para local e cria localmente.
- Adicionar item: em API, `POST /api/lists/:listId/items`, append na lista; em falha, muda para local e adiciona localmente. A chamada de extração acontece antes, em `ViewList`.
- Remover item/lista: tenta DELETE na API; em qualquer caso atualiza o estado local (otimista). Se a API falhar, muda para local. Em modo API, a remoção local é apenas espelhamento; a remoção real foi na API quando bem-sucedida.
- Conversões `toShoppingItem`/`toShoppingList` mapeiam `listId`/`imageUrl`/`url` para o domínio frontend e omitem campos nulos quando apropriado.

O `localStorage` é uma cache/fallback, não uma segunda fonte de verdade em modo API. Seeds aparecem só quando não há dados no `localStorage` (ou falha de leitura); não são mescladas com a API.

### 4.3 Fluxo de extração na UI (`ViewList.tsx`)

`ViewList` recebe a lista e callbacks `onAddItem`/`onRemoveItem`. State local: URL digitada, item manual em rascunho, `busy`, `error` e `outcome` (resultado da extração).

Fluxo do formulário de link:

1. Usuário envia a URL; `extractProductOutcome(url)` chama `POST /api/extract`.
2. Sucesso: chama `onAddItem(list.id, { title, store, price, imageUrl, url })`, limpa formulário/outcome. O backend adiciona o item (ou o modo local adiciona).
3. `requires_login`: define erro e outcome, exibe mensagem “Faça login para continuar.” e um link para `finalUrl` (página de verificação). A UI explica que, depois de logar na janela do navegador, a próxima tentativa reutiliza a sessão; se não retomar, o usuário deve adicionar o link novamente.
4. Outra falha (`failed`, `blocked`, captcha, indisponibilidade): abre o formulário manual pré-preenchido com `suggestFromUrl(link)` (título a partir do último segmento do caminho, com `-`/`_` → espaços; loja a partir do host) e mensagem “Não foi possível extrair… Preencha os campos manualmente.”
5. Exceção de rede: idem, com mensagem de falha de extração.

O formulário manual tem título, loja e preço (R$). `handleManualSubmit` valida título e preço com `parsePrice` do frontend, chama `onAddItem` sem imagem (não há campo de imagem no manual) e limpa o estado. O total da lista é calculado a partir de `list.items` com `formatBRL`.

A UI distingue `success`, `requires_login` e `failed` via `ApiExtractionOutcome`; `extractProductOutcome` é a função usada. A versão antiga `extractProduct` (que engole 422 e devolve `null`) permanece no client, mas não é o caminho da tela.

### 4.4 Componentes

| Componente | Responsabilidade |
|---|---|
| `ViewList` | Cabeçalho da lista, lista de itens, total, formulário de link, estado de extração/login, formulário manual |
| `ListItem` | Linha de item: imagem, título linkado (se houver URL), loja (derivada do URL se possível), preço, tempo de atualização, botão remover |
| `SelectionItem` | Linha de lista na sidebar: imagem opcional, título, total calculado, seleção, remoção |
| `Button` | Botão “+” que abre formulário para criar lista; valida título e chama `action` assíncrona |
| `ProductImage` | `<img>` com lazy loading; em ausência/falha, mostra iniciais do alt em fallback |

Detalhes relevantes:

- `ListItem` prefere a loja derivada do URL (`storeFromUrl`) quando o item tem URL; isso mantém consistência com o mercado do link e com itens antigos. Sem URL reconhecível, usa `item.store`.
- `SelectionItem` calcula total localmente a partir dos itens; não depende de total vindo da API (o backend não devolve total de lista).
- `ProductImage` guarda `failedSrc` para não repetir tentativa de imagem quebrada; o fallback é acessível como `aria-hidden` e usa iniciais.
- `Button` é um controle modal simplificado, não um diálogo nativo; erro de criação é exibido no formulário.

### 4.5 Cliente API e tipos

`frontend/src/services/api/client.ts`:

- `BASE_URL` de `VITE_API_URL` ou `http://localhost:3001`;
- `request` faz `fetch` com `Content-Type: application/json`, lê texto, tenta JSON e lança `ApiError(message, status, payload)` em erro HTTP;
- `apiLists`: `list(includeItems)`, `create(title)`, `remove(id)`;
- `apiItems`: `add(listId, input)`, `remove(listId, itemId)`;
- `extractProduct` (wrapper antigo) chama `/api/extract` e devolve `null` em 422;
- `extractProductOutcome` chama a mesma rota e normaliza para `success` (com produto/finalUrl), `requires_login` (mensagem/finalUrl/warnings) ou `failed` (mensagem/finalUrl/warnings), incluindo falhas de rede e payloads de 422.

`services/api/types.ts` define `ApiItem`, `ApiList` (com `items`), `ApiItemInput`, `ApiExtractResult`, `ApiExtractFailure`, `ApiExtractionOutcome` e `ApiError`. O domínio frontend (`types/types.ts`) tem `ShoppingList`, `ShoppingItem`, `NewItemInput`, `ExtractedProduct` e `ProductSuggestion`; há sobreposição/versões antigas entre os contratos. O mapeamento explícito em `App.tsx` é a tradução entre eles.

### 4.6 Bibliotecas locais e seeds

- `lib/storage.ts`: chave `smartshoppinglist:lists:v1`; `loadLists` valida array e campos mínimos, volta para seeds em JSON inválido; `saveLists` é tolerante a quota/modo privado; `createId` usa `crypto.randomUUID` com fallback.
- `lib/extract.ts`: `storeFromUrl` mapeia hosts para nomes de loja; `suggestFromUrl` extrai título do último segmento e loja do host; `extractProduct` é wrapper antigo; `isExtractionConfigured` sempre retorna `true`.
- `lib/format.ts`: `formatBRL` (pt-BR, 2 casas), `formatDate`, `formatRelativeTime` e `parsePrice` manual (remove caracteres, troca vírgula por ponto; não lida com moeda/parcelamento).
- `data/seed.ts`: duas listas de exemplo com itens fictícios; usadas na primeira execução sem dados locais.

### 4.7 Build e execução

```bash
cd frontend
npm run dev      # Vite, padrão 5173
npm run build    # tsc -b + vite build (passa)
npm run preview
```

Para usar o backend, defina `VITE_API_URL` (por exemplo `http://localhost:3001`) antes do dev/build. Sem ela, o cliente usa `http://localhost:3001`; se o backend não estiver no ar, o app cai para modo local.

---

## 5. Integração front→back e contratos

### 5.1 Fluxo completo

```text
1. User cola URL em ViewList
2. ViewList → extractProductOutcome(url)
3. POST /api/extract {url}
4. Backend: safeHttpUrl → extractor (browser → static → auth) → parse → canonical → upsert/log
5. 200/201: {title, store, price, currency, imageUrl?, source, confidence, warnings,
             url, finalUrl, canonicalUrl, site, sourceId, status:"success", requiresManual:false}
   ViewList adiciona item via POST /api/lists/:id/items
6. 422: {error, url, status, reason, finalUrl, canonicalUrl, site,
         requiresManual:true, warnings}
   ViewList abre formulário manual (ou exibe link de login)
7. Manual submit → POST /api/lists/:id/items {title, store, price, url?}
```

O backend não aceita “extrair e adicionar à lista” em uma única chamada: extração e inclusão são duas operações. Isso permite reusar o produto em várias listas e manter a lógica de lista no frontend/CRUD. O custo é duas idas à rede e a possibilidade de a extração ser reexecutada se o item já existir/reaperturar.

### 5.2 Contrato de extração (resumo)

Sucesso:

```json
{
  "title": "Cafeteira",
  "store": "Mercado Livre",
  "price": 129.9,
  "currency": "BRL",
  "imageUrl": "https://.../foto.jpg",
  "source": "mercadolivre",
  "confidence": 0.85,
  "warnings": [],
  "url": "https://.../...",
  "finalUrl": "https://.../...",
  "canonicalUrl": "https://.../...",
  "site": "mercadolivre",
  "sourceId": "MLB123456",
  "status": "success",
  "requiresManual": false
}
```

Falha:

```json
{
  "error": "Faça login na plataforma para continuar...",
  "url": "https://...",
  "status": "requires_login",
  "reason": "login_required",
  "finalUrl": "https://.../login",
  "canonicalUrl": "https://.../...",
  "site": "mercadolivre",
  "requiresManual": true,
  "warnings": ["..."]
}
```

O frontend usa `error` para mensagem, `requires_login`/`reason` para destinar a UX, `finalUrl` para link de verificação e `warnings` para contexto. `ApiExtractFailure` declara `status?`, `reason?`, `error`, `finalUrl?`, `requiresManual?`, `warnings?`.

### 5.3 CRUD

| Método/rota | Uso | Respostas principais |
|---|---|---|
| `GET /api/lists?include=items` | Lista todas, com/sem itens | `200` array de listas |
| `POST /api/lists` | Criar lista (`title`, opcional `imageUrl`) | `201` lista com `items: []` |
| `GET /api/lists/:id` | Detalhe com itens | `200` lista+itens; `404` |
| `PATCH /api/lists/:id` | Atualizar título/imagem (parcial) | `200` lista+itens; `400`/`404` |
| `DELETE /api/lists/:id` | Excluir lista (cascade itens) | `204`; `404` |
| `GET /api/lists/:listId/items` | Itens da lista | `200` array; `404` |
| `POST /api/lists/:listId/items` | Criar item (`title`, `store`, `price`, `currency?`, `imageUrl?`, `url?`) | `201` item; `400`/`404` |
| `GET /api/items/:id` | Detalhe do item | `200` item; `404` |
| `PATCH /api/items/:id` | Atualizar campos permitidos (parcial) | `200` item; `400`/`404` |
| `DELETE /api/items/:id` | Excluir item | `204`; `404` |

Validação: título de lista/item até 200 caracteres; URL de imagem/link passa por `safeHttpUrl` (ou é `null`); preço é numérico/parseável e `> 0`; moeda `AAA` em maiúsculas; atualizações parciais só alteram campos presentes. `PATCH /api/items/:id` não aceita `listId`, portanto não há movimentação de item entre listas.

---

## 6. Decisões de arquitetura, limitações e pontos de atenção

### 6.1 Por que navegador primeiro e HTML estático como fallback

- Preços modernos costumam ser injetados por JavaScript; o HTML cru pode não conter o valor final.
- O navegador também é o único jeito realista de resolver login/captcha e manter sessão.
- O HTML estático é mais leve e útil como fallback e para sites que já emitem JSON-LD/meta.
- A ordem navegador → estático é explícita em `extractWithFallback`; a documentação antiga que sugere estático primeiro não reflete o código atual.

### 6.2 Navegador persistente e login manual

- O perfil persistente preserva cookies/sessão entre requisições, permitindo que o usuário faça login uma vez e a próxima extração reaproveite a aba.
- A aba é reutilizada, não recriada, para evitar que o anti-bot trate a abertura nova como acesso diferente.
- O padrão é visível; headless é opcional via `BROWSER_HEADLESS`. Isso é um trade-off: funciona para login humano, mas não é escalável para muitos usuários em paralelo e depende de um ambiente gráfico/Chrome instalado.
- Não há autenticação de usuário da aplicação: qualquer um que acesse a API pode criar/listar/excluir listas e acionar extração. Em produção, coloque atrás de auth/reverse proxy e restrinja CORS.

### 6.3 Limitações técnicas

- **Sites e seletores**: AliExpress/Shopee são os mais frágeis; mudanças de markup/estado JS quebram extração. O adapter é hardcoded por host e não há detecção de mudança automática.
- **Moeda**: adapters hardcodam `BRL`; JSON-LD/meta podem informar outra moeda, mas se o adapter vencer a precedência, um preço em outra moeda pode ser rotulado BRL. Não há conversão de moeda.
- **Preço**: `parsePrice` é tolerante, mas não é um interpretador completo de markdown/promocões; pode escolher o primeiro token ou o valor após “Nx” conforme a heurística. Múltiplos preços geram aviso, mas o merge ainda escolhe o primeiro.
- **Canonicalização**: remove parâmetros de rastreamento conhecidos, mas pode não consolidar todas as formas de URL (ex.: parâmetros de tracking não listados, redirecionamentos, parâmetros de idioma/região). A canonical URL é chave de upsert, não garantia de identidade perfeita.
- **SSRF**: `safeHttpUrl` bloqueia nomes/IPs privados conhecidos, mas não é uma sandbox de egress completa; redirecionamentos e DNS podem ser vetores adicionais. Não há autenticação/nível de acesso na API.
- **SQLite**: um arquivo por processo, sem pool; operações abrem/fecham conexão. `items.url` UNIQUE global impede reuso de link entre listas e mapeia conflito para 404 enganoso. Não há WAL configurada explicitamente (apenas `busy_timeout`/`foreign_keys`).
- **Frontend**: sem roteador, sem testes automatizados no package.json e com tipos duplicados/legados (`frontend/src/types/types.ts`, `services/api/types.ts`, `backend/types/types.ts`). `react-router-dom`, `zod` e `dotenv` estão declarados sem uso no fluxo atual. O `localStorage` pode divergir da API se o usuário trocar de modo/dispositivo; em modo API, dados locais antigos não são migrados automaticamente.
- **Logs/monitoramento**: `extractions` é um log simples, sem rota de leitura, retenção ou métricas; erros de extração vão para o log do servidor em alguns pontos e para a tabela em outros. Não há observabilidade estruturada.
- **Documentação**: READMEs antigos descrevem backend inexistente e estrutura de componentes que não existe mais; este documento deve ser mantido sincronizado com o código.

### 6.4 Se fosse evoluir

- Unificar contratos de domínio/HTTP e remover tipos duplicados.
- Tornar o parse de preço compartilhado ou definir claramente a fronteira frontend/backend.
- Adicionar testes com fixtures reais versionadas e, se possível, e2e do fluxo de login/captcha.
- Trocar `items.url` UNIQUE por uma política explícita (por exemplo, permitir repetitivo ou unique por lista) e mapear conflito para 409.
- Adicionar autenticação/autorização, restrição de CORS, rate limiting e validação de egress/DNS.
- Considerar fila/cache para extrações e limites de concorrência do navegador; hoje existe uma sessão única por processo, compartilhada por requisições concorrentes, sem fila/lock explícito, o que pode gerar corrida na aba.
- Semiperfilizar a extração: medir latência por site, taxa de sucesso, motivos de falha e custo de navegador.

---

## 7. Resumo executivo

- **Backend**: Express com API de extração e CRUD SQLite; extração híbrida (navegador persistente → HTML estático → autenticação manual) com parsing por adapter/JSON-LD/meta/seletores e merge; canonicalização e cache em `extracted_products`; log em `extractions`.
- **Frontend**: React SPA com estado local de listas, modo API/local, extração via `POST /api/extract`, fallback manual e persistência `localStorage`; componentes pequenos e sem roteador.
- **Extração**: a chave é a combinação de navegador persistente (para JS/login/captcha) e parsing multiplo com precedência por ordem de fontes; a robustez atual vem de fallbacks e classificação de desafios, mas ainda depende de markup estável e de intervenção humana em login/captcha.
- **Estado**: backend testado (60 testes; 3 skipped de browser), frontend builda; pontos de atenção incluem fragilidade de seletores, moeda hardcode BRL, unique global de item URL, falta de auth e documentação antiga.