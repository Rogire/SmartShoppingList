# SmartShoppingList
SmartShoppingList is a web interface for creating shopping list that can infer prices from the ad URL. 

## Price extraction

The extraction flow uses the headless browser as the default method and the static HTML fetch as its fallback. The browser renders JavaScript-driven prices; if it returns no usable price, the static HTML is fetched. The same order is used for every supported marketplace (Mercado Livre, Amazon, AliExpress and Shopee).

The extractor can be restricted to static HTML with `{ useBrowser: false }` (mainly useful for tests or environments where the browser is unavailable).

When the browser is blocked by a login, the extractor opens the original URL in a new tab of a visible Chromium session with a persistent profile and waits for the user to authenticate. After login it extracts the product from that tab; this step requires a non-headless browser.
