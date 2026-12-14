import { test, expect, type Page } from '@playwright/test';

/* /museum-lite: the museum drawn with three.js. It answers the same page bridge as the Godot build
   (window.museumBridge), so these read the camera from it the way museum.spec.ts does.
   Software WebGL draws a few frames a second, so every wait here is long. */

const SLOW = 90_000;

/** The camera as the scene reports it: x, y, z, yaw. */
async function camera(page: Page): Promise<{ x: number; y: number; z: number; yaw: number } | null> {
  const raw = await page.evaluate(() => (window as unknown as { museumBridge?: { debugPos?: string } }).museumBridge?.debugPos ?? '');
  if (!raw) return null;
  const [x, y, z, yaw] = raw.split(',').map(Number);
  return { x, y, z, yaw };
}

async function open(page: Page): Promise<void> {
  await page.goto('/museum-lite');
  /* the dev server's own badge sits over the controls on a phone */
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await expect(page.getByRole('button', { name: 'Browse projects' })).toBeVisible({ timeout: SLOW });
}

test.describe('museum-lite page', () => {
  test.describe.configure({ timeout: 180_000 });

  test('is the full-screen game, kept out of search results', async ({ page }) => {
    await page.goto('/museum-lite');
    await expect(page.locator('section#museum')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ben Adams: game version');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('starts at the stage without downloading the Godot engine', async ({ page }) => {
    const engine: string[] = [];
    page.on('request', (r) => {
      if (/\/museum\/[0-9a-f]+\/museum\./.test(r.url())) engine.push(r.url());
    });
    await open(page);
    const cam = (await camera(page))!;
    expect(cam.x).toBeCloseTo(0, 1);
    expect(cam.yaw).toBeCloseTo(0, 0);
    expect(cam.z).toBeLessThan(-90);
    expect(engine).toEqual([]);
  });

  test('Browse projects turns to the first exhibit and names it', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Browse projects' }).click();
    await expect.poll(async () => (await camera(page))?.yaw, { timeout: SLOW }).toBeCloseTo(-90, 0);
    await expect(page.getByText('Middle Fork Rafting Simulator').first()).toBeVisible({ timeout: SLOW });
  });

  test('the next and previous buttons move along the wall', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Browse projects' }).click();
    await expect.poll(async () => (await camera(page))?.yaw, { timeout: SLOW }).toBeCloseTo(-90, 0);
    const first = (await camera(page))!;
    await page.getByRole('button', { name: 'Next exhibit' }).click();
    await expect.poll(async () => (await camera(page))!.z, { timeout: SLOW }).toBeGreaterThan(first.z + 3);
    const second = (await camera(page))!;
    await page.getByRole('button', { name: 'Previous exhibit' }).click();
    await expect.poll(async () => (await camera(page))!.z, { timeout: SLOW }).toBeLessThan(second.z - 3);
  });

  test('free roam walks forward and stops at the stage', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keys');
    await open(page);
    await page.getByRole('button', { name: 'Free roam' }).click();
    const start = (await camera(page))!;
    await page.locator('#museum-canvas').click();
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await camera(page))!.z, { timeout: SLOW }).toBeLessThan(start.z - 1);
    /* the deck blocks the way: the walk never reaches it */
    await page.waitForTimeout(4000);
    await page.keyboard.up('KeyW');
    expect((await camera(page))!.z).toBeGreaterThan(-104);
  });
});

/* The homepage starts the scene itself once it has loaded; nothing else carries three.js. */
for (const path of ['/resume', '/museum']) {
  test('three.js is not in ' + path, async ({ page }) => {
    const scripts: Promise<boolean>[] = [];
    page.on('response', (r) => {
      if (r.request().resourceType() !== 'script') return;
      scripts.push(
        r
          .text()
          .then((t) => t.includes('WebGLRenderer'))
          .catch(() => false),
      );
    });
    await page.route('**/museum/*/museum.*', (route) => route.fulfill({ status: 404, body: 'nope' }));
    await page.goto(path);
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    expect((await Promise.all(scripts)).some(Boolean)).toBe(false);
  });
}
