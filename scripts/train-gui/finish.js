// Rules of "Motora karşı bitir": when a won position counts as finished or thrown away. No DOM, no engine.
export const GOAL = 10; // moves to keep a middlegame lead
export const ENDINGS = [
  { id: "rooks", title: "İki kale ile mat", fen: "8/8/8/3k4/8/8/8/RR4K1 w - - 0 1", tip: "Merdiven: kaleler sırayla bir sıra ilerler, şah yardım etmeden de olur." },
  { id: "queen", title: "Vezirle mat", fen: "8/8/8/3k4/8/8/8/KQ6 w - - 0 1", tip: "Vezirle kutuyu daralt, şahını getir. Kenarda pat tuzağına dikkat." },
  { id: "rook", title: "Kaleyle mat", fen: "8/8/8/8/3k4/8/R7/K7 w - - 0 1", tip: "Kaleyle yolu kes, şahlar karşı karşıya gelince şah çek." },
  { id: "pawn", title: "Piyonu vezire çıkar", fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", tip: "Şahın piyonun önünde kalsın; önce o yol açar." },
];

const KEEP = 70, SLIPPED = 60; // my winning chances, 0-100

// `chess` holds the whole line, so repetitions count. `goal` is set for positions that need no mate.
export function verdict(chess, { me, chance, played, goal }) {
  if (chess.isCheckmate()) return chess.turn() === me ? { state: "lost", why: "mated" } : { state: "won", why: "mate" };
  if (chess.isStalemate()) return { state: "lost", why: "stalemate" };
  if (chess.isInsufficientMaterial()) return { state: "lost", why: "material" };
  if (chess.isThreefoldRepetition()) return { state: "lost", why: "repetition" };
  if (chess.isDraw()) return { state: "lost", why: "fifty" };
  if (chance < SLIPPED) return { state: "lost", why: "slipped" };
  if (goal && played >= goal && chance >= KEEP) return { state: "won", why: "held" };
  return { state: "play" };
}
