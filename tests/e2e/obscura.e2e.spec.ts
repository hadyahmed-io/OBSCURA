import { expect, test, type Page } from '@playwright/test';

test.describe('Working on a case from start to finish', () => {
  const suffix = Date.now().toString(36);
  const email = `e2e-${suffix}@obscura.local`;
  const password = 'obscura-e2e-passphrase-2026';
  const caseTitle = `Corridor check ${suffix}`;
  const theory = 'Someone else signed in Zurich';
  let caseId = '';

  const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' });

  test('account, evidence, person, events, conflict, theory, search, report and backup', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.waitForURL('**/auth');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText(/your name must be at least 2 characters/i)).toBeVisible();
    await page.locator('#auth-name').fill('E2E Tester');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Start with a case' })).toBeVisible();

    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    // A case
    await nav(page).getByRole('link', { name: 'Cases' }).click();
    await page.getByRole('main').getByRole('button', { name: 'New case' }).first().click();
    const caseForm = page.getByRole('dialog', { name: 'New case' });
    await caseForm.getByLabel('Name').fill(caseTitle);
    await caseForm.getByRole('button', { name: 'Create case' }).click();
    await page.waitForURL(/\/investigations\/[0-9a-f-]+$/);
    caseId = page.url().split('/').pop()!;
    await expect(page.getByRole('heading', { name: caseTitle, level: 1 })).toBeVisible();

    // Evidence, and a check that the stored file is still the one that was added
    await nav(page).getByRole('link', { name: 'Evidence' }).click();
    await page.getByRole('button', { name: 'Add evidence' }).first().click();
    const upload = page.getByRole('dialog', { name: 'Add evidence' });
    await upload.locator('input[type="file"]').setInputFiles({
      name: 'corridor-manifest.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('MV Borealis docked at Rotterdam Pier 2 with container E2E-9001.\n'),
    });
    await upload.getByRole('button', { name: 'Add evidence' }).click();
    await expect(upload).toBeHidden();
    await expect(page.getByText('corridor-manifest.txt').first()).toBeVisible();

    // A person
    await nav(page).getByRole('link', { name: 'People and things' }).click();
    await page.getByRole('button', { name: 'Add person or thing' }).first().click();
    const person = page.getByRole('dialog', { name: 'Add a person or thing' });
    await person.getByLabel('Name', { exact: true }).fill('Marcus Bell');
    await person.getByRole('button', { name: 'Add to case' }).click();
    await expect(person).toBeHidden();
    await expect(page.getByText('Marcus Bell').first()).toBeVisible();

    // Two events that put the same person in two places at once
    await nav(page).getByRole('link', { name: 'Timeline' }).click();
    for (const ev of [
      { title: 'Dock check-in', place: 'Rotterdam Pier 2', from: '2026-10-10 09:00', to: '2026-10-10 11:00' },
      { title: 'Bank signing', place: 'Zurich vault', from: '2026-10-10 09:30', to: '2026-10-10 10:45' },
    ]) {
      await page.getByRole('button', { name: 'Add event' }).first().click();
      const form = page.getByRole('dialog', { name: 'Add an event' });
      await form.getByLabel('What happened').fill(ev.title);
      await form.getByLabel('Started').fill(ev.from);
      await form.getByLabel('Ended').fill(ev.to);
      await form.getByLabel('Place').fill(ev.place);
      await form.getByText('Marcus Bell').click();
      await form.getByRole('button', { name: 'Add event' }).click();
      await expect(form).toBeHidden();
      await expect(page.getByText(ev.title).first()).toBeVisible();
    }

    // The conflict is found, explained and settled
    await nav(page).getByRole('link', { name: 'Conflicts' }).click();
    await page.getByRole('button', { name: 'Check for conflicts' }).first().click();
    await page.getByRole('main').getByRole('button', { name: /Marcus Bell/ }).first().click();
    await page.getByLabel('Why').fill('The signature was not his.');
    await page.getByRole('radio', { name: 'Real conflict' }).click();
    await page.getByRole('button', { name: 'Save decision' }).click();
    await page.getByRole('tab', { name: /Settled \(1\)/ }).click();
    await expect(page.getByText(/Marcus Bell/).first()).toBeVisible();

    // A theory
    await nav(page).getByRole('link', { name: 'Theories' }).click();
    await page.getByRole('button', { name: 'Add theory' }).first().click();
    const form = page.getByRole('dialog', { name: 'Add a theory' });
    await form.getByLabel('The theory in one sentence').fill(theory);
    await form.getByRole('button', { name: 'Add theory' }).click();
    await expect(form).toBeHidden();
    await expect(page.getByText(theory).first()).toBeVisible();

    // Search finds text inside the file and opens the evidence
    await nav(page).getByRole('link', { name: 'Search' }).click();
    await page.getByRole('combobox', { name: 'Search all cases' }).fill('E2E-9001');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('main').getByRole('link', { name: /corridor-manifest/ }).first().click();
    await page.waitForURL(/evidenceId=/);

    // The report, on screen and as files
    await nav(page).getByRole('link', { name: 'Report' }).click();
    const report = page.getByRole('article', { name: 'Report' });
    await expect(report.getByText('EV-001 corridor-manifest.txt')).toBeVisible();
    await expect(report.getByText(theory).first()).toBeVisible();
    await expect(report.getByText('The signature was not his.')).toBeVisible();
    await page.getByText('Theories', { exact: true }).last().click();

    const pdf = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
    const json = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download data' }).click();
    expect((await json).suggestedFilename()).toMatch(/\.json$/);

    // A backup comes back as a second case, with the decision still made
    const backup = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download backup' }).click();
    await page.getByLabel('Backup file').setInputFiles(await (await backup).path());
    await page.waitForURL((url) => /\/investigations\/[0-9a-f-]+$/.test(url.pathname));
    expect(page.url()).not.toContain(caseId);
    await nav(page).getByRole('link', { name: 'Conflicts' }).click();
    await expect(page.getByRole('tab', { name: /Settled \(1\)/ })).toBeVisible();

    await page.goto('/activity');
    await expect(page.getByRole('heading', { name: 'Activity', level: 1 })).toBeVisible();

    // Every control is the app's own, so it looks and works the same in every browser.
    expect(await page.locator('select, input[type="range"]').count()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('the example case has a tour, and starting it over leaves other cases alone', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const ownCase = `My own case ${suffix}`;
    const account = { email: `tour-${suffix}@obscura.local`, password };
    const registered = await page.request.post('/api/v1/auth/register', {
      data: { ...account, displayName: 'E2E Tour' },
    });
    const { csrfToken } = (await registered.json()) as { csrfToken: string };
    await page.request.post('/api/v1/investigations', {
      data: { title: ownCase },
      headers: { 'x-csrf-token': csrfToken },
    });
    await page.context().clearCookies();

    await page.goto('/auth');
    await page.locator('#auth-email').fill(account.email);
    await page.locator('#auth-password').fill(account.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/');

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Take the tour' }).click();
    await page.waitForURL(/\/investigations\/[0-9a-f-]+/);
    const tour = page.getByLabel('Tour of the example case');
    await expect(tour.getByText('Step 1 of 8')).toBeVisible();

    await tour.getByRole('button', { name: 'Next' }).click();
    await page.waitForURL(/\/evidence\?investigationId=/);
    await expect(nav(page).getByRole('link', { name: /Evidence\s*22/ })).toBeVisible();
    await tour.getByRole('button', { name: 'Next' }).click();
    await page.waitForURL(/\/entities\?investigationId=/);
    await expect(nav(page).getByRole('link', { name: /People and things\s*14/ })).toBeVisible();

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Start example over' }).click();
    const confirm = page.getByRole('dialog', { name: 'Start the example over?' });
    await confirm.getByRole('button', { name: /start over/i }).click();
    await expect(confirm).toBeHidden();

    await page.goto('/investigations');
    await expect(page.getByText(ownCase).first()).toBeVisible();
    await expect(page.getByText(/Operation Glass Harbor/).first()).toBeVisible();
  });
});
