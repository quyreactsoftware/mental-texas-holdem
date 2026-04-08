import {GameEvent, GameRoomEvents, GameRoomStatus} from "../GameRoom";
import {
  MentalPokerGameRoomEvents,
  MentalPokerRoundSettings
} from "../MentalPokerGameRoom";
import EventEmitter from "eventemitter3";
import LifecycleManager from "../LifecycleManager";
import {EventListener} from "../types";
import {Board, CARDS, evaluateStandardCards, Flop, Hole, River, Turn} from "../rules";
import Deferred from "../Deferred";
import {StandardCard} from "mental-poker-toolkit";
import {handRank} from "phe";

export interface LastOneWins {
  how: 'LastOneWins',
  round: number,
  winner: string,
}

export interface ShowdownResult {
  how: 'Showdown',
  round: number,
  showdown: Array<{
    strength: number;
    handValue: number;
    players: string[];
  }>;
}

export type WinningResult =
  | LastOneWins
  | ShowdownResult;

export interface TexasHoldemGameRoomEvents {
  connected: (peerId: string) => void;
  status: (status: GameRoomStatus) => void;
  members: (members: string[]) => void;
  shuffled: () => void;

  players: (round: number, players: string[]) => void;
  board: (round: number, board: Board) => void;
  hole: (round: number, whose: string, hole: Hole) => void;
  bet: (round: number, amount: number, who: string, allin: boolean) => void;
  fold: (round: number, who: string) => void;
  pot: (round: number, amount: number) => void;

  whoseTurn: (round: number, whose: string | null, actionMeta?: {
    callAmount: number;
    minimumBetAmount: number;
    turnTimeoutSeconds: number;
    turnDeadlineAt?: number;
  }) => void;
  allSet: (round: number) => void;
  fund: (fund: number, previousFund: number | undefined, whose: string, borrowed?: boolean) => void;
  winner: (result: WinningResult) => void;
  auditorState: (state: {
    candidate: string | null;
    approvals: string[];
    rejections: string[];
    selected: string | null;
    eligible: boolean;
  }) => void;
}

export interface GameRoomLike<T> {
  hostId?: string;
  status?: GameRoomStatus;
  peerId?: string;
  members?: string[];
  peerIdAsync: Promise<string>;
  listener: EventListener<GameRoomEvents<GameEvent<T>>>;
  emitEvent: (e: GameEvent<T>) => Promise<void>;
}

export interface MentalPokerGameRoomLike {
  listener: EventListener<MentalPokerGameRoomEvents>;
  members: string[];
  startNewRound: (settings: MentalPokerRoundSettings) => Promise<number>;
  showCard: (round: number, cardOffset: number) => Promise<void>;
  dealCard: (round: number, cardOffset: number, recipient: string) => Promise<void>;
}

export interface TexasHoldemRoundSettings {
  bits?: number;
  initialFundAmount: number;
  turnTimeoutSeconds?: number;
  auditorId?: string;
}

const SMALL_BLIND = 1;
const BIG_BLIND = 2;
const DEFAULT_TURN_TIMEOUT_SECONDS = 10;

enum Stage {
  PRE_FLOP = 0,
  FLOP = 1,
  TURN = 2,
  RIVER = 3,
}

export interface NewRoundEvent {
  type: 'newRound';
  round: number;
  players: string[];
  settings: TexasHoldemRoundSettings;
}

export interface AuditorRequestEvent {
  type: 'auditor/request';
  candidate: string;
}

export interface AuditorVoteEvent {
  type: 'auditor/vote';
  candidate: string;
  approve: boolean;
}

export interface BetEvent {
  type: 'action/bet';
  round: number;
  amount: number;
}

export interface FoldEvent {
  type: 'action/fold';
  round: number;
  whose?: string;
}

export type TexasHoldemTableEvent =
  | NewRoundEvent
  | BetEvent
  | FoldEvent
  | AuditorRequestEvent
  | AuditorVoteEvent;

class TexasHoldemRound {
  playersOrdered: Deferred<string[]> = new Deferred();
  playersOrderedResolved?: string[] = undefined;
  initialFunds: Deferred<Map<string, number>> = new Deferred();
  knownCards: Array<Deferred<StandardCard>> = new Array(CARDS).fill({}).map(() => new Deferred());

