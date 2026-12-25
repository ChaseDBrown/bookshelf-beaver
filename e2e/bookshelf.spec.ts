import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://openlibrary.org/**', (route) => route.abort());
  await page.route('https://musicbrainz.org/**', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    window.localStorage.clear();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('bookshelf-beaver');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });
  await page.reload();
  await expect(page.getByText('Bookshelf Beaver')).toBeVisible();
});

test('defaults to Warm Bookshelf theme and list view with grid toggle', async ({ page }) => {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm-bookshelf');

  const themeGroup = page.getByRole('group', { name: 'Aesthetic theme' });
  await expect(themeGroup.getByRole('button', { name: 'Warm Bookshelf' })).toHaveClass(/active/);

  await page.getByRole('complementary').getByRole('button', { name: /^Movies\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();

  const viewGroup = page.getByRole('group', { name: 'View mode' });
  await expect(viewGroup.getByTitle('Compact List')).toHaveClass(/active/);
  await expect(page.getByRole('table')).toBeVisible();

  await viewGroup.getByTitle('Cover Grid').click();
  await expect(viewGroup.getByTitle('Cover Grid')).toHaveClass(/active/);
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Dune: Part Two/ })).toBeVisible();

  await viewGroup.getByTitle('Compact List').click();
  await expect(page.getByRole('table')).toBeVisible();
});

