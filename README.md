# @minahasa.js/ws

Mount native WebSocket connections on a Minahasa virtual host or router. Requires Minahasa `^0.0.12` for the realtime adapter v1 API.

[Documentation](https://minahasajs.bintvn.com/guide/plugins/ws) · [npm](https://www.npmjs.com/package/@minahasa.js/ws) · [Changelog](./CHANGELOG.md)

[![npm version](https://img.shields.io/npm/v/@minahasa.js/ws.svg?style=flat-square)](https://www.npmjs.com/package/@minahasa.js/ws)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

Public APIs may change between `0.x` releases.

```ts
import { defineApp, VirtualHost } from 'minahasa';
import { ws } from '@minahasa.js/ws';

const host = new VirtualHost({ default: true });

host.realtime(
  '/echo',
  ws((socket) => {
    socket.on('message', (data, isBinary) => {
      socket.send(data, { binary: isBinary });
    });
  }),
);

export default defineApp({ vhosts: { host } });
```

Connect with `new WebSocket('ws://localhost:3000/echo')`. Use `ws({ schema: { incoming, outgoing }, onMessage })` for managed JSON validation. Each mounted definition has its own WebSocket server and closes when its mount is stopped or removed.

See the [Minahasa.js Realtime Guide](https://minahasajs.bintvn.com/guide/realtime) for local setup, typed engine lookup, and AsyncAPI.