  pot: Map<string, number> = new Map();
  stageBets: Map<string, number> = new Map();
  calledPlayers: Set<string> = new Set();
  foldPlayers: Set<string> = new Set();
  allInPlayers: Set<string> = new Set();
  disconnectionFoldPendingPlayers: Set<string> = new Set();

  lastFullRaiseSize: number = BIG_BLIND;
  turnTimeoutSeconds: number = DEFAULT_TURN_TIMEOUT_SECONDS;

  stage: Stage = Stage.PRE_FLOP;
  result?: WinningResult = undefined;
}

export class TexasHoldemGameRoom {
  private readonly gameRoom: GameRoomLike<TexasHoldemTableEvent>;
  private readonly mentalPokerGameRoom: MentalPokerGameRoomLike;
  private readonly emitter = new EventEmitter<TexasHoldemGameRoomEvents>();

  private readonly lcm = new LifecycleManager();

  private round: number = 0;
  private dataByRounds: Map<number, TexasHoldemRound> = new Map();

  private funds: Map<string, number> = new Map();
  private readonly isHost: boolean;

  private turnTimeoutHandleByRound: Map<number, ReturnType<typeof setTimeout>> = new Map();
  private currentTurnByRound: Map<number, string | null> = new Map();

  private auditorCandidate: string | null = null;
  private auditorApprovals: Set<string> = new Set();
  private auditorRejections: Set<string> = new Set();
  private auditorSelected: string | null = null;

  constructor(
    gameRoom: GameRoomLike<TexasHoldemTableEvent | any>,
    mentalPokerGameRoom: MentalPokerGameRoomLike,
  ) {
    this.gameRoom = gameRoom;
    this.mentalPokerGameRoom = mentalPokerGameRoom;
    this.isHost = !this.gameRoom.hostId;

    this.propagate('connected');
    this.propagate('status');
    this.propagate('members');
    this.propagate('shuffled');

    this.gameRoom.listener.on('members', this.lcm.register((members) => {
      this.emitAuditorState();
      if (!this.isHost) {
        return;
      }
      this.handleMembersChangedByHost(members).catch(error => {
        console.error('Failed to auto-fold disconnected players.', error);
      });
    }, listener => this.gameRoom.listener.off('members', listener)));

    // mental poker event listeners
    mentalPokerGameRoom.listener.on('card', this.lcm.register(async (round, offset, card) => {
      const roundData = this.getOrCreateDataForRound(round);
      roundData.knownCards[offset].resolve(card);
    }, listener => mentalPokerGameRoom.listener.off('card', listener)));

    // texas holdem event listeners
    this.gameRoom.listener.on('event', this.lcm.register(({ data }, who) => {
      switch (data.type) {
        case 'newRound':
          this.handleNewRoundEvent(data);
          break;
        case 'action/bet':
          this.handleBetEvent(data, who);
          break;
        case 'action/fold':
          this.handleFoldEvent(data, who);
          break;
        case 'auditor/request':
          this.handleAuditorRequestEvent(data, who);
          break;
        case 'auditor/vote':
          this.handleAuditorVoteEvent(data, who);
          break;
      }
    }, listener => this.gameRoom.listener.off('event', listener)));

    this.emitAuditorState();
  }

