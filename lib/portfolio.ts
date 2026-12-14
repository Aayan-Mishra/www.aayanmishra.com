// Single source of truth for portfolio content.
// Images and PDFs live in public/ (served from the site root), so they don't depend on the old site.
// Regular mode renders this directly; in Default (chat) mode the Groq tools (lib/server/tools.ts) return slices of it.

export const profile = {
  name: "Aayan Mishra",
  firstName: "Aayan",
  /** the agent's name, shown when it introduces itself */
  agent: "Bloom",
  handle: "Spestly",
  roles: ["Robotics", "Software", "Science & Technology"],
  role: "Robotics · Software · Science & Technology",
  avatar: "/images/avatar.jpg",
  // [[id|label]] links a term to its preview card (lib/glossary.ts)
  bio: "Based in [[sydney|Sydney, Australia]], I work across robotics, software and science & technology, and most of my time goes into [[machine-learning|machine learning]]. I fine-tune and build [[transformers|transformers]] for language and [[diffusion|diffusion]] models for images, I worked as a software developer at Steam Explorers, and I volunteer with Cohere Labs as an Open Science Research Engineer, contributing to open research. Whether it's training a model, making one faster, or building something entirely new, I'm always exploring. When I'm not coding, you'll probably find me watching [[formula-one|Formula One]] or reading up on my favourite plane, the [[super-hornet|F/A-18 Super Hornet]].",
  links: {
    github: "https://github.com/Aayan-Mishra",
    linkedin: "https://www.linkedin.com/in/mishraayan/",
    x: "https://x.com/Spestly",
    huggingface: "https://huggingface.co/Spestly",
    resume: "/aayan-mishra-resume.pdf", // built from content/resume.md
    email: "me@aayanmishra.com",
    blog: "/blog", // this site's own blog (content/blog/)
  },
};

export type Experience = {
  company: string;
  role: string;
  /** shown as a tag on the card */
  type: "Paid" | "Volunteer" | "Work experience";
  period: string;
  logo: string;
  /** the company's website; leave out if it has none */
  href?: string;
  summary: string;
  /** the reference I have from this role, sent on request (its blurred card is in `referenceCards`) */
  reference?: string;
};

export const experience: Experience[] = [
  {
    company: "Cohere Labs — Open Science",
    role: "Open Science Research Engineer",
    type: "Volunteer",
    period: "May 2025 — Present",
    logo: "/images/cohere.png",
    href: "https://cohere.com/research/open-science",
    summary:
      "Contributed to Global MMLU Lite, a multilingual benchmark evaluating LLMs on reasoning and knowledge across languages. Focused on English → Odia translation, auditing items that didn't translate cleanly, and building scalable translation pipelines.",
  },
  {
    company: "Steam Explorers",
    role: "Software Developer",
    type: "Paid",
    period: "Jan 2025 — Sep 2026",
    logo: "/images/steam-explorers.webp",
    summary:
      "Helped develop and maintain the Steam Explorers website and platform, building and refining features, and looked after the computers used in their programs: servicing hardware and diagnosing and fixing hardware and software problems.",
    reference: "Character reference",
  },
  {
    company: "Hometown Pharmacy",
    role: "Software Developer",
    type: "Work experience",
    period: "Dec 2025",
    logo: "/images/hometown-pharmacy.webp",
    summary:
      "Built Hometown Pharmacy's intranet in one month: their stock management and inventory tracking system, along with the pharmacy's website and admin portal.",
    reference: "Certificate of completion",
  },
];

// Events he was invited to (not work experience)
export const events = [
  {
    title: "AI Engineer Code Summit — Selected Attendee",
    tag: "Invited",
    date: "November 2025",
    location: "The TimesCenter, New York",
    href: "https://www.ai.engineer/code",
    summary:
      "Invite-only global event recognising emerging leaders in AI engineering and research. Selected for contributions to model architecture design, multimodal learning systems, and open-weight fine-tuning.",
  },
];

export type Project = {
  slug: string;
  name: string;
  period: string;
  summary: string;
  tags: string[];
  image: string;
  links: { label: string; href: string }[];
};

