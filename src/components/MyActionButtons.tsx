import {Board, Hole} from "../lib/rules";
import React, {useEffect, useRef} from "react";
import ActionButtons from "./ActionButtons";

export default function MyActionButtons(props: {
  playerId?: string;
  players?: string[];
  whoseTurnAndCallAmount: {
    whoseTurn: string;
    callAmount: number;
    minimumBetAmount: number;
    turnTimeoutSeconds: number;
    turnDeadlineAt?: number;
  } | null;
  hole?: Hole;
  board: Board;
  currentRoundFinished: boolean;
  potAmount: number;
  bankrolls: Map<string, number>;
  fireBet: (amount: number) => void;
  fireFold: () => void;
}) {
  const {
    playerId,
    players,
    whoseTurnAndCallAmount,
    hole,
    board,
    currentRoundFinished,
    potAmount,
    bankrolls,
    fireBet,
    fireFold,
  } = props;

  const previousTurnRef = useRef<string | undefined>();

  useEffect(() => {
    if (whoseTurnAndCallAmount?.whoseTurn !== playerId || !playerId) {
      previousTurnRef.current = whoseTurnAndCallAmount?.whoseTurn;
      return;
    }
    if (previousTurnRef.current === playerId) {
      return;
    }
    previousTurnRef.current = playerId;

    try {
      const audioContext = new window.AudioContext();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      gainNode.gain.value = 0.08;
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.12);
      oscillator.onended = () => {
        audioContext.close().catch(() => undefined);
      };
    } catch {
      // no-op if browser blocks audio playback
    }
  }, [playerId, whoseTurnAndCallAmount?.whoseTurn]);

  if (!playerId || !players || whoseTurnAndCallAmount?.whoseTurn !== playerId || !board || !hole || currentRoundFinished) {
    return <></>;
  }

  return <ActionButtons
    potAmount={potAmount}
    bankroll={bankrolls.get(playerId) ?? 0}
    fireBet={fireBet}
    fireFold={fireFold}
    callAmount={whoseTurnAndCallAmount?.callAmount ?? 0}
    minimumBetAmount={whoseTurnAndCallAmount?.minimumBetAmount ?? 2}
    turnTimeoutSeconds={whoseTurnAndCallAmount?.turnTimeoutSeconds ?? 10}
    turnDeadlineAt={whoseTurnAndCallAmount?.turnDeadlineAt}
  />;
}