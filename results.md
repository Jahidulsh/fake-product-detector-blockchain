# Fake Product Detector v2 - test and benchmark results
Compiler solc 0.8.26, optimizer ON (200 runs), EVM paris, Ganache 7.9.2 (Shanghai rules), ethers 6.7.0, Node v22.23.5

## A. Functional tests (v2 contract)
- PASS  1  registered product returns the correct details
- PASS  2  manufacturer name comes from the owner-verified list
- PASS  3  dates round-trip (2026-12-01 / 2028-12-01)
- PASS  4  registering wallet and time stored, not claimed
- PASS  5  identifier with one changed character -> Fake
- PASS  6  1,000 random unregistered identifiers -> all Fake
- PASS  7  batch of 50 items: every item verifies with its own serial number
- PASS  8  unapproved wallet cannot register
- PASS  9  a manufacturer cannot add items to another maker's model
- PASS  10 duplicate identifier rejected
- PASS  11 category 0 rejected
- PASS  12 expiry before manufacture rejected
- PASS  13 product name over 64 bytes rejected
- PASS  14 WRONG claim code: not claimed, no FPD, attempt recorded on-chain
- PASS  15 manufacturer cannot claim its own product
- PASS  16 claim with the right code mints 10 FPD to the buyer
- PASS  17 after claim, verify shows the owner (copy warning for others)
- PASS  18 second claim rejected, even with the right code
- PASS  19 removed manufacturer cannot register any more
- PASS  20 token minter can be set only once

Result: 20/20 passed

## B. Attack scenarios: centralized baseline vs blockchain v1 (verify-only/open claim) vs v2
| Attack | Centralized server | Blockchain v1 | Blockchain v2 (this work) |
|---|---|---|---|
| Insider silently edits a stored record | Succeeds, no trace | Impossible (no edit function) | Impossible (no edit function) |
| Insider deletes a record | Succeeds, genuine item now shows "fake" | Impossible | Impossible |
| Outsider with a leaked API key / unapproved wallet adds a fake record | Succeeds, looks genuine | Rejected (wallet not approved) | Rejected (wallet not approved) |
| Approved registrant claims to be another brand | Possible (free-text field) | Possible (free-text field) | Blocked (name fixed by owner per wallet) |
| One genuine QR copied onto 100 fake boxes (after the real buyer claims) | 0/100 fakes flagged | 100/100 fakes flagged | 100/100 fakes flagged |
| A fake buyer claims before the real buyer (QR copied from a photo) | Not applicable | Fake buyer becomes the owner; real buyer locked out | Claim fails and is recorded; later scans warn; real buyer can still claim |
| Shop visitor photographs the outside QR and claims it before the buyer | Not applicable (no ownership) | Succeeds: real buyer later sees "already claimed" | Blocked (needs the code inside the box) |
| Manufacturer claims its own products to farm FPD | Not applicable | Succeeds | Blocked from the registering wallet (see limitations) |
| The company's verification server goes offline | Verification impossible | Any Ethereum node / RPC can answer | Any Ethereum node / RPC can answer (page has fallback RPCs) |
| Owner re-points the minter and prints coins | Not applicable | Succeeds (no cap) | Blocked (minter set once, 10 M cap) |

## C. Gas per operation
| Operation | v1 gas | v2 gas |
|---|---|---|
| Deploy FPDToken | 832,085 | 916,285 |
| Deploy ProductRegistry | 955,136 | 1,646,472 |
| Contract size (bytes) | 4,052 | 7,082 |
| Register 1 product (model + item) | 143,699 | 178,161 |
| Create model only (once per batch) | - | 125,779 |
| Add 1 item to an existing model | - | 79,561 |
| Claim, first-time claimer | 82,535 | 69,278 |
| Claim, claimer already holding FPD | - | 52,178 |
| Verify genuine (read-only, free) | 39,583 | 42,510 |
| Verify fake (read-only, free) | 25,666 | 25,834 |

## D. Batch registration: gas per item
| Items in one transaction | v1 (one tx per item) per item | v2 total (model + items) | v2 per item | Saving vs v1 |
|---|---|---|---|---|
| 1 | 143,699 | 205,340 | 205,340 | -42.9% |
| 10 | 143,699 | 631,631 | 63,163 | 56.0% |
| 25 | 143,699 | 1,342,052 | 53,682 | 62.6% |
| 50 | 143,699 | 2,526,263 | 50,525 | 64.8% |
| 100 | 143,699 | 4,894,373 | 48,944 | 65.9% |
| 200 | 143,699 | 9,630,857 | 48,154 | 66.5% |

## E. Does cost or speed change as the registry grows?
| Items already registered | Add 1 item (gas) | Claim (gas) | Verify median (ms) | Verify p95 (ms) |
|---|---|---|---|---|
| 100 | 79,561 | 69,266 | 21.01 | 29.23 |
| 1,000 | 79,561 | 69,278 | 22.31 | 31.94 |
| 5,000 | 79,561 | 69,278 | 21.70 | 29.22 |
| 10,000 | 79,561 | 69,278 | 23.21 | 30.88 |

## F. Verification latency over HTTP on the same machine (200 requests each)
| System | Median (ms) | p95 (ms) |
|---|---|---|
| Centralized server (Map lookup) | 0.37 | 0.61 |
| Local Ethereum node (eth_call verifyProduct) | 25.20 | 32.21 |
On Sepolia the network round trip dominates; measure it with `npm run latency`.

## G. Product-name length versus registration gas (v2, single product)
| Name length (bytes) | Storage slots for the name | Register gas |
|---|---|---|
| 8 | 1 | 178,017 |
| 16 | 1 | 178,101 |
| 31 | 1 | 178,293 |
| 32 | 2 | 200,546 |
| 48 | 3 | 223,023 |
| 64 | 3 | 223,243 |
| 65 | - | rejected (cap 64) |

Total run time: 196 s
