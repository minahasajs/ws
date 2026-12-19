import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';
import { ws } from '@minahasa.js/ws';

const localhost = new VirtualHost({
  default: true,
  openapi: {
    enabled: true,
    includeUndocumented: true,
  },
  asyncapi: {
    enabled: true,
    includeUndocumented: true,
  },
});

localhost.get('/', (_request, response) => {
  response.status(200).json({
    success: true,
    message: `Welcome to ${process.env['APP_NAME']}`,
  });
});

localhost.realtime(
  '/chat',
  ws((socket) => {
    socket.on('message', (data, isBinary) => {
      const decoded = !isBinary ? data.toString() : data;

      if (typeof decoded === 'string' && decoded.toLowerCase().includes('halo')) {
        socket.send('Halo juga!');
      }

      console.log('data', decoded);
    });
  }),
);
export default defineApp({
  vhosts: { localhost },
});