test('searches Video Games by platform and filters by ownership and match status', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: /^Video Games\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Video Games' })).toBeVisible();

  const search = page.getByPlaceholder(/Search titles, directors, authors, writers, runs, platforms/i);

  await search.fill('Steam');
  await expect(page.getByRole('row', { name: /The Witcher 3: Wild Hunt/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Hades/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Chrono Trigger/ })).toBeVisible();
  await expect(
    page.getByRole('row', { name: /The Legend of Zelda: Tears of the Kingdom/ }),
  ).toHaveCount(0);

  await search.fill('Switch');
  await expect(page.getByRole('row', { name: /The Witcher 3: Wild Hunt/ })).toBeVisible();
  await expect(
    page.getByRole('row', { name: /The Legend of Zelda: Tears of the Kingdom/ }),
  ).toBeVisible();
  await expect(page.getByRole('row', { name: /Hades/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Chrono Trigger/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear filters' }).click();

  const ownership = page.getByRole('group', { name: 'Ownership filter' });
  await ownership.getByRole('button', { name: 'Physical Only' }).click();
  await expect(
    page.getByRole('row', { name: /The Legend of Zelda: Tears of the Kingdom/ }),
  ).toBeVisible();
  await expect(page.getByRole('row', { name: /The Witcher 3: Wild Hunt/ })).toHaveCount(0);

  await ownership.getByRole('button', { name: 'Both' }).click();
  await expect(page.getByRole('row', { name: /The Witcher 3: Wild Hunt/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Hades/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Chrono Trigger/ })).toBeVisible();
  await expect(
    page.getByRole('row', { name: /The Legend of Zelda: Tears of the Kingdom/ }),
  ).toHaveCount(0);

  await ownership.getByRole('button', { name: 'All' }).click();
  await page.getByLabel('Match status filter').selectOption('needs_review');
  await expect(page.getByRole('row', { name: /Chrono Trigger/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /The Witcher 3: Wild Hunt/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Hades/ })).toHaveCount(0);
});

test('resets filters when navigating to another sidebar section and preserves them when re-clicking active section', async ({
  page,
}) => {
  const sidebar = page.getByRole('complementary');
  const search = page.getByPlaceholder(/Search titles, directors, authors, writers, runs, platforms/i);
  const ownership = page.getByRole('group', { name: 'Ownership filter' });
  const matchSelect = page.getByLabel('Match status filter');

  await sidebar.getByRole('button', { name: /^Video Games\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Video Games' })).toBeVisible();

  await search.fill('Chrono');
  await ownership.getByRole('button', { name: 'Both' }).click();
  await matchSelect.selectOption('needs_review');
  await expect(page.getByRole('row', { name: /Chrono Trigger/ })).toBeVisible();

  // Re-clicking the active section preserves current filters.
  await sidebar.getByRole('button', { name: /^Video Games\b/ }).click();
  await expect(search).toHaveValue('Chrono');
  await expect(ownership.getByRole('button', { name: 'Both' })).toHaveClass(/active/);
  await expect(matchSelect).toHaveValue('needs_review');

  // Switching to a different sidebar section resets all filters.
  await sidebar.getByRole('button', { name: /^Movies\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();
  await expect(search).toHaveValue('');
  await expect(ownership.getByRole('button', { name: 'All' })).toHaveClass(/active/);
  await expect(matchSelect).toHaveValue('all');
  await expect(page.getByRole('row', { name: /Dune: Part Two/ })).toBeVisible();

  // Dashboard Match Queue sets needs_attention; navigating to a sidebar section resets it.
  await sidebar.getByRole('button', { name: /^Dashboard\b/ }).click();
  await page.getByRole('button', { name: /Match Queue/i }).click();
  await expect(page.getByRole('heading', { name: 'All Media' })).toBeVisible();
  await expect(matchSelect).toHaveValue('needs_attention');

  await sidebar.getByRole('button', { name: /^Movies\b/ }).click();
  await expect(matchSelect).toHaveValue('all');
});

test('Add Title accepts simultaneous Physical and Digital holdings and editable Shelf', async ({
  page,
}) => {
  await page.getByRole('banner').getByRole('button', { name: 'Add Title' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add Title' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Add Manually' }).click();
  await dialog.getByPlaceholder('Enter movie title').fill('Interstellar');
  await dialog.getByPlaceholder('Optional').fill('Christopher Nolan');
  await dialog.getByPlaceholder('e.g. 2024').fill('2014');

  // Physical is enabled by default; enable Digital at the same time.
  const physicalToggle = dialog.getByRole('checkbox', { name: /Physical Platform \/ Format/ });
  const digitalToggle = dialog.getByRole('checkbox', { name: /Digital Platform \/ Storefront/ });
  await expect(physicalToggle).toBeChecked();
  await digitalToggle.check();
  await expect(digitalToggle).toBeChecked();

  // Add a custom Shelf option inline and verify it is selected.
  await dialog.getByTitle('Edit shelf options').click();
  await dialog.getByPlaceholder('New shelf...').fill('Office Top Shelf');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: 'Shelf' })).toHaveValue('Office Top Shelf');

  await dialog.getByRole('button', { name: 'Add Unmatched Title' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Added "Interstellar"');

  await page.getByRole('complementary').getByRole('button', { name: /^Office Top Shelf\b/ }).click();
  const row = page.getByRole('row', { name: /Interstellar/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('4K Blu-ray');
  await expect(row).toContainText('Apple TV');
});

test('TV Show per-Holding season pills update rolled-up coverage in modal and list view', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: /^TV Shows\b/ }).click();
  const row = page.getByRole('row', { name: /Better Call Saul/ });
  await expect(row).toContainText('Total: 5/6');

  await row.click();
  const dialog = page.getByRole('dialog', { name: 'Better Call Saul' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('S1–S5 (5/6)');

  const digitalHolding = dialog.locator('.holding-card').filter({ hasText: 'Prime Video' });
  await digitalHolding.getByRole('button', { name: 'S6', exact: true }).click();
  await expect(dialog).toContainText('S1–S6 (6/6)');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Better Call Saul/ })).toContainText('Total: 6/6');
});

test('Match / Fix Match applies a Metadata Source candidate and updates match badge', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: /^Books\b/ }).click();
  const unmatchedRow = page.getByRole('row', { name: /The Shadow of the Wind \(Annotated\)/ });
  await expect(unmatchedRow).toContainText('Unmatched');

  await unmatchedRow.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Unmatched');

  await dialog.getByRole('button', { name: 'Match Source' }).click();
  const candidate = dialog
    .locator('.candidate-card')
    .filter({ hasText: 'The Shadow of the Wind' })
    .first();
  await expect(candidate).toBeVisible();
  await candidate.getByRole('button', { name: 'Apply' }).click();

  await expect(dialog).toContainText('Matched · Open Library');
  await expect(dialog.getByRole('heading', { name: 'The Shadow of the Wind', exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  const matchedRow = page.getByRole('row', { name: /The Shadow of the Wind/ });
  await expect(matchedRow).toContainText('Open Library');
  await expect(matchedRow).not.toContainText('Unmatched');
});

test('Import Wizard Calibre preset detects an existing Title and performs Smart Merge', async ({
  page,
}) => {
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import Media' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: /Calibre Library/ }).click();
  await dialog.getByRole('button', { name: 'Run Sample Calibre Library' }).click();

  await expect(dialog).toContainText('1 merge');
  await expect(dialog).toContainText('2 new');

  const mergeRow = dialog.getByRole('row', { name: /Project Hail Mary/ });
  await expect(mergeRow).toContainText('Existing: Project Hail Mary');
  await expect(mergeRow.getByRole('combobox')).toHaveValue('attach_holding');

  await dialog.getByRole('button', { name: 'Review Summary' }).click();
  await expect(dialog).toContainText('Ready to commit');

  await dialog.getByRole('button', { name: 'Import 3 Items' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText(
    'Imported 2 new Titles and merged 1 Holding',
  );

  await page.getByRole('complementary').getByRole('button', { name: /^Books\b/ }).click();
  const projectHailMaryRows = page.getByRole('row', { name: /Project Hail Mary/ });
  await expect(projectHailMaryRows).toHaveCount(1);
  await expect(projectHailMaryRows).toContainText('Kindle');
  await expect(projectHailMaryRows).toContainText('Audible');
  await expect(projectHailMaryRows).toContainText('Calibre EPUB');

  await expect(page.getByRole('row', { name: /The Three-Body Problem/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Circe/ })).toBeVisible();
});

test('Add Title and Import Media dialogs can be dismissed with Escape', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: 'Add Title' }).click();
  const addDialog = page.getByRole('dialog', { name: 'Add Title' });
  await expect(addDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(addDialog).toHaveCount(0);

  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import Media' });
  await expect(importDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(importDialog).toHaveCount(0);
});

test('Backup & Restore modal opens from sidebar footer and shows local controls and Drive setup hint', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: 'Backup & Restore' }).click();
  const dialog = page.getByRole('dialog', { name: 'Backup & Restore' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download Backup (.json)' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Restore from Local File' })).toBeVisible();
  await expect(dialog).toContainText('VITE_GOOGLE_CLIENT_ID');
  await expect(dialog).toContainText('drive.file');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('adds a Comic Series with overlapping Issue Holdings and manages Creator Runs', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: /^Comics\b/ }).click();
  await expect(page.getByRole('heading', { name: 'Comics' })).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'Add Title' }).click();
  const addDialog = page.getByRole('dialog', { name: 'Add Title' });
  await addDialog.getByRole('button', { name: 'Add Manually' }).click();

  await addDialog.getByPlaceholder('Enter comic series title').fill('Hellboy');
  await addDialog.getByPlaceholder(/Comma-separated \(e\.g\. Scott Snyder\)/).fill('Mike Mignola');
  await addDialog.getByPlaceholder('e.g. 2024').fill('1994');
  await addDialog.getByPlaceholder('e.g. DC Comics, Image Comics').fill('Dark Horse Comics');

  const digitalToggle = addDialog.getByRole('checkbox', { name: /Digital Platform \/ Storefront/ });
  await digitalToggle.check();

  const issueInputs = addDialog.getByPlaceholder('e.g. 1-12, 14, 18-20 (blank for one-shot)');
  await issueInputs.nth(0).fill('1-6, 10');
  await issueInputs.nth(1).fill('4-8');

  await addDialog.getByRole('button', { name: 'Add Unmatched Title' }).click();
  await expect(addDialog).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Added "Hellboy"');

  // Open detail modal and verify deduplicated coverage
  await page.getByRole('row', { name: /Hellboy/ }).click();
  const detail = page.getByRole('dialog', { name: 'Hellboy' });
  await expect(detail).toContainText('#1–#8, #10 (9 unique issues)');

  // Add a Creator Run
  await detail.getByRole('button', { name: 'Add Run' }).click();
  await detail.getByLabel('Run Label').fill('Seed of Destruction');
  await detail.getByLabel('Writer(s)').fill('Mike Mignola, John Byrne');
  await detail.getByLabel('Artist(s)').fill('Mike Mignola');
  await detail.getByLabel('Start Issue').fill('1');
  await detail.getByLabel('End Issue').fill('10');
  await detail.locator('button', { hasText: /^Add Run$/ }).last().click();

  await expect(detail).toContainText('Seed of Destruction (#1–#10)');
  await expect(detail).toContainText('9 / 10 issues');

  // Edit the Creator Run
  await detail.getByRole('button', { name: 'Edit run Seed of Destruction' }).click();
  await detail.getByLabel('Run Label').fill('Mignola Early Era');
  await detail.getByRole('button', { name: 'Save Run' }).click();
  await expect(detail).toContainText('Mignola Early Era (#1–#10)');

  // Remove the Creator Run
  await detail.getByRole('button', { name: 'Remove run Mignola Early Era' }).click();
  await expect(detail).toContainText('No Creator Runs added yet.');

  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
});

