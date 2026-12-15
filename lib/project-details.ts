// What a project's popup shows beyond its card: a gallery, Bloom's summary, what it's for, what it solves,
// and the stack behind it. Everything here comes from the project's own pages, posts and model cards.
//
// `bloom` is Bloom's summary: drafted ahead of time by Bloom's own model from the rest of the entry, then
// checked against it, so the popup opens instantly and never says something the entry doesn't back up.

export type StackItem = {
  name: string;
  /** what it does in this project */
  role: string;
  /** a key in stackIcons, when the name alone isn't one */
  icon?: string;
};

export type GalleryImage = {
  src: string;
  alt: string;
  /** "contain" for pictures that would lose too much to cropping, like wide banners */
  fit?: "contain";
  /** which part of a cropped picture to keep, as a CSS object-position, e.g. "top" when the subject's head
   *  is near the top edge; the popup's frame is wider than most pictures, so cover-cropping trims top and bottom */
  position?: string;
};

/** a picture the project made, for the gallery under the popup's details; `prompt` is what it was asked for */
export type MadeImage = {
  src: string;
  /** a 640-pixel-wide copy for the grid */
  thumb: string;
  width: number;
  height: number;
  prompt: string;
};

/** a short launch video, shown first in the popup; its poster is the video's best frame */
export type ProjectVideo = {
  src: string;
  poster: string;
};

export type ProjectDetails = {
  bloom: string;
  purpose: string;
  solves: string;
  stack: StackItem[];
  video?: ProjectVideo;
  /** shown after the card picture */
  gallery: GalleryImage[];
  /** more of what it makes, as a grid under the details */
  made?: MadeImage[];
};

const video = (slug: string): ProjectVideo => ({ src: `/videos/projects/${slug}.mp4`, poster: `/videos/projects/${slug}.jpg` });

/** one of Odyssey Pro's pictures, saved as public/images/projects/odyssey-pro/made/{name}.webp and {name}-640.webp */
const pro = (name: string, prompt: string, width: number, height: number): MadeImage => ({
  src: `/images/projects/odyssey-pro/made/${name}.webp`,
  thumb: `/images/projects/odyssey-pro/made/${name}-640.webp`,
  width,
  height,
  prompt,
});

