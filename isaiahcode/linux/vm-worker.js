/* IsaiahCode in-browser Linux.
 *
 * Boots a 32-bit Alpine Linux VM (bash, git, python3, ripgrep, busybox) inside the v86
 * WebAssembly emulator, in this Web Worker. It runs entirely on the user's device and in the
 * browser's sandbox: it has no network and cannot see the phone's files. Free, no server.
 *
 * Commands go to a small agent inside the guest over the second serial port. Each message is a
 * 4-byte big-endian length followed by JSON (protocol from external-sandbox-v86, Apache-2.0).
 *
 * Messages from the page:
 *   { type: "boot" }
 *   { type: "exec", id, command, cwd, timeoutMs }
 * Messages to the page:
 *   { type: "status", text }            boot progress
 *   { type: "ready" }
 *   { type: "result", id, stdout, exitCode, timedOut, truncated, durationMs }
 *   { type: "error", id?, message }
 */
/* global V86 */
importScripts("libv86.js");

const BASE = self.location.href.replace(/[^/]*$/, "");
const CMDLINE = "console=ttyS0,115200 quiet loglevel=3 rdinit=/init panic=-1 acpi=off pci=nomsi";
const MAX_OUTPUT = 256 * 1024;

let emulator = null;
let booting = null;
let nextId = 1;
const pending = new Map(); // request id -> {resolve, reject}
const processes = new Map(); // processId -> collector
const early = new Map(); // processId -> events that arrived before the start reply

const post = (m) => self.postMessage(m);
const enc = new TextEncoder();
const dec = new TextDecoder();

function frame(message) {
  const body = enc.encode(JSON.stringify(message));
  const out = new Uint8Array(body.length + 4);
  new DataView(out.buffer).setUint32(0, body.length);
  out.set(body, 4);
  return out;
}

// Incremental frame decoder for serial1.
let header = new Uint8Array(4), headerUsed = 0, body = null, bodyUsed = 0;
function feed(byte) {
  if (!body) {
    header[headerUsed++] = byte;
    if (headerUsed < 4) return;
    const size = new DataView(header.buffer).getUint32(0);
    headerUsed = 0;
    if (!size || size > 1024 * 1024) return; // resync on garbage
    body = new Uint8Array(size);
    bodyUsed = 0;
    return;
  }
  body[bodyUsed++] = byte;
  if (bodyUsed < body.length) return;
  const text = dec.decode(body);
  body = null;
  let msg;
  try { msg = JSON.parse(text); } catch { return; }
  receive(msg);
}

function receive(msg) {
  if (typeof msg.event === "string") {
    if (msg.event === "ready") { readyResolve?.(); return; }
    if (!msg.event.startsWith("process.")) return;
    const collector = processes.get(msg.processId);
    if (collector) collector(msg);
    else {
      const list = early.get(msg.processId) || [];
      list.push(msg);
      early.set(msg.processId, list);
    }
    return;
  }
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  if (msg.error) p.reject(new Error(String(msg.error.message || msg.error.code || "Guest error")));
  else p.resolve(msg.result);
}

function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    emulator.serial_send_bytes(1, frame({ id, method, params }));
  });
}

let readyResolve = null;

function boot() {
  if (booting) return booting;
  booting = new Promise((resolve, reject) => {
    post({ type: "status", text: "Downloading Linux (about 35 MB, only the first time)…" });
    let log = "";
    const timer = setTimeout(() => reject(new Error("Linux took too long to start. Close IsaiahCode and try again.")), 300_000);
    readyResolve = () => { clearTimeout(timer); post({ type: "ready" }); resolve(); };
    try {
      emulator = new V86({
        wasm_path: BASE + "v86.wasm",
        memory_size: 320 * 1024 * 1024,
        vga_memory_size: 2 * 1024 * 1024,
        bios: { url: BASE + "seabios.bin" },
        vga_bios: { url: BASE + "vgabios.bin" },
        bzimage: { url: BASE + "bzimage", async: false },
        initrd: { url: BASE + "initrd.img", async: false },
        cmdline: CMDLINE,
        uart1: true,
        filesystem: {},
        autostart: true,
        disable_keyboard: true,
        disable_mouse: true,
        disable_speaker: true,
      });
    } catch (e) {
      clearTimeout(timer);
      reject(e);
      return;
    }
    emulator.add_listener("download-progress", (e) => {
      if (e && e.total) post({ type: "status", text: `Downloading Linux… ${Math.round((e.loaded / e.total) * 100)}% (file ${e.file_index + 1} of ${e.file_count})` });
    });
    emulator.add_listener("emulator-loaded", () => post({ type: "status", text: "Starting Linux…" }));
    emulator.add_listener("serial1-output-byte", feed);
    emulator.add_listener("serial0-output-byte", (b) => {
      log = (log + String.fromCharCode(b)).slice(-4000);
      const fatal = /V86_BOOT_FATAL: ([^\r\n]*)[\r\n]/.exec(log);
      if (fatal) { clearTimeout(timer); reject(new Error("Linux failed to start: " + fatal[1])); }
    });
  });
  booting.catch(() => { booting = null; });
  return booting;
}

function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function exec({ id, command, cwd, timeoutMs }) {
  await boot();
  const started = performance.now();
  const chunks = [];
  let size = 0, truncated = false, timedOut = false;
  let pid = null, killTimer = null;
  const done = new Promise((resolve) => {
    const collector = (m) => {
      if (m.event === "process.output") {
        const bytes = b64ToBytes(String(m.data || ""));
        size += bytes.length;
        if (size <= MAX_OUTPUT) chunks.push(bytes); else truncated = true;
      } else if (m.event === "process.exited") {
        resolve(typeof m.exitCode === "number" ? m.exitCode : 128 + (m.signal || 0));
      }
    };
    (async () => {
      const start = await request("process.start", {
        argv: ["/bin/bash", "-c", command],
        cwd: cwd || "/workspace",
        env: { HOME: "/home/agent", TERM: "dumb", LANG: "C.UTF-8" },
        stdin: false,
      });
      pid = start.processId;
      processes.set(pid, collector);
      for (const m of early.get(pid) || []) collector(m);
      early.delete(pid);
      killTimer = setTimeout(() => {
        timedOut = true;
        request("process.signal", { processId: pid, signal: 9 }).catch(() => {});
      }, Math.max(1000, Math.min(timeoutMs || 60_000, 600_000)));
    })().catch((e) => resolve({ error: e }));
  });
  const exit = await done;
  clearTimeout(killTimer);
  if (pid != null) processes.delete(pid);
  if (exit && exit.error) {
    const msg = String(exit.error.message || exit.error);
    if (/ENOENT|chdir|No such file/i.test(msg)) {
      return { stdout: `bash: cd: ${cwd}: No such file or directory`, exitCode: 1, timedOut: false, truncated: false };
    }
    throw exit.error;
  }
  const all = new Uint8Array(Math.min(size, MAX_OUTPUT));
  let o = 0;
  for (const c of chunks) { all.set(c.subarray(0, all.length - o), o); o += c.length; if (o >= all.length) break; }
  return { stdout: dec.decode(all), exitCode: exit, timedOut, truncated, durationMs: Math.round(performance.now() - started) };
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === "boot") await boot();
    else if (m.type === "exec") post({ type: "result", id: m.id, ...(await exec(m)) });
  } catch (err) {
    post({ type: "error", id: m.id, message: String(err && err.message || err) });
  }
};
