# IsaiahCode in-browser Linux

Free, isolated Linux for IsaiahCode on mobile. The VM runs inside the browser and needs no server.

- `linux/vm-worker.js` boots Linux in a Web Worker and runs commands through the guest agent.
- Emulator: [v86](https://github.com/copy/v86) 0.5.458 (`libv86.js`, `v86.wasm`, BSD-2-Clause, see `V86-LICENSE`).
- Guest: 32-bit Alpine Linux 3.21 with bash, git, Python 3, ripgrep and BusyBox, taken from
  [external-sandbox-v86](https://www.npmjs.com/package/external-sandbox-v86) 0.4.0 (Apache-2.0, see
  `EXTERNAL-SANDBOX-V86-LICENSE`). Component licenses and source links are in `THIRD-PARTY-NOTICES.md` and `licenses/`.

The VM has no network and cannot read the device's files. `/workspace` is a memory disk that
is cleared when the page closes. The first start downloads about 35 MB, which the browser then caches.
