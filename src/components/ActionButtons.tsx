import React, {useCallback, useEffect, useMemo, useState} from "react";
import ActionButton from "./ActionButton";

export default function ActionButtons(props: {
  potAmount: number;
  bankroll: number;
  callAmount: number;
  minimumBetAmount: number;
  turnTimeoutSeconds: number;
  turnDeadlineAt?: number;
  fireBet: (amount: number) => void;
  fireFold: () => void;
}) {
  const {
    fireBet,
    fireFold,
    bankroll,
    potAmount,
    callAmount,
    minimumBetAmount,
    turnTimeoutSeconds,
    turnDeadlineAt,
  } = props;

  const [customBetAmountInput, setCustomBetAmountInput] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!turnDeadlineAt) {
      return;
    }
    setNow(Date.now());
    const ticker = window.setInterval(() => setNow(Date.now()), 100);
    return () => {
      window.clearInterval(ticker);
    };
  }, [turnDeadlineAt]);

  useEffect(() => {
    setCustomBetAmountInput(String(Math.min(bankroll, Math.max(minimumBetAmount, callAmount || minimumBetAmount))));
  }, [bankroll, minimumBetAmount, callAmount]);

  const customBetAmount = useMemo(() => parseInt(customBetAmountInput, 10), [customBetAmountInput]);
  const customBetInvalid = !Number.isFinite(customBetAmount)
    || customBetAmount < minimumBetAmount
    || customBetAmount > bankroll;

  const timeRemainingPercent = useMemo(() => {
    if (!turnDeadlineAt || turnTimeoutSeconds <= 0) {
      return 0;
    }
    const remaining = Math.max(0, turnDeadlineAt - now);
    return Math.max(0, Math.min(100, Math.round(remaining / (turnTimeoutSeconds * 10))));
  }, [now, turnDeadlineAt, turnTimeoutSeconds]);

  const checkOrCall = useCallback(() => {
    fireBet(callAmount);
  }, [fireBet, callAmount]);
  const raiseUpToHalfPot =  useCallback(() => {
    fireBet(Math.ceil(potAmount / 2));
  }, [fireBet, potAmount]);
  const raiseUpToPot =  useCallback(() => {
    fireBet(potAmount);
  }, [fireBet, potAmount]);
  const raiseUpToTwicePot =  useCallback(() => {
    fireBet(potAmount * 2);
  }, [fireBet, potAmount]);
  const allIn =  useCallback(() => {
    fireBet(bankroll);
  }, [fireBet, bankroll]);

  const placeCustomBet = useCallback(() => {
    if (customBetInvalid) {
      return;
    }
    fireBet(customBetAmount);
  }, [customBetAmount, customBetInvalid, fireBet]);

  const fold = useCallback(() => {
    fireFold();
  }, [fireFold]);
  return (
    <div className="actions">
      <div className="turn-timer" data-testid="turn-timer">
        <div className="turn-timer-fill" style={{width: `${timeRemainingPercent}%`}}/>
      </div>
      <div className="input-group action-bet-input-group">
        <label>Bet / Raise Amount</label>
        <input
          type="number"
          value={customBetAmountInput}
          min={minimumBetAmount}
          max={bankroll}
          onChange={(e) => setCustomBetAmountInput(e.target.value)}
          data-testid="custom-bet-amount-input"
        />
        <ActionButton
          className="action-raise"
          onClick={placeCustomBet}
          disabled={customBetInvalid}
          data-testid="custom-bet-action-button"
        >BET / RAISE</ActionButton>
      </div>
      <ActionButton className="action-check-or-call" onClick={checkOrCall} data-testid="check-or-call-action-button">
        {
          callAmount === 0 ? 'CHECK' : <>CALL<br/>${callAmount}</>
        }
      </ActionButton>
      {
        callAmount <= Math.ceil(potAmount / 2)
        && Math.ceil(potAmount / 2) >= minimumBetAmount
        && <ActionButton className="action-raise" onClick={raiseUpToHalfPot} data-testid="raise-half-pot-action-button">RAISE<br/>1/2 pot</ActionButton>
      }
      {
        callAmount <= potAmount
        && potAmount >= minimumBetAmount
        && <ActionButton className="action-raise" onClick={raiseUpToPot} data-testid="raise-1-pot-action-button">RAISE<br/>1 pot</ActionButton>
      }
      {
        callAmount <= (potAmount * 2)
        && (potAmount * 2) >= minimumBetAmount
        &&  <ActionButton className="action-raise" onClick={raiseUpToTwicePot} data-testid="raise-twice-pot-action-button">RAISE<br/>2 pot</ActionButton>
      }
      <ActionButton className="action-all-in" onClick={allIn} data-testid="all-in-action-button">ALL-IN</ActionButton>
      {
        callAmount > 0 && <ActionButton className="action-fold" onClick={fold} data-testid="fold-action-button">FOLD</ActionButton>
      }
    </div>
  );
}