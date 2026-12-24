# Fake Product Detector v2

Blockchain product authentication with secret claim codes and on-chain clone evidence.

```
contracts/ProductRegistry.sol        main contract (v2)
contracts/FPDToken.sol               ERC-20 reward coin, 10 M cap, minter set once
contracts/baseline/                  v1 contracts, kept only as a benchmark
index.html                           the whole web app (verify, claim, register, labels)
tests/run_all.js                     20 tests, 10 attacks, gas, scale, latency  -> results.md, results.json
tests/central_server.js              centralized baseline server used by the tests
tests/sepolia_latency.js             measures real verification time on Sepolia
analysis/clone_sim.py                Monte Carlo clone-attack simulation -> analysis/clone_sim.json
analysis/make_charts.py              all report charts -> figs/
```

## 1. Run the tests (no wallet or ETH needed)

1. Install Node.js 18 or newer.
2. In this folder: `npm install`, then `npm test` (about 3 minutes).
3. Optional: `python3 analysis/clone_sim.py` and `python3 analysis/make_charts.py` (needs matplotlib).

Options: `SCALE=100,1000,5000,10000 npm test` for the full scale test; `OPTIMIZER=off npm test` to match Remix's default compiler settings.

## 2. Deploy v2 on Sepolia (Remix + MetaMask)

The v1 contract you deployed earlier is NOT compatible with the new page. Deploy v2:

1. Remix: create `FPDToken.sol` and `ProductRegistry.sol` with the code from `contracts/`.
2. Compiler 0.8.x. Recommended: Advanced settings -> Enable optimization (200), so gas matches the report.
3. Deploy & run -> Environment "Injected Provider - MetaMask" (Sepolia).
4. Deploy `FPDToken` (no arguments). Copy its address.
5. Deploy `ProductRegistry` with `tokenAddress` = the token address and `ownerCompany` = your company name, e.g. "BUBT Demo Electronics".
6. On the FPDToken, call `setMinter(<ProductRegistry address>)` (works once only).
7. Optional: `addManufacturer(<wallet>, "<Company name>")` for other team wallets.
8. In `index.html`, set `CONTRACT_ADDRESS` to the ProductRegistry address.
9. In `report.tex`, set `\registryaddress` (top of the file) to the same address.

## 3. Host the page so phones can open the QR link

Upload `index.html` to Netlify Drop, GitHub Pages or Vercel (camera scanning needs https), then set `PUBLIC_URL` in `index.html` to that address before registering products.

## 4. Measure real Sepolia latency (optional, for the report)

`ADDRESS=0xYourRegistry npm run latency`

## How claiming works

Each item gets a random 32-byte product ID (in the QR code, outside the box) and a 12-character claim code (print it INSIDE the box). The chain stores only keccak256(id, code). The first buyer with the right code owns the record and gets 10 FPD; a wrong code is recorded (`failedClaims`), so later scans of a copied QR code show a caution.
