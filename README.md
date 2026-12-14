# SignalSutra Guide

Installable PWA: static files only (index.html, privacy.html, manifest.webmanifest, sw.js, icons/). Data: Binance public market data, fetched by the visitor's browser. Educational tool, not financial advice. Not affiliated with Binance.

## Tests

The pure engine and view-model functions are extracted from `index.html` and tested in plain Node (22+), no dependencies:

```
node --test
```

- `tests/regression.test.js` proves `analyse` / `planCore` outputs and the protected calculation, alert and AI-request source are identical to base commit `eee5880` on fixed synthetic candles (`tests/fixtures/baseline-eee5880.json`, regenerate with `node tests/make-baseline.js`).
- `tests/explain.test.js` covers the read-only card model and plain-English explanation.
- `tests/sizing.test.js` covers the Release 2 client-side math: position size (risk amount, quantity, position value, margin with leverage, R-multiple targets, warnings), risk:reward bar, journal R-multiples and stats, daily loss guard, CSV export and setup ordering/filters.
- `tests/ai-request.test.js` checks the AI quick-check request shape with a mocked `fetch` (the worker is never called).

## Features (Release 2)

- **Setup Finder**: coins inside a valid zone (same rows as the Position Builder), optionally coins within 2% of their zone, sorted by MTF alignment / fresh / score, with Long/Short, Fresh only, MTF 2/3+, Near zone and Watchlist filters. Live indicator shows stream status and last update time.
- **One-page setup summary** (tap a setup): structure scores, zone, stop, MTF, targets, live volume pace, levels, invalidation, recent alerts and the existing AI block, all read from what the engine already computed.
- **Live chart**: candlesticks from the same Binance data with zone, stop and targets drawn as lines; the forming candle follows the existing live stream. Uses TradingView Lightweight Charts™ v4.2.3, vendored in `vendor/lightweight-charts/` (Apache-2.0, license included, no CDN).
- **Position size calculator**: capital, risk % (default 1%), entry (follows live price by default), stop (prefilled from the setup), optional leverage.
- **Watchlist**, **trade journal** (R-multiples, CSV export) and **daily loss guard**: stored in this browser's localStorage only.

The calculation engine, alerts, live stream, MTF logic and the AI quick-check integration are unchanged (enforced by `tests/regression.test.js`).

## Release 3: professional client view

- **Clean main screen**: only the Setup Finder entries (coin, direction, entry zone, stop, targets, live price, MTF and score chips). Tap a setup for the live chart and position size calculator.
- Hidden from the main view (code and engine kept, presentation only): help/glossary text, momentum lists, Position Builder list (its rows still feed the Setup Finder and the AI quick check), AI research desk, alerts settings, trade journal, social links. Footer is one line with the disclaimer, privacy link and Lightweight Charts attribution.
- **Setup assistant chat** (floating "Ask" button): answers from the app's own scan data and a built-in FAQ (entry zone, stop, targets, R, sizing, MTF, leverage). For a coin inside a valid zone it runs the existing AI quick check (same `aiRunQuick` request, worker unchanged) and shows the result conversationally, marked unverified. It never invents prices and every answer carries the educational disclaimer.
- The existing worker only supports `POST /quick-check` with a zone event, so the chat is not a free-form AI chat. A true free-form chat would need a new endpoint (for example `/chat`) on a worker that takes a message plus app context, with its own rate limit and guardrails.

## Release 4: market-terminal UI (presentation layer only)
- Mobile-first layout (390x844) with a dark, high-contrast palette, a compact top bar (app name, market search, live indicator with last-update time) and a bottom nav: Markets / Setups / Ask (Release 5: Markets / Paper / Ask).
- **Markets**: every scanned pair with last price, colored 24h change and 24h quote volume; tabs All / Setups / Favorites (favorites are the existing watchlist, stored in this browser); sort by volume, 24h change or structure score (tap again to flip direction).
- **Pair screen**: big price, 24h change, 24h high/low/volume, and a candlestick + volume chart (vendored Lightweight Charts) with 15m / 1h / 4h / 1D tabs. The coin's existing setup is drawn on the chart as labelled lines and a band: Entry zone, Stop, T1, T2, T3, copied from the scanner's outputs for the scan timeframe (never recalculated). Below: setup summary, position size calculator (same psCalc arithmetic), and "Ask" which opens the existing chat prefilled for that coin.
- **Setups**: the existing Release 3 Setup Finder view (scan timeframe, filters, setup cards, setup sheet with journal), unchanged.
- Data: Binance public market data only (24hr ticker for 24h stats, REST klines for the chart timeframe, one public kline WebSocket for the open pair). No keys, no paid feeds, no CDNs, no order buttons.
- The engine, alerts, live stream, MTF and AI request code are byte-identical to the base commit (tests/regression.test.js, tests/ai-request.test.js). Service worker cache: `signalsutra-shell-r4-binance-ui-v1`.
- Educational tool. Not financial advice. Not affiliated with Binance.

