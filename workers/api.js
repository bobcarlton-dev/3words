// 3Words API: email notes for the site owner, and a running word count.
// One Worker on the route 3words.fun/api/*. It stores no names and no emails,
// only a random device id per person, their 3 words, and the totals.
//
// Settings it reads (set them in the Cloudflare dashboard):
//   DB          D1 database binding (for the counter and the email limits)
//   EMAIL       Send email binding (for email notes)
//   NOTIFY_KEY  secret: the same key you open the site with as #notify=KEY
//   NOTIFY_TO   variable: the verified address the notes go to
//   NOTIFY_FROM variable, optional: defaults to notify@3words.fun

const SITE = "https://3words.fun/";
const ORIGINS = ["https://3words.fun", "https://www.3words.fun"];
const MAIL_PER_DAY = 40, COUNTS_PER_IP_PER_DAY = 30, PLAYS_PER_IP_PER_DAY = 60;
// friend: a pick of 3 words for a friend. game: a finished Guess my 3 game.
// word1, word2, word3: a person put in their first, second, third word.
// The rest count steps, once per device each: reaching Share and Live, how far people get with the friend features, and opening Stuck?.
const PLAY_KINDS = new Set(["friend", "game", "share", "live", "guess_open", "guess_sent", "guess_play", "gift_open", "gift_done", "gift_sent", "gift_got", "ask_open", "ask_sent", "stuck_open", "word1", "word2", "word3"]);
const WORDS = new Set(["abundance","adventure","alive","ally","amaze","ambition","anchor","appreciate","apprentice","art","ask","attend","authentic","autumn","aware","awe","bake","balance","bath","beach","beauty","begin","believe","belong","beloved","bike","bliss","bloom","bold","boundaries","brave","bread","breathe","bright","budget","build","call","calm","camp","candle","care","celebrate","centered","champion","change","cheer","cherish","chess","clarity","clear","climb","coach","code","coffee","color","commit","community","compass","compassion","concert","confident","connect","connection","consistent","content","cook","courage","cozy","craft","create","curious","dance","daring","decide","decisive","declutter","deep","delight","depth","design","direct","discipline","discover","dog","done","draw","dream","ease","easy","edit","embrace","empathy","encourage","energy","enough","essential","evening","excellence","expand","explore","faith","family","fearless","feast","festival","fierce","finish","fit","fix","flourish","flow","focus","forest","forgive","fortitude","foundation","free","freedom","fresh","friends","fun","garden","gather","generous","gentle","give","glad","glow","goal","golden","goodness","grace","grateful","gratitude","grit","grounded","grow","growth","guitar","habit","harmony","harvest","heal","health","heart","helpful","here","hero","hike","home","honest","honor","hope","horizon","host","hug","humble","humor","imagine","improve","include","independence","inspire","integrity","intention","invent","invite","journal","journey","joy","justice","kind","kindle","kindness","kinship","kitchen","knit","laugh","launch","lead","leap","learn","less","letters","liberty","library","light","lighter","listen","lively","loud","love","loyal","luminous","magic","make","marvel","master","mend","mentor","mercy","merry","mindful","miracle","mischief","mission","momentum","moon","morning","mountain","move","movies","museum","music","nap","neighbor","nest","noble","notice","nourish","now","ocean","one","open","optimism","organize","outside","paint","parent","park","partner","passion","patience","patient","pause","peace","persevere","photo","picnic","plan","plant","play","poetry","poised","polish","porch","possibility","practice","prepare","presence","present","priority","progress","prosper","protect","proud","purpose","puzzle","quest","question","quiet","quilt","radiant","rain","read","ready","receive","recharge","recover","refine","reflect","relax","release","renew","reset","resilience","rest","restore","retreat","reverence","review","ripple","rise","ritual","river","road","romance","rooted","roots","routine","run","sabbath","sacred","safe","save","savor","scrappy","seed","serenity","serve","settled","sew","shape","share","sharp","sharpen","shine","ship","silly","simple","sing","sketch","skill","sky","sleep","slow","smile","snow","soar","soft","solid","solitude","soul","soup","spacious","spark","sparkle","speak","spirit","spring","stable","stamina","stars","steady","steward","still","strength","stretch","strong","student","study","sturdy","summer","sunrise","sunshine","support","sure","sweet","swim","table","tea","teach","team","tender","theater","thrive","tidy","tinker","together","trail","train","travel","triumph","true","trust","truth","unbothered","unhurried","unity","unlearn","unplug","unwind","uplift","valor","vibrant","village","vision","visit","vitality","voice","volunteer","voyage","walk","wander","warm","water","we","weekend","welcome","whimsy","whole","wholehearted","wild","window","winter","wisdom","wonder","write","yes","yoga","zest"]);

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), {status, headers: {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra}});
const none = () => new Response(null, {status: 204, headers: {"Cache-Control": "no-store"}});
const day = () => new Date().toISOString().slice(0, 10);
// Accents are folded, not dropped, so Café is kept as cafe and Ünïcode as unicode.
const FOLD = {"ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ł": "l", "þ": "th"};
const clean = w => String(w || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[ßæœøđłþ]/g, c => FOLD[c]).replace(/[^a-z]/g, "").slice(0, 24);
const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
const pack = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha(t) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join(""); }

