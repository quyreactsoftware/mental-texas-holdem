const express = require('express');
const cors = require('cors');
const http = require('http');
const { ExpressPeerServer } = require('peer');

const app = express();
const server = http.createServer(app);

const host = process.env.PEER_SIGNALING_HOST || '0.0.0.0';
const port = Number(process.env.PEER_SIGNALING_PORT || 9000);
const peerPath = process.env.PEER_SIGNALING_PATH || '/peerjs';
const key = process.env.PEER_SIGNALING_KEY || 'peerjs';

// Enable CORS
app.use(cors({
  origin: true,
  credentials: true,
}));

app.use(express.json());

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'peerjs-signaling', path: peerPath, key });
});

const peerServer = ExpressPeerServer(server, {
  key,
  path: '/',
  proxied: true,
  allow_discovery: true,
});

peerServer.on('connection', (client) => {
  console.log(`[PEERJS] Peer connected: ${client.getId()}`);
});

peerServer.on('disconnect', (client) => {
  console.log(`[PEERJS] Peer disconnected: ${client.getId()}`);
});

app.use(peerPath, peerServer);

// Catch-all for undefined routes
app.use((req, res) => {
  console.log(`[PEERJS] 404 - ${req.method} ${req.path}`);
  res.status(404).json({ error: 'Not found', path: req.path });
});

server.listen(port, host, () => {
  console.log(`✓ PeerJS signaling server listening on http://${host}:${port}${peerPath}`);
  console.log(`✓ Key: ${key}`);
  console.log(`✓ CORS enabled for all origins`);
});



