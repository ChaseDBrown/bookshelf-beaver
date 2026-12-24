/**
 * Manual, non-CI smoke check for browser-direct Metadata Sources (CORS + live shape).
 * Run with: npm run test:smoke:metadata
 */

const ORIGIN = 'https://example.com';

const CHECKS = [
  {
    name: 'Wikidata (wbsearchentities)',
    url: 'https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&origin=*&language=en&type=item&limit=3&search=Elden%20Ring',
    validate: (data) => Array.isArray(data?.search) && data.search.length > 0,
  },
  {
    name: 'Open Library (search.json)',
    url: 'https://openlibrary.org/search.json?q=Circe&limit=2',
    validate: (data) => Array.isArray(data?.docs) && data.docs.length > 0,
  },
  {
    name: 'MusicBrainz (release-group)',
    url: 'https://musicbrainz.org/ws/2/release-group?query=Discovery&fmt=json&limit=2',
    validate: (data) => Array.isArray(data?.['release-groups']) && data['release-groups'].length > 0,
  },
];

let failed = false;

for (const check of CHECKS) {
  try {
    const res = await fetch(check.url, {
      headers: {
        Origin: ORIGIN,
        Accept: 'application/json',
        'User-Agent': 'bookshelf-beaver-smoke/0.1',
      },
    });
    const acao = res.headers.get('access-control-allow-origin');
    const corsOk = acao === '*' || acao === ORIGIN;
    const data = res.ok ? await res.json() : null;
    const shapeOk = res.ok && check.validate(data);

    if (res.ok && corsOk && shapeOk) {
      console.log(`PASS ${check.name} (status=${res.status}, acao=${acao})`);
    } else {
      failed = true;
      console.error(
        `FAIL ${check.name} (status=${res.status}, acao=${acao ?? 'missing'}, shapeOk=${shapeOk})`,
      );
    }
  } catch (err) {
    failed = true;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`FAIL ${check.name} (${message})`);
  }
}

if (failed) {
  process.exit(1);
}