let ready = false;
async function setup(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS words (word TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS totals (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("INSERT OR IGNORE INTO totals (id, n) VALUES (1, 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS devices (dev TEXT PRIMARY KEY, words TEXT NOT NULL, at TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS caps (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, d TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS plays (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0)"),
  ]);
  ready = true;
}
// Adds one to a daily limit and says whether it is still under max.
async function under(db, key, max) {
  const d = day();
  if (Math.random() < 0.02) await db.prepare("DELETE FROM caps WHERE d < ?1").bind(d).run();
  const r = await db.prepare("INSERT INTO caps (k, n, d) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n").bind(key + ":" + d, d).first();
  return !r || r.n <= max;
}

async function readBody(req) {
  if (req.method !== "POST") return null;
  const o = req.headers.get("Origin");
  if (o && !ORIGINS.includes(o)) return null;
  const t = await req.text();
  if (t.length > 2000) return null;
  try { const b = JSON.parse(t); return b && typeof b === "object" ? b : null; } catch (e) { return null; }
}

async function count(req, env) {
  const b = await readBody(req);
  if (!b || !env.DB) return none();
  const dev = typeof b.d === "string" && /^[a-z0-9]{6,40}$/.test(b.d) ? b.d : "";
  const w = Array.isArray(b.w) ? b.w.slice(0, 3).map(clean) : [];
  // A set counts from the second word. The third word adds to it. A shorter set never replaces a longer one.
  if (!dev || w.length < 2 || w.some(x => !x)) return none();
  const db = env.DB; await setup(db);
  const ip = req.headers.get("CF-Connecting-IP") || "";
  if (!(await under(db, "ip:" + (await sha(ip + day())), COUNTS_PER_IP_PER_DAY))) return none();
  const now = w.join(","), had = await db.prepare("SELECT words FROM devices WHERE dev = ?1").bind(dev).first();
  if (had && had.words === now) return none();
  const old = had ? had.words.split(",") : [];
  if (old.length > w.length) return none();
  const q = [];
  for (const x of old) if (WORDS.has(x)) q.push(db.prepare("UPDATE words SET n = MAX(n - 1, 0) WHERE word = ?1").bind(x));
  if (w.length > old.length) q.push(db.prepare("UPDATE totals SET n = n + ?1 WHERE id = 1").bind(w.length - old.length));
  for (const x of w) if (WORDS.has(x)) q.push(db.prepare("INSERT INTO words (word, n) VALUES (?1, 1) ON CONFLICT(word) DO UPDATE SET n = n + 1").bind(x));
  q.push(db.prepare("INSERT INTO devices (dev, words, at) VALUES (?1, ?2, ?3) ON CONFLICT(dev) DO UPDATE SET words = ?2, at = ?3").bind(dev, now, day()));
  await db.batch(q);
  return none();
}

// Counts one friend pick, one finished Guess my 3 game, or one step. Same device and same tag count once.
async function play(req, env) {
  const b = await readBody(req);
  if (!b || !env.DB || !PLAY_KINDS.has(b.e)) return none();
  const dev = typeof b.d === "string" && /^[a-z0-9]{6,40}$/.test(b.d) ? b.d : "";
  const tag = typeof b.t === "string" ? b.t.toLowerCase().replace(/[^a-z0-9,]/g, "").slice(0, 80) : "";
  if (!dev || !tag) return none();
  const db = env.DB; await setup(db);
  const ip = req.headers.get("CF-Connecting-IP") || "";
  if (!(await under(db, "play:" + (await sha(ip + day())), PLAYS_PER_IP_PER_DAY))) return none();
  const once = await sha([b.e, dev, tag].join("|"));
  const seen = await db.prepare("SELECT n FROM caps WHERE k = ?1").bind("playonce:" + once).first();
  if (seen) return none();
  await db.batch([
    db.prepare("INSERT INTO caps (k, n, d) VALUES (?1, 1, '9999-12-31')").bind("playonce:" + once),
    db.prepare("INSERT INTO plays (k, n) VALUES (?1, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1").bind(b.e),
  ]);
  return none();
}