export const projects: Project[] = [
  {
    slug: "athena",
    name: "Athena",
    period: "Jan 2025 — Present",
    summary:
      "A high-performance LLM designed to excel across STEM domains as well as general NLP tasks.",
    tags: ["LLM", "NLP", "Research", "Python"],
    image: "/images/projects/athena.jpg",
    links: [
      { label: "Weights", href: "https://huggingface.co/collections/Spestly/athena-project-681857404c4a58f02fb32ad9" },
      { label: "Playground", href: "https://spestly-athenaplayground.hf.space/" },
    ],
  },
  {
    slug: "odysseyxl",
    name: "OdysseyXL",
    period: "Nov 2023 — Present",
    summary:
      "A fine-tune of Stability AI's SDXL text-to-image model for enhanced realism and better image generation.",
    tags: ["SDXL", "Diffusers", "Text-to-Image"],
    image: "/images/projects/odysseyxl.jpg",
    links: [
      { label: "Code", href: "https://github.com/Aayan-Mishra/OdysseyXL/tree/main" },
      { label: "Playground", href: "https://spestly-odysseyxlplayground.hf.space/" },
    ],
  },
  {
    slug: "odyssey-pro",
    name: "Odyssey Pro",
    period: "Dec 2026 — Present",
    summary:
      "An agentic multimodal generation system that plans a request, makes an image or a short video with sound, then checks its own work and fixes what's wrong.",
    tags: ["Multimodal", "Agents", "ZeroGPU", "Alpha"],
    image: "/images/projects/odyssey-pro.jpg",
    links: [{ label: "Playground", href: "https://huggingface.co/spaces/aayanmishra-ml/Odyssey-Pro" }],
  },
  {
    slug: "maverick",
    name: "Maverick Search",
    period: "Apr 2025 — Present",
    summary:
      "An open-source AI search engine that runs locally with Ollama — an open alternative to Perplexity.",
    tags: ["Search", "Ollama", "Open Source"],
    image: "/images/projects/maverick.jpg",
    links: [{ label: "Code", href: "https://github.com/Aayan-Mishra/Maverick-Search" }],
  },
  {
    slug: "victor",
    name: "Victor Academy",
    period: "Aug 2025 — Present",
    summary: "An AI-powered education platform spanning high school to university.",
    tags: ["Vertex AI", "Anthropic", "Full-stack", "EdTech"],
    image: "/images/projects/victor.jpg",
    links: [
      { label: "Website", href: "https://victor.aayanmishra.com/" },
      { label: "Preprint", href: "https://github.com/loomlabsml/VictorAcademy/blob/main/preprint.pdf" },
    ],
  },
  {
    slug: "senna",
    name: "Senna",
    period: "Jun 2025 — Present",
    summary:
      "A small but capable computer-vision model based on YOLOv11 for detecting Formula 1 cars.",
    tags: ["YOLO", "Computer Vision", "Ultralytics"],
    image: "/images/projects/senna.jpg",
    links: [{ label: "Try Senna", href: "https://senna.aayanmishra.com/" }],
  },
  {
    slug: "fractal",
    name: "FRACTAL",
    period: "Dec 2025 — Present",
    summary:
      "A protein structure predictor that works out a protein's 3D shape from its amino-acid sequence, built on Meta's ESM-2 3B.",
    tags: ["Protein Folding", "ESM-2", "PyTorch"],
    image: "/images/projects/fractal.jpg",
    links: [
      { label: "Weights", href: "https://huggingface.co/HuxleyResearch/FRACTAL-1-3B" },
      { label: "Code", href: "https://github.com/Aayan-Mishra/FractalGPT" },
    ],
  },
  {
    slug: "stallion",
    name: "Stallion",
    period: "Nov 2026 — Present",
    summary: "A computer-vision model based on YOLO26 for detecting fighter jets: Senna, but for the sky.",
    tags: ["YOLO", "Computer Vision", "Ultralytics"],
    image: "/images/projects/stallion.jpg",
    links: [],
  },
];

