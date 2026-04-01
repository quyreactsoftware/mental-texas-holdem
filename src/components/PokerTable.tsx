import React from "react";
import {Board} from "../lib/rules";
import CommunityCardsOnTable from "./CommunityCardsOnTable";
import {TexasHoldemRoundSettings, WinningResult} from "../lib/texas-holdem/TexasHoldemGameRoom";
import Staging from "./Staging";

export default function PokerTable(props: {
  members: string[];
  playerId: string | undefined;
  players: string[] | undefined;
  round: number | undefined;
  board: Board;
  potAmount: number;
  currentRoundFinished: boolean;
  lastWinningResult: WinningResult | undefined;
  startGame: (settings?: Partial<TexasHoldemRoundSettings>) => Promise<void>;
  auditorState: {
    candidate: string | null;
    approvals: string[];
    rejections: string[];
    selected: string | null;
    eligible: boolean;
  };
  requestAuditor: () => Promise<void>;
  voteAuditor: (candidate: string, approve: boolean) => Promise<void>;
}) {
  const {
    members,
    playerId,
    players,
    round,
    board,
    potAmount,
    currentRoundFinished,
    lastWinningResult,
    startGame,
    auditorState,
    requestAuditor,
    voteAuditor,
  } = props;
  return (
    <div className="table" data-testid="table">
      {
        (players && board) &&
          <CommunityCardsOnTable board={board} potAmount={potAmount} currentRoundFinished={currentRoundFinished}
                                 lastWinningResult={lastWinningResult}/>
      }
      {
        (currentRoundFinished && playerId) &&
          <Staging
              round={round}
              playerId={playerId}
              members={members}
              auditorState={auditorState}
              requestAuditor={requestAuditor}
              voteAuditor={voteAuditor}
              startGame={(settings) => {
                startGame(settings).catch(e => console.error(e));
              }}
          />
      }
    </div>
  );
}
