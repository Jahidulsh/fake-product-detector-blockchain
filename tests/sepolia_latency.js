// Measures real verification time against the deployed contract on Sepolia.
// Run:  npm run latency            (optional: RPC=https://... ADDRESS=0x... N=30 npm run latency)
const { ethers } = require('ethers');
const RPC = process.env.RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const ADDRESS = process.env.ADDRESS || '0xPUT_YOUR_V2_REGISTRY_ADDRESS_HERE';
const N = Number(process.env.N || 30);
const ABI = ['function verifyProduct(bytes32) view returns (tuple(bool exists,string name,string manufacturer,bool makerActive,uint8 category,string companyCode,string batchNo,uint16 mfgDay,uint16 expiryDay,uint256 registeredAt,address registeredBy,address claimedBy,uint256 claimedAt,uint32 modelId,uint16 serial,uint8 failedClaims))'];
(async () => {
  const c = new ethers.Contract(ADDRESS, ABI, new ethers.JsonRpcProvider(RPC, 11155111, { staticNetwork: ethers.Network.from(11155111) }));
  const t = [];
  for (let i = 0; i < N; i++) { const s = performance.now(); await c.verifyProduct(ethers.hexlify(ethers.randomBytes(32))); t.push(performance.now() - s); }
  t.sort((a, b) => a - b);
  console.log(`Sepolia via ${RPC}: ${N} verifications, median ${t[N >> 1].toFixed(0)} ms, p95 ${t[Math.floor(N * 0.95)].toFixed(0)} ms, min ${t[0].toFixed(0)} ms`);
})().catch(e => { console.error(e.shortMessage || e.message); process.exit(1); });
