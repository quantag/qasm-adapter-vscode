// config.ts

// Backend of the desktop extension. Port 444: the HTTP services by name (/files, /auth, /pyzx,
// ...; Apache of this server forwards the ones not moved there yet to the old server
// cryspprod3); port 5555: QSCore (DAP).
export const BACKEND_URL = "https://cloud.quantag-it.com:444";
export const DEBUG_SERVER_HOST = "cloud.quantag-it.com";
export const DEBUG_SERVER_PORT = 5555;

// Old debugger hosts that users' config.json may still name in "debug.server" / "run.server".
// The program files are uploaded to BACKEND_URL, so QSCore must be on the same server.
export const LEGACY_DEBUG_HOSTS = ["node3.quantag-it.com", "cryspprod3.quantag-it.com"];

export const Config: Record<string, string> = {
  // Auth
  "auth.check": `${BACKEND_URL}/auth/check_token_ready`,
  "auth.start": `${BACKEND_URL}/auth/google-auth-start`,

  // File / session management
  "prepare.data": `${BACKEND_URL}/files/public/prepareData`,
  "submit.files": `${BACKEND_URL}/files/public/submitFiles`,
  "get.image": `${BACKEND_URL}/files/public/getImage`,
  "get.file": `${BACKEND_URL}/files/public/getFile`,

  // CUDA-Q
  "cudaq.run": `${BACKEND_URL}/cudaq/cudaq/run`,

  // Transpiler
  "transpile": `${BACKEND_URL}/transpile/transpile`,

  // PyZX
  "pyzx.optimize": `${BACKEND_URL}/pyzx/optimize`,
  "pyzx.render": `${BACKEND_URL}/pyzx/render`,
   "pyzx.render2": `${BACKEND_URL}/pyzx/rend`,

  // QEC
  "qec.transform": `${BACKEND_URL}/qec/qec_transform`,

  // Backends
  "ibmq.submit": "https://quantum.quantag-it.com/api5/submit_ibm_job",
  "zi.run": "https://cryspprod2.quantag-it.com:4043/api2/run",
  "qvm.submit": "https://quantum.quantag-it.com/api/jobs/submit",

  // Compiler
  "qasm2qir": "https://api.quantag-it.com/qasm2qir",

  "ai.generate": "https://quantum.quantag-it.com/api/ai/generate",

  // Web frontend
  "circuit.web": "https://quantag-it.com/quantum/#/qcd?id=",

  "getuser.by_googleid": "https://quantum.quantag-it.com/api/getuser_by_googleid",
  "bqskit.optimize" : "https://cloud.quantag-it.com/api4/optimize",

  "get.config": "https://quantum.quantag-it.com/api5/get_config"
};
// Old backend address in the config the server sends after login (get_config): it still
// names it for older extension versions, which use the old server for everything.
const LEGACY_BACKEND_URL = "https://cryspprod3.quantag-it.com:444";

// Service paths of the old server and their names on BACKEND_URL (Apache of the backend
// server maps the names back to the services; docker/apache in qdb-qscore)
export const LEGACY_SERVICE_PATHS: Record<string, string> = {
  "/api2": "/files",       // upload service (dapp)
  "/api10": "/auth",       // Google login helper
  "/api15": "/transpile",  // transpiler (q3d)
  "/api16": "/pyzx",       // PyZX optimize / render
  "/api17": "/guppy",      // Guppy compiler
  "/api19": "/cudaq",      // CUDA-Q kernel run
  "/api22": "/qec",        // QEC transform
};

/**
 * A service URL with the old backend address and service path replaced by BACKEND_URL and
 * the service name: https://cryspprod3.quantag-it.com:444/api16/optimize -> BACKEND_URL/pyzx/optimize.
 * Other URLs are returned unchanged.
 */
export function toCurrentBackend(url: string): string {
  if (typeof url !== "string" || !(url === LEGACY_BACKEND_URL || url.startsWith(LEGACY_BACKEND_URL + "/"))) {
    return url;
  }
  const path = url.slice(LEGACY_BACKEND_URL.length);
  for (const [oldPath, name] of Object.entries(LEGACY_SERVICE_PATHS)) {
    if (path === oldPath || path.startsWith(oldPath + "/") || path.startsWith(oldPath + "?")) {
      return BACKEND_URL + name + path.slice(oldPath.length);
    }
  }
  return BACKEND_URL + path;
}

// helper to update config dynamically (config from the server after login); the old
// backend address becomes BACKEND_URL, so the files and the debugger stay on one server
export function updateConfig(newCfg: Record<string, string>) {
  for (const [k, v] of Object.entries(newCfg)) {
    Config[k] = toCurrentBackend(v);
  }
}