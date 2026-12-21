---
title: "Odyssey Pro's first benchmark"
date: "2026-12-15"
summary: "I tested Odyssey Pro against MiniMax H3-Image, the model it draws with, on 24 requests from the same seeds. Odyssey Pro got 23 fully right; H3 on its own got 17. Here's where it won, what it costs, and the part that didn't pull its weight."
---

![Odyssey Pro got 96% of requests fully right against 71% for MiniMax H3-Image alone, and passed 96% of all checks against 84%](/images/blog/odyssey-pro-benchmark-overall.webp)

When I introduced [Odyssey Pro](/blog/odyssey-pro), I said a system that plans, checks and fixes *should* beat the image model on its own, and that I'd post the numbers whichever way they went. Here they are.

On 24 requests, Odyssey Pro got 23 fully right. MiniMax H3-Image, the model it draws with, got 17 from the same seeds.

## How I tested it

- **The requests:** 24 of the benchmark's 50, picked so every kind is in proportion: words, counting, position, colours, several at once, and "with no X". The requests and their 51 checks were written before any picture was made.
- **Two ways, same seed:** H3-Image made each request on its own, and Odyssey Pro made it too, both at 4 megapixels from the same seed. So the only difference is what Odyssey Pro adds: the planning, checking and fixing.
- **The scorers:** programs judge what they can. OCR reads the words, and an object detector counts things and finds where they are. A vision model from a different family than Qwen (Mistral Small 3.1) judges the rest, so Qwen never grades its own work. None of them is told which picture came from where.
- **Why 24 and not 50:** all of it runs on ZeroGPU's free 40 minutes a day. 24 requests fit into one afternoon and left time to work on the planner.

## The results

| | MiniMax H3-Image | Odyssey Pro |
|---|---|---|
| Requests fully right | 17/24 (71%) | **23/24 (96%)** |
| Checks passed | 43/51 (84%) | **49/51 (96%)** |
| GPU time per picture | **19 s** | 39 s |

Every request H3 got right, Odyssey Pro got right too, and Odyssey Pro got 6 more that H3 missed. If there were no real difference between them, a split that one-sided would come up by chance about 3% of the time.

## Where it won

![By kind of request: Odyssey Pro got every counting request right against 20% for H3 alone, and every word request against 80%](/images/blog/odyssey-pro-benchmark-kinds.webp)

| Kind | MiniMax H3-Image | Odyssey Pro |
|---|---|---|
| Words | 4/5 | **5/5** |
| Counting | 1/5 | **5/5** |
| Position | 4/4 | 4/4 |
| Colours | 3/4 | **4/4** |
| Several at once | 3/4 | 3/4 |
| With no X | 2/2 | 2/2 |

Counting is the big one. H3 got one counting request right out of five. Odyssey Pro got all five.

The Odyssey Pro pictures below come from the updated planner I tuned after the run, which goes for a natural phone-photo look (more under What's next). They pass the same checks, though the object detector undercounted the ducks. The scores above are from the run itself.

Three cats on a windowsill. H3 drew four, one with a plant growing out of its head:

![Three cats on a windowsill: H3-Image alone (left) drew four; Odyssey Pro (right) drew three](/images/blog/odyssey-pro-benchmark-cats.webp)

A birthday cake with seven lit candles. H3 put about ten on it:

![A birthday cake with seven lit candles: H3-Image alone (left) has about ten; Odyssey Pro (right) has seven](/images/blog/odyssey-pro-benchmark-cake.webp)

Five rubber ducks in a bathtub. H3 made two:

![Five rubber ducks in a bathtub: H3-Image alone (left) has two; Odyssey Pro (right) has five](/images/blog/odyssey-pro-benchmark-ducks.webp)

I can't say for sure why planning fixes counting. What I can see is the difference in what H3 is given. On its own, it gets the short request. Through Odyssey Pro, it gets a full paragraph that states the number plainly and early, then describes the things themselves: "Five yellow rubber ducks are floating on the surface of the water, scattered loosely across the tub".

## What it costs

![GPU time per picture: 39 seconds for Odyssey Pro against 19 for H3-Image alone](/images/blog/odyssey-pro-benchmark-cost.webp)

Odyssey Pro takes about twice the GPU time per picture: planning and checking with Qwen on top of the drawing. On ZeroGPU's 40 free minutes a day, that's the difference between about 120 pictures a day and about 60.

## The part that didn't pull its weight

Odyssey Pro's whole idea is plan, check, fix. The benchmark says only the first of those is doing the work.

- **The fix step ran once in 24 requests,** and its fix wasn't better, so it wasn't kept.
- **Qwen's check missed one real mistake** that the scorers caught, and flagged one problem that wasn't there.
- **Planning alone scored exactly the same** as the whole loop: 23 of 24. Checking takes about a quarter of Odyssey Pro's GPU time and changed nothing.

So the next version either needs a much stronger checker or none at all. My plan is to let programs check what they're good at, OCR for words and a detector for counts, inside the loop itself, and leave Qwen to judge only what's left. If that doesn't start catching mistakes, I'll drop checking and keep the speed.

## How much to trust this

- **It's 24 requests with one seed each.** That's enough to show a big difference like counting, not a small one. The other 26 requests come next.
- **The scorers make mistakes.** I looked at every picture they failed, and found three kinds of mistake:
  - **Reading order:** the OCR read Odyssey Pro's GOOD MORNING mug as "MORNING GOOD", and joined H3's EXIT 42 NORTH sign up with the gibberish sign beside it. I fixed how it reads text that's stacked or sits side by side, rescored every picture on both sides, and the numbers above include those fixes.
  - **Plain misreads:** both scorers misread the curly "h" on H3's book cover, so they failed The Quiet Harbor, which is spelled right. There's no bug behind that, so I've left the score as it is.
  - **Judgment calls:** H3's apples are red with yellow patches, and its red coat may or may not count as a raincoat. On Odyssey Pro's side, a fourth taxi might be peeking into the frame.

  Going by my own eye on those, H3 would get 18 to 20 of 24 and Odyssey Pro 23 or 24. Odyssey Pro stays ahead either way, but by less than the headline says.

## What's next

- **The other 26 requests,** to make the numbers firmer.
- **Checks that catch things,** with OCR and a detector inside the loop.
- **A more natural look.** In the run, Odyssey Pro's pictures were accurate but looked like polished stock photos, while H3's cats looked more like a photo someone took on their phone. I've since taught the planner to pick a look for each request: a casual phone photo for everyday scenes, a polished shot for products and food, or the medium you ask for. The pictures above are from that version, and the next run will score it.

More of what it makes is in [Odyssey Pro's gallery](/projects/odyssey-pro). To try it, [join the waitlist for Odyssey Playground](/playground).
