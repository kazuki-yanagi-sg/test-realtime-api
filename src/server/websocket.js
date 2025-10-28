import { WebSocketServer } from "ws";
import { RealtimeClient } from "@openai/realtime-api-beta";

export function createWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer });

  wss.on("connection", (ws) => {
    console.log("Client connected");

    const openaiClient = new RealtimeClient({
      apiKey: process.env.OPENAI_API_KEY,
    });

    let isConnected = false;
    const conversationState = {
      itemAggregates: new Map(),
      emittedItems: new Set(),
    };

    ws.on("message", async (message) => {
      try {
        const data = JSON.parse(message.toString());

        switch (data.type) {
          case "connect":
            await handleConnect(openaiClient, ws, conversationState);
            isConnected = true;
            break;

          case "disconnect":
            handleDisconnect(openaiClient, ws);
            isConnected = false;
            conversationState.itemAggregates.clear();
            conversationState.emittedItems.clear();
            break;

          case "send_text":
            if (isConnected) {
              await handleSendText(openaiClient, data.text);
            } else {
              ws.send(
                JSON.stringify({
                  type: "error",
                  message: "Not connected to Realtime API",
                })
              );
            }
            break;

          case "send_audio":
            if (isConnected) {
              await handleSendAudio(openaiClient, data.audio, ws);
            } else {
              ws.send(
                JSON.stringify({
                  type: "error",
                  message: "Not connected to Realtime API",
                })
              );
            }
            break;

          case "audio_end":
            handleAudioEnd(openaiClient);
            break;

          default:
            ws.send(
              JSON.stringify({
                type: "error",
                message: `Unknown message type: ${data.type}`,
              })
            );
        }
      } catch (error) {
        console.error("Error processing message:", error);
        ws.send(
          JSON.stringify({
            type: "error",
            message: error.message,
          })
        );
      }
    });

    ws.on("close", () => {
      console.log("Client disconnected");
      if (isConnected) {
        openaiClient.disconnect();
      }
      conversationState.itemAggregates.clear();
      conversationState.emittedItems.clear();
    });

    ws.on("error", (error) => {
      console.error("WebSocket error:", error);
    });
  });

  return wss;
}

async function handleConnect(openaiClient, ws, state) {
  try {
    console.log("Attempting to connect to Realtime API...");
    await openaiClient.connect();
    openaiClient.updateSession({
      turn_detection: {
        type: "server_vad",
        threshold: 0.7,
        prefix_padding_ms: 300,
        silence_duration_ms: 500,
        create_response: true,
        interrupt_response: true,
      },
      input_audio_transcription: {
        model: "whisper-1",
      },
    });
    console.log("Successfully connected to Realtime API");

    openaiClient.on("conversation.updated", (event) => {
      accumulateAndEmitResponses(event, ws, state);
    });

    openaiClient.on("conversation.interrupted", () => {
      ws.send(
        JSON.stringify({
          type: "assistant_interrupted",
        })
      );
    });

    openaiClient.on("error", (error) => {
      console.error("Realtime API error:", error);
      ws.send(
        JSON.stringify({
          type: "error",
          message: error.message,
        })
      );
    });

    ws.send(
      JSON.stringify({
        type: "connected",
        message: "Connected to Realtime API",
      })
    );

    console.log("Connected to Realtime API");
  } catch (error) {
    console.error("Failed to connect to Realtime API:", error);
    console.error("Error stack:", error.stack);
    ws.send(
      JSON.stringify({
        type: "error",
        message: `Failed to connect: ${error.message}`,
      })
    );
  }
}

function handleDisconnect(openaiClient, ws) {
  openaiClient.disconnect();
  ws.send(
    JSON.stringify({
      type: "disconnected",
      message: "Disconnected from Realtime API",
    })
  );
  console.log("Disconnected from Realtime API");
}

async function handleSendText(openaiClient, text) {
  openaiClient.sendUserMessageContent([{ type: "input_text", text }]);
}

async function handleSendAudio(openaiClient, audioData, ws) {
  if (!Array.isArray(audioData) && !(audioData instanceof ArrayBuffer) && !(audioData instanceof Int16Array)) {
    ws?.send(
      JSON.stringify({
        type: "error",
        message: "Invalid audio payload",
      })
    );
    return false;
  }

  if (Array.isArray(audioData) && audioData.length === 0) {
    console.warn("Received empty audio array from client");
    return false;
  }

  const audioArray = audioData instanceof Int16Array ? audioData : Array.isArray(audioData) ? Int16Array.from(audioData) : new Int16Array(audioData);

  const sampleCount = audioArray.length;
  console.log(`Receiving audio data: ${sampleCount} samples`);

  if (audioArray.length === 0) {
    console.warn("Converted audio array is empty, skipping append");
    return false;
  }
  openaiClient.appendInputAudio(audioArray);
  console.log("Audio data sent to Realtime API");
  return true;
}

