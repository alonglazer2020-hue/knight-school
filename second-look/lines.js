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
  { id: 'caro-nf3', side: 'b', group: 'caro', name: 'Caro-Kann, early knight', moves: 'e4 c6 Nf3 d5 exd5 cxd5 d4 Nc6 Bb5 Nf6 O-O e6',
    notes: { 1: 'The Caro-Kann. It gets d5 ready.', 3: 'Strike the center.', 5: 'Take back with the pawn, so your queen stays home.', 7: 'Knight out, watching d4.', 9: 'Other knight out.', 11: 'Open the bishop. Castle next.' } },
  { id: 'caro-exchange', side: 'b', group: 'caro', name: 'Caro-Kann, they trade pawns', moves: 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4',
    notes: { 3: 'Strike the center.', 5: 'Take back with the pawn.', 7: 'Attack d4.', 9: 'Develop.', 11: 'Bishop out before you play e6, or it gets stuck.' } },
  { id: 'caro-advance', side: 'b', group: 'caro', name: 'Caro-Kann, they push past', moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 Nd7 O-O Ne7',
    notes: { 5: 'Bishop out first. This is the whole point of the Caro-Kann.', 7: 'Now close the door behind it.', 9: 'Knight out. Your c-pawn comes to c5 later to hit d4.', 11: 'This knight goes to g6 or f5.' } },
  { id: 'caro-main', side: 'b', group: 'caro', name: 'Caro-Kann, they defend', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 Nf3 Nd7',
    notes: { 5: 'Take the pawn.', 7: 'Bishop out, attacking the knight.', 9: 'Step back and stay on the long line.', 11: 'Stops their knight landing on e5.' } },
  { id: 'caro-bc4', side: 'b', group: 'caro', name: 'Caro-Kann against the f7 attack', moves: 'e4 c6 Bc4 d5 exd5 cxd5 Bb3 Nc6 Nf3 Nf6',
    notes: { 3: 'Hit the bishop. No quick mate on f7 for them.', 5: 'Take back, and hit the bishop again.', 7: 'Develop. You already stand well.', 9: 'Knight out. Castle soon.' } },
  { id: 'vs-d4', side: 'b', group: 'other', name: 'Against d4', moves: 'd4 d5 c4 c6 Nf3 Nf6 e3 Bf5 Nc3 e6',
    notes: { 1: 'Same idea as the Caro-Kann.', 3: 'Hold d5 with the c-pawn.', 5: 'Knight out.', 7: 'Bishop out before e6. Always.', 9: 'Now close the door. Same shape as your Caro-Kann.' } },
  { id: 'vs-e3', side: 'b', group: 'other', name: 'Against e3 and quiet starts', moves: 'e3 d5 d4 Nf6 Nf3 Bf5 Bd3 e6 O-O c5',
    notes: { 1: 'They left the center, so take it.', 3: 'Knight out.', 5: 'Bishop out before e6.', 7: 'If they trade bishops, you take back with the pawn.', 9: 'Push in the center.' } },
];
export const GROUPS = {
  vienna: { name: 'Vienna Game', when: 'As White', why: 'Attacking, and few people at your level know what to do against it.' },
  caro: { name: 'Caro-Kann', when: 'As Black against e4', why: 'Solid. The quick mates on f7 stop working.' },
  other: { name: 'The same setup', when: 'As Black against everything else', why: 'Pawns on d5, c6 and e6, bishop out first. One shape to remember.' },
};
// Picked for a specific problem. min = length in minutes.
export const VIDEOS = {
  keep: { id: 'ibDX4ReEikQ', title: 'Building Habits, 0 to 500', by: 'chessbrah', why: 'A grandmaster plays at your level with simple rules. The first rule is not losing pieces.' },
  finish: { id: '1cBb010-yo4', title: 'Checkmate with king and queen', by: 'Chess Vibes', why: 'Five minutes. Stops the stalemates.' },
  vienna: { id: '4wX14c3obCQ', title: 'The Vienna Gambit in 9 minutes', by: 'ChessPage1', why: 'Your White opening.' },
  caro: { id: '0p_881Nwoo4', title: 'The Caro-Kann in 8 minutes', by: 'ChessPage1', why: 'Your Black opening.' },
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
