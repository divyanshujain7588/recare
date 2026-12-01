// Builds hosting/ for Firebase Hosting (recare-clinic.web.app): the landing page and the browser demo.
// Everything else (/login, /clinic, /doctor, /api, /_next …) is rewritten to the Cloud Run app (see firebase.json).
// Live-site changes: Basic plan only, no pricing, a "Clinic login" link at the bottom, no internal cost pages.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const out = "hosting";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const f of ["icon.svg", "plans.js"]) cpSync(`site/${f}`, `${out}/${f}`);
cpSync("site/demo", `${out}/demo`, { recursive: true });

let html = readFileSync("site/index.html", "utf8");
const swap = (from, to) => {
  if (!html.includes(from)) throw new Error(`build-hosting: landing page text not found: ${from.slice(0, 60)}`);
  html = html.replace(from, to);
};
swap('<script src="plans.js"></script>', '<script>window.RECARE_LIVE = true;</script>\n  <script src="plans.js"></script>');
swap(" Basic, Pro and Pro Max plans.", "");
swap("<h2>Plans</h2>", "<h2>What your clinic gets</h2>");
swap("Select a plan to see exactly what it includes. Prices are being finalised.", "Everything a small clinic needs, with WhatsApp built in.");
swap('<a href="#plans">Plans</a>', '<a href="#plans">Features</a>');
swap('<a class="btn btn-outline" href="#plans">See plans</a>', '<a class="btn btn-outline" href="/login">Clinic login</a>');
swap(
  '<span><a href="routes/">Hosting routes</a> · <a href="costs/">Running costs</a> ·<a href="mailto:support@houseoftech.ai">support@houseoftech.ai</a></span>',
  '<span><a href="/login"><strong>Clinic login</strong></a> · <a href="demo/">Try the demo</a> · <a href="mailto:support@houseoftech.ai">support@houseoftech.ai</a></span>',
);
// One plan card: keep it narrow.
swap("</style>", "  .plans { grid-template-columns: minmax(0, 420px) !important; }\n  </style>");
writeFileSync(`${out}/index.html`, html);
console.log("hosting/ ready: index.html, icon.svg, plans.js, demo/");
