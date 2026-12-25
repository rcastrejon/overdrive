// The newest release of upstream Overdrive, to tell when this fork is behind it.

const FEEDS = [
  { name: 'github', url: 'https://api.github.com/repos/MyLuxy/overdrive/releases/latest' },
  { name: 'gitlab', url: 'https://gitlab.com/myluxy/overdrive/-/raw/main/update-feed.json' },
];

function newer(a, b) {
  const [x, y] = [a, b].map(version => version.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** The newest upstream version when it is newer than `version`, else null. */
export async function newerRelease({ http, version }) {
  const answers = await Promise.allSettled(FEEDS.map(async ({ url }) => {
    const response = await http.request(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Overdrive' }, maxBytes: 1024 ** 2 });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const release = await response.json();
    return release.tag_name.replace(/^v/, '');
  }));
  let newest = version;
  answers.forEach(({ status, value, reason }, index) => {
    if (status === 'rejected') console.log(`overdrive: upstream check, ${FEEDS[index].name} failed: ${reason?.message ?? reason}`);
    else if (newer(value, newest)) newest = value;
  });
  return newest === version ? null : newest;
}
