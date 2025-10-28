import 'dotenv/config';
import { createServer as createHttpServer } from 'http';
import { createServer } from './app.js';
import { createWebSocketServer } from './websocket.js';

const PORT = process.env.PORT || 3000;

const app = createServer();
const httpServer = createHttpServer(app);
createWebSocketServer(httpServer);

httpServer.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
  console.log(`WebSocket server is ready`);
});
