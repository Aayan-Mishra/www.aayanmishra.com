---
title: "Introducing Odyssey Pro"
date: "2026-12-15"
summary: "My new generation system plans a request, makes a 16-megapixel image or a short video with sound, then checks its own work and fixes what's wrong. All on one shared GPU."
---

![Odyssey Pro](/images/projects/odyssey-pro.jpg)

OdysseyXL taught me a lot about making pictures look real. What it can't do is read. Ask it for a sign that says ODYSSEY and you might get ODYSEY. Ask for seven cats and you get however many it feels like.

Odyssey Pro is my answer to that, and it's different from anything I've built before. It isn't one model. It's a system that plans a request, makes it, checks its own work and fixes what's wrong.

It's in alpha, and you use it in [Odyssey Playground](/playground). That's invite-only for now: sign in there to join the waitlist.

## How it works

You give it a few words. Behind the scenes:

1. **It plans.** It works out what you're after: whether it should be a still or a five-second clip, what shape, and how to describe it in the detail its generation models need. It also works out what the result has to get right, like the words on a sign, how many of something, or where things sit.
2. **It makes it.** Pictures come out at 16 megapixels. Videos are five-second clips with sound at 1344×768.
3. **It checks.** It looks at what it made and compares it with what was asked for.
4. **It fixes.** If something's off, it corrects it and tries again.

## Next to OdysseyXL

Here's the same request, word for word, through both. OdysseyXL 3.0 is on the left and Odyssey Pro is on the right.

*A neon ramen shop on a rainy Tokyo street at night, with a sign that reads ODYSSEY*

![OdysseyXL 3.0 (left) wrote ODYSEY on the sign; Odyssey Pro (right) spelled ODYSSEY correctly](/images/blog/odyssey-pro-ramen.webp)

OdysseyXL dropped an S. Odyssey Pro spelled it right, and added the steam, the lanterns and the rain on its own. It got everything right on the first try, and took 82 seconds from request to finished picture.

*Exactly seven cats sitting in a neat row on a garden wall, under a chalkboard sign that reads SOUP OF THE DAY: PUMPKIN*

![OdysseyXL 3.0 (left) made about ten cats under three signs reading SOUP; Odyssey Pro (right) made seven cats under the full sign](/images/blog/odyssey-pro-cats.webp)

OdysseyXL made about ten cats under three signs that just say SOUP. Odyssey Pro made seven, under the whole sign.

Those cats taught me something too. My first version drew pictures well below the size its image model is built for, and the faces came out wrong: eyes that didn't match and fur that smeared. Drawing at full size fixed it, so Odyssey Pro now draws at 16 megapixels. Here's a crop from the picture above, at full size:

![Two of the cats at full size, with sharp eyes and whiskers](/images/blog/odyssey-pro-cats-closeup.webp)

## Running it on limited GPU

The hard part wasn't the models. It was finding somewhere to run them.

The most capable open image and video models need several hundred GB of GPU memory at full precision. Odyssey Pro runs on a single shared GPU with far less than that, and only for a limited time each day. Most of the engineering went into making these models run within that budget without giving up the quality that's the point of the whole system.

It works out to a little over a minute for a 16-megapixel picture, from request to finished image with checking included, and about two minutes for a five-second video with sound.

Everyone in the Playground shares that time, so each person gets a share of it a day. When it runs out, it's back when the time refills.

## Fast and quality

Videos have two modes.

- **Fast** is everything above: a five-second clip with sound at 1344×768, in about two minutes.
- **Quality** makes the same clip and shows it to you straight away. Then it redraws the clip at 2560×1440 and swaps the sharper version in when it's ready.

The redraw adds detail without changing what's already there. Faces, lip sync, text and timing stay as they were, and so does the soundtrack. Odyssey Pro exists to get details like signs right, so a sharper version that changed them wouldn't be worth having.

Quality is still being tested, so it stays switched off on the site until it's ready.

## Where you can use it

In [Odyssey Playground](/playground), once you've been let in from the waitlist, from any country. At launch, a licence restriction meant visitors in the US, the EU, the UK and South Korea got OdysseyXL instead. Odyssey Pro now has a licence that covers every country, so nobody is turned away because of where they are.

## Is it actually better?

That's the question I care about most. A system that plans, checks and fixes should beat the image model it builds on. But "should" isn't evidence, and in my own tests most pictures came out right the first time, so the fixing rarely had anything to do.

So I built a benchmark: 50 requests with 104 checks, written before any picture was made. They're the kinds of things image models usually get wrong: words, exact counts, positions, colours and "with no X". Each request is made three ways from the same seed:

- the image model on its own
- Odyssey Pro's first, planned picture
- Odyssey Pro's final picture, after checking and fixing

Programs judge what they can: OCR reads the words and an object detector counts. A separate vision model, not the one inside Odyssey Pro, judges the rest, so Odyssey Pro never grades its own work.

The first results are in: [Odyssey Pro's first benchmark](/blog/odyssey-pro-benchmark).

## What's next

- **Quality mode on the site,** once it has passed testing.
- **A model of my own at its centre.** Every benchmark run shows what works and what doesn't, and I plan to use that to train my own.

To try it, [join the waitlist for Odyssey Playground](/playground).
