import { Schema } from 'minahasa';
import type {
  InferInput,
  InferOutput,
  MinahasaRequest,
  OpenapiOperation,
  RealtimeAdapter,
  RealtimeAsyncapi,
  RealtimeAsyncapiMessage,
  RealtimeMountRuntime,
  StandardSchemaV1,
  StandardTypedV1,
} from 'minahasa';
import { isDeepStrictEqual } from 'node:util';
import type { OutgoingHttpHeaders } from 'node:http';
import type { Socket } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import type { RawData, ServerOptions } from 'ws';

export type WebSocketOptions = Omit<
  ServerOptions,
  'host' | 'port' | 'backlog' | 'server' | 'noServer' | 'path'
>;

export type WebSocketHandler = (
  socket: WebSocket,
  request: MinahasaRequest,
  server: WebSocketServer,
) => void | Promise<void>;

interface WebSocketMetadata {
  options?: WebSocketOptions;
  openapi?: false | OpenapiOperation;
  asyncapi?: false | Omit<RealtimeAsyncapi, 'protocol' | 'address' | 'channels'>;
}

interface WebSocketMessages<Incoming, Outgoing> {
  incoming?: Incoming;
  outgoing?: Outgoing;
}

export interface NativeWebSocketOptions extends WebSocketMetadata {
  handler: WebSocketHandler;
  schema?: WebSocketMessages<StandardTypedV1, StandardTypedV1>;
  onMessage?: never;
}

export interface JsonWebSocketContext<Outgoing> {
  readonly request: MinahasaRequest;
  readonly send: (message: Outgoing) => Promise<void>;
}

export interface JsonWebSocketOptions<
  Incoming extends StandardSchemaV1,
  Outgoing extends StandardSchemaV1,
> extends WebSocketMetadata {
  handler?: never;
  schema: { incoming: Incoming; outgoing: Outgoing };
  onMessage(
    message: InferOutput<Incoming>,
    context: JsonWebSocketContext<InferInput<Outgoing>>,
  ): void | Promise<void>;
}

type Adapter = RealtimeAdapter<WebSocketServer>;
const ownedOptions = ['host', 'port', 'backlog', 'server', 'noServer', 'path'] as const;
const closeGraceMs = 1000;
const managedMaxPayload = 64 * 1024;
const managedMaxQueue = 64;
const managedMaxBufferedBytes = 1024 * 1024;

function snapshotAsyncapi(metadata: WebSocketMetadata['asyncapi']): WebSocketMetadata['asyncapi'] {
  if (!metadata) return metadata;
  const { messages, ...channel } = metadata;
  // Leave malformed message lists intact for core validation when AsyncAPI is enabled.
  if (!messages || typeof messages !== 'object' || Array.isArray(messages)) {
    return structuredClone(metadata);
  }

  // Only the validators themselves are shared. The action map belongs to this definition.
  return {
    ...structuredClone(channel),
    messages: Object.fromEntries(
      Object.entries(messages).map(([id, { schema, ...fields }]) => {
        const message = structuredClone(fields);
        if (schema === undefined) return [id, message];
        if ('~standard' in schema) return [id, { ...message, schema }];
        return [id, { ...message, schema: { ...schema } }];
      }),
    ),
  };
}

function describeMessages(
  schema: WebSocketMessages<StandardTypedV1, StandardTypedV1> | undefined,
): RealtimeAsyncapi['messages'] {
  const { incoming, outgoing } = schema ?? {};
  if (!incoming && !outgoing) return;
  if (
    incoming &&
    outgoing &&
    Schema.canConvert(incoming, 'input') &&
    Schema.canConvert(outgoing, 'output') &&
    isDeepStrictEqual(
      Schema.toJSONSchema(incoming, 'input', 'draft-07'),
      Schema.toJSONSchema(outgoing, 'output', 'draft-07'),
    )
  ) {
    return {
      data: { action: ['receive', 'send'], schema: { receive: incoming, send: outgoing } },
    };
  }

  const messages: Record<string, RealtimeAsyncapiMessage> = {};
  if (incoming) messages['incoming'] = { action: 'receive', schema: incoming };
  if (outgoing) messages['outgoing'] = { action: 'send', schema: outgoing };
  return messages;
}

