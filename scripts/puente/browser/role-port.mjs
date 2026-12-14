// El Deno hijo anuncia el puerto real de loopback. Los diagnósticos se limitan a categorías y código de salida.
export function waitForRolePort(child, timeout = 15000) {
  return new Promise((resolve, reject) => {
    let pending = "";
    const timer = setTimeout(() => done(Error("Permisos sin aviso de inicio")), timeout);
    function done(error, port) {
      clearTimeout(timer);
      child.off("error", failed);
      child.off("close", closed);
      child.stderr.off("data", receive);
      child.stderr.resume();
      if (error) reject(error);
      else resolve(port);
    }
    function failed() {
      done(Error("No se pudo ejecutar Deno para los permisos"));
    }
    function closed(code) {
      const category = /AddrInUse|Address already in use/.test(pending) ? "puerto ocupado"
        : /NotCapable|PermissionDenied/.test(pending) ? "acceso denegado"
        : /Module not found|not found in cache/.test(pending) ? "módulo ausente" : "inicio incompleto";
      done(Error("Permisos · " + category + " · salida " + code));
    }
    function receive(chunk) {
      pending = (pending + String(chunk)).slice(-4096);
      const match = /^PUENTE_LISTO (\d{1,5})\r?\n/m.exec(pending);
      if (!match) return;
      const port = Number(match[1]);
      if (port < 1024 || port > 65535 || [58441, 58531, 58541].includes(port)) {
        done(Error("Puerto de permisos inválido"));
      } else done(null, port);
    }
    child.once("error", failed);
    child.once("close", closed);
    child.stderr.on("data", receive);
  });
}
