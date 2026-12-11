---
title: "OdysseyXL-2.0"
date: "2024-12-13"
summary: "OdysseyXL was great at faces and weak at landscapes. Version 2 fixes that."
---

![OdysseyXL-2.0](/images/blog/odysseyxl.webp)

After a day of playing with OdysseyXL, I noticed a pattern: it was great at people and not very good at landscapes. I couldn't leave it alone, so I fine-tuned it again with scenery in mind.

This time I trained on four A100s from Lambda Cloud, which I think has the best prices for that class of GPU. The data was a mix of public datasets and photos I collected. Unlike the first version, it was mostly landscapes rather than people.

![OdysseyXL-2.0 compared with FLUX.1 [dev]](/images/blog/odysseyxl-2-vs-flux.webp)

The jump in quality was big enough that I put it next to FLUX.1 [dev]. FLUX still does some things better, like the clouds, but OdysseyXL-2.0 did the mountain better.

The weights are on my Hugging Face:

```python
from diffusers import DiffusionPipeline

pipe = DiffusionPipeline.from_pretrained("Spestly/OdysseyXL-2.0")

prompt = "Astronaut in a jungle, cold color palette, muted colors, detailed, 8k"
image = pipe(prompt).images[0]
```