## Release 5: setups-only Markets, chart-level targets, Paper trading and Backtest

- **Markets shows only setups**: coins in a zone or near one (e.g. "Long 1.8% away"), sorted by score by default (Volume / 24h change still available). Each row has a one-line read and a Strong / Medium / Weak tag. Low-quality setups (R:R after fees under 1.5, or a failed risk check) are hidden until you tap **Show low quality**; ★ Favorites is a small filter. Search still finds any scanned pair. Empty state: "No setups right now. Scanner checks again on next refresh." The older Setup Finder is under **Scanner & filters**.
- **Chart-level targets (new `ta*` layer, read-only)**: stop = the engine's own stop (zone edge + max(0.3% price, 0.5×ATR), from `planCore`). T1–T3 = the next unbroken swing highs / equal highs (lows for shorts) beyond the zone, at least 0.5×ATR from the zone middle and from each other, topped up with ATR extensions (2×, 3×, 4.5×…) labelled "ATR extension". R:R = reward ÷ risk from the zone middle to the stop, also shown after estimated fees + slippage. Used on the pair chart, setup card, ticket, auto-close and backtest. The older setup sheet still shows the fixed-% ladder with a note.
- **Setup read** on the pair screen: insight card (strength, side, entry zone, stop, T1 with R:R, one-line reason), "Why this setup" bullets, and a tap-to-open strength meter showing exactly what went into it. "Auto read from chart data, not AI and not advice." The existing "Ask about COIN" chat button is unchanged.
- **Risk checks** (free public Binance endpoints, each shows "unavailable" when blocked): BTC regime 1h/4h (EMA50/200), coin 4h/1D trend, R:R after fees, spread & depth within ±1% vs planned size, 24h volume vs 30-day average, ATR volatility, futures funding / open interest (fapi, often geo-blocked), data freshness, listing age, stop placement (≥1×ATR, not at equal lows/highs or a round number).
- **Paper page** (Markets / Paper / Ask): "Paper trading: virtual money, no real orders." $10,000 editable virtual balance with reset, stored only in this browser (localStorage `signalsutra-r5-paper-v1`). "Paper trade this setup" opens a ticket prefilled from the setup and sized at 1% risk with the existing `psCalc`; fill now or limit; a pre-trade checklist must be ticked. Optional 50% scale-out at T1, stop to breakeven after T1, ATR trailing stop. Open positions are managed on every price update the app already has; manual close; history with win rate, total P&L and avg R (net of est. costs). Rules: max 3 open positions, -3R daily paper loss limit pauses new trades, cooldown prompt after 2 losses in a row, correlated-position warning. Journal fields: reason, emotion (calm / FOMO / fear / revenge), notes, "mark as mistake"; Review tab with win rate, avg R, expectancy, max drawdown, results by emotion and by setup source. A short Learn note explains the rules.
- **Backtest**: Replay mode loads up to 1,000 closed public klines for a pair / timeframe / start date, hides future candles and steps with Next, Play/Pause (1–10×) and Jump to end; trade it with the same ticket on a separate virtual balance. Fills use each candle's high/low; if stop and target are both inside one candle the stop is assumed first. **Auto backtest** calls the existing `analyse()` / `positionCandidates()` read-only on each past 200-candle window, enters at the close of a candle inside a zone, exits at the engine stop or chart-level T1, after est. fees, and reports trades, win rate, avg R, total R, max drawdown and a trade list. "Past results on historical data. Not a promise of future results."
- No exchange account, no API keys, no order code. Engine, alerts, live stream, MTF and AI request code are byte-identical to the base commit. New tests: `tests/paper.test.js`. Service worker cache: `signalsutra-shell-r5-paper-v1`.
- Educational tool. Not financial advice.

## Release 6: next-candle range (what a candle forecast can honestly say)