test('Holding notes are always editable, support Save and Enter, and can be cleared', async ({
  page,
}) => {
  await page.getByRole('complementary').getByRole('button', { name: /^TV Shows\b/ }).click();
  await page.getByRole('row', { name: /Better Call Saul/ }).click();

  const dialog = page.getByRole('dialog', { name: 'Better Call Saul' });
  await expect(dialog).toBeVisible();

  const primeCard = dialog.locator('.holding-card').filter({ hasText: 'Prime Video' });
  const notesInput = primeCard.getByLabel('Notes');
  await expect(notesInput).toBeVisible();
  await expect(primeCard.getByRole('button', { name: 'Save' })).toHaveCount(0);

  // Edit and persist with Save button
  await notesInput.fill('Watch in 4K HDR');
  await expect(primeCard.getByRole('button', { name: 'Save' })).toBeVisible();
  await primeCard.getByRole('button', { name: 'Save' }).click();
  await expect(primeCard.getByRole('button', { name: 'Save' })).toHaveCount(0);

  // Edit and persist with Enter
  await notesInput.fill('Updated via Enter');
  await notesInput.press('Enter');
  await expect(primeCard.getByRole('button', { name: 'Save' })).toHaveCount(0);

  // Close and reopen to confirm persistence
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('row', { name: /Better Call Saul/ }).click();
  await expect(dialog).toBeVisible();
  const reopenedInput = dialog
    .locator('.holding-card')
    .filter({ hasText: 'Prime Video' })
    .getByLabel('Notes');
  await expect(reopenedInput).toHaveValue('Updated via Enter');

  // Clear the note and verify it stays empty after reopening
  await reopenedInput.fill('   ');
  await reopenedInput.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('row', { name: /Better Call Saul/ }).click();
  await expect(
    dialog.locator('.holding-card').filter({ hasText: 'Prime Video' }).getByLabel('Notes'),
  ).toHaveValue('');
});