export const projectDetails: Record<string, ProjectDetails> = {
  athena: {
    video: video("athena"),
    bloom:
      "Athena is Aayan's family of open language models, built to be strong at STEM while still writing naturally. The most interesting thing is how little it needed: Athena-3-14B was trained on a single NVIDIA T4 in about 90 minutes.",
    purpose:
      "Aayan wanted open models that follow instructions and reason step by step through maths, science and code, but still write naturally, in sizes that fit ordinary hardware. Athena-1 came in five sizes, from 0.5B to 14B, and Athena-3 added multilingual models for STEM. They're fine-tuned from Qwen 2.5 and DeepSeek-R1 distills with SFT, RLHF and preference modelling, with tools he built to check alignment along the way.",
    solves:
      "The best models are big, closed and expensive to run. Athena shows how far careful fine-tuning of open models can go on modest hardware: Athena-3-14B trained on a single NVIDIA T4 in about 90 minutes, and the smaller sizes run on everyday machines.",
    stack: [
      { name: "Qwen 2.5", role: "Base model", icon: "Qwen" },
      { name: "DeepSeek-R1 distills", role: "Base model for reasoning" },
      { name: "Unsloth", role: "Fast fine-tuning" },
      { name: "Transformers", role: "Training and inference" },
      { name: "PEFT", role: "Parameter-efficient fine-tuning" },
      { name: "PyTorch", role: "Framework" },
      { name: "Hugging Face", role: "Weights and playground" },
      { name: "Python", role: "Language" },
    ],
    gallery: [{ src: "/images/blog/athena-1.webp", alt: "Athena-1, his first family of text models", fit: "contain" }],
  },

  odysseyxl: {
    video: video("odysseyxl"),
    bloom:
      "OdysseyXL is a fine-tune of Stability AI's SDXL focused on photorealism. It tackles fake-looking images by getting fine detail, lighting and reflections right. Aayan trained the first version partly on photos he took himself, and later releases balanced portraits, nature and abstract images.",
    purpose:
      "It started as a challenge: make his own image model. Aayan picked SDXL Base 1.0 for its open weights and licence, and trained the first version partly on photos he took himself. Then he kept going: 2.0 fixed landscapes, and 3.0 balanced portraits, nature and abstract images, trained on four A100s with better noise scheduling.",
    solves:
      "Open image models still get busy scenes and fine detail wrong, and slightly-off faces, textures, reflections and lighting are what make a picture look fake. Fine-tuning with DreamBooth on a hand-picked dataset gave OdysseyXL better faces, more natural tones, closer prompt following and harder textures like fur, metal and fabric.",
    stack: [
      { name: "SDXL Base 1.0", role: "Base model" },
      { name: "Diffusers", role: "Training and inference" },
      { name: "DreamBooth", role: "Fine-tuning method" },
      { name: "LoRA", role: "Lightweight fine-tuning" },
      { name: "PyTorch", role: "Framework" },
      { name: "Lambda Cloud", role: "Training on 4× A100" },
      { name: "Hugging Face", role: "Weights and playground" },
      { name: "Python", role: "Language" },
    ],
    gallery: [
      { src: "/images/blog/odysseyxl-grid.webp", alt: "Images made with OdysseyXL" },
      { src: "/images/blog/odysseyxl-3-comparison.webp", alt: "OdysseyXL 3.0 next to FLUX1.1 [pro], same prompt" },
      { src: "/images/blog/odysseyxl-2-vs-flux.webp", alt: "OdysseyXL 2.0 next to FLUX.1 [dev], same prompt" },
    ],
  },

  "odyssey-pro": {
    video: video("odyssey-pro"),
    bloom:
      "Odyssey Pro is Aayan's agentic multimodal generation system, in alpha. Give it a short request and it plans the piece, writes its own detailed prompt, chooses between a still image and a five-second video with sound, and makes it. Then it checks its own work against what was asked for, such as the words on a sign or how many of something there are, and fixes what's wrong. It runs state-of-the-art models on one shared GPU by using quantised builds and loading only what each step needs. Videos come in two modes: fast, the 1344×768 clip, and quality, which then redraws it at 2560×1440 with NVIDIA's Open-H3-Regenerate-2K-IC, keeping its faces, text and sound. Quality is still being tested.",
    purpose:
      "To turn a few words into a finished image or video without the person needing to write a careful prompt or pick a model. A language model plans each request: whether it should be a still or a clip, its shape, and the detailed prompt the generator needs, following the generator's own prompt-writing guide. Then the image or video model makes it, and the language model looks at the result and checks it against a short list of what the request needs. If something fails, it rewrites the prompt to fix just that and makes it again, keeping whichever version passes more checks. A video's opening frame is made and checked first, so the expensive filming only starts from a picture that has passed. Videos come in two modes. Fast is the clip itself. Quality shows that clip straight away, then has it redrawn at 2560×1440 on a second Space and swaps the sharper version in. You can try it by asking Bloom for an image or a video.",
    solves:
      "The best open image and video models need several hundred GB of GPU memory at full precision, far more than the largest GPU on Hugging Face's ZeroGPU (96 GB). Odyssey Pro runs Unsloth's quantised GGUF builds in llama.cpp and stable-diffusion.cpp, and each step loads only the models it needs, so planning and images fit on half a GPU and a video on a whole one. Images are drawn at 16 megapixels, the size H3-Image is at its best, and videos at 1344×768, the largest H3 films natively. Measured on the Space, a plan takes about 7 seconds, a 16-megapixel image about 55, checking it another 6 to 14, and a five-second video with sound about two minutes. Quality mode's upscaler is too big to sit beside H3: a 66 GB video model and a 66 GB text reader at full precision, used one after the other. It runs on the OdysseyXL Space instead, where OdysseyXL 3.0 now stays off the GPU until it's drawing, leaving the whole 96 GB card for an upscale. NVIDIA built it for eight GPUs, so running it on one is still being tested.",
    stack: [
      { name: "Qwen4-35B-A3B", role: "Plans the request, writes the prompt and checks the result", icon: "Qwen" },
      { name: "MiniMax-H3-Image", role: "Makes images" },
      { name: "MiniMax-H3", role: "Makes video with sound" },
      { name: "Open-H3-Regenerate-2K-IC", role: "Redraws videos at 2K in quality mode" },
      { name: "Unsloth GGUFs", role: "Quantised builds of each model", icon: "Unsloth" },
      { name: "llama.cpp", role: "Runs the planner" },
      { name: "stable-diffusion.cpp", role: "Runs the image and video models" },
      { name: "ZeroGPU", role: "An RTX Pro 6000 Blackwell on demand", icon: "Hugging Face" },
      { name: "Gradio", role: "The Space and its API" },
      { name: "Python", role: "Language" },
    ],
    gallery: [
      { src: "/images/projects/odyssey-pro/cowboy.webp", alt: "A cowboy swinging a lasso on a galloping horse, made with Odyssey Pro", position: "top" },
      { src: "/images/projects/odyssey-pro/village.webp", alt: "A coastal village with cherry blossom and wooden boats at sunrise, made with Odyssey Pro" },
      { src: "/images/projects/odyssey-pro/wolf.webp", alt: "A grey wolf on a snowy mountain ridge, made with Odyssey Pro", position: "50% 10%" },
      { src: "/images/projects/odyssey-pro/field.webp", alt: "A woman in a white dress in a grass field at sunset, made with Odyssey Pro", fit: "contain" },
      { src: "/images/projects/odyssey-pro/mountains.webp", alt: "Snowy peaks catching the last light under cloud, made with Odyssey Pro", fit: "contain" },
    ],
    // from the benchmark and the planner tests, in an order that balances the grid's columns
    made: [
      pro("neon-sign", "a neon sign glowing in a rainy alley that reads OPEN ALL NIGHT", 904, 1600),
      pro("mug", "a white coffee mug on a kitchen counter with the words GOOD MORNING printed on it", 1600, 1600),
      pro("bakery", "a cosy bakery storefront at dawn with a hand-painted sign that says FRESH BREAD DAILY", 1600, 904),
      pro("fox", "a watercolour illustration of a red fox in a snowy forest", 1600, 904),
      pro("cats", "three cats sitting on a windowsill", 1600, 904),
      pro("front-door", "a blue front door with the number 27 above it and a potted plant on its left", 904, 1600),
      pro("ducks", "five rubber ducks floating in a bathtub", 1600, 1600),
      pro("taxis", "three yellow taxis parked in front of a theatre with a sign that says GRAND OPENING", 1600, 904),
      pro("perfume", "a product photo of a glass perfume bottle on a white marble pedestal", 1600, 1600),
      pro("book", "a hardcover book lying on a wooden desk, its cover titled The Quiet Harbor", 1600, 1600),
      pro("fish-stall", "a market stall with a sign reading FRESH FISH and four fish laid out on ice below it", 1600, 904),
      pro("mug-and-plant", "a blue mug to the left of a potted plant on a desk", 1600, 904),
    ],
  },

  maverick: {
    video: video("maverick"),
    bloom:
      "Maverick Search is an open-source AI search engine that runs locally with Ollama. It combines web search through the Exa Search API with a model on your own machine, so it answers questions without your searches being tracked. It's tuned for Aayan's Athena-3 models but works with any local model.",
    purpose:
      "To give people AI search they fully control. The engine searches the web through the Exa Search API, and a model running locally in Ollama reads the results and writes the answer. It comes as a small engine to build on, a full command-line app and a UI.",
    solves:
      "Answer engines like Perplexity send every question to someone else's servers. Maverick keeps the model on your own machine, so your searches aren't tracked or used to train anything, and you choose which model answers.",
    stack: [
      { name: "Ollama", role: "Runs the local model" },
      { name: "Exa Search API", role: "Web search" },
      { name: "Athena-3", role: "The models it's tuned for" },
      { name: "Python", role: "Language" },
      { name: "NumPy", role: "Data handling" },
    ],
    gallery: [],
  },

  victor: {
    video: video("victor"),
    bloom:
      "Victor Academy is an AI study platform for HSC students, with syllabus-aligned mock exams and instant, criterion-based marking. The standout is Exodus, Victor's AI engine, which explains concepts by citing the exact syllabus dot point, textbook page or marking criterion. It also builds revision plans and connects students with 99+ ATAR tutors.",
    purpose:
      "To give every HSC student the practice and feedback that usually comes with expensive tutoring. Students sit syllabus-aligned mock exams marked in minutes against NESA-style criteria, turn a chapter or a video into a revision plan with a quiz after each lesson, and can book verified tutors who scored 99+ ATARs.",
    solves:
      "Feedback is slow and hard to trust: students wait days for marking, and an AI answer is only useful if you can check it. Victor marks in minutes against real criteria, and every explanation from Exodus cites the dot point, page or criterion behind it. Parents get a read-only progress link, and it starts free. How well it works is the subject of Aayan's preprint.",
    stack: [
      { name: "Vertex AI", role: "Model platform" },
      { name: "Anthropic", role: "Claude models" },
      { name: "Exodus", role: "Victor's own AI engine" },
      { name: "Google Cloud", role: "Infrastructure", icon: "GCP" },
      { name: "Vercel", role: "Hosting" },
    ],
    gallery: [{ src: "/images/projects/victor/site.webp", alt: "Victor Academy's home page" }],
  },

  senna: {
    video: video("senna"),
    bloom:
      "Senna is a computer-vision model built on YOLOv11 that finds Formula 1 cars in images. It comes with a web demo where you upload a photo and adjust the detection settings. The most interesting part is how focused it is: it's trained to spot F1 cars, yet small enough to power a live demo and API.",
    purpose:
      "It brings together two things Aayan spends his time on, Formula 1 and machine learning, in a model anyone can try. The live demo lets you upload a photo, pick a model, and set how confident it must be and how much its boxes may overlap. There's also an API for using it from code.",
    solves:
      "General-purpose detectors see a car, not an F1 car. Senna is trained to find exactly that, and it's small enough to sit behind a simple web demo and API.",
    stack: [
      { name: "YOLOv11", role: "Detection model", icon: "Ultralytics" },
      { name: "Ultralytics", role: "Training" },
      { name: "PyTorch", role: "Framework" },
      { name: "Python", role: "Language" },
      { name: "Vercel", role: "Hosting" },
    ],
    gallery: [{ src: "/images/projects/senna/demo.webp", alt: "Senna's demo: upload a photo and it finds the F1 cars" }],
  },

  fractal: {
    video: video("fractal"),
    bloom:
      "FRACTAL is an open protein structure predictor that works out a protein's 3D shape from its amino-acid sequence, using Meta's ESM-2 3B. The most interesting thing is its two-stage design: heads Aayan trained predict distances and contacts you can inspect, then a physics-guided step folds them into atom coordinates.",
    purpose:
      "To make protein structure prediction something you can run, read and teach with. ESM-2 3B reads the amino-acid sequence, heads Aayan trained predict the distances, contacts and backbone angles between residues, and a physics-guided folding step turns those into atom coordinates. It ships as a Python package, fractalml, with a command line and a web UI.",
    solves:
      "A protein's shape decides what it does, but the leading prediction tools are heavy. FRACTAL is a lightweight, open take for research and teaching: trained on about 1,000 high-resolution structures in 3–4 hours on two T4 GPUs, with each stage you can inspect on its own. It doesn't aim to match AlphaFold's accuracy.",
    stack: [
      { name: "ESM-2 3B", role: "Frozen sequence encoder, by Meta", icon: "Meta" },
      { name: "PyTorch", role: "Prediction heads and folding" },
      { name: "Protein Data Bank", role: "Training structures" },
      { name: "Kaggle", role: "Training on 2× T4" },
      { name: "Hugging Face", role: "Weights" },
      { name: "PyPI", role: "The fractalml package" },
      { name: "Python", role: "Language" },
    ],
    gallery: [{ src: "/images/projects/fractal/banner.webp", alt: "The FRACTAL-1 release banner" }],
  },

  stallion: {
    video: video("stallion"),
    bloom:
      "Stallion is a computer-vision model built on YOLO26 that detects fighter jets in images. It's Aayan's newest project: the approach behind Senna, taken from the racetrack to the sky.",
    purpose:
      "To take what worked for Senna to aircraft, the other thing Aayan follows closely: his favourite plane is the F/A-18 Super Hornet. It's built on Ultralytics' newer YOLO26 and is still in development.",
    solves:
      "A general-purpose detector would call every jet just an aeroplane. Stallion is trained on fighter jets, so it can pick them out from other aircraft.",
    stack: [
      { name: "YOLO26", role: "Detection model", icon: "Ultralytics" },
      { name: "Ultralytics", role: "Training" },
      { name: "PyTorch", role: "Framework" },
      { name: "Python", role: "Language" },
    ],
    gallery: [],
  },
};
