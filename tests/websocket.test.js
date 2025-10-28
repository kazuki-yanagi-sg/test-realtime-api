import { jest } from '@jest/globals';
import { createServer } from 'http';
import WebSocket from 'ws';

jest.setTimeout(10000);

async function waitForWebSocketOpen(ws) {
  if (ws.readyState === WebSocket.OPEN) return;
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}

async function waitForWebSocketMessage(ws, predicate) {
  return new Promise((resolve, reject) => {
    const onMessage = (data) => {
      try {
        const parsed = JSON.parse(data.toString());
        if (predicate(parsed)) {
          ws.off('message', onMessage);
          resolve(parsed);
        }
      } catch (error) {
        ws.off('message', onMessage);
        reject(error);
      }
    };

    ws.on('message', onMessage);
    ws.once('close', () => reject(new Error('WebSocket closed before message')));
    ws.once('error', reject);
  });
}

describe('Realtime WebSocket server', () => {
  let server;
  let port;
  let wss;
  let realtimeClientInstance;
  let eventHandlers;
  let createWebSocketServer;
  let currentTurnDetectionType;

  beforeEach(async () => {
    jest.resetModules();

    eventHandlers = {};
    currentTurnDetectionType = null;
    realtimeClientInstance = {
      connect: jest.fn().mockResolvedValue(),
      disconnect: jest.fn(),
      on: jest.fn((eventName, handler) => {
        if (!eventHandlers[eventName]) {
          eventHandlers[eventName] = [];
        }
        eventHandlers[eventName].push(handler);
      }),
      sendUserMessageContent: jest.fn(),
      appendInputAudio: jest.fn(),
      createResponse: jest.fn(),
      updateSession: jest.fn((config) => {
        const turnDetection = config?.turn_detection?.type ?? null;
        currentTurnDetectionType = turnDetection;
      }),
      getTurnDetectionType: jest.fn(() => currentTurnDetectionType),
    };

    const RealtimeClientMock = jest.fn(() => realtimeClientInstance);

    jest.unstable_mockModule('@openai/realtime-api-beta', () => ({
      RealtimeClient: RealtimeClientMock,
    }));

    ({ createWebSocketServer } = await import('../src/server/websocket.js'));

    server = createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    port = server.address().port;
    wss = createWebSocketServer(server);
  });

  afterEach(async () => {
    await new Promise((resolve) => {
      if (wss) {
        wss.clients.forEach((client) => {
          if (client.readyState !== WebSocket.CLOSED) {
            client.terminate();
          }
        });
        wss.close(() => resolve());
        wss = null;
      } else {
        resolve();
      }
    });

    await new Promise((resolve) => server.close(resolve));
  });

  async function setupClient() {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await waitForWebSocketOpen(ws);
    ws.send(JSON.stringify({ type: 'connect' }));
    await waitForWebSocketMessage(ws, (msg) => msg.type === 'connected');
    return ws;
  }

  it('音声データ送信でRealtime APIにPCMが渡る', async () => {
    const ws = await setupClient();
    try {
      ws.send(JSON.stringify({ type: 'send_audio', audio: [0, 1000, -1000] }));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(realtimeClientInstance.appendInputAudio).toHaveBeenCalledTimes(1);
      const [arg] = realtimeClientInstance.appendInputAudio.mock.calls[0];
      expect(arg).toBeInstanceOf(Int16Array);
      expect(Array.from(arg)).toEqual([0, 1000, -1000]);
    } finally {
      await closeWebSocket(ws);
    }
  });

  it('Realtime APIのテキスト応答をWebSocketクライアントへ中継する', async () => {
    const ws = await setupClient();
    try {
      const handlers = eventHandlers['conversation.updated'];
      expect(handlers?.length).toBeGreaterThan(0);
      const conversationUpdated = handlers[0];

      const expectedText = 'こんにちは、こちらはAIです。';
      const expectedItemId = 'item-text-1';

      conversationUpdated({
        item: { id: expectedItemId, role: 'assistant', status: 'in_progress' },
        delta: { text: expectedText },
      });

      const messagePromise = waitForWebSocketMessage(
        ws,
        (msg) => msg.type === 'text_response' && msg.item_id === expectedItemId,
      );

      const conversationEntryPromise = waitForWebSocketMessage(
        ws,
        (msg) =>
          msg.type === 'conversation_entry' &&
          msg.role === 'assistant' &&
          msg.item_id === expectedItemId,
      );

      conversationUpdated({
        item: {
          id: expectedItemId,
          role: 'assistant',
          status: 'completed',
          formatted: { text: expectedText },
        },
        delta: null,
      });

      const message = await messagePromise;
      expect(message.text).toBe(expectedText);

      const conversationEntry = await conversationEntryPromise;
      expect(conversationEntry.text).toBe(expectedText);
      expect(conversationEntry.role).toBe('assistant');
    } finally {
      await closeWebSocket(ws);
    }
  });

  it('Realtime APIの音声応答をWebSocketクライアントへ中継する', async () => {
    const ws = await setupClient();
    try {
      const handlers = eventHandlers['conversation.updated'];
      expect(handlers?.length).toBeGreaterThan(0);
      const conversationUpdated = handlers[0];

      const audioDelta = new Int16Array([0, 1024, -2048]);
      const expectedItemId = 'item-audio-1';
      const expectedPayload = Array.from(new Uint8Array(audioDelta.buffer));

      conversationUpdated({
        item: { id: expectedItemId, role: 'assistant', status: 'in_progress' },
        delta: { audio: audioDelta },
      });

      const messagePromise = waitForWebSocketMessage(
        ws,
        (msg) => msg.type === 'audio_response' && msg.item_id === expectedItemId,
      );

      const conversationEntryPromise = waitForWebSocketMessage(
        ws,
        (msg) =>
          msg.type === 'conversation_entry' &&
          msg.role === 'assistant' &&
          msg.item_id === expectedItemId,
      );

      conversationUpdated({
        item: {
          id: expectedItemId,
          role: 'assistant',
          status: 'completed',
          formatted: { audio: audioDelta, text: '音声のみ応答' },
        },
        delta: null,
      });

      const message = await messagePromise;
      expect(message.audio).toEqual(expectedPayload);

      const conversationEntry = await conversationEntryPromise;
      expect(conversationEntry.text).toBe('音声のみ応答');
      expect(conversationEntry.role).toBe('assistant');
    } finally {
      await closeWebSocket(ws);
    }
  });

  it('接続時にサーバーVADを有効化する', async () => {
    const ws = await setupClient();
    try {
      expect(realtimeClientInstance.updateSession).toHaveBeenCalledWith(expect.objectContaining({
        turn_detection: expect.objectContaining({
          type: 'server_vad',
          create_response: true,
          interrupt_response: true,
        }),
      }));
    } finally {
      await closeWebSocket(ws);
    }
  });

  it('ユーザー音声の文字起こしをWebSocketクライアントへ転送する', async () => {
    const ws = await setupClient();
    try {
      const handlers = eventHandlers['conversation.updated'];
      expect(handlers?.length).toBeGreaterThan(0);
      const conversationUpdated = handlers[0];

      const expectedTranscript = 'こんにちは';
      const expectedItemId = 'item-user-1';

      conversationUpdated({
        item: { id: expectedItemId, role: 'user', status: 'in_progress' },
        delta: { transcript: 'こんに' },
      });

      conversationUpdated({
        item: { id: expectedItemId, role: 'user', status: 'in_progress' },
        delta: { transcript: 'ちは' },
      });

      const messagePromise = waitForWebSocketMessage(
        ws,
        (msg) =>
          msg.type === 'conversation_entry' &&
          msg.role === 'user' &&
          msg.item_id === expectedItemId,
      );

      conversationUpdated({
        item: {
          id: expectedItemId,
          role: 'user',
          status: 'completed',
          formatted: { transcript: expectedTranscript },
        },
        delta: null,
      });

      const message = await messagePromise;
      expect(message.text).toBe(expectedTranscript);
      expect(message.role).toBe('user');
    } finally {
      await closeWebSocket(ws);
    }
  });

  it('サーバーのconversation.interruptedイベントで割り込み通知を送る', async () => {
    const ws = await setupClient();
    try {
      const handlers = eventHandlers['conversation.interrupted'];
      expect(handlers?.length).toBeGreaterThan(0);

      const [serverSideWs] = Array.from(wss.clients);
      expect(serverSideWs).toBeDefined();
      const sendSpy = jest.spyOn(serverSideWs, 'send');

      handlers[0]();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sendSpy).toHaveBeenCalledWith(
        expect.stringContaining('"assistant_interrupted"')
      );

      sendSpy.mockRestore();
    } finally {
      await closeWebSocket(ws);
    }
  });

  it('サーバーVAD有効時はaudio_endでcreateResponseを呼ばない', async () => {
    const ws = await setupClient();
    try {
      ws.send(JSON.stringify({ type: 'audio_end' }));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(realtimeClientInstance.createResponse).not.toHaveBeenCalled();
    } finally {
      await closeWebSocket(ws);
    }
  });
});
async function closeWebSocket(ws) {
  if (!ws) return;
  if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
    return new Promise((resolve) => ws.once('close', resolve));
  }
  await new Promise((resolve, reject) => {
    ws.once('close', resolve);
    ws.once('error', reject);
    ws.close();
  });
}
