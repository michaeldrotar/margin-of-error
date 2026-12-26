import { test, expect, devices } from '@playwright/test';

const { defaultBrowserType, ...phone } = devices['iPhone 13'];

test('the sounds and the music can be heard and do not distort', async ({ page }) => {
  await page.goto('/');
  const { sounds, songs } = await page.evaluate(async () => {
    const { MUSIC, SOUNDS } = await import('/src/soundtrack.js'), rate = 32000;
    const peak = samples => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    const sounds = await Promise.all(Object.keys(SOUNDS).map(async name => {
      const context = new OfflineAudioContext(1, rate, rate);
      SOUNDS[name](context, context.destination, 0, 1);
      const samples = (await context.startRendering()).getChannelData(0);
      return { name, peak: peak(samples), end: samples.findLastIndex(v => Math.abs(v) > .01) / rate };
    }));
    const songs = await Promise.all(Object.values(MUSIC).map(async ({ name, render }) => {
      const loop = await render(rate);
      return { name, peak: peak(loop.getChannelData(0)), seconds: loop.duration };
    }));
    return { sounds, songs };
  });
  for (const { name, peak, end } of sounds) {
    expect(peak, name).toBeGreaterThan(.1);
    expect(peak, name).toBeLessThan(1);
    expect(end, name).toBeLessThan(.6);
  }
  for (const { name, peak, seconds } of songs) {
    expect(peak, name).toBeGreaterThan(.1);
    expect(peak, name).toBeLessThan(1);
    expect(seconds, name).toBeGreaterThan(20);
  }
});

test('a page plays the song its maker picked', async ({ page }) => {
  // Notes the name of each song that starts to loop, going by its length.
  await page.addInitScript(() => {
    window.loops = [];
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext && this.buffer.duration > 20) window.loops.push(Math.round(this.buffer.duration));
      return start.apply(this, args);
    };
  });
  const loops = () => page.evaluate(() => window.loops);
  await page.goto('/editor');
  const music = page.getByRole('combobox', { name: 'Page music' }), play = page.getByRole('button', { name: /Play test/ });
  await expect(music.locator('option:checked')).toHaveText('Tiptoe');
  await play.click();
  await expect.poll(loops).toEqual([53]);
  await page.getByRole('button', { name: /Edit/ }).first().click();
  await music.selectOption('Wind-up waltz');
  await page.reload();
  await expect(music.locator('option:checked')).toHaveText('Wind-up waltz');
  await play.click();
  await expect.poll(loops).toEqual([46]);
});

test('sound only plays while its controls are in reach', async ({ page }) => {
  await page.addInitScript(() => {
    window.audio = [];
    const Context = window.AudioContext;
    window.AudioContext = class extends Context { constructor(...args) { super(...args); window.audio.push(this); } };
  });
  const playing = () => page.evaluate(() => window.audio.some(({ state }) => state === 'running')), mute = page.getByRole('button', { name: 'Mute music' });
  // This window is shorter than the level.
  await page.setViewportSize({ width: 1360, height: 500 });
  await page.goto('/play/mind-the-margin');
  await page.keyboard.press('Space');
  await expect.poll(playing).toBe(true);
  await page.mouse.move(600, 400); await page.mouse.wheel(0, 2000);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(mute).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect.poll(playing, 'the dialog covers the controls').toBe(false);
  await page.keyboard.press('Escape');
  await expect.poll(playing).toBe(true);
  await mute.click();
});

test.describe('on a phone', () => {
  test.use(phone);

  test('a player sets or mutes the music and the effects apart, and the browser remembers', async ({ page }) => {
    // Counts what starts playing out loud, and leaves out what is only being prepared.
    await page.addInitScript(() => {
      window.heard = 0;
      for (const { prototype } of [AudioScheduledSourceNode, AudioBufferSourceNode]) {
        const { start } = prototype;
        prototype.start = function (...args) { if (this.context instanceof AudioContext) window.heard++; return start.apply(this, args); };
      }
    });
    const heard = () => page.evaluate(() => window.heard);
    const jump = async () => { await page.keyboard.press('Space', { delay: 60 }); await page.waitForTimeout(700); };
    const button = name => page.getByRole('button', { name }), slider = name => page.getByRole('slider', { name });
    const music = slider('Music volume'), effects = slider('Sound effects volume');
    await page.goto('/play/mind-the-margin');
    for (const control of [music, effects]) await expect(control).toBeInViewport({ ratio: 1 });
    await expect.poll(heard, 'the music starts').toBe(1);
    await jump();
    expect(await heard()).toBeGreaterThan(1);

    await effects.fill('30');
    await button('Mute sound effects').tap();
    await expect(effects).toHaveValue('0');
    await expect(music).not.toHaveValue('0');
    const before = await heard();
    await jump();
    expect(await heard()).toBe(before);

    await button('Mute music').tap();
    await page.reload();
    await jump();
    expect(await heard()).toBe(0);
    await button('Turn sound effects on').tap();
    await expect(effects).toHaveValue('30');
    await jump();
    const withoutMusic = await heard();
    expect(withoutMusic).toBeGreaterThan(0);
    await button('Turn music on').tap();
    await expect.poll(heard, 'the music starts').toBe(withoutMusic + 1);
  });
});
