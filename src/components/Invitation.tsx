import DataTestIdAttributes from "../lib/types";
import {HostId} from "../lib/setup";
import React, {useCallback, useRef, useState} from "react";
import {useTimeout} from "../lib/utils";

export default function Invitation(props: DataTestIdAttributes & {
  hostPlayerId: string;
}) {
  const roomUrl = new URL(window.location.href);

  // Ensure invitees do not reuse the host player's identity from query params.
  roomUrl.searchParams.delete('playerId');
  roomUrl.searchParams.delete('noPersistPlayerId');
  roomUrl.searchParams.set('gameRoomId', props.hostPlayerId);

  // Include signaling options in the link so guests can connect to the same signaling server.
  roomUrl.searchParams.set('peerHost', window.location.hostname);
  roomUrl.searchParams.set('peerPort', process.env.REACT_APP_PEER_PORT?.trim() || '9000');
  roomUrl.searchParams.set('peerPath', process.env.REACT_APP_PEER_PATH?.trim() || '/peerjs');
  roomUrl.searchParams.set('peerSecure', process.env.REACT_APP_PEER_SECURE?.trim() || 'false');

  const roomLink = HostId ? window.location.href : roomUrl.toString();

  const [copied, setCopied] = useState(false);
  useTimeout(useCallback(() => {
    if (copied) {
      setCopied(false);
    }
  }, [copied]), 3000);

  const roomLinkInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="invitation input-group" data-testid={props['data-testid'] ?? 'invitation'}>
      <label>Invite others by sharing this link: </label>
      <input
        ref={roomLinkInputRef}
        type="text"
        readOnly={true}
        value={roomLink}
        data-testid="room-link"
        onFocus={(e) => e.target.setSelectionRange(0, e.target.value.length)}
      />
      <button className="copy-link-button" data-testid="copy-link-button" onClick={() => {
        roomLinkInputRef.current?.focus();
        navigator.clipboard.writeText(roomLink).then(() => setCopied(true));
      }}>{copied ? <b>Copied!</b> : 'Copy'}</button>
    </div>
  );
}