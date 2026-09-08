import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";

async function availablePort() {
  if (process.env.TEST_SERVER_PORT) return process.env.TEST_SERVER_PORT;
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  const port = typeof address === "object" && address ? String(address.port) : "4317";
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

// No default Host header: this app serves one site, and the artifacts host
// the original helper defaulted to does not exist here.
export function request(port, path, host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path, headers: { Host: host } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({
          status: response.statusCode || 0,
          headers: { get: (name) => response.headers[name.toLocaleLowerCase()] || null },
          text: async () => body.toString("utf8"),
          json: async () => JSON.parse(body.toString("utf8")),
        });
      });
    });
    req.setTimeout(30_000, () => req.destroy(new Error(`request timed out: ${path}`)));
    req.on("error", reject);
    req.end();
  });
}

export async function startTestServer() {
  const port = await availablePort();
  const server = spawn("npm", ["run", "start", "--", "-p", port], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let output = "";
  server.stdout.on("data", (chunk) => { output += chunk; });
  server.stderr.on("data", (chunk) => { output += chunk; });

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) break;
    try {
      // Readiness is probed on /en, not /: the bare path is a 307 to the
      // negotiated locale, so a 200 there would never arrive.
      const response = await request(port, "/en");
      if (response.status === 200) {
        return {
          port,
          stop: async () => {
            if (server.exitCode === null && server.pid) {
              process.kill(-server.pid, "SIGTERM");
              await Promise.race([once(server, "exit"), new Promise((resolve) => setTimeout(resolve, 5000))]);
            }
          },
        };
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (server.exitCode === null && server.pid) process.kill(-server.pid, "SIGTERM");
  throw new Error(`Next server did not become ready\n${output}`);
}
