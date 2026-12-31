// Short "how to" before a drill, the first time you meet it. Positions are checked by check.mjs.
// arrows: "from+to" blue = your move, "!from+to" red = their answer. rings: squares to look at, in red.
export const GUIDE = {
  safe: [
    { title: 'First look: where does it land?', text: 'The queen wants to go here. But the knight can take it.', fen: '4k3/8/5n2/8/8/8/8/3QK3 w - - 0 1', arrows: ['d1h5', '!f6h5'] },
    { title: 'Then: what does it leave behind?', text: 'This rook guards the bishop. Move it away, and they take the bishop.', fen: '3rk3/8/8/3B4/8/8/8/3RK3 w - - 0 1', arrows: ['d1b1', '!d8d5'] },
    { title: 'Last: can they hit two things at once?', text: 'One knight jump attacks the king and the rook. You can only save one. That is a fork.', fen: '4k3/8/8/8/3n4/8/8/R3K3 w - - 0 1', arrows: ['!d4c2'], rings: ['a1', 'e1'] },
  ],
  mate: [
    { title: 'Checkmate: check with no way out', text: 'The rook gives check and the king’s own pawns block him. To find mate, look at every check you have.', fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', arrows: ['a1a8'] },
    { title: 'A queen needs a helper', text: 'The queen goes right next to the king. He can’t take her, because the pawn guards her.', fen: '6k1/5p1p/5PpQ/8/8/8/5PPP/6K1 w - - 0 1', arrows: ['h6g7', 'f6g7'] },
  ],
  free: [
    { title: 'Free means nobody guards it', text: 'Nothing can take back on this square, so the knight is free.', fen: '4k3/8/2n5/8/8/5B2/8/4K3 w - - 0 1', arrows: ['f3c6'] },
    { title: 'Guarded? Then count', text: 'Now a pawn takes back, so you only trade. A pawn is worth 1, a knight or bishop 3, a rook 5, the queen 9.', fen: '4k3/1p6/2n5/8/8/5B2/8/4K3 w - - 0 1', arrows: ['f3c6', '!b7c6'] },
  ],
  win: [
    { title: 'Make his box smaller', text: 'Put the queen a knight’s jump away from the king. Then follow him until he is stuck on the edge, and bring your own king.', fen: '8/8/8/4k3/8/8/2Q5/4K3 w - - 0 1', arrows: ['c2c4'] },
    { title: 'Never leave him with no moves', text: 'He is not in check, but he can’t go anywhere. That is stalemate, and it is a draw. Leave him one square until you can mate.', fen: '7k/5Q2/8/8/8/8/8/4K3 b - - 0 1', arrows: [], rings: ['g8', 'g7', 'h7'] },
  ],
  line: [
    { title: 'What an opening is for', text: 'Take the center, get your pieces out, castle. A line just shows good squares for that. The first time you follow arrows, later you play it from memory.', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', arrows: ['e2e4', 'b1c3', 'g1f3'] },
  ],
};
