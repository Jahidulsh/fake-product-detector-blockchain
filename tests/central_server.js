// Benchmark baseline: a typical CENTRALIZED verification service.
// One web server + one database table (here an in-memory Map), protected by an admin API key.
// This is how most "scan to verify" systems work today, and it is what we compare against.
const http = require('http');

function startCentralServer(port = 0, apiKey = 'admin-secret') {
  const db = new Map();          // productId -> record
  const audit = [];              // the server MAY keep a log, but the admin controls it too
  let online = true;

  const server = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (!online) { req.socket.destroy(); return; }               // simulates an outage
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname.startsWith('/verify/')) {
      const r = db.get(url.pathname.slice(8));
      return send(200, r ? { valid: true, ...r } : { valid: false });
    }
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      if (req.headers['x-api-key'] !== apiKey) return send(401, { error: 'unauthorized' });
      const data = body ? JSON.parse(body) : {};
      if (req.method === 'POST' && url.pathname === '/register') { db.set(data.id, data.record); audit.push(['register', data.id]); return send(200, { ok: true }); }
      if (req.method === 'PUT' && url.pathname === '/edit') { db.set(data.id, { ...db.get(data.id), ...data.changes }); return send(200, { ok: true }); }   // no audit entry: the admin decides
      if (req.method === 'DELETE' && url.pathname === '/delete') { db.delete(data.id); return send(200, { ok: true }); }
      send(404, { error: 'not found' });
    });
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({
    url: `http://127.0.0.1:${server.address().port}`, db, audit,
    setOnline: v => { online = v; }, close: () => new Promise(r => server.close(r)),
  })));
}

async function call(base, method, path, body, key) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
}

module.exports = { startCentralServer, call };