function jsonText(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (
      entry === undefined ||
      typeof entry === 'bigint' ||
      typeof entry === 'function' ||
      typeof entry === 'symbol' ||
      (typeof entry === 'number' && !Number.isFinite(entry))
    ) {
      throw new TypeError('Outgoing WebSocket message is not JSON serializable.');
    }
    return entry;
  });
}

function useJson<Incoming extends StandardSchemaV1, Outgoing extends StandardSchemaV1>(
  socket: WebSocket,
  request: MinahasaRequest,
  definition: JsonWebSocketOptions<Incoming, Outgoing>,
  reportError: RealtimeMountRuntime['reportError'],
): void {
  const queue: Buffer[] = [];
  let queuedBytes = 0;
  let processing = false;
  let stopped = false;
  const active = () => !stopped && socket.readyState === WebSocket.OPEN;
  function stop() {
    stopped = true;
    queue.length = 0;
    queuedBytes = 0;
  }
  socket.once('close', stop);

  function reject(code: number, reason: string) {
    if (!active()) return;
    stop();
    socket.close(code, reason);
  }

  function failed(cause: unknown) {
    if (!active()) return;
    reject(1011, 'Internal error');
    reportError(new Error('Managed WebSocket message failed.', { cause }));
  }

  async function send(value: InferInput<Outgoing>) {
    if (!active()) return;
    try {
      const result = await Schema.validate(definition.schema.outgoing, value);
      if (!active()) return;
      if (result.issues !== undefined) throw new Error('Outgoing WebSocket validation failed.');
      const text = jsonText(result.value);
      if (socket.bufferedAmount + Buffer.byteLength(text) > managedMaxBufferedBytes) {
        reject(1013, 'Send buffer full');
        return;
      }
      socket.send(text, (error) => {
        if (error) failed(error);
      });
    } catch (cause) {
      failed(cause);
    }
  }

  async function process() {
    processing = true;
    try {
      while (active()) {
        const data = queue.shift();
        if (!data) break;
        let value: unknown;
        try {
          value = JSON.parse(data.toString('utf8'));
        } catch {
          reject(1007, 'Invalid JSON');
          break;
        }
        const result = await Schema.validate(definition.schema.incoming, value);
        if (!active()) break;
        if (result.issues !== undefined) {
          reject(1008, 'Invalid message');
          break;
        }
        await definition.onMessage(result.value, { request, send });
        if (active()) queuedBytes -= data.length;
      }
    } catch (cause) {
      failed(cause);
    } finally {
      processing = false;
    }
  }

  socket.on('message', (raw: RawData, binary) => {
    if (!active()) return;
    if (binary) {
      reject(1003, 'Expected a JSON text frame');
      return;
    }
    const data = Array.isArray(raw)
      ? Buffer.concat(raw)
      : Buffer.isBuffer(raw)
        ? raw
        : Buffer.from(raw);
    if (queue.length >= managedMaxQueue || queuedBytes + data.length > managedMaxBufferedBytes) {
      reject(1013, 'Message queue full');
      return;
    }
    queue.push(data);
    queuedBytes += data.length;
    if (!processing) void process();
  });
}

