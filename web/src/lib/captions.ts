/**
 * Split an answer into short lines for the bottom captions.
 *
 * Each line is one sentence, or a piece of a long sentence, so the screen shows
 * a line at a time instead of a paragraph.
 */
export function captionLines(text: string, maxChars = 48): string[] {
  const clean = text
    .replace(/[*_#`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];

  const sentences = clean.match(/[^.!?;…]+[.!?;…]*/g) ?? [clean];
  const lines: string[] = [];
  for (const part of sentences) {
    const sentence = part.trim();
    if (!sentence) continue;
    if (sentence.length <= maxChars) {
      lines.push(sentence);
      continue;
    }
    let current = "";
    for (const word of sentence.split(" ")) {
      if (!current) {
        current = word;
      } else if ((current + " " + word).length <= maxChars) {
        current += " " + word;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.slice(0, 40);
}
