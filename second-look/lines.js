// Opening lines and videos. Pure data: check.mjs plays every line and has Stockfish check your side's moves.
// moves = the whole line; notes[ply] = why, shown after that move the first time you see the line.
export const LINES = [
  { id: 'vienna-nf6', side: 'w', group: 'vienna', name: 'Vienna Gambit, they take', moves: 'e4 e5 Nc3 Nf6 f4 exf4 e5 Ng8 Nf3 d6 d4',
    notes: { 0: 'Take the center.', 2: 'The Vienna. It guards e4, so your f-pawn is free to attack.', 4: 'Here comes the attack.', 6: 'Kick the knight. It has nowhere good to go.', 8: 'Always this knight next: it stops the queen check on h4.', 10: 'Big center, and your bishop now hits f4.' } },
  { id: 'vienna-d5', side: 'w', group: 'vienna', name: 'Vienna Gambit, they hit back', moves: 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7 d4 O-O Bd3',
    notes: { 4: 'The gambit.', 6: 'Take the e5 pawn, not the d5 one.', 8: 'Develop, and stop the queen check on h4.', 10: 'Hold the e5 pawn and open your bishop.', 12: 'Attack the knight in the center. Castle next.' } },
  { id: 'vienna-nc6', side: 'w', group: 'vienna', name: 'Vienna, the other knight', moves: 'e4 e5 Nc3 Nc6 Bc4 Bc5 Qg4 g6 Qf3 Nf6 Nge2 d6 d3',
    notes: { 2: 'The Vienna again.', 4: 'Point at f7, their weakest square.', 6: 'Attack g7 right away. Your queen is safe here.', 8: 'Now the queen looks at f7. Mate is a real threat.', 10: 'Bring the last knight out. It protects your other one.', 12: 'Open the last bishop. Castle next.' } },
  { id: 'scandi', side: 'w', group: 'vienna', name: 'When they play d5 at once', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bd2',
    notes: { 2: 'Just take it.', 4: 'Develop and chase the queen: a free move.', 6: 'Take the whole center.', 8: 'Knight out.', 10: 'Your knight can now jump away and attack the queen.' } },
  { id: 'kid-e4', side: 'b', group: 'kid', name: 'King’s Indian setup against e4', moves: 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6',
    notes: { 1: 'd6 first, not e6. It stops their pawn from chasing your knight later.', 3: 'Knight out, attacking e4.', 5: 'Make room for the bishop.', 7: 'The King’s Indian bishop. It looks down the whole long line.', 9: 'King safe. You reach this in almost every game.', 11: 'Now get ready to push e5 or b5 and fight back.' } },
  { id: 'kid-d4', side: 'b', group: 'kid', name: 'The real King’s Indian', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7',
    notes: { 1: 'Against d4 the knight goes first.', 3: 'Make room for the bishop.', 5: 'Your best piece.', 7: 'Hold back their big center.', 9: 'King safe.', 11: 'The big moment: hit the center. If they take, you take back.', 13: 'Add more pressure on d4.', 15: 'Step away. Next comes f5 and an attack on their king.' } },
  { id: 'kid-trade', side: 'b', group: 'kid', name: 'When they push e5 and trade queens', moves: 'Nf3 Nf6 d4 g6 Nc3 Bg7 e4 d6 e5 dxe5 dxe5 Qxd1+ Kxd1 Ng4',
    notes: { 9: 'Take it. Their center is falling apart.', 11: 'Trade queens. Now their king is stuck in the middle.', 13: 'The knight must move, and here it attacks two pawns, f2 and e5. Not d5: they just take it there.' } },
  { id: 'kid-bc4', side: 'b', group: 'kid', name: 'When they aim at f7', moves: 'e4 d6 Bc4 Nf6 Nc3 g6 Nf3 Bg7 O-O O-O d3 c6 Bg5 b5 Bb3 Nbd7',
    notes: { 3: 'Hit e4 before they get going.', 7: 'Two moves from castling.', 9: 'Castle fast. Now king and rook both guard f7.', 11: 'Get ready to chase that bishop.', 13: 'Go away!', 15: 'Last knight out.' } },
  { id: 'kid-quiet', side: 'b', group: 'kid', name: 'Against quiet starts', moves: 'e3 Nf6 d4 g6 Nf3 Bg7 Bd3 O-O O-O d6 c4 Nbd7 Nc3 e5',
    notes: { 1: 'Same setup, whatever they do.', 7: 'King safe already.', 9: 'Get e5 ready.', 11: 'The knight supports the push.', 13: 'Hit the center. Always look for this push.' } },
  { id: 'kid-london', side: 'b', group: 'kid', name: 'Against the London (bishop to f4)', moves: 'd4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6 O-O Nbd7 h3 Qe8',
    notes: { 9: 'This pawn stops their bishop.', 11: 'Knight behind the push.', 13: 'The queen backs up e5. When it comes, it attacks their bishop.' } },
];
export const GROUPS = {
  vienna: { name: 'Vienna Game', when: 'As White', why: 'Attacking, and few people at your level know what to do against it.' },
  kid: { name: 'King’s Indian', when: 'As Black, every game', why: 'You already play it, and one setup works against everything: knight f6, pawn g6, bishop g7, pawn d6, castle. Against e4 start with d6.' },
};
// Picked for a specific problem. min = length in minutes.
export const VIDEOS = {
  keep: { id: 'ibDX4ReEikQ', title: 'Building Habits, 0 to 500', by: 'chessbrah', why: 'A grandmaster plays at your level with simple rules. The first rule is not losing pieces.' },
  finish: { id: '1cBb010-yo4', title: 'Checkmate with king and queen', by: 'Chess Vibes', why: 'Five minutes. Stops the stalemates.' },
  vienna: { id: '4wX14c3obCQ', title: 'The Vienna Gambit in 9 minutes', by: 'ChessPage1', why: 'Your White opening.' },
  kid: { id: 'kK0cq6UBt1Y', title: 'The King’s Indian setup in 10 minutes', by: 'GothamChess', why: 'Your Black opening, against anything.' },
};
// Positions to win against the engine. You always have the winning side, White.
export const FINISHES = [
  { id: 'kq1', name: 'King and queen', fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1' },
  { id: 'kq2', name: 'King and queen', fen: '8/8/3k4/8/8/8/6Q1/1K6 w - - 0 1' },
  { id: 'rr1', name: 'Two rooks', fen: '8/8/8/3k4/8/8/8/R3K2R w - - 0 1' },
  { id: 'qp1', name: 'Queen and a pawn', fen: '8/5k2/8/3K4/6P1/8/8/2Q5 w - - 0 1' },
  { id: 'kq3', name: 'King and queen', fen: '8/8/8/8/4k3/8/1Q6/K7 w - - 0 1' },
  { id: 'p1', name: 'Make a queen, then win', fen: '8/2k5/8/8/8/5K2/4P1P1/8 w - - 0 1' },
  { id: 'kr1', name: 'King and rook', fen: '8/8/8/3k4/8/8/8/R3K3 w - - 0 1' },
];
