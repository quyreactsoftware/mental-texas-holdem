import {TexasHoldemRoundSettings} from "../lib/texas-holdem/TexasHoldemGameRoom";
import React, {useMemo, useState} from "react";
import {HostId} from "../lib/setup";
import Invitation from "./Invitation";

export default function Staging(props: {
  round: number | undefined;
  playerId: string;
  members: string[];
  auditorState: {
    candidate: string | null;
    approvals: string[];
    rejections: string[];
    selected: string | null;
    eligible: boolean;
  };
  requestAuditor: () => Promise<void>;
  voteAuditor: (candidate: string, approve: boolean) => Promise<void>;
  startGame: (settings?: Partial<TexasHoldemRoundSettings>) => void;
}) {
  const {
    members,
    auditorState,
    requestAuditor,
    voteAuditor,
  } = props;

  const enoughMembersToPlay = useMemo(() => members.length > 1, [members]);

  const [initialFundAmountInput, setInitialFundAmountInput] = useState('100');
  const initialFundAmount = useMemo(() => parseInt(initialFundAmountInput), [initialFundAmountInput]);
  const [turnTimeoutSecondsInput, setTurnTimeoutSecondsInput] = useState('10');
  const turnTimeoutSeconds = useMemo(() => parseInt(turnTimeoutSecondsInput), [turnTimeoutSecondsInput]);
  const [bits, setBits] = useState(32);

  const hasVoted = useMemo(() => {
    return auditorState.approvals.includes(props.playerId) || auditorState.rejections.includes(props.playerId);
  }, [auditorState.approvals, auditorState.rejections, props.playerId]);

  const canVote = useMemo(() => {
    return Boolean(auditorState.candidate)
      && auditorState.candidate !== props.playerId
      && !hasVoted;
  }, [auditorState.candidate, hasVoted, props.playerId]);

  const selectedAuditor = auditorState.selected;

  if (HostId) {
    return (
      <div className="staging" data-testid="staging">
        <p>Waiting for the host to start the game...</p>
        {
          auditorState.eligible && (
            <div className="input-group" data-testid="auditor-control-panel">
              <label>Auditor</label>
              {
                !auditorState.candidate && !selectedAuditor && (
                  <button
                    className="action-button"
                    onClick={() => requestAuditor().catch(e => console.error(e))}
                    data-testid="request-auditor-button"
                  >Request me as auditor</button>
                )
              }
              {
                auditorState.candidate && (
                  <p data-testid="auditor-candidate-text">{auditorState.candidate} requested to be auditor.</p>
                )
              }
              {
                canVote && auditorState.candidate && (
                  <div className="input-group">
                    <button
                      className="action-button"
                      onClick={() => voteAuditor(auditorState.candidate as string, true).catch(e => console.error(e))}
                      data-testid="approve-auditor-button"
                    >Approve</button>
                    <button
                      className="action-button"
                      onClick={() => voteAuditor(auditorState.candidate as string, false).catch(e => console.error(e))}
                      data-testid="reject-auditor-button"
                    >Reject</button>
                  </div>
                )
              }
              {
                selectedAuditor && (
                  <p data-testid="selected-auditor-text">Selected auditor: {selectedAuditor}</p>
                )
              }
            </div>
          )
        }
      </div>
    );
  }

  return (
    <div className="staging host" data-testid="staging">
      {
        props.round ? (
          <>
            <Invitation hostPlayerId={props.playerId} />
            {
              auditorState.eligible && (
                <div className="input-group" data-testid="auditor-control-panel">
                  <label>Auditor</label>
                  {
                    !auditorState.candidate && !selectedAuditor && (
                      <button
                        className="action-button"
                        onClick={() => requestAuditor().catch(e => console.error(e))}
                        data-testid="request-auditor-button"
                      >Request me as auditor</button>
                    )
                  }
                  {
                    auditorState.candidate && (
                      <p data-testid="auditor-candidate-text">{auditorState.candidate} requested to be auditor.</p>
                    )
                  }
                  {
                    canVote && auditorState.candidate && (
                      <div className="input-group">
                        <button
                          className="action-button"
                          onClick={() => voteAuditor(auditorState.candidate as string, true).catch(e => console.error(e))}
                          data-testid="approve-auditor-button"
                        >Approve</button>
                        <button
                          className="action-button"
                          onClick={() => voteAuditor(auditorState.candidate as string, false).catch(e => console.error(e))}
                          data-testid="reject-auditor-button"
                        >Reject</button>
                      </div>
                    )
                  }
                  {
                    selectedAuditor && (
                      <p data-testid="selected-auditor-text">Selected auditor: {selectedAuditor}</p>
                    )
                  }
                </div>
              )
            }
            {enoughMembersToPlay
              ? <button
                className="action-button start-button"
                onClick={() => props.startGame({bits, initialFundAmount, turnTimeoutSeconds, auditorId: selectedAuditor ?? undefined})}
                data-testid="continue-button"
              >continue</button>
              : <p>Needs 1 more player to start...</p>
            }
          </>
        ) : (
          <>
            <h4>Game Settings</h4>
            <hr/>
            <div className="input-group">
              <div className="input-group">
                <label>Small Blind ($)</label>
                <input type="text" readOnly={true} disabled={true} value="1" data-testid="sb-input"/>
              </div>
              <div className="input-group">
                <label>Big Blind ($)</label>
                <input type="text" readOnly={true} disabled={true} value="2" data-testid="bb-input"/>
              </div>
            </div>
            <div className="input-group">
              <label>Initial Amount ($)</label>
              <input
                type="number"
                value={initialFundAmountInput}
                onChange={(e) => setInitialFundAmountInput(e.target.value)}
                data-testid="initial-fund-amount-input"
              />
            </div>
            <div className="input-group">
              <label>Encryption Key Length (bits)</label>
              <select value={bits} onChange={(e) => setBits(Number(e.target.value))} data-testid="encryption-key-length-option">
                <option value={32}>32</option>
                <option value={64}>64</option>
                <option value={128}>128</option>
              </select>
            </div>
            <div className="input-group">
              <label>Turn Timeout (seconds)</label>
              <input
                type="number"
                min={3}
                value={turnTimeoutSecondsInput}
                onChange={(e) => setTurnTimeoutSecondsInput(e.target.value)}
                data-testid="turn-timeout-seconds-input"
              />
            </div>
            {
              auditorState.eligible && (
                <div className="input-group" data-testid="auditor-control-panel">
                  <label>Auditor</label>
                  {
                    !auditorState.candidate && !selectedAuditor && (
                      <button
                        className="action-button"
                        onClick={() => requestAuditor().catch(e => console.error(e))}
                        data-testid="request-auditor-button"
                      >Request me as auditor</button>
                    )
                  }
                  {
                    auditorState.candidate && (
                      <p data-testid="auditor-candidate-text">{auditorState.candidate} requested to be auditor.</p>
                    )
                  }
                  {
                    canVote && auditorState.candidate && (
                      <div className="input-group">
                        <button
                          className="action-button"
                          onClick={() => voteAuditor(auditorState.candidate as string, true).catch(e => console.error(e))}
                          data-testid="approve-auditor-button"
                        >Approve</button>
                        <button
                          className="action-button"
                          onClick={() => voteAuditor(auditorState.candidate as string, false).catch(e => console.error(e))}
                          data-testid="reject-auditor-button"
                        >Reject</button>
                      </div>
                    )
                  }
                  {
                    selectedAuditor && (
                      <p data-testid="selected-auditor-text">Selected auditor: {selectedAuditor}</p>
                    )
                  }
                </div>
              )
            }
            <Invitation hostPlayerId={props.playerId}/>
            {enoughMembersToPlay
              ? <button
                className="action-button start-button"
                onClick={() => props.startGame({bits, initialFundAmount, turnTimeoutSeconds, auditorId: selectedAuditor ?? undefined})}
                data-testid="start-button"
              >start</button>
              : <p>Needs 1 more player to start...</p>
            }
          </>
        )
      }
    </div>
  );
}