test('non-demo mode hides samples and simulated match toggle, matches CSV via TMDB, and renders posters with fallback', async ({
  page,
}) => {
  const tinySvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"><rect width="2" height="3" fill="#3c5d73"/></svg>';

  await page.route('https://api.themoviedb.org/3/search/movie**', async (route) => {
    const url = route.request().url();
    if (url.includes('Interstellar')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          results: [
            {
              id: 157336,
              title: 'Interstellar',
              release_date: '2014-11-05',
              overview: 'A team travels through a wormhole.',
              vote_average: 8.4,
              poster_path: '/interstellar.jpg',
            },
          ],
        }),
      });
      return;
    }
    if (url.includes('Broken%20Poster%20Film') || url.includes('Broken+Poster+Film')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          results: [
            {
              id: 999999,
              title: 'Broken Poster Film',
              release_date: '2020-01-01',
              overview: 'Poster URL intentionally returns 404.',
              poster_path: '/broken.jpg',
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: [] }),
    });
  });

  await page.route('https://image.tmdb.org/t/p/w342/interstellar.jpg', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: tinySvg,
    });
  });

  await page.route('https://image.tmdb.org/t/p/w342/broken.jpg', async (route) => {
    await route.fulfill({ status: 404, body: 'Not Found' });
  });

  // Leave demo mode via Start Fresh
  await page.getByRole('complementary').getByRole('button', { name: 'Start Fresh' }).click();
  const startFreshDialog = page.getByRole('dialog', { name: /Start Fresh/i });
  await startFreshDialog.getByRole('button', { name: 'Start Fresh', exact: true }).click();
  await expect(page.getByText('Cleared collection and left demo mode')).toBeVisible();

  // Settings should not expose a simulated matches toggle; verify TMDB attribution and save a TMDB API key
  await expect(
    page
      .getByRole('complementary')
      .getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.'),
  ).toBeVisible();
  await expect(
    page.getByRole('complementary').getByRole('link', { name: 'The Movie Database (TMDB)' }),
  ).toHaveAttribute('href', 'https://www.themoviedb.org/');
  await page.getByRole('complementary').getByRole('button', { name: 'Settings' }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog.getByText(/Simulated & fallback Metadata Source matches/i)).toHaveCount(0);
  await expect(
    settingsDialog.getByText(
      'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    ),
  ).toBeVisible();
  await settingsDialog.getByLabel('TMDB API Key (optional)').fill('e2e-tmdb-key');
  await settingsDialog.getByRole('button', { name: 'Save Settings' }).click();
  await expect(settingsDialog).toHaveCount(0);

  // Import Wizard should hide sample preset buttons outside demo mode
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import Media' });
  await expect(importDialog.getByRole('button', { name: /Load Sample/i })).toHaveCount(0);

  // Upload a Movies CSV and verify live TMDB matches appear in Step 2
  const csv = [
    'title,year,kind,format',
    'Interstellar,2014,physical,4K Blu-ray',
    'Broken Poster Film,2020,physical,DVD',
  ].join('\n');
  await importDialog.locator('input[type="file"][accept=".csv,text/csv"]').setInputFiles({
    name: 'movies.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });

  const interstellarImportRow = importDialog.getByRole('row', { name: /Interstellar/ });
  await expect(interstellarImportRow.getByAltText('TMDB')).toBeVisible();
  await expect(interstellarImportRow.getByText('(99%)')).toBeVisible();

  const brokenPosterImportRow = importDialog.getByRole('row', { name: /Broken Poster Film/ });
  await expect(brokenPosterImportRow.getByAltText('TMDB')).toBeVisible();
  await expect(brokenPosterImportRow.getByText('(99%)')).toBeVisible();

  await importDialog.getByRole('button', { name: 'Review Summary' }).click();
  await importDialog.getByRole('button', { name: 'Import 2 Items' }).click();
  await expect(importDialog).toHaveCount(0);

  // Verify live poster image renders in list view and broken poster falls back to monogram
  await page.getByRole('complementary').getByRole('button', { name: /^Movies\b/ }).click();
  const interstellarRow = page.getByRole('row', { name: /Interstellar/ });
  await expect(interstellarRow.locator('img.poster-img')).toHaveAttribute(
    'src',
    'https://image.tmdb.org/t/p/w342/interstellar.jpg',
  );
  const brokenRow = page.getByRole('row', { name: /Broken Poster Film/ });
  await expect(brokenRow.locator('img.poster-img')).toHaveCount(0);
  await expect(brokenRow.locator('.mini-cover')).toContainText('BP');

  // Verify poster image in cover grid and detail modal
  await page.getByRole('group', { name: 'View mode' }).getByTitle('Cover Grid').click();
  const interstellarCard = page.getByRole('button', { name: /Interstellar/ });
  await expect(interstellarCard.locator('img.poster-img')).toHaveAttribute(
    'src',
    'https://image.tmdb.org/t/p/w342/interstellar.jpg',
  );
  await interstellarCard.click();
  const detailDialog = page.getByRole('dialog');
  await expect(detailDialog.locator('.detail-poster img.poster-img')).toHaveAttribute(
    'src',
    'https://image.tmdb.org/t/p/w342/interstellar.jpg',
  );
});

test('modals only close on backdrop click when press and release are both outside', async ({
  page,
}) => {
  const assertBackdropDragBehavior = async (openModal: () => Promise<void>) => {
    await openModal();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const box = await dialog.boundingBox();
    if (!box) throw new Error('Expected dialog bounding box');

    const insideX = box.x + box.width / 2;
    const insideY = box.y + box.height / 2;
    const outsideX = 10;
    const outsideY = 10;

    // Drag from inside the modal out onto the backdrop: must stay open
    await page.mouse.move(insideX, insideY);
    await page.mouse.down();
    await page.mouse.move(outsideX, outsideY);
    await page.mouse.up();
    await expect(dialog).toBeVisible();

    // Drag from the backdrop into the modal: must stay open
    await page.mouse.move(outsideX, outsideY);
    await page.mouse.down();
    await page.mouse.move(insideX, insideY);
    await page.mouse.up();
    await expect(dialog).toBeVisible();

    // Normal click on the backdrop: must close
    await page.mouse.click(outsideX, outsideY);
    await expect(dialog).toHaveCount(0);
  };

  await assertBackdropDragBehavior(() =>
    page.getByRole('banner').getByRole('button', { name: 'Add Title' }).click(),
  );
  await assertBackdropDragBehavior(() =>
    page.getByRole('button', { name: 'Settings' }).click(),
  );
});

test('displays import source row and review reasons for Needs Review items and clears them on Confirm Match', async ({
  page,
}) => {
  await page.getByRole('banner').getByRole('button', { name: 'Import', exact: true }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import Media' });

  const csv = ['title,year,kind,format', 'Arrival,1999,physical,Blu-ray'].join('\n');
  await importDialog.locator('input[type="file"][accept=".csv,text/csv"]').setInputFiles({
    name: 'movies.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });

  const arrivalImportRow = importDialog.getByRole('row', { name: /Arrival/ });
  await expect(arrivalImportRow.getByText(/· Review/)).toBeVisible();
  await importDialog.getByRole('button', { name: 'Review Summary' }).click();
  await importDialog.getByRole('button', { name: 'Import 1 Item' }).click();

  await page.getByRole('complementary').getByRole('button', { name: /^Movies\b/ }).click();
  await page.getByRole('row', { name: /Arrival/ }).click();

  const detailDialog = page.getByRole('dialog');
  const reviewBanner = detailDialog.getByRole('region', { name: 'Match review details' });
  await expect(reviewBanner).toBeVisible();
  await expect(reviewBanner.getByText('Year mismatch')).toBeVisible();
  await expect(reviewBanner.getByText('Arrival (1999)')).toBeVisible();
  await expect(reviewBanner.getByText('Arrival,1999,physical,Blu-ray')).toBeVisible();
  await expect(reviewBanner.getByText('Arrival (2016)')).toBeVisible();

  await detailDialog.getByRole('button', { name: 'Confirm Match' }).click();
  await expect(reviewBanner).toHaveCount(0);
  await expect(detailDialog.getByText(/Matched/)).toBeVisible();
});

test('renders Backup & Restore modal with an opaque background', async ({ page }) => {
  await page.getByRole('complementary').getByRole('button', { name: 'Backup & Restore' }).click();
  const dialog = page.getByRole('dialog', { name: 'Backup & Restore' });
  await expect(dialog).toBeVisible();

  const backgroundColor = await dialog.evaluate(
    (el) => window.getComputedStyle(el).backgroundColor,
  );
  expect(backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(backgroundColor).not.toBe('transparent');
});
