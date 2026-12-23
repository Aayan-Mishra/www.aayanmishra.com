import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// What pages may load, and from where. Everything (scripts, styles, fonts, images, the chat API)
// comes from this site itself, so nothing from anywhere else is allowed. 'unsafe-inline' is there
// for the small scripts Next puts in each page to start it (and the theme script in app/layout.tsx):
// replacing it with per-request nonces would stop the pages being pre-built. React needs 'unsafe-eval'
// in development only.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self'",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const permissions = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()";

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // no other site can show this one inside a frame (clickjacking)
  { key: "X-Frame-Options", value: "DENY" },
  // browsers must treat files as the type the server says, never guess
  { key: "X-Content-Type-Options", value: "nosniff" },
  // other sites see only the domain a visitor came from, not the page
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // the site never needs these, so no script on it can ask for them
  { key: "Permissions-Policy", value: permissions },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000" }]),
];

const nextConfig: NextConfig = {
  devIndicators: false,
  // don't advertise the framework in every response
  poweredByHeader: false,
  // The AI's blog search (lib/server/blog-search.ts) reads content/blog/ while answering, so the
  // chat function has to ship with those files.
  outputFileTracingIncludes: {
    "/api/chat": ["./content/blog/**/*", "./content/resume.md"],
  },
  async redirects() {
    // the old resume's address, in case it was shared before the rename
    return [{ source: "/aayan-mishra-resume-v1.pdf", destination: "/aayan-mishra-resume.pdf", permanent: true }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Pantheon Playground's voice input is the one thing here that uses the microphone (the browser still asks
      // first). A page keeps the policy it was loaded with, so links to it are plain <a>s, not <Link>s.
      { source: "/pantheon", headers: [{ key: "Permissions-Policy", value: permissions.replace("microphone=()", "microphone=(self)") }] },
    ];
  },
};

export default nextConfig;
