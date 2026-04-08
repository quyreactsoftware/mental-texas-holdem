import MentalPokerGameRoom, {MentalPokerEvent} from "./MentalPokerGameRoom";
import GameRoom from "./GameRoom";
import Peer from "peerjs";
import {TexasHoldemGameRoom, TexasHoldemTableEvent} from "./texas-holdem/TexasHoldemGameRoom";
import ChatRoom, {ChatRoomEvent} from "./ChatRoom";

const PERSISTED_PEER_ID_KEY = 'mental-texas-holdem/peer-id';

function createFallbackPeerId() {
  return `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readBooleanEnv(name: string, defaultValue: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) {
    return defaultValue;
  }
  if (value === '1' || value === 'true' || value === 'yes') {
    return true;
  }
  if (value === '0' || value === 'false' || value === 'no') {
    return false;
  }
  return defaultValue;
}

function readBooleanValue(value: string | null | undefined, defaultValue: boolean): boolean {
  if (!value) {
    return defaultValue;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false;
  }
  return defaultValue;
}

function createPeer(urlParams: URLSearchParams, playerId: string) {
  const hostFromLink = urlParams.get('peerHost')?.trim();
  const hostFromEnv = process.env.REACT_APP_PEER_HOST?.trim();
  let host = hostFromLink || hostFromEnv;

  // If guests open a LAN URL but host configured localhost, point signaling to current page host.
  if (
    host === 'localhost' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    host = window.location.hostname;
  }

  if (!host) {
    return new Peer(playerId);
  }

  const portRaw = urlParams.get('peerPort')?.trim() || process.env.REACT_APP_PEER_PORT?.trim();
  const parsedPort = Number(portRaw);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 9000;
  const path = urlParams.get('peerPath')?.trim() || process.env.REACT_APP_PEER_PATH?.trim() || '/peerjs';
  const secureFromLink = urlParams.get('peerSecure');
  const secure = secureFromLink != null
    ? readBooleanValue(secureFromLink, false)
    : readBooleanEnv('REACT_APP_PEER_SECURE', false);

  return new Peer(playerId, {
    host,
    port,
    path,
    secure,
  });
}

function getOrCreatePersistentPeerId(urlParams: URLSearchParams) {
  const playerIdInUrl = urlParams.get('playerId')?.trim();
  if (playerIdInUrl) {
    return playerIdInUrl;
  }

  const noPersist = urlParams.get('noPersistPlayerId') === '1';
  if (noPersist) {
    return window.crypto?.randomUUID?.() ?? createFallbackPeerId();
  }

  try {
    const existing = window.localStorage.getItem(PERSISTED_PEER_ID_KEY);
    if (existing) {
      return existing;
    }
    const generated = window.crypto?.randomUUID?.() ?? createFallbackPeerId();
    window.localStorage.setItem(PERSISTED_PEER_ID_KEY, generated);
    return generated;
  } catch {
    return window.crypto?.randomUUID?.() ?? createFallbackPeerId();
  }
}

const urlParams = new URLSearchParams(window.location.search);
const playerId = getOrCreatePersistentPeerId(urlParams);
const peer = createPeer(urlParams, playerId);

const gameRoom = new GameRoom<MentalPokerEvent | ChatRoomEvent | TexasHoldemTableEvent>(
  peer, {
    hostId: urlParams.get('gameRoomId') ?? undefined,
    playerId,
  }
);

export const HostId = gameRoom.hostId;

export const TexasHoldem = new TexasHoldemGameRoom(
  gameRoom,
  new MentalPokerGameRoom(gameRoom),
);

export const Chat = new ChatRoom(gameRoom);

window.addEventListener('beforeunload', () => {
  TexasHoldem.close();
  Chat.close();
  gameRoom.close();
  peer.disconnect();
  peer.destroy();
});
