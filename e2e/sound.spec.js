import { test, expect, devices } from '@playwright/test';

const { defaultBrowserType, ...phone } = devices['iPhone 13'];

test('the sounds and the music can be heard and do not distort', async ({ page }) => {
  await page.goto('/');
  const { sounds, music } = await page.evaluate(async () => {
    const { MUSIC, SOUNDS } = await import('/src/soundtrack.js'), rate = 32000;
    const peak = samples => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    const sounds = await Promise.all(Object.keys(SOUNDS).map(async name => {
      const context = new OfflineAudioContext(1, rate, rate);
      SOUNDS[name](context, context.destination, 0, 1);
      const samples = (await context.startRendering()).getChannelData(0);
      return { name, peak: peak(samples), end: samples.findLastIndex(v => Math.abs(v) > .01) / rate };
    }));
    const loop = await MUSIC.render(rate);
    return { sounds, music: { peak: peak(loop.getChannelData(0)), seconds: loop.duration } };
  });
  for (const { name, peak, end } of sounds) {
    expect(peak, name).toBeGreaterThan(.1);
    expect(peak, name).toBeLessThan(1);
    expect(end, name).toBeLessThan(.6);
  }
  expect(music.peak).toBeGreaterThan(.1);
  expect(music.peak).toBeLessThan(1);
  expect(music.seconds).toBeGreaterThan(20);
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
    await page.goto('/play');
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
