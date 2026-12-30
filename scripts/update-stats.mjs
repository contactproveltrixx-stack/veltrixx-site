// Robot de statistiques Veltrixx — lancé toutes les 10 minutes par GitHub Actions.
//
// YouTube (clé API dans le secret YT_API_KEY) :
//   vues de toutes les vidéos publiées depuis ton arrivée sur chaque chaîne + abonnés.
// TikTok (ce que tout le monde voit sur le profil, sans connexion) :
//   vues de chaque vidéo publiée depuis ton arrivée + abonnés + J'aime du profil.
//
// Un point n'est ajouté à l'historique que si un chiffre a changé.

import { readFile, writeFile } from 'node:fs/promises';

// Chaînes suivies : lues dans assets/data.js (bloc « live », modifiable depuis les Paramètres du site).
// Les valeurs ci-dessous ne servent que si ce bloc est illisible.
let YOUTUBE = { akiira: 'UCKWNLyvbV-vt6fM5q_E-igw', skyjump: 'UCcifpfOD-8hCO9vbMoN41Nw', werex: 'UCvQDDvqFF0A0ZQvdCW2irzQ', leo: 'UCu7zXI2tMumbrjmBgJIfPBA' };
let TIKTOK = { akiira: 'akiiraftn', werex: 'werexfn', skyjump: 'skyjumpftnn' };
let SINCE = {
  youtube: { werex: '2026-03-28', akiira: '2026-06-11', skyjump: '2026-06-11', leo: '2026-08-12' },
  tiktok:  { werex: '2026-03-28', akiira: '2026-06-11', skyjump: '2026-06-11' }
};
try {
  const { createRequire } = await import('node:module');
  const SiteForm = createRequire(import.meta.url)('../assets/settings-form.js');
  const live = SiteForm.parse(await readFile(new URL('../assets/data.js', import.meta.url), 'utf8')).live || {};
  const since = live.since || {};
  const only = o => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => v && since[k]));
  const ytMap = only(live.youtube), ttMap = only(live.tiktok);
  const dates = keys => Object.fromEntries(keys.map(k => [k, since[k]]));
  if (Object.keys(ytMap).length || Object.keys(ttMap).length) {
    YOUTUBE = ytMap; TIKTOK = ttMap;
    SINCE = { youtube: dates(Object.keys(ytMap)), tiktok: dates(Object.keys(ttMap)) };
  }
} catch (e) { console.log('Paramètres « live » illisibles, valeurs par défaut :', e.message); }
const FILE = new URL('../data/stats.json', import.meta.url);
const SEED = new URL('../assets/stats-seed.js', import.meta.url);
const MAX_LIVE = 6000;

