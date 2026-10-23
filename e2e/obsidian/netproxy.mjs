// A local forward proxy for one bench device (bench.mjs up --proxy <port>): the device's whole network goes through it.
// While <blockfile> exists the proxy is a dead network: every open tunnel is destroyed (a reset) and every new
// connection is refused. The harness cuts and restores a device's network by creating and removing that file.
//
//   node e2e/obsidian/netproxy.mjs <port> <blockfile>
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { existsSync } from "node:fs";

const [port, blockFile] = [Number(process.argv[2]), process.argv[3]];
if (!port || !blockFile) { console.error("usage: netproxy.mjs <port> <blockfile>"); process.exit(2); }
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); s.on("error", () => s.destroy()); };
const blocked = () => existsSync(blockFile);
const server = createServer((req, res) => {
	// Plain http (not used by the relay, which is https): forward it.
	if (blocked()) { req.socket.destroy(); return; }
	const u = new URL(req.url);
	const up = httpRequest({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
	up.on("error", () => res.destroy());
	req.pipe(up);
});
server.on("connection", track);
server.on("connect", (req, client, head) => {
	if (blocked()) { client.destroy(); return; }
	const [host, p] = req.url.split(":");
	const up = connect(Number(p) || 443, host, () => {
		client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
		if (head.length) up.write(head);
		up.pipe(client);
		client.pipe(up);
	});
	track(up);
	up.on("error", () => client.destroy());
});
setInterval(() => { if (blocked()) for (const s of sockets) if (s !== server) s.destroy(); }, 50);
server.listen(port, "127.0.0.1");