export const publications = [
  {
    title: "Leveraging AI Model Systems to Transform Online Education: The Victor Academy Approach",
    status: "In progress",
    summary:
      "Investigates how LLM-based systems can improve accessibility, scalability and learner outcomes through adaptive assessment, personalised content and AI progress tracking.",
    href: "https://victor.aayanmishra.com/",
  },
  {
    title: "Loom-V1: Enhancing Multilingual Language Models with GRPO",
    status: "Planned",
    summary:
      "Analyses how non-reasoning multilingual LLMs can be improved through reinforcement learning, specifically Group Relative Policy Optimisation.",
    href: "https://huggingface.co/Loom-Labs",
  },
];

// kind "education" (e.g. a university) shows under Education, "certificate" under Certificates.
// Education is empty for now, so the page shows a placeholder there.
export type EducationKind = "education" | "certificate";
export const education: { kind: EducationKind; title: string; org: string; period: string; href: string }[] = [
  { kind: "certificate", title: "CS50x: Introduction to Computer Science", org: "Harvard University", period: "2026 — Present", href: "https://cs50.harvard.edu/x/2026/" },
  { kind: "certificate", title: "Claude Code in Action", org: "Anthropic", period: "2026", href: "https://verify.skilljar.com/c/zeia6huuexu4" },
  { kind: "certificate", title: "Bronze Award", org: "The Duke of Edinburgh's International Award", period: "2026", href: "/images/certificates/dofe-bronze.webp" },
  { kind: "certificate", title: "LLM Course", org: "Hugging Face", period: "2025", href: "https://huggingface.co/learn/llm-course" },
  { kind: "certificate", title: "Introduction to Artificial Intelligence", org: "TAFE NSW", period: "2025", href: "/tafe-ai-microskill.pdf" },
  { kind: "certificate", title: "Building Neural Networks with PyTorch", org: "CodeSignal", period: "2024 — 2025", href: "https://codesignal.com/learn/certificates/cm4f4plwd000cmgla9jg5zfv6/course-paths/41" },
  { kind: "certificate", title: "Python Developer", org: "Sololearn", period: "2024 — 2025", href: "https://www.sololearn.com/certificates/CC-HIOWA4X8" },
];

/**
 * Pictures of the certificates, shown when you hover one. Kept apart from `education` so Bloom's
 * get_education tool doesn't pass image paths to the model. CS50x is still in progress and the
 * Hugging Face link is the course itself, so those two have no picture yet.
 */
export const certificatePreviews: Record<string, { src: string; width: number; height: number }> = {
  "Claude Code in Action": { src: "/images/certificates/claude-code-in-action.webp", width: 752, height: 570 },
  "Bronze Award": { src: "/images/certificates/dofe-bronze.webp", width: 800, height: 1153 },
  "Introduction to Artificial Intelligence": { src: "/images/certificates/tafe-intro-to-ai.webp", width: 600, height: 849 },
  "Building Neural Networks with PyTorch": { src: "/images/certificates/codesignal-pytorch.webp", width: 731, height: 548 },
  "Python Developer": { src: "/images/certificates/sololearn-python.webp", width: 719, height: 508 },
};

/**
 * My references, shown as a fan of blurred cards under the certificates. The pictures are blurred
 * before they're saved, so the letters themselves (and the referee's contact details) are never on
 * the site: people ask for them with the button instead. The middle card is drawn a little bigger.
 */
export const referenceCards = [
  { label: "Work experience", from: "Hometown Pharmacy", src: "/images/references/work-experience-blurred.webp" },
  { label: "Character reference", from: "Steam Explorers", src: "/images/references/reference-blurred.webp" },
  { label: "Resume", from: "", src: "/images/references/resume-blurred.webp" },
];

/** Education and certificates as the two columns the page shows. */
export const educationGroups = [
  { label: "Education", items: education.filter((e) => e.kind === "education") },
  { label: "Certificates", items: education.filter((e) => e.kind === "certificate") },
];

export const skills: Record<string, string[]> = {
  "Machine learning": ["PyTorch", "TensorFlow", "Keras", "scikit-learn", "Transformers", "Diffusers", "PEFT", "Unsloth"],
  "AI platforms": ["OpenAI", "Anthropic", "Vertex AI"],
  Data: ["Python", "NumPy", "Pandas", "Jupyter"],
  "Cloud & infra": ["Docker", "GCP", "AWS", "Azure", "Vercel", "Supabase", "Cloudflare"],
};
