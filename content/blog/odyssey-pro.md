---
title: "Introducing Odyssey Pro"
date: "2026-12-15"
summary: "My new generation system plans a request, makes a 16-megapixel image or a short video with sound, then checks its own work and fixes what's wrong. All on one shared GPU."
---

![Odyssey Pro](/images/projects/odyssey-pro.jpg)

OdysseyXL taught me a lot about making pictures look real. What it can't do is read. Ask it for a sign that says ODYSSEY and you might get ODYSEY. Ask for seven cats and you get however many it feels like.

Odyssey Pro is my answer to that, and it's different from anything I've built before. It isn't one model. It's a system that plans a request, makes it, checks its own work and fixes what's wrong.

It's in alpha. You can try it by asking Bloom, the agent on this site, for an image or a video.

## How it works

You give it a few words. Behind the scenes:

1. **It plans.** Qwen4 reads the request and decides whether it should be a still or a five-second clip, and what shape. It writes the detailed prompt the image model needs, following that model's own prompt-writing guide. It also writes a short checklist of what the result has to get right: the words on a sign, how many of something, where things sit.
2. **It makes it.** MiniMax H3-Image draws the picture at 16 megapixels. For a video, H3 films a five-second clip with sound at 1344×768.
3. **It checks.** Qwen4 looks at the result and marks each item on its checklist as a pass or a fail.
4. **It fixes.** If anything failed, it rewrites the prompt to fix just that and draws again. Then it keeps whichever version passed more checks.

Videos get one extra step. The opening frame is made and checked first, so the expensive part, the filming, only starts from a picture that has already passed.

## Next to OdysseyXL

Here's the same request, word for word, through both. OdysseyXL 3.0 is on the left and Odyssey Pro is on the right.

*A neon ramen shop on a rainy Tokyo street at night, with a sign that reads ODYSSEY*

![OdysseyXL 3.0 (left) wrote ODYSEY on the sign; Odyssey Pro (right) spelled ODYSSEY correctly](/images/blog/odyssey-pro-ramen.webp)

OdysseyXL dropped an S. Odyssey Pro spelled it right, and added the steam, the lanterns and the rain on its own. It passed all five of its checks on the first try, and took 82 seconds from request to finished picture.

*Exactly seven cats sitting in a neat row on a garden wall, under a chalkboard sign that reads SOUP OF THE DAY: PUMPKIN*

![OdysseyXL 3.0 (left) made about ten cats under three signs reading SOUP; Odyssey Pro (right) made seven cats under the full sign](/images/blog/odyssey-pro-cats.webp)

OdysseyXL made about ten cats under three signs that just say SOUP. Odyssey Pro made seven, under the whole sign.

Those cats taught me something too. My first version drew pictures well below the size H3-Image is built for, and the faces came out wrong: eyes that didn't match and fur that smeared. H3-Image works best between 4 and 20 megapixels, so Odyssey Pro now draws at 16. Here's a crop from the picture above, at full size:

![Two of the cats at full size, with sharp eyes and whiskers](/images/blog/odyssey-pro-cats-closeup.webp)

## Fitting it on one GPU

The hard part wasn't the models. It was finding somewhere to run them.

The best open image and video models need several hundred GB of GPU memory at full precision. Odyssey Pro runs on Hugging Face's ZeroGPU, where the biggest GPU you can get is an RTX Pro 6000 Blackwell with 96 GB, and I get 40 minutes of it a day.

So everything runs as Unsloth's quantised GGUF builds:

| Model | Its job | Build | Size |
|---|---|---|---|
| Qwen4-35B-A3B | Plans and checks | 2-bit | 16 GB |
| MiniMax H3-Image | Images | 6-bit | 18 GB |
| MiniMax H3 | Video with sound | 6-bit | 17 GB |
| Qwen3-VL-32B | Reads the prompt for both H3 models | 4-bit | 18 GB |

With the decoders, that's about 87 GB of models, but no single step needs all of them. Planning and checking run in llama.cpp, and the image and video models run in stable-diffusion.cpp. Each step loads only what it needs, so planning and images fit on half the GPU and a video on the whole one. Each step also books its own GPU time, so a quick check doesn't hold the GPU as long as a video does.

Measured on the Space, a plan takes about 7 seconds, a 16-megapixel image about 55, checking it another 6 to 14, and a five-second video with sound about two minutes.

The site keeps the last 10 minutes of each day's GPU time for me. When the rest runs out, Bloom shows a sleeping computer instead of an image card until the time refills.

## Fast and quality

Videos now have two modes. When both are on, Bloom's card asks which you want.

- **Fast** is everything above: a five-second clip with sound at 1344×768, in about two minutes.
- **Quality** makes the same clip and shows it to you straight away. Then it redraws the clip at 2560×1440 and swaps the sharper version in when it's ready.

The redraw is NVIDIA's [Open-H3-Regenerate-2K-IC](https://nvlabs.github.io/Sana/Open-H3-Regenerate-2K/#ic). There's a simpler version that adds noise to the enlarged clip and draws it again. That adds a lot of texture, but it can also move faces, mouths and lettering. The IC version keeps the original clip in view at every step, so faces, lip sync, text and timing stay as they were, and only the detail is new. It keeps the soundtrack too. Odyssey Pro exists to get details like signs right, so the IC version was the obvious pick.

It doesn't fit next to H3. The upscaler is a 66 GB video model plus a 66 GB text reader at full precision, used one after the other. So it runs on a second Space, the one OdysseyXL runs on. OdysseyXL 3.0 now stays off the GPU until it's drawing, which leaves the whole 96 GB card for an upscale.

NVIDIA built it for a machine with eight GPUs. It can run on one, but nobody has published how fast, so quality stays switched off on the site until a real 2K run has worked.

## Where you can use it

Everywhere. H3's standard licence leaves out the US, the EU, the UK and South Korea, so at launch visitors there got OdysseyXL instead. MiniMax has since given Odyssey Pro a licence that covers every country, so nobody is turned away because of where they are.

## Is it actually better?

That's the question I care about most. A system that plans, checks and fixes should beat the image model on its own. But "should" isn't evidence, and in my own tests most pictures passed their checks on the first try, so the fix step rarely ran.

So I built a benchmark: 50 requests with 104 checks, written before any picture was made. They're the kinds of things image models usually get wrong: words, exact counts, positions, colours and "with no X". Each request is made three ways from the same seed:

- H3-Image on its own
- Odyssey Pro's first, planned picture
- Odyssey Pro's final picture, after checking and fixing

Programs judge what they can: OCR reads the words and an object detector counts. A vision model from a different family than Qwen judges the rest, so Qwen isn't grading its own work.

The first results are in: [Odyssey Pro's first benchmark](/blog/odyssey-pro-benchmark).

## What's next

- **Quality mode on the site,** once a real 2K run has worked on ZeroGPU.
- **A planner of my own.** Every scored run shows which prompts H3 draws well. I plan to fine-tune a small model on them, so Odyssey Pro has a model of my own at its centre.
- **Open source.** The code is already a Python package. Once it can run outside a ZeroGPU Space, I'll put it on GitHub.

Switch to Bloom and [ask it for something](/).
