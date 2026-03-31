import MentalPokerGameRoom, {MentalPokerEvent} from "./MentalPokerGameRoom";
import GameRoom from "./GameRoom";
import Peer from "peerjs";
import {TexasHoldemGameRoom, TexasHoldemTableEvent} from "./texas-holdem/TexasHoldemGameRoom";
import ChatRoom, {ChatRoomEvent} from "./ChatRoom";

const PERSISTED_PEER_ID_KEY = 'mental-texas-holdem/peer-id';

function createFallbackPeerId() {
  return `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreatePersistentPeerId() {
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

const peer = new Peer();

const gameRoom = new GameRoom<MentalPokerEvent | ChatRoomEvent | TexasHoldemTableEvent>(
  peer, {
    hostId: new URLSearchParams(window.location.search).get('gameRoomId') ?? undefined,
    playerId: getOrCreatePersistentPeerId(),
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
