---
title: "OdysseyXL-3.0"
date: "2024-12-16"
summary: "Better textures and lighting, from a more balanced mix of people, nature and abstract images."
---

![OdysseyXL-3.0](/images/blog/odysseyxl.webp)

Version 2.0 fixed landscapes, but the more I used it, the more I noticed that textures and lighting could be better. So I went back in.

The setup was the same as before: four A100s on Lambda Cloud. Here's what changed:

- **The dataset.** 2.0 leaned heavily on landscapes. For 3.0 I balanced it out with portraits, nature scenes and abstract images.
- **Training.** I used better noise scheduling and resolution-aware training, to get sharper textures and more natural lighting.
- **Feedback.** What people told me about 2.0 decided where I focused.

![OdysseyXL-3.0 comparison](/images/blog/odysseyxl-3-comparison.webp)

It's noticeably better at hard textures like fur, metal and fabric. Next to FLUX1.1 [pro] it holds its own on realism, especially for landscapes and facial expressions.

It's on my Hugging Face too:

```python
from diffusers import DiffusionPipeline

pipe = DiffusionPipeline.from_pretrained("Spestly/OdysseyXL-3.0")

prompt = "A futuristic city skyline at sunset, intricate details, 8k resolution, cinematic"
image = pipe(prompt).images[0]
```

If you try it, I'd love to see what you make.
