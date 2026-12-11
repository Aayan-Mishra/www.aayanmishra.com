---
title: "OdysseyXL"
date: "2024-12-11"
summary: "My first image model: a fine-tune of SDXL, trained partly on photos I took myself."
---

![OdysseyXL](/images/blog/odysseyxl.webp)

A few weeks ago I was looking for a project to add to my portfolio, so I asked ChatGPT what a hiring manager at an AI company would want to see. Most of its ideas were fine, but one stuck with me: make my own diffusion model.

After about an hour of reading, I picked SDXL Base 1.0 as the starting point. The weights are open, it's already a good model, and Stability AI's community licence lets me build on it.

For the data, I went outside and took a lot of photos, then mixed them with free images from sites like Unsplash.

Here's the fine-tune next to the model it started from:

![SDXL compared with OdysseyXL](/images/blog/odysseyxl-vs-sdxl.webp)

The biggest difference is faces, because the dataset had plenty of good photos of people. OdysseyXL also gives subjects brighter, more natural tones, and it sticks to the prompt better than SDXL does.

If you want to try it:

```python
from diffusers import DiffusionPipeline

pipe = DiffusionPipeline.from_pretrained("Spestly/OdysseyXL-v1")

prompt = "Astronaut in a jungle, cold color palette, muted colors, detailed, 8k"
image = pipe(prompt).images[0]
```

I learnt a lot about how SDXL works along the way, and I came out of it with my own fine-tune.
