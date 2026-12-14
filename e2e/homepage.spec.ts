import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const FRAMES = process.env.MUSEUM_FRAMES_DIR ?? 'test-results/frames';

const SECTIONS = ['museum', 'mfrs', 'prognosticator', 'warehouse', 'testq', 'scrandle', 'scranbot', 'yut-hut', 'hobbit-house', 'more', 'oathkeep'];

/* The homepage: the original hero, then the way into the museum, then the projects, beside an index of them. */
test.describe('homepage', () => {
  test('hero first (the one h1), then the museum entry, and the scroll arrow reaches it', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('benadams.dev');
    await expect(page.getByText("(that weren't my job)")).toBeVisible();
    /* The hero fills the first screen, and the museum entry follows it directly. */
    const [h1, projects, viewport] = await page.evaluate(() => [
      document.querySelector('h1')!.getBoundingClientRect().top,
      document.getElementById('projects')!.getBoundingClientRect().top,
      window.innerHeight,
    ]);
    expect(h1).toBeLessThan(viewport);
    expect(projects).toBeGreaterThanOrEqual(viewport - 1);
    await expect(page.locator('#projects').getByRole('heading', { level: 2 }).first()).toHaveText('The museum');
    await page.locator('svg.text-gray-400').locator('xpath=..').click();
    await expect
      .poll(() => page.evaluate(() => document.getElementById('projects')!.getBoundingClientRect().top), { timeout: 5000 })
      .toBeLessThan(5);
    await expect(page.getByRole('heading', { name: 'The museum', level: 2 })).toBeInViewport();
  });

  test('the index links to every section, in page order', async ({ page }) => {
    await page.goto('/');
    const links = page.getByRole('navigation', { name: 'Projects' }).getByRole('link');
    await expect(links).toHaveCount(SECTIONS.length);
    const hrefs = await links.evaluateAll((links) =>
      links.map((a) => a.getAttribute('href')),
    );
    expect(hrefs).toEqual(SECTIONS.map((id) => `#${id}`));
    const tops = await page.evaluate(
      (ids) => ids.map((id) => document.getElementById(id)!.getBoundingClientRect().top + window.scrollY),
      SECTIONS,
    );
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    /* The small projects keep anchors of their own. */
    for (const id of ['commander', 'tutor-helper', 'token-helper', 'floatwise', 'dota-randomizer', 'irlscape', 'osrs-progress']) {
      await expect(page.locator(`#more #${id}`)).toBeAttached();
    }
  });

  test('an index link jumps to its section and is marked as the current one', async ({ page }) => {
    await page.goto('/');
    const link = page.getByRole('navigation', { name: 'Projects' }).getByRole('link', { name: 'Yut Hut' });
    await link.click();
    await expect(page).toHaveURL(/#yut-hut$/);
    await expect(page.getByRole('heading', { name: 'Yut Hut', level: 2 })).toBeInViewport();
    await expect(link).toHaveAttribute('aria-current', 'location');
    /* The index is still on screen from deep in the page. */
    await expect(link).toBeInViewport();
  });

  test('nothing is wider than the screen', async ({ page }) => {
    await page.goto('/');
    for (const id of SECTIONS) {
      await page.evaluate((i) => document.getElementById(i)!.scrollIntoView(), id);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  });

  test('loads no game, and only the media that is on screen', async ({ page }) => {
    const engine: string[] = [];
    const loops: string[] = [];
    page.on('request', (r) => {
      if (/\/museum\/[0-9a-f]+\/museum\.|\/songs\/[\w-]+\.mp3/.test(r.url())) engine.push(r.url());
      if (r.url().endsWith('.mp4')) loops.push(new URL(r.url()).pathname);
    });
    await page.goto('/');
    await page.waitForTimeout(1500);
    expect(engine).toEqual([]);
    await expect(page.locator('canvas')).toHaveCount(0);
    /* No loop until its project is on screen: the hero has the first screen to itself. */
    expect(loops).toEqual([]);
    await page.evaluate(() => document.getElementById('mfrs')!.scrollIntoView());
    await expect.poll(() => loops).toEqual(['/mfrs/loop.mp4']);
    /* A gallery holds one still until somebody touches it. */
    await expect(page.locator('#mfrs img')).toHaveCount(1);
    await expect(page.locator('#prognosticator img')).toHaveCount(1);
  });

  test('a gallery chip swaps the picture and its caption, and the arrows step through', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('#prognosticator');
    await expect(section.getByText("Live BPM and key from VirtualDJ's decks")).toBeVisible();
    const chip = section.getByRole('button', { name: 'Library', exact: true });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(section.getByRole('img', { name: "Prognosticator's Library screen" })).toBeVisible();
    await expect(section.getByText('Spotify playlists, downloaded and tagged')).toBeVisible();
    await section.getByRole('button', { name: 'Next' }).click();
    await expect(section.getByRole('button', { name: 'Vibes', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await section.getByRole('button', { name: 'Previous' }).click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
  });

  test('the rafting gallery has no chips: arrows step through it, and its loop can be stopped', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('#mfrs');
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByText('A full raft squeezing past a rock')).toBeVisible();
    await expect(section.getByRole('button', { name: 'On the water' })).toHaveCount(0);
    await section.getByRole('button', { name: 'Pause video' }).click();
    await expect(section.locator('video')).toHaveCount(0);
    await expect(section.getByRole('button', { name: 'Play video' })).toBeVisible();
    await section.getByRole('button', { name: 'Next' }).click();
    await expect(section.getByRole('img', { name: /A raft launching off a standing wave/ })).toBeVisible();
    await expect(section.getByText('Launching off a standing wave')).toBeVisible();
    await section.getByRole('button', { name: 'Previous' }).click();
    await expect(section.getByText('A full raft squeezing past a rock')).toBeVisible();
  });

  test('the scene picker shows one scene at a time', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('#warehouse');
    await expect(section.getByRole('heading', { name: 'Warehouse', level: 3 })).toBeVisible();
    const stadium = section.getByRole('button', { name: 'Stadium' });
    await stadium.click();
    await expect(stadium).toHaveAttribute('aria-pressed', 'true');
    await expect(section.getByRole('heading', { name: 'Stadium', level: 3 })).toBeVisible();
    await expect(section.getByText('Washington-Grizzly Stadium in Missoula')).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Warehouse', level: 3 })).toBeHidden();
    await expect(section.getByRole('button', { name: 'The M' })).toBeVisible();
  });

  test('the museum entry is the first thing after the hero, and its link opens /museum', async ({ page }) => {
    await page.route('**/museum/*/museum.*', (route) => route.fulfill({ status: 404, body: 'nope' }));
    await page.goto('/');
    const section = page.locator('#museum');
    await expect(section).toContainText(/The download is about \d+ MB\./);
    const link = section.getByRole('link', { name: 'Enter the museum' });
    await expect(link).toHaveAttribute('href', '/museum');
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await link.click();
    await expect(page).toHaveURL(/\/museum$/);
    await expect(page.locator('section#museum')).toBeVisible();
  });

  test('screenshots of the hero, the first project and the whole page', async ({ page }, info) => {
    mkdirSync(FRAMES, { recursive: true });
    await page.goto('/');
    await page.waitForTimeout(3000);
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-home-hero.png`) });
    await page.evaluate(() => document.getElementById('projects')!.scrollIntoView());
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-home-projects.png`) });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-home-full.png`), fullPage: true });
  });

  test('the museum is not in the sitemap', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(await res.text()).not.toContain('/museum');
  });
});
