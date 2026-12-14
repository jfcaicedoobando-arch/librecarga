/** Docker Desktop omite los puertos publicados de una red --internal.
 * El puente sólo conecta sockets en loopback a cuatro destinos fijos.
 */
import net from "node:net";
import { spawn } from "node:child_process";
import { projects } from "./local-config.mjs";
for (const [key, ports] of Object.entries(projects)) {
  for (const [hostPort, destination, port] of [[ports.gateway, "127.0.0.1", 8000], [ports.pg, "pc-" + key + "-db", 5432]]) {
    const server = net.createServer({allowHalfOpen:true}, client => {
      const src = "const s=require('node:net').connect(" + port + "," + JSON.stringify(destination) +
        ");process.stdin.pipe(s);s.pipe(process.stdout);s.on('error',()=>process.exit(1));s.on('close',()=>process.exit());";
      const child = spawn("docker", ["exec","-i","pc-" + key + "-gateway","node","-e",src], {stdio:["pipe","pipe","ignore"], windowsHide:true});
      child.stdin.on("error", () => client.destroy()); child.on("error", () => client.destroy());
      client.on("error", () => child.kill()); client.on("close", () => child.kill());
      child.on("exit", () => client.end());
      client.pipe(child.stdin); child.stdout.pipe(client);
    });
    server.listen(hostPort, "127.0.0.1", () => console.log(key, destination, "en 127.0.0.1:" + hostPort));
  }
}
