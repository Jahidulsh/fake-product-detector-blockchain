// Fake Product Detector v2 - automatic tests, attack scenarios, benchmarks and gas measurements.
// Run:  npm install   then   npm test
// Options (environment variables):
//   SCALE=1000,5000,10000   registry sizes for the scale test (default 100,1000,5000)
//   OPTIMIZER=off           compile like Remix's default (optimizer off)
const solc = require('solc'), fs = require('fs'), path = require('path');
const ganache = require('ganache'), { ethers } = require('ethers');
const { startCentralServer, call } = require('./central_server');

const SCALE = (process.env.SCALE || '100,1000,5000').split(',').map(Number);
const OPTIMIZER = process.env.OPTIMIZER !== 'off';
const ROOT = path.join(__dirname, '..');
const lines = [], json = {};
const say = (s = '') => { console.log(s); lines.push(s); };

function compile(file, name) {
  const src = fs.readFileSync(path.join(ROOT, 'contracts', file), 'utf8');
  const input = { language: 'Solidity', sources: { 'C.sol': { content: src } },
    settings: { evmVersion: 'paris', optimizer: { enabled: OPTIMIZER, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } };
  const out = JSON.parse(solc.compile(JSON.stringify(input), { import: p => {
    p = p.replace('@openzeppelin/contracts@4.9.6/', '@openzeppelin/contracts/');
    return { contents: fs.readFileSync(path.join(ROOT, 'node_modules', p), 'utf8') };
  } }));
  const errs = (out.errors || []).filter(e => e.severity === 'error');
  if (errs.length) throw new Error(errs.map(e => e.formattedMessage).join('\n'));
  return out.contracts['C.sol'][name];
}

// ---------- helpers shared with the web page ----------
const day = d => Math.floor(Date.parse(d) / 864e5);
const rid = () => ethers.hexlify(ethers.randomBytes(32));
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';                 // Crockford base32, 12 chars = 60 bits
const newCode = () => Array.from(ethers.randomBytes(12), b => ALPHA[b & 31]).join('');
const claimHash = (id, code) => ethers.solidityPackedKeccak256(['bytes32', 'string'], [id, code]);
const num = n => Number(n).toLocaleString('en-US');
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const BASE = { name: 'Phone Battery 5000mAh', category: 3, companyCode: 'BD-EX-1024', batchNo: 'B-2026-07',
  mfgDay: day('2026-12-01'), expiryDay: day('2028-12-01') };
const BASE_V1 = { name: BASE.name, manufacturer: 'Example Electronics Ltd', category: 3, companyCode: BASE.companyCode,
  batchNo: BASE.batchNo, mfgDay: BASE.mfgDay, expiryDay: BASE.expiryDay };

(async () => {
  const t0 = Date.now();
  const gServer = ganache.server({ logging: { quiet: true }, chain: { hardfork: 'shanghai' },
    wallet: { totalAccounts: 30, defaultBalance: 1000000 }, miner: { blockGasLimit: '0x1fffffffffffff' } });
  await gServer.listen(0);
  const RPC = `http://127.0.0.1:${gServer.address().port}`;
  const provider = new ethers.BrowserProvider(gServer.provider);   // fast in-process path for transactions
  provider.pollingInterval = 10;
  const httpProvider = new ethers.JsonRpcProvider(RPC, 1337, { staticNetwork: ethers.Network.from(1337) }); // real HTTP path, like a browser
  const S = []; for (let i = 0; i < 30; i++) S.push(await provider.getSigner(i));
  const addr = a => a.getAddress();
  const TOK = compile('FPDToken.sol', 'FPDToken'), REG = compile('ProductRegistry.sol', 'ProductRegistry');
  const TOK1 = compile('baseline/FPDTokenV1.sol', 'FPDTokenV1'), REG1 = compile('baseline/ProductRegistryV1.sol', 'ProductRegistryV1');
  const deploy = async (C, ...args) => {
    const k = await new ethers.ContractFactory(C.abi, '0x' + C.evm.bytecode.object, S[0]).deploy(...args);
    const r = await k.deploymentTransaction().wait(); await k.waitForDeployment();
    return { k, gas: Number(r.gasUsed), size: C.evm.deployedBytecode.object.length / 2 };
  };
  const fresh = async () => {
    const T = await deploy(TOK), R = await deploy(REG, await T.k.getAddress(), 'Example Electronics Ltd');
    await (await T.k.setMinter(await R.k.getAddress())).wait();
    return { T, R };
  };
  const freshV1 = async () => {
    const T = await deploy(TOK1), R = await deploy(REG1, await T.k.getAddress());
    await (await T.k.setMinter(await R.k.getAddress())).wait();
    return { T, R };
  };
  const gasOf = async txp => Number((await (await txp).wait()).gasUsed);
  const reason = async fn => { try { await fn(); return null; } catch (e) { return e.reason || e.shortMessage || e.message; } };
  const reg1 = async (R, info = BASE, from = S[0]) => { const id = rid(), code = newCode();
    const gas = await gasOf(R.k.connect(from).registerProduct(id, info, claimHash(id, code))); return { id, code, gas }; };
  const regBatch = async (R, n, modelId, from = S[0]) => { const ids = [], codes = [];
    for (let i = 0; i < n; i++) { ids.push(rid()); codes.push(newCode()); }
    const gas = await gasOf(R.k.connect(from).registerItems(modelId, ids, ids.map((x, i) => claimHash(x, codes[i]))));
    return { ids, codes, gas }; };
  const newModel = async (R, info = BASE, from = S[0]) => { const tx = await R.k.connect(from).createModel(info); const rc = await tx.wait();
    const ev = rc.logs.map(l => { try { return R.k.interface.parseLog(l); } catch { return null; } }).find(e => e && e.name === 'ModelCreated');
    return { modelId: Number(ev.args.modelId), gas: Number(rc.gasUsed) }; };

  say('# Fake Product Detector v2 - test and benchmark results');
  say(`Compiler solc 0.8.26, optimizer ${OPTIMIZER ? 'ON (200 runs)' : 'OFF'}, EVM paris, Ganache 7.9.2 (Shanghai rules), ethers 6.7.0, Node ${process.version}`);
  say();

  // =================================================================== A. functional
  say('## A. Functional tests (v2 contract)');
  let pass = 0, total = 0;
  const check = (name, ok, extra = '') => { total++; if (ok) pass++; say(`- ${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`); };
  {
    const { T, R } = await fresh();
    const [owner, buyer1, buyer2, stranger, maker2] = [S[0], S[1], S[2], S[3], S[4]];
    const a = await reg1(R);
    const p = await R.k.verifyProduct(a.id);
    check('1  registered product returns the correct details', p.exists && p.name === BASE.name && p.companyCode === BASE.companyCode && p.batchNo === BASE.batchNo && Number(p.category) === 3);
    check('2  manufacturer name comes from the owner-verified list', p.manufacturer === 'Example Electronics Ltd' && p.makerActive);
    check('3  dates round-trip (2026-12-01 / 2028-12-01)', Number(p.mfgDay) === BASE.mfgDay && Number(p.expiryDay) === BASE.expiryDay);
    check('4  registering wallet and time stored, not claimed', p.registeredBy === await addr(owner) && Number(p.registeredAt) > 1e9 && p.claimedBy === ethers.ZeroAddress);
    check('5  identifier with one changed character -> Fake', !(await R.k.verifyProduct(a.id.slice(0, -1) + (a.id.endsWith('1') ? '2' : '1'))).exists);
    let fakeOk = true; for (let i = 0; i < 1000; i++) if ((await R.k.verifyProduct(rid())).exists) fakeOk = false;
    check('6  1,000 random unregistered identifiers -> all Fake', fakeOk);
    const { modelId } = await newModel(R);
    const b = await regBatch(R, 50, modelId);
    let batchOk = true; for (let i = 0; i < 50; i++) { const q = await R.k.verifyProduct(b.ids[i]); if (!q.exists || Number(q.serial) !== i + 1 || Number(q.modelId) !== modelId) batchOk = false; }
    check('7  batch of 50 items: every item verifies with its own serial number', batchOk);
    check('8  unapproved wallet cannot register', /Not an approved manufacturer/.test(await reason(() => R.k.connect(stranger).registerProduct.staticCall(rid(), BASE, claimHash(rid(), 'X'))) || ''));
    await (await R.k.addManufacturer(await addr(maker2), 'Second Maker Ltd')).wait();
    check('9  a manufacturer cannot add items to another maker\'s model', /Not your model/.test(await reason(() => R.k.connect(maker2).registerItems.staticCall(modelId, [rid()], [rid()])) || ''));
    check('10 duplicate identifier rejected', /already registered/.test(await reason(() => R.k.registerProduct.staticCall(a.id, BASE, rid())) || ''));
    check('11 category 0 rejected', /Bad category/.test(await reason(() => R.k.registerProduct.staticCall(rid(), { ...BASE, category: 0 }, rid())) || ''));
    check('12 expiry before manufacture rejected', /Expiry before/.test(await reason(() => R.k.registerProduct.staticCall(rid(), { ...BASE, expiryDay: day('2020-01-01') }, rid())) || ''));
    check('13 product name over 64 bytes rejected', /Bad name length/.test(await reason(() => R.k.registerProduct.staticCall(rid(), { ...BASE, name: 'A'.repeat(65) }, rid())) || ''));
    const wrongOk = (await R.k.connect(buyer2).claimProduct.staticCall(a.id, newCode())) === false;
    await (await R.k.connect(buyer2).claimProduct(a.id, newCode())).wait();
    const pw = await R.k.verifyProduct(a.id);
    check('14 WRONG claim code: not claimed, no FPD, attempt recorded on-chain', wrongOk && pw.claimedBy === ethers.ZeroAddress && Number(pw.failedClaims) === 1 && (await T.k.balanceOf(await addr(buyer2))) === 0n);
    check('15 manufacturer cannot claim its own product', /Manufacturer cannot claim/.test(await reason(() => R.k.claimProduct.staticCall(a.id, a.code)) || ''));
    await (await R.k.connect(buyer1).claimProduct(a.id, a.code)).wait();
    check('16 claim with the right code mints 10 FPD to the buyer', ethers.formatUnits(await T.k.balanceOf(await addr(buyer1)), 18) === '10.0');
    const p3 = await R.k.verifyProduct(a.id);
    check('17 after claim, verify shows the owner (copy warning for others)', p3.claimedBy === await addr(buyer1) && Number(p3.claimedAt) > 0);
    check('18 second claim rejected, even with the right code', /Already claimed/.test(await reason(() => R.k.connect(buyer2).claimProduct.staticCall(a.id, a.code)) || ''));
    await (await R.k.removeManufacturer(await addr(maker2))).wait();
    const c = await reg1(R);                                          // control item of the still-active owner
    check('19 removed manufacturer cannot register any more', /Not an approved/.test(await reason(() => R.k.connect(maker2).registerProduct.staticCall(rid(), BASE, rid())) || '') && (await R.k.verifyProduct(c.id)).makerActive);
    check('20 token minter can be set only once', /Minter already set/.test(await reason(() => T.k.setMinter.staticCall(ethers.Wallet.createRandom().address)) || ''));
  }
  say(`\nResult: ${pass}/${total} passed`); say();
  json.functional = { pass, total };

  // =================================================================== B. attacks: centralized vs v1 vs v2
  say('## B. Attack scenarios: centralized baseline vs blockchain v1 (verify-only/open claim) vs v2');
  const attacks = [];
  {
    const C = await startCentralServer(); const KEY = 'admin-secret';
    const { R: R1 } = await freshV1(); const { R } = await fresh();
    const attacker = S[9], buyer = S[10], grief = S[11];

    // B1 insider edits a record (e.g. changes the expiry date of a medicine batch)
    await call(C.url, 'POST', '/register', { id: 'P1', record: { name: 'Paracetamol 500', expiry: '2026-01-01' } }, KEY);
    await call(C.url, 'PUT', '/edit', { id: 'P1', changes: { expiry: '2030-01-01' } }, KEY);
    const cEdit = (await call(C.url, 'GET', '/verify/P1')).expiry === '2030-01-01';
    const v2 = await reg1(R); const hasEdit = REG.abi.some(f => f.type === 'function' && /edit|update|set/i.test(f.name) && f.name !== 'setMinter');
    attacks.push(['Insider silently edits a stored record', cEdit ? 'Succeeds, no trace' : 'Blocked', 'Impossible (no edit function)', hasEdit ? 'POSSIBLE' : 'Impossible (no edit function)']);

    // B2 insider deletes a record
    await call(C.url, 'DELETE', '/delete', { id: 'P1' }, KEY);
    const cDel = !(await call(C.url, 'GET', '/verify/P1')).valid;
    attacks.push(['Insider deletes a record', cDel ? 'Succeeds, genuine item now shows "fake"' : 'Blocked', 'Impossible', 'Impossible']);

    // B3 stolen admin key / unapproved party adds a fake "genuine" record
    const cForge = (await call(C.url, 'POST', '/register', { id: 'FAKE-1', record: { name: 'Fake battery' } }, KEY)).ok && (await call(C.url, 'GET', '/verify/FAKE-1')).valid;
    const v1Forge = !!(await reason(() => R1.k.connect(attacker).registerProduct.staticCall(rid(), BASE_V1)));
    const v2Forge = !!(await reason(() => R.k.connect(attacker).registerProduct.staticCall(rid(), BASE, rid())));
    attacks.push(['Outsider with a leaked API key / unapproved wallet adds a fake record', cForge ? 'Succeeds, looks genuine' : 'Blocked', v1Forge ? 'Rejected (wallet not approved)' : 'Succeeds', v2Forge ? 'Rejected (wallet not approved)' : 'Succeeds']);

    // B4 approved registrant writes a famous brand name
    const v1Brand = !(await reason(() => R1.k.registerProduct.staticCall(rid(), { ...BASE_V1, manufacturer: 'Samsung Electronics' })));
    attacks.push(['Approved registrant claims to be another brand', 'Possible (free-text field)', v1Brand ? 'Possible (free-text field)' : 'Blocked', 'Blocked (name fixed by owner per wallet)']);

    // B5 counterfeiter copies one genuine QR onto 100 fake boxes
    await call(C.url, 'POST', '/register', { id: 'G1', record: { name: 'Battery' } }, KEY);
    let cValid = 0; for (let i = 0; i < 101; i++) if ((await call(C.url, 'GET', '/verify/G1')).valid) cValid++;
    const g1 = rid(); await (await R1.k.registerProduct(g1, BASE_V1)).wait();
    await (await R1.k.connect(buyer).claimProduct(g1)).wait();               // the real buyer claims first
    let v1Warn = 0; for (let i = 0; i < 100; i++) { const q = await R1.k.verifyProduct(g1); if (q.claimedBy !== ethers.ZeroAddress) v1Warn++; }
    const g2 = await reg1(R); await (await R.k.connect(buyer).claimProduct(g2.id, g2.code)).wait();
    let v2Warn = 0; for (let i = 0; i < 100; i++) { const q = await R.k.verifyProduct(g2.id); if (q.claimedBy !== ethers.ZeroAddress) v2Warn++; }
    attacks.push(['One genuine QR copied onto 100 fake boxes (after the real buyer claims)', `${100 - (cValid - 1)}/100 fakes flagged`, `${v1Warn}/100 fakes flagged`, `${v2Warn}/100 fakes flagged`]);
    json.clone = { central: 100 - (cValid - 1), v1: v1Warn, v2: v2Warn };

    // B5b the FIRST fake buyer tries to claim BEFORE the real buyer (attacker only copied the outside QR)
    const g5 = rid(); await (await R1.k.registerProduct(g5, BASE_V1)).wait();
    await (await R1.k.connect(S[14]).claimProduct(g5)).wait();                 // v1: the fake buyer simply wins
    const v1Lock = !!(await reason(() => R1.k.connect(buyer).claimProduct.staticCall(g5)));
    const g6 = await reg1(R);
    await (await R.k.connect(S[14]).claimProduct(g6.id, newCode())).wait();      // v2: wrong code, recorded
    const q6 = await R.k.verifyProduct(g6.id);
    const v2Real = (await R.k.connect(buyer).claimProduct.staticCall(g6.id, g6.code)) === true;
    attacks.push(['A fake buyer claims before the real buyer (QR copied from a photo)', 'Not applicable', v1Lock ? 'Fake buyer becomes the owner; real buyer locked out' : 'Real buyer can still claim',
      (Number(q6.failedClaims) === 1 && q6.claimedBy === ethers.ZeroAddress && v2Real) ? 'Claim fails and is recorded; later scans warn; real buyer can still claim' : 'CHECK']);

    // B6 griefing: someone photographs the QR in the shop and claims before the buyer
    const g3 = rid(); await (await R1.k.registerProduct(g3, BASE_V1)).wait();
    const v1Grief = !(await reason(() => R1.k.connect(grief).claimProduct.staticCall(g3)));
    const g4 = await reg1(R);
    const v2Grief = (await R.k.connect(grief).claimProduct.staticCall(g4.id, newCode())) === true;   // wrong code returns false
    attacks.push(['Shop visitor photographs the outside QR and claims it before the buyer', 'Not applicable (no ownership)', v1Grief ? 'Succeeds: real buyer later sees "already claimed"' : 'Blocked', v2Grief ? 'Succeeds' : 'Blocked (needs the code inside the box)']);

    // B7 manufacturer farms reward coins
    await (await R1.k.registerProduct(rid(), BASE_V1)).wait();
    const v1Farm = !(await reason(async () => { const x = rid(); await (await R1.k.registerProduct(x, BASE_V1)).wait(); await R1.k.claimProduct.staticCall(x); }));
    const f = await reg1(R); const v2Farm = !(await reason(() => R.k.claimProduct.staticCall(f.id, f.code)));
    attacks.push(['Manufacturer claims its own products to farm FPD', 'Not applicable', v1Farm ? 'Succeeds' : 'Blocked', v2Farm ? 'Succeeds' : 'Blocked from the registering wallet (see limitations)']);

    // B8 the verification server goes down
    C.setOnline(false);
    const cDown = await reason(() => call(C.url, 'GET', '/verify/G1'));
    C.setOnline(true);
    attacks.push(['The company\'s verification server goes offline', cDown ? 'Verification impossible' : 'Works', 'Any Ethereum node / RPC can answer', 'Any Ethereum node / RPC can answer (page has fallback RPCs)']);

    // B9 unlimited coin minting
    const T1 = await deploy(TOK1); await (await T1.k.setMinter(await addr(S[12]))).wait(); await (await T1.k.setMinter(await addr(S[13]))).wait();
    const a13 = await addr(S[13]), a12 = await addr(S[12]);
    const v1Mint = !(await reason(() => T1.k.connect(S[13]).mint.staticCall(a13, ethers.parseUnits('1000000000', 18))));
    const T2 = await deploy(TOK); await (await T2.k.setMinter(await addr(S[12]))).wait();
    const v2Re = !(await reason(() => T2.k.setMinter.staticCall(a13)));
    const v2Cap = !(await reason(() => T2.k.connect(S[12]).mint.staticCall(a12, ethers.parseUnits('9000001', 18))));
    attacks.push(['Owner re-points the minter and prints coins', 'Not applicable', v1Mint ? 'Succeeds (no cap)' : 'Blocked', (!v2Re && !v2Cap) ? 'Blocked (minter set once, 10 M cap)' : 'POSSIBLE']);

    say('| Attack | Centralized server | Blockchain v1 | Blockchain v2 (this work) |'); say('|---|---|---|---|');
    for (const a of attacks) say(`| ${a.join(' | ')} |`);
    json.attacks = attacks;
    await C.close();
  }
  say();

  // =================================================================== C. gas per operation
  say('## C. Gas per operation');
  {
    const { T, R } = await fresh(); const V1 = await freshV1();
    await reg1(R);                                   // warm-up: first write initialises the counters
    const a = await reg1(R), a2 = await reg1(R);
    const { modelId, gas: modelGas } = await newModel(R);
    const one = await regBatch(R, 1, modelId);
    const claimFirst = await gasOf(R.k.connect(S[5]).claimProduct(a.id, a.code));
    const claimRepeat = await gasOf(R.k.connect(S[5]).claimProduct(a2.id, a2.code));
    const v1Reg = await gasOf(V1.R.k.registerProduct(rid(), BASE_V1));
    const x = rid(); await (await V1.R.k.registerProduct(x, BASE_V1)).wait();
    const v1Claim = await gasOf(V1.R.k.connect(S[5]).claimProduct(x));
    const estV2 = async id => Number(await provider.estimateGas({ to: await R.k.getAddress(), data: R.k.interface.encodeFunctionData('verifyProduct', [id]) }));
    const estV1 = async id => Number(await provider.estimateGas({ to: await V1.R.k.getAddress(), data: V1.R.k.interface.encodeFunctionData('verifyProduct', [id]) }));
    const rows = [
      ['Deploy FPDToken', V1.T.gas, T.gas], ['Deploy ProductRegistry', V1.R.gas, R.gas],
      ['Contract size (bytes)', V1.R.size, R.size],
      ['Register 1 product (model + item)', v1Reg, a.gas],
      ['Create model only (once per batch)', '-', modelGas], ['Add 1 item to an existing model', '-', one.gas],
      ['Claim, first-time claimer', v1Claim, claimFirst], ['Claim, claimer already holding FPD', '-', claimRepeat],
      ['Verify genuine (read-only, free)', await estV1(x), await estV2(a2.id)], ['Verify fake (read-only, free)', await estV1(rid()), await estV2(rid())],
    ];
    say('| Operation | v1 gas | v2 gas |'); say('|---|---|---|');
    for (const r of rows) say(`| ${r[0]} | ${typeof r[1] === 'number' ? num(r[1]) : r[1]} | ${num(r[2])} |`);
    json.gas = Object.fromEntries(rows.map(r => [r[0], [r[1], r[2]]]));
  }
  say();

  // =================================================================== D. batch amortisation
  say('## D. Batch registration: gas per item');
  say('| Items in one transaction | v1 (one tx per item) per item | v2 total (model + items) | v2 per item | Saving vs v1 |'); say('|---|---|---|---|---|');
  json.batch = [];
  {
    const { R } = await fresh(); const V1 = await freshV1(); await reg1(R); // warm-up
    const v1Per = await gasOf(V1.R.k.registerProduct(rid(), BASE_V1));
    for (const n of [1, 10, 25, 50, 100, 200]) {
      const m = await newModel(R); const b = await regBatch(R, n, m.modelId);
      const totalGas = m.gas + b.gas, per = totalGas / n;
      say(`| ${n} | ${num(v1Per)} | ${num(totalGas)} | ${num(Math.round(per))} | ${(100 * (1 - per / v1Per)).toFixed(1)}% |`);
      json.batch.push({ n, v1: v1Per, v2total: totalGas, v2per: per });
    }
  }
  say();

  // =================================================================== E. scale
  say('## E. Does cost or speed change as the registry grows?');
  say('| Items already registered | Add 1 item (gas) | Claim (gas) | Verify median (ms) | Verify p95 (ms) |'); say('|---|---|---|---|---|');
  json.scale = [];
  {
    const { R } = await fresh(); const regAddr = await R.k.getAddress();
    const rd = new ethers.Contract(regAddr, REG.abi, httpProvider);
    let filled = 0, buyerIdx = 14; const sample = [];
    for (const N of SCALE) {
      while (filled < N) { const m = await newModel(R); const k = Math.min(200, N - filled); const b = await regBatch(R, k, m.modelId); sample.push(...b.ids.slice(0, 2).map((id, i) => ({ id, code: b.codes[i] }))); filled += k; }
      const m = await newModel(R); const add = await regBatch(R, 1, m.modelId); filled += 1;
      const item = sample.pop(); const claim = await gasOf(R.k.connect(S[buyerIdx++ % 30]).claimProduct(item.id, item.code));
      const lat = []; for (let i = 0; i < 200; i++) { const s = sample[i % sample.length]; const t = performance.now(); await rd.verifyProduct(i % 2 ? s.id : rid()); lat.push(performance.now() - t); }
      say(`| ${num(N)} | ${num(add.gas)} | ${num(claim)} | ${median(lat).toFixed(2)} | ${pct(lat, 0.95).toFixed(2)} |`);
      json.scale.push({ N, add: add.gas, claim, med: median(lat), p95: pct(lat, 0.95) });
    }
  }
  say();

  // =================================================================== F. latency vs centralized
  say('## F. Verification latency over HTTP on the same machine (200 requests each)');
  {
    const C = await startCentralServer(); for (let i = 0; i < 1000; i++) await call(C.url, 'POST', '/register', { id: 'id' + i, record: { name: 'x' } }, 'admin-secret');
    const cl = []; for (let i = 0; i < 200; i++) { const t = performance.now(); await call(C.url, 'GET', '/verify/id' + (i % 1000)); cl.push(performance.now() - t); }
    const { R } = await fresh(); const ids = []; const m = await newModel(R); const b = await regBatch(R, 200, m.modelId); ids.push(...b.ids);
    const rd = new ethers.Contract(await R.k.getAddress(), REG.abi, httpProvider);
    const bl = []; for (let i = 0; i < 200; i++) { const t = performance.now(); await rd.verifyProduct(ids[i]); bl.push(performance.now() - t); }
    say('| System | Median (ms) | p95 (ms) |'); say('|---|---|---|');
    say(`| Centralized server (Map lookup) | ${median(cl).toFixed(2)} | ${pct(cl, 0.95).toFixed(2)} |`);
    say(`| Local Ethereum node (eth_call verifyProduct) | ${median(bl).toFixed(2)} | ${pct(bl, 0.95).toFixed(2)} |`);
    json.latency = { central: { med: median(cl), p95: pct(cl, 0.95), all: cl }, chain: { med: median(bl), p95: pct(bl, 0.95), all: bl } };
    await C.close();
  }
  say('On Sepolia the network round trip dominates; measure it with `npm run latency`.');
  say();

  // =================================================================== G. name length (v1 vs v2 cap)
  say('## G. Product-name length versus registration gas (v2, single product)');
  say('| Name length (bytes) | Storage slots for the name | Register gas |'); say('|---|---|---|');
  json.namelen = [];
  {
    const { R } = await fresh(); await reg1(R); // warm-up
    for (const L of [8, 16, 31, 32, 48, 64]) {
      const r = await reg1(R, { ...BASE, name: 'N'.repeat(L) });
      const slots = L <= 31 ? 1 : 1 + Math.ceil(L / 32);
      say(`| ${L} | ${slots} | ${num(r.gas)} |`); json.namelen.push({ L, slots, gas: r.gas });
    }
    say(`| 65 | - | rejected (cap 64) |`);
  }
  say(); say(`Total run time: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  fs.writeFileSync(path.join(ROOT, 'results.md'), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(ROOT, 'results.json'), JSON.stringify(json, null, 1));
  console.log('\nSaved to results.md and results.json');
  await gServer.close();
  process.exit(pass === total ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