// node scripts/update-stats.mjs youtube  -> seulement YouTube (robot GitHub, dans le cloud)
// node scripts/update-stats.mjs tiktok   -> seulement TikTok, sans PC ni navigateur (robot GitHub, dans le cloud) :
//                                          abonnés, J'aime et vues des 12 dernières vidéos ; les plus anciennes gardent leur dernier chiffre connu
// node scripts/update-stats.mjs tiktok-pc -> relevé complet dans Chrome, sur le PC, lancé à la main
const ONLY = process.argv[2] || 'all';
// Journal lisible après coup (sur le PC : C:\actions-runner\_work\veltrixx-site\veltrixx-site\robot.log)
{
  const { appendFileSync } = await import('node:fs');
  const log = console.log;
  console.log = (...a) => { log(...a); try { appendFileSync('robot.log', new Date().toISOString() + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n'); } catch {} };
  process.on('uncaughtException', e => { console.log('ERREUR :', e.stack || e.message); process.exit(1); });
  process.on('unhandledRejection', e => { console.log('ERREUR :', (e && (e.stack || e.message)) || e); process.exit(1); });
}
const now = new Date().toISOString();
const ts = d => Math.floor(Date.parse(d + 'T00:00:00Z') / 1000);
let stats;
try { stats = JSON.parse(await readFile(FILE, 'utf8')); } catch { stats = {}; }
stats.since = SINCE;
stats.youtube ??= { videos: {}, live: [] };
stats.tiktok ??= { videos: {}, live: [] };
let changed = false;
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ================= YouTube ================= */
const key = process.env.YT_API_KEY;
async function yt(path) {
  const res = await fetch('https://www.googleapis.com/youtube/v3/' + path + '&key=' + key);
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || res.status);
  return j;
}
if (ONLY.startsWith('tiktok')) console.log('YouTube : ignoré (robot TikTok).');
else if (!key) console.log('YT_API_KEY absent : YouTube ignoré.');
else {
  try {
    const ch = await yt('channels?part=statistics,contentDetails&id=' + Object.values(YOUTUBE).join(','));
    const subs = {}, views = {}, videos = {};
    for (const [name, id] of Object.entries(YOUTUBE)) {
      const item = ch.items.find(i => i.id === id);
      subs[name] = Number(item.statistics.subscriberCount);
      const cutoff = ts(SINCE.youtube[name]);
      // toutes les mises en ligne depuis la date d'arrivée (vidéos, Shorts et lives)
      const ids = []; let page = '', done = false;
      while (!done) {
        const pl = await yt('playlistItems?part=contentDetails&maxResults=50&playlistId=' + item.contentDetails.relatedPlaylists.uploads + (page ? '&pageToken=' + page : ''));
        for (const it of pl.items) {
          const p = Math.floor(Date.parse(it.contentDetails.videoPublishedAt) / 1000);
          if (p >= cutoff) ids.push([it.contentDetails.videoId, p]); else done = true;
        }
        page = pl.nextPageToken; if (!page) done = true;
      }
      const list = [];
      for (let i = 0; i < ids.length; i += 50) {
        const part = ids.slice(i, i + 50);
        const v = await yt('videos?part=statistics&id=' + part.map(x => x[0]).join(','));
        for (const [vid, p] of part) {
          const s = v.items.find(x => x.id === vid);
          if (s) list.push([p, Number(s.statistics.viewCount || 0)]);
        }
      }
      list.sort((a, b) => a[0] - b[0]);
      videos[name] = list;
      views[name] = list.reduce((a, x) => a + x[1], 0);
    }
    const last = stats.youtube.live.at(-1);
    stats.youtube.videos = videos;
    if (!last || !same(last.views, views) || !same(last.subs, subs)) {
      stats.youtube.live.push({ t: now, views, subs });
      changed = true;
      console.log('YouTube :', sum(views), 'vues', views, '| abonnés', subs);
    } else console.log('YouTube : pas de changement.');
  } catch (e) { console.log('YouTube : erreur', e.message); }
}

/* ================= TikTok ================= */
// Ouvre chaque profil dans un vrai navigateur (Playwright) et lit la liste des vidéos que TikTok
// envoie à la page, comme quand on fait défiler un profil.
async function tiktokAll() {
  // Google Chrome se met à jour tout seul ; une vieille version de Playwright peut alors ne plus réussir à l'ouvrir
  // (c'est ce qui est arrivé le 12/11 avec Chrome 157). Sur le PC, on installe donc d'abord la dernière version.
  if (process.platform === 'win32') {
    try {
      const { execSync } = await import('node:child_process');
      execSync('npm install --no-save --no-audit --no-fund playwright@latest', { stdio: 'ignore', timeout: 180000, env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' } });
    } catch (e) { console.log('Mise à jour de Playwright impossible :', e.message.split('\n')[0]); }
  }
  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { console.log('Playwright absent : TikTok ignoré.'); return null; }
  try { console.log('Playwright', JSON.parse(await readFile(new URL('../node_modules/playwright/package.json', import.meta.url), 'utf8')).version); } catch {}
  // Sur le PC : ton Google Chrome, invisible. Edge n'est jamais utilisé.
  let browser;
  const args = ['--disable-blink-features=AutomationControlled'];
  if (process.platform === 'win32') {
    const tries = [
      { channel: 'chrome', args },
      // plan B : Chrome lancé « visible » pour Playwright mais en mode invisible pour Windows
      { channel: 'chrome', headless: false, args: [...args, '--headless=new'] }
    ];
    for (const o of tries) {
      if (browser) break;
      browser = await chromium.launch(o).catch(e => { console.log('chrome indisponible :', e.message.split('\n')[0]); return null; });
      if (browser) console.log('Navigateur : chrome', browser.version());
    }
  }
  if (!browser) browser = await chromium.launch().catch(e => { console.log('Chromium absent :', e.message.split('\n')[0]); return null; });
  if (!browser) {
    if (process.platform === 'win32') { console.log('Aucun navigateur utilisable : TikTok non relevé.'); return null; }
    console.log('Téléchargement du navigateur…');
    const { execSync } = await import('node:child_process');
    execSync('npx playwright install chromium', { stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '' } });
    browser = await chromium.launch();
  }
  const opts = { locale: 'fr-FR', viewport: { width: 1280, height: 900 } };
  if (process.platform !== 'win32') opts.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36';
  const ctx = await browser.newContext(opts);
  const out = {};
  for (const [name, user] of Object.entries(TIKTOK)) {
    const page = await ctx.newPage();
    const items = {}; let more = true; let profile = null;
    page.on('response', async res => {
      if (!res.url().includes('/api/post/item_list/')) return;
      try { const j = await res.json(); more = !!j.hasMore; for (const i of j.itemList || []) items[i.id] = [i.createTime, Number(i.statsV2?.playCount ?? i.stats?.playCount ?? 0)]; } catch {}
    });
    try {
      await page.goto('https://www.tiktok.com/@' + user, { waitUntil: 'domcontentloaded', timeout: 45000 });
      const raw = await page.locator('#__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent({ timeout: 15000 }).catch(() => null);
      if (raw) { const st = JSON.parse(raw).__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo?.stats; if (st) profile = { followers: Number(st.followerCount), likes: Number(st.heartCount ?? st.heart) }; }
      const cutoff = ts(SINCE.tiktok[name]);
      let still = 0, last = -1;
      const until = Date.now() + 150000; // 2 min 30 maximum par profil
      for (let i = 0; i < 80 && more && Date.now() < until; i++) {
        const retry = page.getByRole('button', { name: /Actualiser|Refresh/i });
        if (await retry.count()) await retry.first().click().catch(() => {});
        await page.mouse.wheel(0, 4000);
        await page.waitForTimeout(1500);
        const n = Object.keys(items).length;
        if (n === last) { if (++still > 6) break; } else { still = 0; last = n; }
      }
      const list = Object.values(items).filter(x => x[0] >= cutoff).sort((a, b) => a[0] - b[0]);
      console.log('TikTok @' + user + ' :', list.length, 'vidéos lues', profile ? '| abonnés ' + profile.followers + ' | J\'aime ' + profile.likes : '| profil illisible');
      if (list.length || profile) out[name] = { list, profile };
    } catch (e) { console.log('TikTok @' + user + ' :', e.message); }
    await page.close();
  }
  await browser.close();
  return out;
}
// Sans PC : la vitrine que TikTok fournit aux autres sites. Une demande par compte, espacées, sans connexion.
async function tiktokVitrine() {
  const out = {}; let rates = 0;
  // Ordre tiré au sort : si TikTok fait patienter, ce n'est pas toujours le même compte.
  const comptes = Object.entries(TIKTOK).map(c => [Math.random(), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  for (const [name, user] of comptes) {
    try {
      let html = '';
      for (let essai = 1; essai <= 3 && !html; essai++) {
        const res = await fetch('https://www.tiktok.com/embed/@' + encodeURIComponent(user), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VeltrixxStats)', 'Accept-Language': 'fr' }, signal: AbortSignal.timeout(25000) });
        if (res.ok) html = await res.text();
        else if (essai < 3) { console.log('TikTok @' + user + ' : réponse ' + res.status + ', nouvel essai…'); await new Promise(r => setTimeout(r, essai * 20000)); }
        else throw new Error('réponse ' + res.status);
      }
      const bloc = /<script[^>]*id="__FRONTITY_CONNECT_STATE__"[^>]*>(.*?)<\/script>/s.exec(html);
      const d = bloc && Object.values(JSON.parse(bloc[1]).source?.data || {}).find(x => x?.userInfo);
      if (!d) throw new Error('vitrine illisible');
      const cutoff = ts(SINCE.tiktok[name]), u = d.userInfo;
      // Le numéro d'une vidéo TikTok contient sa date de publication.
      const list = (d.videoList || []).filter(v => /^\d{5,25}$/.test(v.id)).map(v => [Number(BigInt(v.id) >> 32n), Number(v.playCount) || 0]).filter(x => x[0] >= cutoff && x[1] > 0).sort((a, b) => a[0] - b[0]);
      const profile = Number(u.followerCount) > 0 ? { followers: Number(u.followerCount), likes: Number(u.heartCount) || 0 } : null;
      console.log('TikTok @' + user + ' :', list.length, 'vidéos lues', profile ? '| abonnés ' + profile.followers + ' | J\'aime ' + profile.likes : '| profil illisible');
      if (list.length || profile) out[name] = { list, profile };
    } catch (e) { rates++; console.log('TikTok @' + user + ' :', e.message); }
    await new Promise(r => setTimeout(r, 4000));
  }
  if (rates) console.log(rates + ' compte(s) non relevé(s) : le site garde leurs derniers chiffres.');
  return out;
}
// Fusionne deux listes [date de publication, vues] : même vidéo = même date à une minute près.
function mergeVideos(oldList, fresh) {
  const out = oldList.map(x => [x[0], x[1]]);
  for (const [t, v] of fresh) {
    const hit = out.find(x => Math.abs(x[0] - t) <= 60);
    if (hit) hit[1] = Math.max(hit[1], v); else out.push([t, v]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
const tk = ONLY === 'youtube' ? (console.log('TikTok : ignoré (robot YouTube).'), null) : await (ONLY === 'tiktok-pc' ? tiktokAll() : tiktokVitrine()).catch(e => { console.log('TikTok : erreur', e.stack || e.message); return null; });
if (tk && Object.keys(tk).length) {
  const last = stats.tiktok.live.at(-1) || { views: {}, followers: {}, likes: {} };
  const views = { ...last.views }, followers = { ...last.followers }, likes = { ...last.likes };
  for (const [name, r] of Object.entries(tk)) {
    // TikTok ne renvoie souvent qu'une partie de la liste : on met à jour les vidéos lues
    // et on garde les autres telles qu'elles étaient (une vidéo n'est jamais retirée).
    if (r.list.length) {
      const merged = mergeVideos(stats.tiktok.videos[name] || [], r.list);
      stats.tiktok.videos[name] = merged;
      views[name] = merged.reduce((a, x) => a + x[1], 0);
    }
    if (r.profile) { followers[name] = r.profile.followers; if (r.profile.likes) likes[name] = r.profile.likes; }
  }
  if (!same(last.views, views) || !same(last.followers, followers) || !same(last.likes, likes)) {
    stats.tiktok.live.push({ t: now, views, followers, likes });
    changed = true;
    console.log('TikTok :', sum(views), 'vues', views);
  } else console.log('TikTok : pas de changement.');
}

/* ================= Enregistrement ================= */
if (changed) {
  stats.youtube.live = stats.youtube.live.slice(-MAX_LIVE);
  stats.tiktok.live = stats.tiktok.live.slice(-MAX_LIVE);
  const json = JSON.stringify(stats);
  await writeFile(FILE, json);
  await writeFile(SEED, "/* Copie de secours de data/stats.json (utilisée quand le site est ouvert depuis l'ordinateur). */\nwindow.STATS_SEED = " + json + ';\n');
  console.log('data/stats.json mis à jour.');
} else console.log('Rien de nouveau.');
