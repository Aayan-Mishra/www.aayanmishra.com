// Post dates, shared by the blog pages and the chat's blog card.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "11 Dec 2026" (written out by hand: the browser's own short months vary, e.g. "June", "Sept") */
export function formatDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
