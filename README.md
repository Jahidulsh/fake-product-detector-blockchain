<a href="https://jahidulsh.github.io/#detector"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/desk-dark.webp"><img src="docs/desk-light.webp" alt="Two boxes that look the same. One has a green tick, the other an orange cross" width="100%"></picture></a>

# Fake Product Detector

A blockchain system that helps buyers check whether a product is genuine. The buyer scans a QR code on the box, then claims the product with a secret code printed inside it.

Team university project (BUBT), 2026.

**Team of 4:** Md. Jahidul Islam Shihab (first-listed author), Abu Siam Murad, Md. Al Nasir Uddin Siam, Hasibur Rahman

**My part (Md. Jahidul Islam Shihab):** the Solidity smart contracts and their deployment to the Sepolia test network.

## Results

| Measure | Result |
| :-- | :-- |
| Contract tests | 20 of 20 passed |
| Attack scenarios | 10, compared with a central server and the first contract version |
| Cost per item in batches of 200 | 48,154 gas, 66.5% lower than 143,699 gas in version 1 |
| Checking a product | Free, because it only reads the chain |

A single registration costs more in this version than in version 1. The saving comes from registering items in batches. Full numbers are in [`results.md`](results.md).

## How it works

1. An approved manufacturer registers products. Each item gets a random ID, shown as a QR code outside the box, and a 12-character claim code inside the box.
2. The chain stores only a hash of the claim code, never the code itself.
3. A buyer scans the QR code and sees whether the product is registered.
4. The first buyer with the correct code becomes the owner and receives 10 FPD reward coins.
5. A wrong code is recorded, so later scans of a copied QR code show a warning.

## Folders

| Path | What is inside |
| :-- | :-- |
| `contracts/` | `ProductRegistry.sol` and `FPDToken.sol`, with version 1 in `baseline/` for comparison |
| `index.html` | The web app: check, claim, register and print labels |
| `tests/` | Tests, attack scenarios and gas measurements |
| `analysis/`, `figs/` | Clone attack simulation and charts |
| `report/` | LaTeX report |

## Run the tests

You need Node.js 18 or newer. No wallet or ETH is needed.

```powershell
npm install
npm test
```

## Deploy your own copy

1. In [Remix](https://remix.ethereum.org), compile both contracts with Solidity 0.8.x and optimization on (200 runs).
2. Choose "Injected Provider - MetaMask" on the Sepolia network.
3. Deploy `FPDToken`, then deploy `ProductRegistry` with the token address and your company name.
4. On `FPDToken`, call `setMinter` with the `ProductRegistry` address. This works only once.
5. In `index.html`, set `CONTRACT_ADDRESS`. After you host the page, set `PUBLIC_URL` too.