async function stats(req, env, ctx) {
  if (req.method !== "GET") return json({error: "GET only"}, 405);
  if (!env.DB) return json({total: 0, top: [], participants: 0, historical: 0, combined: 0, historicalEstimated: true});
  const cache = typeof caches !== "undefined" ? caches.default : null, key = new Request(SITE + "api/stats?v=2");
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const db = env.DB; await setup(db);
  const t = await db.prepare("SELECT n FROM totals WHERE id = 1").first();
  const p = await db.prepare("SELECT COUNT(*) AS n FROM devices").first();
  const h = await db.prepare("SELECT COALESCE(SUM(participants), 0) AS n FROM historical_participation").first();
  const online = p ? p.n : 0;
  const historical = h ? h.n : 0;
  const top = (await db.prepare("SELECT word, n FROM words WHERE n > 0 ORDER BY n DESC, word LIMIT 30").all()).results || [];
  const pl = (await db.prepare("SELECT k, n FROM plays").all()).results || [];
  const pn = k => { const r = pl.find(x => x.k === k); return r ? r.n : 0; };
  const res = new Response(JSON.stringify({total: t ? t.n : 0, participants: online, historical: historical, combined: online + historical, historicalEstimated: true, top: top.map(r => [r.word, r.n]), friend: pn("friend"), games: pn("game")}), {headers: {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60"}});
  if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// Words other people picked alongside one word. Only words on the site's list, and only pairs that 2 or more people share.
async function pairs(req, env, ctx) {
  if (req.method !== "GET") return json({error: "GET only"}, 405);
  const w = String(new URL(req.url).searchParams.get("w") || "").toLowerCase().trim();
  if (!WORDS.has(w)) return json({word: w, n: 0, pairs: []});
  if (!env.DB) return json({word: w, n: 0, pairs: []});
  const cache = typeof caches !== "undefined" ? caches.default : null, key = new Request(SITE + "api/pairs?w=" + encodeURIComponent(w));
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const db = env.DB; await setup(db);
  const rows = (await db.prepare("SELECT words FROM devices WHERE (',' || words || ',') LIKE ?1 LIMIT 5000").bind("%," + w + ",%").all()).results || [];
  const tally = new Map();
  for (const r of rows) for (const x of String(r.words).split(",")) if (x !== w && WORDS.has(x)) tally.set(x, (tally.get(x) || 0) + 1);
  const top = [...tally].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
  const res = new Response(JSON.stringify({word: w, n: rows.length, pairs: top}), {headers: {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=600"}});
  if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function ping(req, env) {
  const b = await readBody(req);
  if (!b || !env.NOTIFY_KEY || b.k !== env.NOTIFY_KEY || !env.EMAIL || !env.NOTIFY_TO) return none();
  const dev = typeof b.d === "string" ? b.d.slice(0, 40) : "";
  const by = String(b.b || "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30) || "A friend";
  const w = Array.isArray(b.w) ? b.w.slice(0, 3).map(clean).filter(Boolean) : [];
  let mail;
  if (b.e === "open") mail = {subject: "3Words: someone opened your ask link", text: "Someone just opened the link you sent asking for your 3 words.\n\nWhen they pick, you'll get another note.\n\n" + SITE};
  else if (b.e === "pick" && w.length === 3) mail = {subject: "3Words: " + by + " picked your 3", text: by + " picked 3 words for you:\n\n" + w.map(x => cap(x) + ".").join(" ") + "\n\nOpen this on your phone to add them to your page:\n" + SITE + "#r=" + pack({b: by, w}) + "\n"};
  else return none();
  if (env.DB) {
    const db = env.DB; await setup(db);
    const once = await sha([b.e, dev, by.toLowerCase(), w.join(",")].join("|"));
    if (!(await under(db, "once:" + once, 1))) return none();
    if (!(await under(db, "mail", MAIL_PER_DAY))) return none();
  }
  try { await env.EMAIL.send({from: {email: env.NOTIFY_FROM || "notify@3words.fun", name: "3Words"}, to: env.NOTIFY_TO, subject: mail.subject, text: mail.text}); }
  catch (e) { console.log("email failed", e && e.message); }
  return none();
}

export default {
  async fetch(req, env, ctx) {
    const p = new URL(req.url).pathname;
    try {
      if (p === "/api/stats") return await stats(req, env, ctx);
      if (p === "/api/pairs") return await pairs(req, env, ctx);
      if (p === "/api/count") return await count(req, env);
      if (p === "/api/play") return await play(req, env);
      if (p === "/api/ping") return await ping(req, env);
      if (p === "/api/health") return json({ok: true, counter: !!env.DB, email: !!(env.EMAIL && env.NOTIFY_KEY && env.NOTIFY_TO)});
    } catch (e) { console.log("api error", e && e.message); return none(); }
    return json({error: "not found"}, 404);
  },
};
