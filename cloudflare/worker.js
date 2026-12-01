// Cloudflare Worker: fetches gold/silver rates once a day and commits rates.json to GitHub.
// Same output format as ../fetchrates.js.

const RATES_URL = "https://www.ashesh.com.np/gold/widget.php?api=1801z8q188&header_color=0077e5";
const REPO = "saundaryajewellersnepal/cron";
const FILE_PATH = "rates.json";
const BRANCH = "main";

function text(html) {
  return html.replace(/<[^>]*>/g, "").trim();
}

function parseRates(html) {
  const rates = [];
  // Each rate lives in a <div class="country"> block
  for (const block of html.split('class="country"').slice(1)) {
    const field = (cls) => {
      const m = block.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</div>`));
      return m ? text(m[1]) : "";
    };
    const item = field("name");
    const unit = field("unit");
    const rate = field("rate_buying") || field("rate_selling");
    if (item && rate) rates.push({ item, unit, rate });
  }
  return rates;
}

async function github(env, path, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "rates-worker",
      ...init.headers,
    },
  });
  if (!res.ok) throw new Error(`GitHub ${init.method || "GET"} ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

async function updateRates(env) {
  console.log("⏳ Fetching gold and silver rates...");
  const response = await fetch(RATES_URL);
  if (!response.ok) throw new Error(`Rates site: HTTP ${response.status}`);

  const rates = parseRates(await response.text());
  // Don't overwrite good data with an empty list
  if (rates.length === 0) throw new Error("No rates parsed from response");

  const data = { lastUpdated: new Date().toISOString(), rates };
  const content = JSON.stringify(data, null, 2);

  const current = await github(env, `contents/${FILE_PATH}?ref=${BRANCH}`);
  await github(env, `contents/${FILE_PATH}`, {
    method: "PUT",
    body: JSON.stringify({
      message: "chore: update rates.json [skip ci]",
      content: btoa(unescape(encodeURIComponent(content))),
      sha: current.sha,
      branch: BRANCH,
    }),
  });
  console.log(`✅ Committed ${rates.length} rates to ${REPO}/${FILE_PATH}`);
}

export default {
  async scheduled(event, env, ctx) {
    // Throwing marks the cron run as failed in the Cloudflare dashboard
    await updateRates(env);
  },
};
