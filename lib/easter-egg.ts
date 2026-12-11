// A hidden reply for one phrase, as a nod to a certain genius billionaire's workshop.
// It's answered on the page itself (lib/use-chat.ts): no request, so it costs nothing and works
// even when the AI is busy. Nothing on the site hints that it exists.

const PHRASE = "wake up daddys home";

/** "Wake up, Daddy's home!", "wake up daddys home" and so on. */
export function isWakeUp(text: string) {
  const words = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();
  return words === PHRASE;
}

export const WAKE_UP = {
  /** shown in turn while the mark powers up */
  boot: ["Powering up…", "All systems online."],
  reply: "All systems online. Good to have you back. Want to see what **Aayan** is building right now?",
  followUps: ["What is he building right now?", "Show me his projects", "Where has he worked?"],
};
