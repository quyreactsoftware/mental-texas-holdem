import React, {useMemo} from 'react';

import '../App.css';

import useTexasHoldem from "../lib/texas-holdem/useTexasHoldem";
import MessageBar from "./MessageBar";
import useChatRoom from "../lib/useChatRoom";
import useEventLogs from "../lib/texas-holdem/useEventLogs";
import GithubProjectLink from "./GithubProjectLink";
import ScoreBoardAndToggle from "./ScoreBoardAndToggle";
import MySeat from "./MySeat";
import PokerTable from "./PokerTable";
import Opponents from "./Opponents";

export default function TexasHoldemGameTable() {
  const {
    peerState,
    playerId,
    members,
    players,
    round,
    currentRoundFinished,
    hole,
    holesPerPlayer,
    board,
    whoseTurnAndCallAmount,
    startGame,
    bankrolls,
    scoreBoard,
    totalDebt,
    potAmount,
    lastWinningResult,
    actionsDone,
    auditorState,
    actions,
  } = useTexasHoldem();

  const mainPotWinners = useMemo(() => {
    if (!currentRoundFinished || !lastWinningResult) {
      return null;
    }
    const winners: string[] = [];
    switch (lastWinningResult.how) {
      case 'LastOneWins':
        winners.push(lastWinningResult.winner);
        break
      case 'Showdown':
        winners.push(...lastWinningResult.showdown[0].players);
        break;
    }
    return new Set(winners);
  }, [currentRoundFinished, lastWinningResult]);

  const {
    names,
    setMyName,
    messages,
    sendMessage,
  } = useChatRoom();

  const eventLogs = useEventLogs();

  if (!playerId) {
    return (
      <div className="App" data-testid="connection-pending">
        <GithubProjectLink/>
        <div className="staging host" style={{maxWidth: 520, margin: '120px auto'}}>
          <h4>Connecting to signaling server...</h4>
          <p>Current status: <strong>{peerState}</strong></p>
          <div style={{fontSize: 12, color: '#666', marginTop: 20, textAlign: 'left', backgroundColor: '#f5f5f5', padding: 12, borderRadius: 4}}>
            <strong>Debug info:</strong><br/>
            Signaling server expected at: <code>http://localhost:9000/peerjs</code><br/>
            Make sure:<br/>
            &#8226; Local signaling server is running: <code>npm run signaling:start</code><br/>
            &#8226; .env.local has correct settings (REACT_APP_PEER_HOST=localhost, REACT_APP_PEER_PORT=9000)<br/>
            &#8226; You restarted <code>npm start</code> after changing .env.local<br/>
            <br/>
            Check browser console (F12) DevTools for detailed connection errors.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="App">
      <GithubProjectLink/>
      {
        (currentRoundFinished && playerId && round) &&
          <ScoreBoardAndToggle
              scoreBoard={scoreBoard}
              totalDebt={totalDebt}
              bankrolls={bankrolls}
              names={names}
              lastWinningResult={lastWinningResult}
              mainPotWinners={mainPotWinners}
              holesPerPlayer={holesPerPlayer}
              board={board}
          />
      }
      <Opponents
        members={members}
        playerId={playerId}
        players={players}
        names={names}
        bankrolls={bankrolls}
        board={board}
        whoseTurn={whoseTurnAndCallAmount?.whoseTurn}
        holesPerPlayer={holesPerPlayer}
        mainPotWinners={mainPotWinners}
        actionsDone={actionsDone}
      />
      <PokerTable
        members={members}
        playerId={playerId}
        players={players}
        round={round}
        board={board}
        potAmount={potAmount}
        currentRoundFinished={currentRoundFinished}
        lastWinningResult={lastWinningResult}
        startGame={startGame}
        auditorState={auditorState}
        requestAuditor={actions.requestAuditor}
        voteAuditor={actions.voteAuditor}
      />
      <MySeat
        playerId={playerId}
        players={players}
        board={board}
        hole={hole}
        potAmount={potAmount}
        bankrolls={bankrolls}
        names={names}
        setMyName={setMyName}
        mainPotWinners={mainPotWinners}
        currentRoundFinished={currentRoundFinished}
        actionsDone={actionsDone}
        whoseTurnAndCallAmount={whoseTurnAndCallAmount}
        actions={actions}
      />
      { playerId && <MessageBar
          playerId={playerId}
          names={names}
          eventLogs={eventLogs}
          messages={messages}
          onMessage={sendMessage} /> }
    </div>
  );
}
