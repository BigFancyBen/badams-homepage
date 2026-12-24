import { expect, test, type Page } from '@playwright/test';

/* Plays whatever puzzle is live: the page reads it from the bucket on the server. */
async function openGame(page: Page): Promise<number> {
  await page.goto('/scrandle/play');
  const heading = await page.getByRole('heading', { level: 1 }).innerText();
  const number = Number(heading.match(/#(\d+)/)?.[1]);
  test.skip(!number, 'No puzzle is up');
  return number;
}

/** Leaves the puzzle finished, as if it had been played on an earlier visit. */
async function finish(page: Page, number: number) {
  await page.evaluate((n) => {
    const picks = Array(10).fill('a');
    localStorage.setItem('scrandle-weekly-results', JSON.stringify({ [n]: { picks, right: [] } }));
  }, number);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Copy score' })).toBeVisible();
}

const fullScreen = (page: Page) => page.getByRole('button', { name: 'Full screen' });

test('a photo opens large only once its round is answered', async ({ page }) => {
  await openGame(page);
  const dialog = page.getByRole('dialog');

  await page.getByRole('button', { name: /^Pick 1/ }).dblclick();
  await expect(page.getByRole('button', { name: /^Next/ })).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: /^Enlarge 2/ }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('every photo on the score screen opens large', async ({ page }) => {
  await finish(page, await openGame(page));
  const photos = page.getByRole('button', { name: /^Enlarge/ });
  await expect(photos).toHaveCount(20);

  await photos.last().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the default layout covers the screen with equal photos, and leaving it is remembered', async ({ page }) => {
  await openGame(page);
  await expect(fullScreen(page)).toHaveAttribute('aria-pressed', 'true');

  // Wait for both photos: which way the pair is laid out depends on their shapes.
  for (const n of ['1', '2']) {
    await expect(page.getByRole('button', { name: new RegExp(`^Pick ${n}`) }).locator('img')).toHaveCSS('opacity', '1');
  }
  const [first, second] = await Promise.all(
    ['1', '2'].map((n) => page.getByRole('button', { name: new RegExp(`^Pick ${n}`) }).boundingBox())
  );
  if (!first || !second) throw new Error('A photo is not on screen');
  expect(Math.abs(first.width - second.width)).toBeLessThan(1);
  expect(Math.abs(first.height - second.height)).toBeLessThan(1);
  const screen = await page.evaluate(() => innerWidth * innerHeight);
  expect((first.width * first.height + second.width * second.height) / screen).toBeGreaterThan(0.98);

  const question = page.getByText('Which plate did the channel rate higher?', { exact: true });
  await fullScreen(page).click();
  await expect(question).toBeVisible();
  await page.reload();
  await expect(fullScreen(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(question).toBeVisible();
});
