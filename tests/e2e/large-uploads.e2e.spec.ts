import { expect, test } from '@playwright/test';

test('uploads 491 KB Arabic text file and 2 MB file cleanly through dev proxy without hanging', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (req) =>
    errors.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText}`),
  );

  const suffix = Date.now().toString(36);
  await page.goto('/auth');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.locator('#auth-name').fill('Arabic Upload Verifier');
  await page.locator('#auth-email').fill(`arabic-up-${suffix}@obscura.local`);
  await page.locator('#auth-password').fill('repro-passphrase-2026');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('http://127.0.0.1:5173/');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cases' }).click();
  await page.getByRole('main').getByRole('button', { name: 'New case' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New case' });
  await dialog.getByLabel('Name').fill(`Arabic Upload Verified ${suffix}`);
  await dialog.getByRole('button', { name: 'Create case' }).click();
  await page.waitForURL(/\/investigations\/[0-9a-f-]+$/);

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Evidence' }).click();

  // 1. Upload ~500 KB Arabic text file via UI modal
  await page.getByRole('button', { name: 'Add evidence' }).first().click();
  const uploadModal = page.getByRole('dialog');
  await expect(uploadModal).toBeVisible();

  const line =
    'تقرير أدلة تجريبي باللغة العربية - سطر اختباري للتحقق من رفع الملفات النصية العربية الكبيرة.\r\n';
  const bigArabicBuf = Buffer.from(
    line.repeat(Math.ceil(503_119 / Buffer.byteLength(line, 'utf8'))),
    'utf8',
  );

  await uploadModal.locator('input[type="file"]').setInputFiles({
    name: 'تقرير-أدلة-تجريبي.txt',
    mimeType: 'text/plain',
    buffer: bigArabicBuf,
  });

  const t0 = Date.now();
  await uploadModal.getByRole('button', { name: 'Add evidence' }).click();
  await expect(uploadModal).toBeHidden({ timeout: 10_000 });
  const elapsedMs = Date.now() - t0;
  console.log(`491 KB Arabic file upload completed in ${elapsedMs}ms`);

  // The new evidence opens by itself, with its text
  await expect(page.getByRole('heading', { name: 'تقرير-أدلة-تجريبي.txt' })).toBeVisible();

  await expect(page.getByText(/تقرير أدلة تجريبي باللغة العربية/).first()).toBeVisible();

  // 2. Upload a 2 MB file via UI modal to stress-test multi-megabyte streaming
  await page.getByRole('button', { name: 'Add evidence' }).first().click();
  await expect(uploadModal).toBeVisible();
  const twoMbBuf = Buffer.from('OBSCURA-2MB-STREAM-LINE-0123456789\n'.repeat(60_000), 'utf8');
  await uploadModal.locator('input[type="file"]').setInputFiles({
    name: 'large-2mb-telemetry.txt',
    mimeType: 'text/plain',
    buffer: twoMbBuf,
  });
  const t1 = Date.now();
  await uploadModal.getByRole('button', { name: 'Add evidence' }).click();
  await expect(uploadModal).toBeHidden({ timeout: 10_000 });
  console.log(`2 MB text file upload completed in ${Date.now() - t1}ms`);
  await expect(page.getByRole('heading', { name: 'large-2mb-telemetry.txt' })).toBeVisible();

  expect(errors).toEqual([]);
});
