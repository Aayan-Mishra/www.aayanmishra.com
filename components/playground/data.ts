// Examples for Explore and the Benchmark page: pictures and videos Odyssey Pro made, kept with the site in
// public/images/projects/odyssey-pro and public/videos/odyssey-pro. `request` is what was asked for.
// Everything people make themselves stays in their own private Library.

export type Skill = "words" | "counting" | "position" | "style" | "product" | "people";

export type Item = {
  id: string;
  src: string;
  w: number;
  h: number;
  title: string;
  request: string;
  skills: Skill[];
  /** a video's file, with sound; `src` is its first frame */
  video?: string;
};

const made = (n: string) => `/images/projects/odyssey-pro/made/${n}.webp`;
const shown = (n: string) => `/images/projects/odyssey-pro/${n}.webp`;
const film = (n: string) => `/videos/odyssey-pro/${n}.mp4`;
const pic = (id: string, src: string, w: number, h: number, title: string, request: string, skills: Skill[] = []): Item => ({
  id, src, w, h, title, request, skills,
});
/** a video, shown first as its first frame */
const clip = (id: string, w: number, h: number, title: string, request: string, skills: Skill[] = []): Item => ({
  ...pic(id, made(id), w, h, title, request, skills),
  video: film(id),
});

export const ITEMS: Item[] = [
  clip("rooftop-party", 1344, 768, "Rooftop party", "friends laughing and dancing at a rooftop party at golden hour, string lights overhead, glasses clinking, the city skyline behind them, filmed handheld", ["people"]),
  pic("fisherman", made("fisherman"), 1070, 1600, "The fisherman", "a close-up portrait of an old fisherman with a weathered face and a grey beard, laughing, in natural light by the harbour, fine skin detail", ["people"]),
  pic("neon-sign", made("neon-sign"), 904, 1600, "Open all night", "a neon sign glowing in a rainy alley that reads OPEN ALL NIGHT", ["words"]),
  clip("window-light", 1344, 768, "Window light", "a close-up of a woman's face in soft window light as she slowly turns toward the camera and smiles, freckles and natural skin texture, shallow depth of field", ["people"]),
  pic("ducks", made("ducks"), 1600, 1600, "Five ducks", "five rubber ducks floating in a bathtub", ["counting"]),
  pic("taxis", made("taxis"), 1600, 904, "Grand opening", "three yellow taxis parked in front of a theatre with a sign that says GRAND OPENING", ["words", "counting"]),
  pic("front-door", made("front-door"), 904, 1600, "Number 27", "a blue front door with the number 27 above it and a potted plant on its left", ["words", "position"]),
  pic("bookshop", made("bookshop"), 1070, 1600, "Open late", "a cosy bookshop window at night with a chalkboard sign on the pavement that reads OPEN LATE, warm light spilling onto the wet street", ["words"]),
  pic("fox", made("fox"), 1600, 904, "Watercolour fox", "a watercolour illustration of a red fox in a snowy forest", ["style"]),
  clip("rain-cafe", 1344, 768, "Rainy café", "a cup of coffee steaming on a café table beside a rain-streaked window at dusk, warm light inside, blurred city lights and passing umbrellas outside"),
  pic("perfume", made("perfume"), 1600, 1600, "Perfume", "a product photo of a glass perfume bottle on a white marble pedestal", ["product"]),
  pic("headphones", made("headphones"), 1600, 1600, "Headphones", "a product photo of matte black wireless headphones resting on a pale stone plinth, soft studio light and a gentle shadow", ["product"]),
  pic("village", shown("village"), 1600, 898, "Harbour village", "a coastal village with cherry blossom and wooden boats at sunrise"),
  pic("bakery", made("bakery"), 1600, 904, "Fresh bread daily", "a cosy bakery storefront at dawn with a hand-painted sign that says FRESH BREAD DAILY", ["words"]),
  pic("book", made("book"), 1600, 1600, "The Quiet Harbor", "a hardcover book lying on a wooden desk, its cover titled The Quiet Harbor", ["words"]),
  pic("fish-stall", made("fish-stall"), 1600, 904, "Fresh fish", "a market stall with a sign reading FRESH FISH and four fish laid out on ice below it", ["words", "counting", "position"]),
  pic("field", shown("field"), 1284, 1600, "Golden hour", "a woman in a white dress in a grass field at sunset", ["people"]),
  pic("macarons", made("macarons"), 1600, 1070, "Four macarons", "four macarons in a row on a white plate, from left to right pink, pistachio green, lemon yellow and lavender", ["counting", "position"]),
  pic("mug", made("mug"), 1600, 1600, "Good morning", "a white coffee mug on a kitchen counter with the words GOOD MORNING printed on it", ["words"]),
  pic("mug-and-plant", made("mug-and-plant"), 1600, 904, "Mug and plant", "a blue mug to the left of a potted plant on a desk", ["position"]),
  pic("cowboy", shown("cowboy"), 1600, 898, "Lasso", "a cowboy swinging a lasso on a galloping horse"),
  pic("cats", made("cats"), 1600, 904, "Three cats", "three cats sitting on a windowsill", ["counting"]),
];

export const byId = (id: string) => ITEMS.find((i) => i.id === id)!;

/** Splits items into rows whose shapes add up to about `target` (widths over heights), for a gallery
 *  where every picture in a row is the same height and the row fills the width. */
export function rows(items: Item[], target: number): Item[][] {
  const out: Item[][] = [];
  let row: Item[] = [];
  let sum = 0;
  for (const item of items) {
    row.push(item);
    sum += item.w / item.h;
    if (sum >= target) {
      out.push(row);
      row = [];
      sum = 0;
    }
  }
  if (row.length) out.push(row);
  return out;
}

// The first benchmark (content/blog/odyssey-pro-benchmark.md): 24 requests, the same seeds for both.
export const BENCH = {
  total: 24,
  pro: 23,
  alone: 17,
  kinds: [
    { kind: "Words", pro: 5, alone: 4, of: 5 },
    { kind: "Counting", pro: 5, alone: 1, of: 5 },
    { kind: "Colours", pro: 4, alone: 3, of: 4 },
    { kind: "Position", pro: 4, alone: 4, of: 4 },
    { kind: "Several at once", pro: 3, alone: 3, of: 4 },
    { kind: "With no X", pro: 2, alone: 2, of: 2 },
  ],
};

/** What each example got right, by what was asked for. */
export const PROOF: { tab: string; shots: { id: string; label: string; got: string[] }[] }[] = [
  {
    tab: "Exact words",
    shots: [
      { id: "neon-sign", label: "sign", got: ["OPEN ALL NIGHT"] },
      { id: "bakery", label: "storefront", got: ["FRESH BREAD DAILY"] },
      { id: "book", label: "cover", got: ["The Quiet Harbor"] },
    ],
  },
  {
    tab: "Counting",
    shots: [
      { id: "ducks", label: "bathtub", got: ["5 ducks"] },
      { id: "taxis", label: "theatre", got: ["3 taxis", "GRAND OPENING"] },
      { id: "cats", label: "windowsill", got: ["3 cats"] },
    ],
  },
  {
    tab: "Where things go",
    shots: [
      { id: "mug-and-plant", label: "desk", got: ["mug left of plant"] },
      { id: "front-door", label: "front door", got: ["27 above door", "plant on left"] },
      { id: "fish-stall", label: "market", got: ["4 fish", "fish below sign"] },
    ],
  },
];
