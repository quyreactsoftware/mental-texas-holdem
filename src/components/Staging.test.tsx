import {render} from "@testing-library/react";
import Staging from "./Staging";

test('rendering does not crash', () => {
  render(<Staging
    round={1}
    playerId={'player1'}
    members={[]}
    auditorState={{
      candidate: null,
      approvals: [],
      rejections: [],
      selected: null,
      eligible: false,
    }}
    requestAuditor={() => Promise.resolve()}
    voteAuditor={() => Promise.resolve()}
    startGame={() => {}}
  />);
});