export function ws(handler: WebSocketHandler): Adapter;
export function ws(options: NativeWebSocketOptions): Adapter;
export function ws<Incoming extends StandardSchemaV1, Outgoing extends StandardSchemaV1>(
  options: JsonWebSocketOptions<Incoming, Outgoing>,
): Adapter;
export function ws<Incoming extends StandardSchemaV1, Outgoing extends StandardSchemaV1>(
  input: WebSocketHandler | NativeWebSocketOptions | JsonWebSocketOptions<Incoming, Outgoing>,
): Adapter {
  const definition = typeof input === 'function' ? { handler: input } : { ...input };
  const native = definition.handler;
  const managed = definition.onMessage;
  if (
    (native !== undefined && typeof native !== 'function') ||
    (managed !== undefined && typeof managed !== 'function') ||
    (native === undefined) === (managed === undefined)
  ) {
    throw new TypeError('Provide either a WebSocket handler or a JSON onMessage callback.');
  }
  if (
    managed &&
    (!Schema.canValidate(definition.schema?.incoming) ||
      !Schema.canValidate(definition.schema?.outgoing))
  ) {
    throw new TypeError(
      'JSON WebSocket mode requires incoming and outgoing Standard Schema validators.',
    );
  }
  const options = { ...definition.options };
  if (
    managed &&
    options.maxPayload !== undefined &&
    (!Number.isSafeInteger(options.maxPayload) || options.maxPayload <= 0)
  ) {
    throw new TypeError('JSON WebSocket maxPayload must be a positive integer.');
  }
  for (const key of ownedOptions) {
    if (Object.hasOwn(options, key))
      throw new TypeError('Minahasa owns the WebSocket option "' + key + '".');
  }
  const schema = definition.schema && { ...definition.schema };
  const openapi = structuredClone(definition.openapi);
  const asyncapi = snapshotAsyncapi(definition.asyncapi);

  return {
    apiVersion: 1,
    name: 'ws',
    describe({ asyncapiEnabled }) {
      const messages =
        asyncapiEnabled !== false && asyncapi !== false
          ? (asyncapi?.messages ?? describeMessages(schema))
          : undefined;
      const docs =
        asyncapi === false
          ? false
          : asyncapi || messages
            ? { ...asyncapi, protocol: 'ws', ...(messages && { messages }) }
            : undefined;
      return {
        upgrade: true,
        pathPolicy: 'parameters',
        ...(openapi !== undefined && { openapi: openapi === false ? false : { GET: openapi } }),
        ...(docs !== undefined && { asyncapi: docs }),
      };
    },
    create({ reportError }) {
      const server = new WebSocketServer({
        ...(managed && { maxPayload: managedMaxPayload }),
        ...options,
        noServer: true,
      });
      const pending = new Set<Socket>();
      const clients = new Set<WebSocket>();
      const headers = new WeakMap<object, OutgoingHttpHeaders>();
      let draining = false;
      let closing: Promise<{ forced: boolean }> | undefined;

      server.on('headers', (lines, request) => {
        for (const [name, value] of Object.entries(headers.get(request) ?? {})) {
          if (value !== undefined) {
            for (const item of Array.isArray(value) ? value : [value])
              lines.push(name + ': ' + item);
          }
        }
      });

      return {
        server,
        handleUpgrade({ request, response, claim }) {
          if (draining || closing) {
            response.status(503).end();
            return;
          }
          const upgrade = claim();
          const { socket, head, complete } = upgrade;
          headers.set(request, upgrade.headers);
          pending.add(socket);
          const release = () => pending.delete(socket);
          socket.once('close', release);
          server.handleUpgrade(request, socket, head, (client) => {
            pending.delete(socket);
            socket.off('close', release);
            clients.add(client);
            client.once('close', () => clients.delete(client));
            client.on('error', (error) => reportError(error));
            complete(101);
            try {
              if (definition.onMessage)
                useJson(
                  client,
                  request,
                  {
                    schema: schema as JsonWebSocketOptions<Incoming, Outgoing>['schema'],
                    onMessage: definition.onMessage,
                  },
                  reportError,
                );
              server.emit('connection', client, request);
              if (native) {
                void Promise.resolve(native(client, request, server)).catch(failHandler);
              }
            } catch (cause) {
              failHandler(cause);
            }

            function failHandler(cause: unknown) {
              client.close(1011, 'Internal error');
              reportError(new Error('Native WebSocket connection handler failed.', { cause }));
            }
          });
        },
        drain() {
          if (draining) return;
          draining = true;
          // Stop pending upgrades without closing already established sessions.
          server.close();
        },
        close(reason) {
          if (closing) return closing;
          const reload = reason === 'reload';
          let forced = pending.size > 0;
          for (const socket of pending) socket.destroy();
          const closed = [...clients].map(
            (client) =>
              new Promise<void>((resolve) => {
                client.once('close', resolve);
                client.close(
                  reload ? 1012 : 1001,
                  reload ? 'Service restart' : 'Server shutting down',
                );
              }),
          );
          const timeout = setTimeout(() => {
            forced ||= clients.size > 0;
            for (const client of clients) client.terminate();
          }, closeGraceMs).unref();
          closed.push(new Promise((resolve) => server.close(() => resolve())));
          closing = Promise.all(closed)
            .then(() => ({ forced }))
            .finally(() => clearTimeout(timeout));
          return closing;
        },
      };
    },
  };
}
