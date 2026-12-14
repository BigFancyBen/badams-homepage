import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const FRAMES = process.env.MUSEUM_FRAMES_DIR ?? 'test-results/frames';
/* What the poster says when the museum cannot start (no WebGL2, or the scene failed to build). */
const CLOSED = /couldn't start on this device/;
/* The page with no scene built: its controls, ready at once (see enterStub). */
const QUIET = '/museum?scene=off';

/** A browser with no WebGL2. */
const noWebGL2 = (page: Page) =>
  page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type === 'webgl2') return null;
      return (orig as any).call(this, type, ...rest);
    } as typeof orig;
  });

test.describe('museum page', () => {
  test('is the full-screen game, with one h1 and no catalogue', async ({ page }) => {
    await page.goto(QUIET);
    await expect(page.locator('section#museum')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ben Adams: game version');
    await expect(page.locator('#catalogue')).toHaveCount(0);
    await expect(page).toHaveTitle(/^Game version \|/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/museum$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    const box = (await page.locator('section#museum').boundingBox())!;
    const vp = page.viewportSize()!;
    expect(box.width).toBeGreaterThanOrEqual(vp.width - 1);
    expect(box.height).toBeGreaterThanOrEqual(vp.height - 120);
  });

  test('the page carries no overlay copy: no tagline, hints, counter, catalogue heading or resume link', async ({ page }) => {
    await page.goto(QUIET);
    const body = page.locator('body');
    await expect(body).not.toContainText('Games, light shows and tools');
    await expect(body).not.toContainText(/Tap an exhibit|drag to look|WASD or arrow|Left thumb/);
    await expect(body).not.toContainText(/\d+ \/ 13/);
    await expect(page.getByRole('heading', { name: 'Catalogue' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Resume' })).toHaveCount(0);
  });

  test('music starts muted and the button says so', async ({ page }) => {
    await page.goto(QUIET);
    const mute = page.getByRole('button', { name: 'Play music' });
    await expect(mute).toBeVisible();
    await expect(mute).toHaveAttribute('aria-pressed', 'false');
  });

  test('the song bytes are fetched on arrival, but nothing plays', async ({ page }) => {
    const songs: string[] = [];
    page.on('request', (r) => {
      if (/\/songs\/[\w-]+\.mp3/.test(r.url())) songs.push(r.url());
    });
    await page.goto(QUIET);
    await expect.poll(() => songs.length, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Play music' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('without WebGL2 the closed sign shows, with a way back', async ({ page }) => {
    await noWebGL2(page);
    await page.goto('/museum');
    await expect(page.getByText(CLOSED)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the homepage' })).toHaveAttribute('href', '/');
  });
});

test.describe('museum on phones', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name === 'chromium', 'phone projects only');
  });

  test('has no horizontal overflow and blocks swipe-back', async ({ page }) => {
    await page.goto(QUIET);
    await expect(page.locator('section#museum')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    /* Up and running, swipes are the museum's. */
    await expect(page.locator('canvas')).toHaveCSS('touch-action', 'none');
    await expect(page.locator('html')).toHaveCSS('overscroll-behavior-x', 'none');
  });

  test('the mute button is at least 44px', async ({ page }) => {
    await page.goto(QUIET);
    const targets = [
      page.getByRole('button', { name: 'Play music' }),
    ];
    for (const t of targets) {
      const box = await t.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('without WebGL2 the closed sign shows', async ({ page }) => {
    await noWebGL2(page);
    await page.goto('/museum');
    await expect(page.getByText(CLOSED)).toBeVisible();
  });
});

/* The real scene. Software WebGL draws a few frames a second, so every wait here is long. */
const SLOW = 90_000;

/** The camera as the scene reports it on the bridge ~5 times a second: x, y, z, yaw. */
async function camera(page: Page): Promise<{ x: number; y: number; z: number; yaw: number } | null> {
  const raw = await page.evaluate(() => window.museumBridge?.debugPos ?? '');
  if (!raw) return null;
  const [x, y, z, yaw] = raw.split(',').map(Number);
  return { x, y, z, yaw };
}

async function open(page: Page): Promise<void> {
  await page.goto('/museum');
  /* the dev server's own badge sits over the controls on a phone */
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await expect(page.getByRole('button', { name: 'Browse projects' })).toBeVisible({ timeout: SLOW });
}

test.describe('museum scene', () => {
  test.describe.configure({ timeout: 180_000 });

  test('starts at the stage, with no game engine to download', async ({ page }) => {
    const engine: string[] = [];
    page.on('request', (r) => {
      if (/\/museum\/[0-9a-f]+\/museum\.|\.wasm|\.pck/.test(r.url())) engine.push(r.url());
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

  test('a lost GL context asks for a reload', async ({ page }, info) => {
    await open(page);
    mkdirSync(FRAMES, { recursive: true });
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-ready.png`) });
    await page.evaluate(() => {
      const gl = document.querySelector('canvas')!.getContext('webgl2') as WebGL2RenderingContext;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    });
    await expect(page.getByRole('button', { name: 'Tap to reload the museum' })).toBeVisible();
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-context-lost.png`) });
  });
});

/* three.js is the museum's alone: the homepage starts the scene itself, and nothing else carries it. */
test('three.js is not in /resume', async ({ page }) => {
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
  await page.goto('/resume');
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
  expect((await Promise.all(scripts)).some(Boolean)).toBe(false);
});

/* The page's controls with no scene behind them (?scene=off): the page is ready at once and the
   test plays the scene's part through the bridge, so the overlay is checked without drawing. */
async function enterStub(page: Page) {
  await page.goto(QUIET);
  await expect(page.locator('canvas')).toHaveCSS('opacity', '1');
}

/** Drain what the page has queued for the scene, as the scene's per-frame poll would. */
const drain = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (let c = window.museumBridge!.pollCommand(); c; c = window.museumBridge!.pollCommand()) out.push(c);
    return out;
  });
const tour = (page: Page, state: string) => page.evaluate((s) => window.museumBridge!.onTour(s), state);
const focus = (page: Page, id: string) => page.evaluate((i) => window.museumBridge!.onFocus(i), id);
const NAV = 'Museum navigation';

test.describe('museum overlay (no scene)', () => {
  test('Browse projects shows on the stage, sends browse once, then the icon bar takes over', async ({ page }) => {
    await enterStub(page);
    const browse = page.getByRole('button', { name: 'Browse projects' });
    await expect(browse).toBeHidden();
    await tour(page, 'stage');
    await expect(browse).toBeVisible();
    await expect(page.getByRole('navigation', { name: NAV })).toBeHidden();
    expect((await browse.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await browse.click();
    expect(await drain(page)).toEqual(['browse']);
    await expect(browse).toBeHidden();
    await tour(page, 'touring');
    await expect(page.getByRole('navigation', { name: NAV })).toBeVisible();
  });

  test('icon bar: prev, play/pause, next, icon-only and at least 44px', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    const nav = page.getByRole('navigation', { name: NAV });
    await expect(nav).toHaveText('');
    for (const b of await nav.locator('button, a').all()) {
      const box = await b.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
    await nav.getByRole('button', { name: 'Previous exhibit' }).click();
    await nav.getByRole('button', { name: 'Next exhibit' }).click();
    await nav.getByRole('button', { name: 'Pause tour' }).click();
    await tour(page, 'paused');
    await nav.getByRole('button', { name: 'Play tour' }).click();
    expect(await drain(page)).toEqual(['prev', 'next', 'tour:pause', 'tour:play']);
  });

  test('menu lists Stage, the 13 titles and Entrance; picking one sends goto and closes; Esc closes', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    await focus(page, 'testq');
    const menuBtn = page.getByRole('button', { name: 'Project menu' });
    await menuBtn.click();
    const menu = page.getByRole('dialog', { name: 'Projects' });
    /* The first list is the views; the music list follows it. */
    const items = menu.getByRole('list').first().getByRole('button');
    await expect(items).toHaveCount(15);
    await expect(items.first()).toHaveText('Stage');
    await expect(items.last()).toHaveText('Entrance');
    await expect(menu.getByRole('button', { name: 'Résumé' })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'testq' })).toHaveAttribute('aria-current', 'true');
    await expect(menu.getByRole('button', { name: 'testq' })).toBeFocused();
    await menu.getByRole('button', { name: 'Oathkeep' }).click();
    await expect(menu).toBeHidden();
    expect(await drain(page)).toEqual(['goto:oathkeep']);
    await expect(menuBtn).toBeFocused();
    await menuBtn.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    /* The two framed shots: Stage flies to the stage hold, Entrance to the marquee view. */
    await menuBtn.click();
    await menu.getByRole('button', { name: 'Entrance' }).click();
    await expect(menu).toBeHidden();
    await menuBtn.click();
    await menu.getByRole('button', { name: 'Stage' }).click();
    expect(await drain(page)).toEqual(['goto:entrance', 'goto:stage']);
    /* Entrance is the current entry once the tour has reached its end; Stage when focus is the stage. */
    await tour(page, 'end');
    await focus(page, '');
    await menuBtn.click();
    await expect(menu.getByRole('button', { name: 'Entrance' })).toHaveAttribute('aria-current', 'true');
    await expect(menu.getByRole('button', { name: 'Stage' })).not.toHaveAttribute('aria-current', 'true');
    await page.keyboard.press('Escape');
    await focus(page, 'stage');
    await tour(page, 'paused');
    await menuBtn.click();
    await expect(menu.getByRole('button', { name: 'Stage' })).toHaveAttribute('aria-current', 'true');
  });

  test('the menu switches the song: the scene is told, the lights get its cue sheet, the menu stays open', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    await page.getByRole('button', { name: 'Project menu' }).click();
    const menu = page.getByRole('dialog', { name: 'Projects' });
    const tracks = menu.getByRole('list').nth(1).getByRole('button');
    await expect(tracks).toHaveCount(5);
    const before = await page.evaluate(() => JSON.parse(window.museumBridge!.songCues()).id as string);
    await expect(menu.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await drain(page);
    /* pick one that is not playing */
    const title = (await menu.locator('button[aria-pressed="false"]').first().textContent())!;
    const other = tracks.filter({ hasText: title });
    await other.click();
    await expect(other).toHaveAttribute('aria-pressed', 'true');
    expect(await drain(page)).toEqual(['song']);
    const after = await page.evaluate(() => JSON.parse(window.museumBridge!.songCues()) as { id: string; title: string });
    expect(after.id).not.toBe(before);
    expect(title).toContain(after.title);
    await expect(menu).toBeVisible();
    /* It comes in on its build, like the first visit. */
    const until = await page.evaluate(() => {
      const b = window.museumBridge!;
      const c = JSON.parse(b.songCues()) as { bpm: number; loopSeconds: number; sections: { name: string; from: number }[] };
      const i = c.sections.findIndex((x, k) => x.name === 'drop' && c.sections[k - 1]?.name === 'break');
      const drop = (c.sections[i].from * 240) / c.bpm;
      return (((drop - b.time()) % c.loopSeconds) + c.loopSeconds) % c.loopSeconds;
    });
    expect(until).toBeGreaterThan(5);
    expect(until).toBeLessThanOrEqual(8.6);
    await page.screenshot({ path: join(FRAMES, `${test.info().project.name}-menu.png`) });
  });

  test('the menu has a close button in its top-right corner', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    await page.getByRole('button', { name: 'Project menu' }).click();
    const menu = page.getByRole('dialog', { name: 'Projects' });
    await page.waitForTimeout(500);
    const close = menu.getByRole('button', { name: 'Close menu' });
    const mb = (await menu.boundingBox())!;
    const cb = (await close.boundingBox())!;
    expect(cb.x + cb.width).toBeGreaterThan(mb.x + mb.width - 8);
    expect(cb.y).toBeLessThan(mb.y + 8);
    await close.click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Project menu' })).toBeFocused();
  });

  test('menu traps Tab focus', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    await page.getByRole('button', { name: 'Project menu' }).click();
    const menu = page.getByRole('dialog', { name: 'Projects' });
    await menu.getByRole('button').first().focus();
    await page.keyboard.press('Shift+Tab');
    await expect(menu.getByRole('link', { name: 'Back to the homepage' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menu.getByRole('button').first()).toBeFocused();
  });

  test('the open icon follows the focused exhibit and asks before leaving the game', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    const nav = page.getByRole('navigation', { name: NAV });
    await focus(page, 'stage');
    await expect(nav.getByRole('button', { name: /Open this project/ })).toBeDisabled();
    await focus(page, 'mfrs');
    const open = nav.getByRole('button', { name: /Open this project/ });
    await open.click();
    expect(await drain(page)).toEqual(['tour:pause']);
    const modal = page.getByRole('dialog', { name: 'Leave the game?' });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Opens Middle Fork Rafting Simulator in a new tab.');
    const go = modal.getByRole('link', { name: 'Open project' });
    await expect(go).toHaveAttribute('target', '_blank');
    await expect(go).toHaveAttribute('rel', /noopener/);
    await expect(go).toHaveAttribute('href', /.+/);
    const stay = modal.getByRole('button', { name: 'Stay' });
    await expect(stay).toBeFocused();
    for (const b of [go, stay]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    /* Tab stays inside the modal. */
    await page.keyboard.press('Shift+Tab');
    await expect(go).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(stay).toBeFocused();
    await stay.click();
    await expect(modal).toBeHidden();
    expect(await drain(page)).toEqual(['tour:play']);
    await expect(open).toBeFocused();
    /* Esc and the backdrop also stay. */
    await open.click();
    await expect(modal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await open.click();
    await page.mouse.click(4, 4);
    await expect(modal).toBeHidden();
    expect(await drain(page)).toEqual(['tour:pause', 'tour:play', 'tour:pause', 'tour:play']);
    /* Open project opens a new tab and does not resume the tour. */
    await open.click();
    const [popup] = await Promise.all([page.waitForEvent('popup'), modal.getByRole('link', { name: 'Open project' }).click()]);
    await popup.close();
    await expect(modal).toBeHidden();
    expect(await drain(page)).toEqual(['tour:pause']);
  });

  test('unmute callout appears after ready, pulses the button, and goes on a tap', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.route('**/songs/*.mp3', (route) => route.fulfill({ status: 404, body: 'no' }));
    await enterStub(page);
    const text = page.getByText('Turn on the music');
    await expect(text).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Turn on the music');
    const mute = page.getByRole('button', { name: 'Play music' });
    const mb = (await mute.boundingBox())!;
    const cb = (await text.boundingBox())!;
    expect(cb.x).toBeGreaterThanOrEqual(mb.x + mb.width);
    /* The ring is written to the button while the hint is up. */
    await expect.poll(() => mute.evaluate((el) => (el as HTMLElement).style.boxShadow)).toMatch(/255, ?42, ?42/);
    /* Tapping the callout dismisses it (and asks to unmute; the mp3 is stubbed to fail, so it stays muted). */
    await text.click();
    await expect(text).toHaveCount(0);
  });

  test('unmute callout has no timeout: it and the beating red button stay until the music is on', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await enterStub(page);
    const text = page.getByText('Turn on the music');
    await expect(text).toBeVisible();
    await page.waitForTimeout(9000);
    await expect(text).toBeVisible();
    const mute = page.getByRole('button', { name: 'Play music' });
    await expect(mute).toHaveCSS('background-color', 'rgb(255, 42, 42)');
    await expect.poll(() => mute.evaluate((el) => (el as HTMLElement).style.boxShadow)).toMatch(/255, ?42, ?42/);
    /* The button swells on the beat. */
    await expect.poll(() => mute.evaluate((el) => (el as HTMLElement).style.transform)).toMatch(/scale\(1\.\d*[1-9]/);
  });

  test('reduced motion: the callout shows but the button does not pulse', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enterStub(page);
    await expect(page.getByText('Turn on the music')).toBeVisible();
    await page.waitForTimeout(500);
    const mute = page.getByRole('button', { name: 'Play music' });
    expect(await mute.evaluate((el) => (el as HTMLElement).style.boxShadow)).toBe('');
    expect(await mute.evaluate((el) => (el as HTMLElement).style.transform)).toBe('');
    /* Still hard to miss: the red fill stays. */
    await expect(mute).toHaveCSS('background-color', 'rgb(255, 42, 42)');
  });

  test('the unmute prompt is there from the start, and not on the closed sign', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await enterStub(page);
    await expect(page.getByText('Turn on the music')).toBeVisible();
    const mute = page.getByRole('button', { name: 'Play music' });
    await expect(mute).toHaveCSS('background-color', 'rgb(255, 42, 42)');
    await expect.poll(() => mute.evaluate((el) => (el as HTMLElement).style.boxShadow)).toMatch(/255, ?42, ?42/);
    /* No game, no prompt. */
    await noWebGL2(page);
    await page.goto('/museum');
    await expect(page.getByText(CLOSED)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Turn on the music')).toHaveCount(0);
  });

  test('while the music plays a volume slider sits beside the button, and the level is remembered', async ({ page }) => {
    /* A second of silence as a WAV stands in for the song: it decodes and plays like the mp3. */
    const rate = 8000;
    const wav = Buffer.alloc(44 + rate * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + rate * 2, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(rate * 2, 40);
    /* Reduced motion keeps the button still on the beat, so it can be clicked. */
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/songs/*.mp3', (route) => route.fulfill({ status: 200, body: wav, contentType: 'audio/wav' }));
    await enterStub(page);
    const volume = page.getByRole('slider', { name: 'Music volume' });
    await expect(volume).toHaveCount(0);
    await page.getByRole('button', { name: 'Play music' }).click();
    await expect(page.getByRole('button', { name: 'Mute music' })).toBeVisible({ timeout: 15_000 });
    await expect(volume).toBeVisible();
    await expect(volume).toHaveValue('100');
    const mb = (await page.getByRole('button', { name: 'Mute music' }).boundingBox())!;
    const vb = (await volume.boundingBox())!;
    expect(vb.x).toBeGreaterThanOrEqual(mb.x + mb.width);
    await volume.fill('40');
    await expect(volume).toHaveAttribute('aria-valuetext', '40%');
    expect(await page.evaluate(() => localStorage.getItem('museum-volume'))).toBe('0.4');
    /* Muted, the slider goes; on again, it comes back at the same level, and so it does on the next visit. */
    await page.getByRole('button', { name: 'Mute music' }).click();
    await expect(volume).toHaveCount(0);
    await enterStub(page);
    await page.getByRole('button', { name: 'Play music' }).click();
    await expect(volume).toHaveValue('40', { timeout: 15_000 });
  });

  test('overlay states screenshot; on phones the menu is a modal over the dimmed scene', async ({ page }, info) => {
    mkdirSync(FRAMES, { recursive: true });
    await enterStub(page);
    await tour(page, 'stage');
    await expect(page.getByRole('button', { name: 'Browse projects' })).toBeVisible();
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-overlay-stage.png`) });
    await tour(page, 'touring');
    await focus(page, 'scrandle');
    await expect(page.getByRole('navigation', { name: NAV })).toBeVisible();
    const barInset = await page.evaluate(() => window.museumBridge!.bottomInset());
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-overlay-touring.png`) });
    await page.getByRole('button', { name: 'Project menu' }).click();
    const menu = page.getByRole('dialog', { name: 'Projects' });
    await expect(menu).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-overlay-menu.png`) });
    expect(barInset).toBeGreaterThanOrEqual(44);
    if (info.project.name === 'chromium') {
      /* Desktop: a panel rising out of the icon bar, no backdrop. */
      await expect(menu).not.toHaveAttribute('aria-modal', 'true');
      const nav = (await page.getByRole('navigation', { name: NAV }).boundingBox())!;
      const box = (await menu.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(nav.y + 1);
      expect(Math.abs(box.x + box.width / 2 - (nav.x + nav.width / 2))).toBeLessThan(4);
      return;
    }
    /* Phones: a modal in the middle of the screen, below the music button; it closes from its x and from the dimmed scene. */
    await expect(menu).toHaveAttribute('aria-modal', 'true');
    const vp = page.viewportSize()!;
    const box = (await menu.boundingBox())!;
    const mute = (await page.getByRole('button', { name: 'Play music' }).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(mute.y + mute.height);
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width - 8);
    await menu.getByRole('button', { name: 'Close menu' }).click();
    await expect(menu).toHaveCount(0);
    await page.getByRole('button', { name: 'Project menu' }).click();
    await expect(menu).toBeVisible();
    /* once it has risen into place */
    await page.waitForTimeout(600);
    await page.mouse.click(vp.width / 2, vp.height - 4);
    await expect(menu).toHaveCount(0);
  });
});

/* Pointer lock cannot always be granted to a test browser, so these fake document.pointerLockElement and
   fire pointerlockchange, which is all the page listens to. The real lock path is checked in 'museum walk'. */
const setLock = (page: Page, on: boolean) =>
  page.evaluate((v) => {
    const canvas = document.querySelector('canvas');
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => (v ? canvas : null) });
    document.dispatchEvent(new Event('pointerlockchange'));
  }, on);

test.describe('pointer-lock prompts (no scene)', () => {
  test('desktop: "Click to aim" fades after a few seconds and returns on release; Esc prompt while locked', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'desktop only');
    mkdirSync(FRAMES, { recursive: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await enterStub(page);
    await tour(page, 'stage');
    const hint = page.getByText('Click to aim');
    const esc = page.getByText('Press Esc to show cursor');
    /* Scrolling (the default) has no pointer lock, so no prompt until free roam is on. */
    await page.waitForTimeout(600);
    await expect(hint).toHaveCount(0);
    await page.getByRole('button', { name: 'Free roam' }).click();
    await expect(hint).toBeVisible();
    await expect(esc).toHaveCount(0);
    /* It sits right of the mute button and, while the music callout is up, under it rather than on it. */
    const callout = page.getByText('Turn on the music');
    await expect(callout).toBeVisible();
    const mb = (await page.getByRole('button', { name: 'Play music' }).boundingBox())!;
    const hb = (await hint.boundingBox())!;
    const cb = (await callout.boundingBox())!;
    expect(hb.x).toBeGreaterThanOrEqual(mb.x + mb.width);
    expect(hb.y).toBeGreaterThanOrEqual(cb.y + cb.height - 1);
    await expect(hint).toBeHidden({ timeout: 8000 });

    await setLock(page, true);
    await expect(esc).toBeVisible();
    await expect(hint).toHaveCount(0);
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-esc-prompt.png`) });
    await setLock(page, false);
    await expect(esc).toHaveCount(0);
    await expect(hint).toBeVisible();
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-click-to-aim.png`) });
    await expect(hint).toBeHidden({ timeout: 8000 });
  });

  test('the bridge reports the lock state to the scene', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'desktop only');
    await enterStub(page);
    expect(await page.evaluate(() => window.museumBridge!.pointerLocked())).toBe(false);
    await setLock(page, true);
    expect(await page.evaluate(() => window.museumBridge!.pointerLocked())).toBe(true);
  });

  test('phones: neither prompt is ever shown', async ({ page }, info) => {
    test.skip(info.project.name === 'chromium', 'phone projects only');
    await enterStub(page);
    await page.waitForTimeout(1200);
    await expect(page.getByText('Click to aim')).toHaveCount(0);
    await setLock(page, true);
    await page.waitForTimeout(300);
    await expect(page.getByText('Press Esc to show cursor')).toHaveCount(0);
  });

  test('the wheel and swipes on the canvas add up for the scene; free roam swallows them and toggles the mode', async ({ page }, info) => {
    await enterStub(page);
    await tour(page, 'stage');
    await drain(page);
    const take = () => page.evaluate(() => window.museumBridge!.scrollDelta());
    await take();
    const free = page.getByRole('button', { name: 'Free roam' });
    await expect(free).toHaveAttribute('aria-pressed', 'false');
    const box = (await page.locator('canvas').boundingBox())!;
    if (info.project.name === 'chromium') {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
      await page.mouse.wheel(0, 120);
      await expect.poll(take).toBeGreaterThanOrEqual(120);
      await page.mouse.wheel(0, -50);
      await expect.poll(take).toBeLessThan(0);
    } else {
      const cdp = await page.context().newCDPSession(page);
      const x = Math.round(box.x + box.width / 2);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 500, id: 1 }] });
      for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 500 - i * 30, id: 1 }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      /* A finger moving up scrolls on, like a page: at least the 180 px it travelled less the axis slop. */
      expect(await take()).toBeGreaterThan(150);
    }
    await free.click();
    await expect(free).toHaveAttribute('aria-pressed', 'true');
    expect(await drain(page)).toEqual(['mode:free']);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(300);
    expect(await take()).toBe(0);
    await free.click();
    expect(await drain(page)).toEqual(['mode:scroll']);
  });

  test('the stage hold shows a scroll hint and the Free roam toggle beside Browse projects', async ({ page }, info) => {
    await enterStub(page);
    await tour(page, 'stage');
    await expect(page.getByText(info.project.name === 'chromium' ? 'Scroll' : 'Swipe up', { exact: true })).toBeVisible();
    const browse = (await page.getByRole('button', { name: 'Browse projects' }).boundingBox())!;
    const free = (await page.getByRole('button', { name: 'Free roam' }).boundingBox())!;
    expect(Math.abs(free.y - browse.y)).toBeLessThan(2);
    expect(free.x).toBeGreaterThan(browse.x + browse.width);
    await page.screenshot({ path: join(FRAMES, `${info.project.name}-stage-controls.png`) });
    /* Browsing, the toggle joins the icon bar. */
    await tour(page, 'paused');
    await expect(page.getByRole('navigation', { name: NAV }).getByRole('button', { name: 'Free roam' })).toBeVisible();
  });

  test('the scene opens on the build: the first drop lands about 8.5 s after the reveal', async ({ page }) => {
    await enterStub(page);
    const { now, drop, loop } = await page.evaluate(() => {
      const b = window.museumBridge!;
      const cues = JSON.parse(b.songCues()) as { bpm: number; loopSeconds: number; sections: { name: string; from: number }[] };
      const i = cues.sections.findIndex((x, k) => x.name === 'drop' && cues.sections[k - 1]?.name === 'break');
      return { now: b.time(), drop: (cues.sections[i].from * 240) / cues.bpm, loop: cues.loopSeconds };
    });
    /* Time to the drop, from the moment the canvas finished fading in (it may have taken a second or two). */
    const until = (((drop - now) % loop) + loop) % loop;
    expect(until).toBeGreaterThan(4);
    expect(until).toBeLessThanOrEqual(8.6);
  });

  test('the menu ends with a link back to the homepage, which lets go of the pointer', async ({ page }) => {
    await enterStub(page);
    await tour(page, 'touring');
    await focus(page, 'scrandle');
    await page.getByRole('button', { name: 'Project menu' }).click();
    const back = page.getByRole('dialog', { name: 'Projects' }).getByRole('link', { name: 'Back to the homepage' });
    await expect(back).toHaveAttribute('href', '/');
    await back.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('benadams.dev');
  });
});
