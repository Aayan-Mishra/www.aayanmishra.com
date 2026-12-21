// Profile icons in Odyssey Playground: a little character for each person, made of a shape, two colours, eyes,
// a mouth and maybe something extra, all from the sets below. Everyone gets their own mix, worked out from
// their account, and can change it (components/playground/icon-editor.tsx). They're drawn by
// components/playground/profile-icon.tsx. Free of React and browser APIs, so the server can use it too.
//
// An icon is written as its six keys in order: "clover.blue.lemon.wide.smile.none". Adding to a set only changes
// the automatic icon of the few people the new one suits best (see iconFor); taking something out changes it
// for anyone who had it, and anyone who picked it goes back to their automatic one.

export const PARTS = {
  shape: {
    label: "Shape",
    options: {
      round: "Round",
      clover: "Clover",
      star: "Star",
      cookie: "Cookie",
      sun: "Sun",
      square: "Square",
      diamond: "Diamond",
      pebble: "Pebble",
      pick: "Pick",
      drop: "Drop",
      ghost: "Ghost",
      bear: "Bear",
    },
  },
  colour: {
    label: "Colour",
    options: {
      slate: "Slate",
      brown: "Brown",
      red: "Red",
      orange: "Orange",
      yellow: "Yellow",
      lime: "Lime",
      green: "Green",
      teal: "Teal",
      sky: "Sky",
      blue: "Blue",
      purple: "Purple",
      pink: "Pink",
    },
  },
  back: {
    label: "Background",
    options: {
      cloud: "Cloud",
      sand: "Sand",
      rose: "Rose",
      peach: "Peach",
      lemon: "Lemon",
      sage: "Sage",
      mint: "Mint",
      ice: "Ice",
      lilac: "Lilac",
      night: "Night",
    },
  },
  eyes: {
    label: "Eyes",
    options: { tall: "Tall", dots: "Dots", wide: "Wide", happy: "Happy", sleepy: "Sleepy", wink: "Wink", side: "Looking aside", bright: "Bright" },
  },
  mouth: {
    label: "Mouth",
    options: { none: "None", smile: "Smile", grin: "Grin", oh: "Oh", flat: "Flat", curl: "Curl" },
  },
  extra: {
    label: "Extra",
    options: { none: "None", blush: "Blush", glasses: "Glasses", leaf: "Leaf", headphones: "Headphones", party: "Party hat" },
  },
} as const;

export type Part = keyof typeof PARTS;
export type Icon = { [P in Part]: keyof (typeof PARTS)[P]["options"] };

/** the parts, in the order they're written in and offered */
export const PART_NAMES = Object.keys(PARTS) as Part[];

const options = <P extends Part>(part: P) => Object.keys(PARTS[part].options) as (Icon[P] & string)[];

/** how many different icons there are */
export const ICON_COUNT = PART_NAMES.reduce((n, p) => n * options(p).length, 1);

/** An icon from its six keys, or null if any of them isn't in the sets. */
export function readIcon(text: unknown): Icon | null {
  if (typeof text !== "string" || text.length > 80) return null;
  const keys = text.split(".");
  if (keys.length !== PART_NAMES.length) return null;
  if (!PART_NAMES.every((p, i) => Object.hasOwn(PARTS[p].options, keys[i]))) return null;
  return Object.fromEntries(PART_NAMES.map((p, i) => [p, keys[i]])) as Icon;
}

export const writeIcon = (icon: Icon) => PART_NAMES.map((p) => icon[p]).join(".");

/** A number from some text, the same every time and nothing like the number from similar text (FNV-1a, then
 *  MurmurHash3's last step to spread it out). */
function scramble(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The icon someone has until they change it: always the same for the same account. Every option gets a
 *  number from their id and the highest wins, so adding one leaves almost everybody's icon alone. */
export function iconFor(person: string): Icon {
  const best = <P extends Part>(part: P) => {
    const scores = options(part).map((key) => ({ key, score: scramble(`${person}:${part}:${key}`) }));
    return scores.reduce((a, b) => (b.score > a.score ? b : a)).key;
  };
  return Object.fromEntries(PART_NAMES.map((p) => [p, best(p)])) as Icon;
}

/** Any icon but `not`, at random. */
export function randomIcon(not?: Icon): Icon {
  for (;;) {
    const icon = Object.fromEntries(PART_NAMES.map((p) => [p, options(p)[Math.floor(Math.random() * options(p).length)]])) as Icon;
    if (!not || writeIcon(icon) !== writeIcon(not)) return icon;
  }
}
