# @minahasa.js/ws

Mount native WebSocket connections on a Minahasa application, virtual host, or router.

[Documentation](https://minahasajs.bintvn.com/guide/plugins/ws) · [npm](https://www.npmjs.com/package/@minahasa.js/ws) · [Changelog](./CHANGELOG.md)

[![npm version](https://img.shields.io/npm/v/@minahasa.js/ws.svg?style=flat-square)](https://www.npmjs.com/package/@minahasa.js/ws)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

Public APIs may change between `0.x` releases.

Run this command once the exact versions are available on npm. For candidate archives, install the matching core and plugin tarballs in the same command and keep any transport versions shown here.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/ws@0.0.2" ws@8.23.3
```

For TypeScript projects, install the type declarations for the native WebSocket callbacks.

```sh
npm install --save-dev --save-exact @types/ws@8.18.2
```

```ts
import minahasa, { defineApp } from 'minahasa';
import { ws } from '@minahasa.js/ws';

const app = minahasa();

app.realtime(
  '/echo',
  ws((socket) => {
    socket.on('message', (data, isBinary) => {
      socket.send(data, { binary: isBinary });
    });
  }),
);

export default defineApp({ app });
```

Connect with `new WebSocket('ws://localhost:3000/echo')`. Use `ws({ schema: { incoming, outgoing }, onMessage })` for managed JSON validation. Each mounted definition has its own WebSocket server and closes when its mount is stopped or removed.

See the [Minahasa.js Realtime Guide](https://minahasajs.bintvn.com/guide/realtime) for local setup, typed engine lookup, and AsyncAPI.

To mount on a virtual host, add `"@minahasa.js/virtual-host@0.0.1"` to the install command and follow the [virtual-host example](https://minahasajs.bintvn.com/guide/plugins/ws).

## Compatibility with Minahasa 0.0.12

Plugin 0.0.2 also accepts core 0.0.12. Use that core version’s `VirtualHost` import and CLI entry in existing applications. The repository example uses the current candidate versions.

Once plugin 0.0.1 is in the registry, the compatible upgrade command for that core version is below.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.12 "@minahasa.js/ws@0.0.1" ws@8.23.3
```

For released CLI commands with core 0.0.14, install `@minahasa.js/cli` separately. Use a regular dependency when production runs `minahasa start`; otherwise a dev dependency is sufficient. The repository example uses the unreleased global CLI workflow; see the [migration preview](https://github.com/bintvn/minahasa/blob/main/docs/next/global-cli.md). This plugin retains its core peer requirement.