  async startNewRound(settings: TexasHoldemRoundSettings) {
    const selectedAuditor = settings.auditorId ?? this.auditorSelected;
    const players: string[] = this.mentalPokerGameRoom.members.filter(m => m !== selectedAuditor);
    if (players.length < 2) {
      throw new Error('There should be at least 2 players to start a new round.');
    }

    const sbOffset = this.round % players.length;
    const playersOrdered = [
      ...players.slice(sbOffset),
      ...players.slice(0, sbOffset),
    ];
    const sb = playersOrdered[0];
    const bb = playersOrdered[1];

    this.round = await this.mentalPokerGameRoom.startNewRound({
      alice: sb,
      bob: bb,
      bits: settings?.bits,
    });

    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'newRound',
        round: this.round,
        settings: {
          ...settings,
          turnTimeoutSeconds: settings.turnTimeoutSeconds ?? DEFAULT_TURN_TIMEOUT_SECONDS,
          auditorId: selectedAuditor ?? undefined,
        },
        players: playersOrdered,
      },
    });

    this.resetAuditorState();
  }

  async bet(round: number, amount: number) {
    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'action/bet',
        round,
        amount,
      },
    });
  }

  async fold(round: number) {
    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'action/fold',
        round,
      },
    });
  }

  async requestAuditor(candidate: string) {
    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'auditor/request',
        candidate,
      },
    });
  }

  async voteAuditor(candidate: string, approve: boolean) {
    await this.gameRoom.emitEvent({
      type: 'public',
      sender: await this.gameRoom.peerIdAsync,
      data: {
        type: 'auditor/vote',
        candidate,
        approve,
      },
    });
  }

  get listener(): EventListener<TexasHoldemGameRoomEvents> {
    return this.emitter;
  }

  get status(): GameRoomStatus {
    return this.gameRoom.status ?? 'NotReady';
  }

  get peerId(): string | undefined {
    return this.gameRoom.peerId;
  }

  get members(): string[] {
    return this.gameRoom.members ?? this.mentalPokerGameRoom.members ?? [];
  }

  close() {
    for (let timeout of Array.from(this.turnTimeoutHandleByRound.values())) {
      clearTimeout(timeout);
    }
    this.turnTimeoutHandleByRound.clear();
    this.lcm.close();
  }

  private propagate(eventName: (keyof (MentalPokerGameRoomEvents | TexasHoldemGameRoomEvents))) {
    this.mentalPokerGameRoom.listener.on(eventName, this.lcm.register((...args) => {
      this.emitter.emit(eventName, ...args);
    }, listener => this.mentalPokerGameRoom.listener.off(eventName, listener)));
  }

  private getOrCreateDataForRound(round: number): TexasHoldemRound {
    if (this.round < round) {
      this.round = round;
    }
    const existing = this.dataByRounds.get(round);
    if (existing) {
      return existing;
    }

    const roundData = new TexasHoldemRound();

    // bind events
    this.registerBoardEvents(round, roundData);

    // hole
    this.registerHoleEvents(round, roundData);

    // winner (for showdown)
    this.registerWinnerEvents(round, roundData);

    this.dataByRounds.set(round, roundData);
    return roundData;
  }

  private registerBoardEvents(round: number, roundData: TexasHoldemRound) {
    Promise.all(roundData.knownCards.slice(0, 3).map(d => d.promise)).then(flop => {
      roundData.stage = Stage.FLOP;
      this.emitter.emit('board', round, flop as Flop);
    });
    Promise.all(roundData.knownCards.slice(0, 4).map(d => d.promise)).then(turn => {
      roundData.stage = Stage.TURN;
      this.emitter.emit('board', round, turn as Turn);
    });
    Promise.all(roundData.knownCards.slice(0, 5).map(d => d.promise)).then(river => {
      roundData.stage = Stage.RIVER;
      this.emitter.emit('board', round, river as River);
    });
  }

  private registerHoleEvents(round: number, roundData: TexasHoldemRound) {
    for (let i = 5; (i + 1) < roundData.knownCards.length; i += 2) {
      Promise.all([
        roundData.knownCards[i].promise,
        roundData.knownCards[i + 1].promise,
        roundData.playersOrdered.promise,
      ]).then(([hole1, hole2, playersOrdered]) => {
        const hole: Hole = [hole1, hole2];
        const playerOffset = Math.floor((i - 5) / 2);
        if (playerOffset < playersOrdered.length) {
          this.emitter.emit('hole', round, playersOrdered[playerOffset], hole);
        }
      });
    }
  }

  private registerWinnerEvents(round: number, roundData: TexasHoldemRound) {
    roundData.playersOrdered.promise.then(players => {
      Promise.all(roundData.knownCards.slice(0, 5 + players.length * 2).map(d => d.promise)).then(cards => {
        const strengthOfPlayers: Array<{
          player: string;
          handValue: number;
          strength: number;
        }> = [];
        const board = cards.slice(0, 5);
        for (let playerOffset = 0; playerOffset < players.length; ++ playerOffset) {
          const holeOffsets = [
            playerOffset * 2 + 5,
            playerOffset * 2 + 6,
          ];
          const hole = [
            cards[holeOffsets[0]],
            cards[holeOffsets[1]],
          ];
          const holeAndBoard = [...hole, ...board];
          const strength = evaluateStandardCards(holeAndBoard);
          const handValue = handRank(strength);
          const player = players[playerOffset];
          strengthOfPlayers.push({
            player,
            handValue,
            strength,
          });
        }

        const result: ShowdownResult['showdown'] = [];
        for (const s of strengthOfPlayers.sort((s1, s2) => s1.strength - s2.strength)) {
          const last = result.length > 0 ? result[result.length - 1] : null;
          if (last && last.strength === s.strength) {
            last.players.push(s.player);
          } else {
            result.push({
              players: [s.player],
              handValue: s.handValue,
              strength: s.strength,
            });
          }
        }

        this.emitter.emit('winner', {
          how: 'Showdown',
          round,
          showdown: result,
        });
        this.resetAuditorState();

        const awards = this.calculateAwards(roundData, result);
        for (let [winner, award] of Array.from(awards.entries())) {
          const newFundOfWinner = (this.funds.get(winner) ?? 0) + award;
          this.updateFundOfPlayer(winner, newFundOfWinner);
        }
      });
    });
  }

  private calculateAwards(roundData: TexasHoldemRound, showdownResult: ShowdownResult['showdown']) {
    const pot = new Map(roundData.pot);
    const amountsToBeUpdated = new Map<string, number>();
    for (let result of showdownResult) {
      const winners = result.players.sort((p1, p2) => (pot.get(p1) ?? 0) - (pot.get(p2) ?? 0));
      let amountUnallocated: number = 0;
      for (let winnerOffset = 0; winnerOffset < winners.length; ++winnerOffset) {
        let winner = winners[winnerOffset];
        const betPortion = pot.get(winner) ?? 0;

        for (let [p, betAmount] of Array.from(pot.entries())) {
          const wonAmount = Math.min(betPortion, betAmount);
          amountUnallocated += wonAmount;
          const remaining = betAmount - wonAmount;
          if (remaining === 0) {
            pot.delete(p);
          } else {
            pot.set(p, remaining);
          }
        }

        const wonPortion = Math.floor(amountUnallocated / (winners.length - winnerOffset));
        amountUnallocated -= wonPortion;
        console.log(`Player ${winner} won ${wonPortion}.`);
        amountsToBeUpdated.set(winner, (amountsToBeUpdated.get(winner) ?? 0) + wonPortion);
      }
    }
    // remaining
    for (let [p, remaining] of Array.from(pot.entries())) {
      amountsToBeUpdated.set(p, (amountsToBeUpdated.get(p) ?? 0) + remaining);
    }
    // remove zero amount
    for (let [p, amount] of Array.from(amountsToBeUpdated)) {
      if (amount === 0) {
        amountsToBeUpdated.delete(p);
      }
    }
    return amountsToBeUpdated;
  }

  private async handleNewRoundEvent(e: NewRoundEvent) {
    for (let player of e.players) {
      const fund = this.funds.get(player);
      if (!fund || fund < 2) { // 1 BB (2 SB) at least
        this.updateFundOfPlayer(player, (fund ?? 0) + e.settings.initialFundAmount, true);
      }
    }

    const roundData = this.getOrCreateDataForRound(e.round);
    roundData.turnTimeoutSeconds = e.settings.turnTimeoutSeconds ?? DEFAULT_TURN_TIMEOUT_SECONDS;
    roundData.playersOrdered.resolve(e.players);
    roundData.playersOrderedResolved = e.players;
    this.emitter.emit('players', e.round, e.players);
    roundData.initialFunds.resolve(new Map(this.funds));

    // [0] to [4] are the board cards, hole cards start from [5]
    for (let i = 0; i < e.players.length; ++i) {
      const holeOffsets = [
        i * 2 + 5,
        i * 2 + 6,
      ];

      await this.mentalPokerGameRoom.dealCard(e.round, holeOffsets[0], e.players[i]);
      await this.mentalPokerGameRoom.dealCard(e.round, holeOffsets[1], e.players[i]);

      if (e.settings.auditorId) {
        await this.mentalPokerGameRoom.dealCard(e.round, holeOffsets[0], e.settings.auditorId);
        await this.mentalPokerGameRoom.dealCard(e.round, holeOffsets[1], e.settings.auditorId);
      }
    }

    // Deal all 5 community card slots to the auditor so they can see
    // the board face-up from the beginning of the round.
    if (e.settings.auditorId) {
      for (let boardOffset = 0; boardOffset < 5; boardOffset++) {
        await this.mentalPokerGameRoom.dealCard(e.round, boardOffset, e.settings.auditorId);
      }
    }

    await this.handleBet(e.round, SMALL_BLIND, e.players[0], true); // sb bets 1
    await this.handleBet(e.round, BIG_BLIND, e.players[1], true); // bb bets 2

    const playerNextToBb = e.players[2 % e.players.length];
    this.emitWhoseTurn(e.round, roundData, playerNextToBb, {
      callAmount: e.players.length === 2 ? SMALL_BLIND : BIG_BLIND,
      minimumBetAmount: BIG_BLIND,
    });
  }

  private async handleBetEvent(e: BetEvent, who: string) {
    await this.handleBet(e.round, e.amount, who);
  }

  private async handleBet(roundNo: number, raisedAmount: number, who: string, isSbBbFirstBet?: boolean) {
    if (raisedAmount < 0) {
      console.warn(`Bet amount cannot be negative: ${raisedAmount}`);
      return;
    }

    const fund = this.funds.get(who) ?? 0;
    if (fund < raisedAmount) {
      console.warn(`Fund is insufficient: ${fund}`);
      return;
    }

    const round = this.getOrCreateDataForRound(roundNo);
    if (round.result) {
      console.warn(`Cannot bet since this round has ended.`);
      return;
    }
    const pot = round.pot;
    const currentBetAmount = pot.get(who) ?? 0;
    const currentStageBetAmount = round.stageBets.get(who) ?? 0;
    const leastTotalBetAmount = Array.from(round.stageBets.values()).reduce((a, b) => Math.max(a, b), 0);
    const totalStageBetAmount = currentStageBetAmount + raisedAmount;
    const totalBetAmount = currentBetAmount + raisedAmount;
    const allin = fund === raisedAmount;
    if (totalStageBetAmount < leastTotalBetAmount && !allin) {
      console.warn(`Cannot bet ${raisedAmount} addition to ${currentBetAmount} because the least bet amount is ${leastTotalBetAmount}.`);
      return;
    }

    if (!isSbBbFirstBet && totalStageBetAmount > leastTotalBetAmount) {
      const raiseSize = leastTotalBetAmount === 0
        ? totalStageBetAmount
        : totalStageBetAmount - leastTotalBetAmount;
      const minimumRaiseSize = leastTotalBetAmount === 0 ? BIG_BLIND : round.lastFullRaiseSize;
      if (raiseSize < minimumRaiseSize && !allin) {
        console.warn(`Invalid raise: ${raiseSize}. Minimum raise size is ${minimumRaiseSize}.`);
        return;
      }
    }

    if (!isSbBbFirstBet) {
      if (totalStageBetAmount === leastTotalBetAmount) {
        // call or check
        round.calledPlayers.add(who);
      } else {
        // bet or raise
        round.calledPlayers.clear();
        round.calledPlayers.add(who);

        const raiseSize = leastTotalBetAmount === 0
          ? totalStageBetAmount
          : totalStageBetAmount - leastTotalBetAmount;
        const minimumRaiseSize = leastTotalBetAmount === 0 ? BIG_BLIND : round.lastFullRaiseSize;
        if (raiseSize >= minimumRaiseSize) {
          round.lastFullRaiseSize = raiseSize;
        }
      }
    }

    if (allin) {
      round.allInPlayers.add(who);
    }

    pot.set(who, totalBetAmount);
    round.stageBets.set(who, totalStageBetAmount);
    this.updateFundOfPlayer(who, fund - raisedAmount);

    this.emitter.emit('bet', roundNo, raisedAmount, who, allin);
    const potTotalAmount = Array.from(round.pot.values()).reduce((a, b) => a + b, 0);
    this.emitter.emit('pot', roundNo, potTotalAmount);

    if (!isSbBbFirstBet) {
      await this.continueUnlessAllSet(roundNo, round, who);
    }
  }

  private async handleFoldEvent(e: FoldEvent, who: string) {
    const foldedPlayer = e.whose ?? who;
    const round = this.getOrCreateDataForRound(e.round);
    round.disconnectionFoldPendingPlayers.delete(foldedPlayer);
    if (round.result) {
      return;
    }
    round.foldPlayers.add(foldedPlayer);
    this.emitter.emit('fold', e.round, foldedPlayer);

    const playersLeft = (await round.playersOrdered.promise).filter(p => !round.foldPlayers.has(p));
    if (playersLeft.length === 1) {
      // last one wins
      const winner = playersLeft[0];
      const result: LastOneWins = {
        how: 'LastOneWins',
        round: e.round,
        winner,
      };
      round.result = result;
      this.emitter.emit('winner', result);
      this.resetAuditorState();
      const totalPotAmount = Array.from(round.pot.values()).reduce((m1, m2) => m1 + m2, 0);
      const newFundOfWinner = (this.funds.get(winner) ?? 0) + totalPotAmount;
      this.updateFundOfPlayer(winner, newFundOfWinner);
    } else {
      await this.continueUnlessAllSet(e.round, round, foldedPlayer);
    }
  }

  private async handleMembersChangedByHost(members: string[]) {
    for (let [roundNo, roundData] of Array.from(this.dataByRounds.entries())) {
      if (roundData.result) {
        continue;
      }

      const players = roundData.playersOrderedResolved;
      if (!players) {
        continue;
      }

      for (let player of players) {
        if (members.includes(player)) {
          continue;
        }
        if (roundData.foldPlayers.has(player) || roundData.disconnectionFoldPendingPlayers.has(player)) {
          continue;
        }

        roundData.disconnectionFoldPendingPlayers.add(player);
        await this.gameRoom.emitEvent({
          type: 'public',
          sender: await this.gameRoom.peerIdAsync,
          data: {
            type: 'action/fold',
            round: roundNo,
            whose: player,
          },
        });
      }
    }
  }

  private updateFundOfPlayer(whose: string, amount: number, borrowed?: boolean) {
    const previousAmount = this.funds.get(whose);
    this.funds.set(whose, amount);
    this.emitter.emit('fund', amount, previousAmount, whose, borrowed);
  }

  private async continueUnlessAllSet(round: number, roundData: TexasHoldemRound, whosePreviousTurn: string) {
    const players = await roundData.playersOrdered.promise;

    const prevOffset = players.findIndex(p => p === whosePreviousTurn);
    const whoseTurnNext = [...players.slice(prevOffset + 1), ...players.slice(0, prevOffset)]
      .find(player =>
        !roundData.allInPlayers.has(player) &&
        !roundData.calledPlayers.has(player) &&
        !roundData.foldPlayers.has(player));

    if (!whoseTurnNext) {
      const everyOneElseIsAllinOrFolds = (players.length - roundData.allInPlayers.size - roundData.foldPlayers.size) <= 1;
      roundData.calledPlayers.clear();
      this.emitter.emit('allSet', round);
      this.emitWhoseTurn(round, roundData, null, {
        callAmount: 0,
        minimumBetAmount: BIG_BLIND,
      });

      const cardOffsetsToShow: number[] = (() => {
        switch (roundData.stage) {
          case Stage.PRE_FLOP:
            return everyOneElseIsAllinOrFolds ? [0, 1, 2, 3, 4] : [0, 1, 2];
          case Stage.FLOP:
            return everyOneElseIsAllinOrFolds ? [3, 4] : [3];
          case Stage.TURN:
            return [4];
          case Stage.RIVER:
            return [];
        }
      })();

      for (let cardOffset of cardOffsetsToShow) {
        await this.mentalPokerGameRoom.showCard(round, cardOffset);
      }

      if (everyOneElseIsAllinOrFolds || roundData.stage === Stage.RIVER) {
        await this.showdown(round, roundData);
      } else {
        roundData.stageBets.clear();
        roundData.lastFullRaiseSize = BIG_BLIND;
        const nextStageFirst = players.find(player => !roundData.allInPlayers.has(player) && !roundData.foldPlayers.has(player)) || null;
        this.emitWhoseTurn(round, roundData, nextStageFirst, {
          callAmount: 0,
          minimumBetAmount: BIG_BLIND,
        });
      }
    } else {
      const currentBetAmount = roundData.stageBets.get(whoseTurnNext) ?? 0;
      const leastTotalBetAmount = Array.from(roundData.stageBets.values()).reduce((a, b) => Math.max(a, b), 0);
      const callAmount = leastTotalBetAmount - currentBetAmount;
      const minimumBetAmount = leastTotalBetAmount === 0
        ? BIG_BLIND
        : callAmount + roundData.lastFullRaiseSize;
      this.emitWhoseTurn(round, roundData, whoseTurnNext, {
        callAmount,
        minimumBetAmount,
      });
    }
  }

  private emitWhoseTurn(
    round: number,
    roundData: TexasHoldemRound,
    whose: string | null,
    actionMeta: { callAmount: number; minimumBetAmount: number }
  ) {
    const previousTimer = this.turnTimeoutHandleByRound.get(round);
    if (previousTimer) {
      clearTimeout(previousTimer);
      this.turnTimeoutHandleByRound.delete(round);
    }

    this.currentTurnByRound.set(round, whose);

    const turnDeadlineAt = whose
      ? Date.now() + roundData.turnTimeoutSeconds * 1000
      : undefined;
    this.emitter.emit('whoseTurn', round, whose, {
      ...actionMeta,
      turnTimeoutSeconds: roundData.turnTimeoutSeconds,
      turnDeadlineAt,
    });

    if (!whose || !this.isHost || roundData.result) {
      return;
    }

    const timeout = setTimeout(async () => {
      if (this.currentTurnByRound.get(round) !== whose || roundData.result) {
        return;
      }

      await this.gameRoom.emitEvent({
        type: 'public',
        sender: await this.gameRoom.peerIdAsync,
        data: {
          type: 'action/fold',
          round,
          whose,
        },
      });
    }, roundData.turnTimeoutSeconds * 1000);
    this.turnTimeoutHandleByRound.set(round, timeout);
  }

  private handleAuditorRequestEvent(e: AuditorRequestEvent, who: string) {
    if (!this.hasAuditorEligibility()) {
      return;
    }
    if (!this.mentalPokerGameRoom.members.includes(e.candidate)) {
      return;
    }
    if (who !== e.candidate) {
      return;
    }

    this.auditorCandidate = e.candidate;
    this.auditorSelected = null;
    this.auditorApprovals.clear();
    this.auditorRejections.clear();
    this.emitAuditorState();
  }

  private handleAuditorVoteEvent(e: AuditorVoteEvent, who: string) {
    if (!this.hasAuditorEligibility()) {
      return;
    }
    if (!this.auditorCandidate || e.candidate !== this.auditorCandidate) {
      return;
    }
    if (who === this.auditorCandidate) {
      return;
    }
    if (!this.mentalPokerGameRoom.members.includes(who)) {
      return;
    }

    if (e.approve) {
      this.auditorApprovals.add(who);
      this.auditorRejections.delete(who);
    } else {
      this.auditorRejections.add(who);
      this.auditorApprovals.delete(who);
    }

    const membersToApprove = this.mentalPokerGameRoom.members.filter(m => m !== this.auditorCandidate);
    const allApproved = membersToApprove.every(m => this.auditorApprovals.has(m));
    if (allApproved) {
      this.auditorSelected = this.auditorCandidate;
      this.auditorCandidate = null;
      this.auditorApprovals.clear();
      this.auditorRejections.clear();
    }
    this.emitAuditorState();
  }

  private hasAuditorEligibility() {
    return this.mentalPokerGameRoom.members.length > 3;
  }

  private emitAuditorState() {
    this.emitter.emit('auditorState', {
      candidate: this.auditorCandidate,
      approvals: Array.from(this.auditorApprovals),
      rejections: Array.from(this.auditorRejections),
      selected: this.auditorSelected,
      eligible: this.hasAuditorEligibility(),
    });
  }

  private resetAuditorState() {
    this.auditorCandidate = null;
    this.auditorApprovals.clear();
    this.auditorRejections.clear();
    this.auditorSelected = null;
    this.emitAuditorState();
  }

  private async showdown(round: number, roundData: TexasHoldemRound) {
    const playerCount = (await roundData.playersOrdered.promise).length;
    for (let i = 0; i < playerCount; ++i) {
      const holeOffsets = [
        i * 2 + 5,
        i * 2 + 6,
      ];
      await this.mentalPokerGameRoom.showCard(round, holeOffsets[0]);
      await this.mentalPokerGameRoom.showCard(round, holeOffsets[1]);
    }
  }
}