- Source: Instagram reel `instagram.com/reel/Dg44DDVzXfS` (humaninloop.ai, 13 Dec 2026). Its claim: **Kronos**, an open-source foundation model for K-lines, tokenises candles (open, high, low, close, volume) the way ChatGPT tokenises words, predicts the next candle, is trained on 12B candles from 45+ exchanges, and runs on a normal gaming laptop. "Not a free money printing machine", it says, but "quant trading changed forever".
- **Kronos itself was already tested for this app on 1-2 Nov 2026** and rejected: 28 days, 224 cases on BTC and ETH, its forecast error came out **worse than the naive last-price baseline** (BTC +17.5%, ETH +9.8%). The reel shows the same repository (now accepted at AAAI 2026), not a new model. It also cannot run here as designed: this app is static files with no server, no keys and no model download, and a 24.7M-parameter transformer is not a GitHub Pages asset.
- What shipped instead is the honest part of the idea: a **next-candle range**. One muted bar is drawn to the right of the last candle at the chart timeframe, sized from this pair's own candles: 2 in 3 past moves stayed inside the typical band (68th percentile of past moves), 9 in 10 inside the wide band (90th). The legend shows the rate those bands **actually achieved** over the last 200 candles on that pair, measured out of sample: every band for candle *i* is built only from the candles before it (`tests/next-candle.test.js` proves there is no lookahead).
- The setup card compares the stop distance with the typical candle move, so a stop sitting inside one candle's normal noise is visible before the trade is taken.
- It never predicts direction, never claims an edge, needs no key and sends no order. Service worker cache: `signalsutra-shell-r6-next-candle-v1`.
- Educational tool. Not financial advice.

## Run or deploy it yourself (free, no one else needed)

The app is plain static files with no build step and no server of its own. It needs only: GitHub Pages (free) to host the files, Binance public market data (fetched by each visitor's browser), and, optionally, the existing free Cloudflare Worker for the AI quick check.

- **Run locally:** download the repo (Code → Download ZIP, or `git clone`), then in the folder run `python3 -m http.server 8000` and open http://localhost:8000. (Opening `index.html` directly works too, but the offline/service-worker part needs `http://localhost` or `https://`.)
- **Deploy on GitHub Pages:** in the repo on github.com go to Settings → Pages → Build and deployment → Source: "Deploy from a branch", Branch: `main`, folder `/ (root)` → Save. After a minute the app is at `https://<your-username>.github.io/<repo-name>/`. Every push to `main` redeploys automatically.
- **Updates:** `sw.js` has a `CACHE` name; change it whenever you change the app so installed copies refresh.
- **Tests (optional):** install Node.js 22+, then run `node --test tests/*.test.js` in the folder.
- **Offline:** after the first visit the app shell (page, icons, chart library) is cached by the service worker; market data still needs a connection.

## Privacy

See [privacy.html](privacy.html): settings stay on the device (localStorage), Binance public data is fetched by the browser, the optional AI quick check sends only the selected zone's values to the owner's Cloudflare Worker, and there are no accounts, ads or tracking. Fill in the contact line before publishing.

## Publishing to Google Play later

Nothing here has been submitted anywhere. When the owner decides to publish:

1. **Wrap the PWA as a Trusted Web Activity (TWA).** Use [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) (`npx @bubblewrap/cli init --manifest https://akshayd7.github.io/signalsutra/manifest.webmanifest`) or [PWABuilder](https://www.pwabuilder.com/) (Android package). Both read `manifest.webmanifest` (name, icons incl. maskable, colors, start URL, scope).
2. **Choose a package id** (for example `io.github.akshayd7.signalsutra`) and let the tool create the signing key. Keep the keystore and its passwords safe and private; never commit them.
3. **Digital Asset Links.** After the package id and signing key exist, publish `/.well-known/assetlinks.json` on the site with the package id and the SHA-256 fingerprint of the signing certificate (with Play App Signing, use the fingerprint shown in Play Console). This file is intentionally **not** in the repo yet. Note: on a GitHub Pages project site the file must be served from the domain root (`https://akshayd7.github.io/.well-known/assetlinks.json`, i.e. the `akshayd7.github.io` user-site repo) or from a custom domain, otherwise the app shows a browser address bar.
4. **Play Console.** Creating a developer account needs a one-time registration fee, paid by the owner. Then upload the signed `.aab`, add the store listing (screenshots, description), the privacy policy URL (`https://akshayd7.github.io/signalsutra/privacy.html`), the Data safety form (answer it accurately: no accounts, ads or analytics; the optional AI quick check sends the selected zone's market values, not personal data, to the owner's worker), and complete the financial-features and content declarations. Keep the "educational, not financial advice" positioning.