function handleAudioEnd(openaiClient) {
  const turnDetectionType =
    typeof openaiClient.getTurnDetectionType === "function"
      ? openaiClient.getTurnDetectionType()
      : null;

  if (turnDetectionType === null) {
    openaiClient.createResponse();
    console.log("Requested response generation from Realtime API");
  } else {
    console.log(
      `audio_end received while turn detection "${turnDetectionType}" is active; skipping manual response trigger`
    );
  }
}

function accumulateAndEmitResponses(event, ws, state) {
  const { item, delta } = event;
  if (!item?.id) {
    return;
  }

  const { itemAggregates, emittedItems } = state;
  const itemId = item.id;

  const aggregate = itemAggregates.get(itemId) ?? {
    text: "",
    transcript: "",
    audio: null,
    role: item.role ?? null,
  };

  if (!aggregate.role && item.role) {
    aggregate.role = item.role;
  }

  if (typeof delta?.text === "string") {
    aggregate.text += delta.text;
  }

  if (delta?.audio) {
    aggregate.audio = aggregate.audio
      ? mergeInt16Arrays(aggregate.audio, delta.audio)
      : asInt16Array(delta.audio);
  }

  if (delta?.transcript) {
    aggregate.transcript += delta.transcript;
  }

  if (typeof item.formatted?.text === "string") {
    aggregate.text = item.formatted.text;
  }

  if (item.formatted?.audio) {
    aggregate.audio = asInt16Array(item.formatted.audio);
  }

  if (item.formatted?.transcript) {
    aggregate.transcript = item.formatted.transcript;
  }

  itemAggregates.set(itemId, aggregate);

  const isCompleted = item.status === "completed";
  if (!isCompleted || emittedItems.has(itemId)) {
    return;
  }

  if (aggregate.role === "assistant") {
    const assistantText =
      aggregate.transcript || aggregate.text || "";

    if (assistantText) {
      ws.send(
        JSON.stringify({
          type: "text_response",
          text: assistantText,
          item_id: itemId,
        })
      );

      ws.send(
        JSON.stringify({
          type: "conversation_entry",
          role: "assistant",
          text: assistantText,
          item_id: itemId,
        })
      );
    }

    if (aggregate.audio instanceof Int16Array && aggregate.audio.length > 0) {
      const audioBuffer = convertInt16ArrayToBuffer(aggregate.audio);
      ws.send(
        JSON.stringify({
          type: "audio_response",
          audio: Array.from(new Uint8Array(audioBuffer)),
          item_id: itemId,
        })
      );
    }
  } else if (aggregate.role === "user") {
    const userText = aggregate.transcript || aggregate.text || "";
    if (userText) {
      ws.send(
        JSON.stringify({
          type: "conversation_entry",
          role: "user",
          text: userText,
          item_id: itemId,
        })
      );
    }
  }

  emittedItems.add(itemId);
  itemAggregates.delete(itemId);

  if (aggregate.role === "assistant") {
    // no-op: rely on server interruption handling
  }
}

function convertInt16ArrayToBuffer(int16Array) {
  const buffer = new ArrayBuffer(int16Array.length * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < int16Array.length; i++) {
    view.setInt16(i * 2, int16Array[i], true);
  }

  return buffer;
}

function mergeInt16Arrays(first, second) {
  const firstArray = asInt16Array(first);
  const secondArray = asInt16Array(second);
  if (firstArray.length === 0) return secondArray;
  if (secondArray.length === 0) return firstArray;
  const merged = new Int16Array(firstArray.length + secondArray.length);
  merged.set(firstArray, 0);
  merged.set(secondArray, firstArray.length);
  return merged;
}

function asInt16Array(source) {
  if (!source) {
    return new Int16Array(0);
  }
  if (source instanceof Int16Array) {
    return source;
  }
  if (Array.isArray(source)) {
    return Int16Array.from(source);
  }
  if (ArrayBuffer.isView(source)) {
    return new Int16Array(source.buffer);
  }
  if (source instanceof ArrayBuffer) {
    return new Int16Array(source);
  }
  throw new TypeError("Unsupported audio buffer type");
}
