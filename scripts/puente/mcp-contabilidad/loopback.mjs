// Sólo en Linux con la red del motor local aislado. Los cuatro puertos se
// resuelven una vez a partir de las etiquetas y las direcciones de ese motor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, connect, isIPv4 } from "node:net";
import { projects } from "../local-config.mjs";
import { checkNetwork } from "../browser/apps.mjs";
import { docker, net } from "../local-docker.mjs";

checkNetwork();
assert.equal(process.platform, "linux");
assert.ok(!/^\S+\s+00000000\s+/m.test(readFileSync("/proc/net/route", "utf8")));
const routes = [];
for (const key of ["lp", "lc"]) {
  for (const [service, port, local] of [
    ["gateway", 8000, projects[key].gateway],
    ["db", 5432, projects[key].pg],
  ]) {
    const info = JSON.parse(docker(["inspect", "pc-" + key + "-" + service]).stdout)[0];
    assert.equal(info.Config.Labels["dev.librecarga.puente-contable"], "local-v1");
    assert.equal(info.State.Running, true);
    const networks = info.NetworkSettings.Networks;
    assert.deepEqual(Object.keys(networks), [net]);
    const host = networks[net].IPAddress;
    assert.ok(isIPv4(host));
    routes.push({ key, service, port, host, local });
  }
}
for (const { key, service, port, host, local } of routes) {
  createServer((client) => {
    const peer = connect(port, host);
    client.on("error", () => peer.destroy());
    peer.on("error", () => client.destroy());
    client.on("close", () => peer.destroy());
    peer.on("close", () => client.end());
    client.setNoDelay();
    peer.setNoDelay();
    client.pipe(peer);
    peer.pipe(client);
  }).listen(local, "127.0.0.1", () => console.log(key, service, local));
}
