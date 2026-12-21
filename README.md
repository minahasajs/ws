# @minahasa.js/ws

Mount native WebSocket connections on a Minahasa application, virtual host, or router.

[Documentation](https://minahasajs.bintvn.com/guide/plugins/ws) · [npm](https://www.npmjs.com/package/@minahasa.js/ws) · [Changelog](./CHANGELOG.md)

[![npm version](https://img.shields.io/npm/v/@minahasa.js/ws.svg?style=flat-square)](https://www.npmjs.com/package/@minahasa.js/ws)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

Public APIs may change between `0.x` releases.

## Installation

```sh
npm install minahasa@ "@minahasa.js/ws" ws@8.23.3
```

For TypeScript projects, install the type declarations for the native WebSocket callbacks.

```sh
npm install --D @types/ws@8.18.2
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
