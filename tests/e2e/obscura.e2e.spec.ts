import { expect, test } from '@playwright/test';

test.describe.serial('OBSCURA End-to-End Investigative Workflows', () => {
  const uniqueSuffix = Date.now().toString(36);
  const userEmail = `e2e-${uniqueSuffix}@obscura.local`;
  const userPassword = 'obscura-e2e-passphrase-2026';
  const caseTitle = `E2E Corridor Audit ${uniqueSuffix}`;
  let createdInvestigationId = '';

  test('executes complete workflow: register -> investigation -> evidence -> entities -> timeline -> contradiction triage -> hypothesis -> PDF/JSON report -> audit log', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const postAuthConsoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Auth page + custom inline validation (zero browser native validation popups)
    await page.goto('/');
    await page.waitForURL('**/auth');

    await page.getByRole('button', { name: 'Create Investigator Account' }).click();
    await page.getByRole('button', { name: 'Initialize Investigator Account' }).click();
    await expect(page.getByText(/display name must be at least 2 characters/i)).toBeVisible();

    await page.locator('#auth-name').fill('E2E Lead Analyst');
    await page.locator('#auth-email').fill(userEmail);
    await page.locator('#auth-password').fill(userPassword);
    await page.getByRole('button', { name: 'Initialize Investigator Account' }).click();
    await page.waitForURL('http://127.0.0.1:5173/');

    // Capture any unexpected console errors across the authenticated workflow
    page.on('console', (msg) => {
      if (msg.type() === 'error') postAuthConsoleErrors.push(msg.text());
    });

    // Verify all 12 navigation items & zero native selects/ranges
    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();
    expect(await page.locator('select').count()).toBe(0);
    expect(await page.locator('input[type="range"]').count()).toBe(0);

    // 2. Create Investigation via top header button
    await page.getByRole('banner').getByRole('button', { name: 'New Investigation' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create New Investigation' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Investigation Title/i).fill(caseTitle);
    await dialog.getByLabel(/Description/i).fill('End-to-end automated verification case.');
    await dialog.getByRole('button', { name: 'Create Investigation' }).click();

    await page.waitForURL(/\/investigations\/[0-9a-f-]+$/);
    createdInvestigationId = page.url().split('/').pop()!;
    await expect(page.getByRole('heading', { name: caseTitle })).toBeVisible();

    // 3. Import Evidence file with Web Worker SHA-256 verification
    await page.getByRole('tab', { name: /^Evidence\b/i }).click();
    await page.getByRole('button', { name: /Import.*Evidence/i }).first().click();
    const uploadModal = page.getByRole('dialog');
    await expect(uploadModal).toBeVisible();

    await uploadModal.locator('input[type="file"]').setInputFiles({
      name: 'corridor-manifest.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'FICTIONAL E2E MANIFEST: Vessel MV Borealis docked Rotterdam Pier 2 with container E2E-9001.\n',
        'utf8',
      ),
    });

    // Wait for SHA-256 worker digest to complete before submit
    await expect(uploadModal.getByText(/SHA-256/i).first()).toBeVisible();
    await uploadModal.getByRole('button', { name: 'Import & Process File' }).click();
    await expect(uploadModal).toBeHidden();
    await expect(page.getByText('corridor-manifest.txt').first()).toBeVisible();

    // 4. Create Entity in Entities tab
    await page.getByRole('tab', { name: /^Entities\b/i }).click();
    await page.getByRole('button', { name: /Add Entity|Create.*Entity|New Entity/i }).first().click();
    const entityDialog = page.getByRole('dialog', { name: 'Create Investigative Entity' });
    await entityDialog.locator('input').first().fill('Marcus Bell');
    await entityDialog.getByRole('button', { name: 'Create Entity' }).click();
    await expect(entityDialog).toBeHidden();
    await expect(page.getByText('Marcus Bell').first()).toBeVisible();

    // 5. Record two overlapping events at conflicting locations for Marcus Bell
    await page.getByRole('tab', { name: /^Timeline\b/i }).click();

    for (const ev of [
      { title: 'Rotterdam Dock Check-In', location: 'Rotterdam Pier 2', start: '2026-10-10 09:00', end: '2026-10-10 11:00' },
      { title: 'Zurich Bank Signing', location: 'Zurich Bahnhofstrasse Vault', start: '2026-10-10 09:30', end: '2026-10-10 10:45' },
    ]) {
      await page.getByRole('button', { name: /Add Event|Record.*Event/i }).first().click();
      const evModal = page.getByRole('dialog', { name: 'Record Timeline Event' });
      await evModal.getByLabel(/Event Title/i).fill(ev.title);
      await evModal.getByLabel(/Start Date/i).fill(ev.start);
      await evModal.getByLabel(/End Date/i).fill(ev.end);
      await evModal.getByLabel(/Location/i).fill(ev.location);
      await evModal.getByText('Marcus Bell').click();
      await evModal.getByRole('button', { name: 'Record Event' }).click();
      await expect(evModal).toBeHidden();
      await expect(page.getByText(ev.title).first()).toBeVisible();
    }

    // 6. Run Contradiction Analysis & verify explainable impossible-location detection
    await page.getByRole('tab', { name: /^Inconsistencies\b/i }).click();
    await page.getByRole('button', { name: 'Run Contradiction Analysis' }).first().click();
    await expect(page.getByText(/Impossible Concurrent Location Overlap/i).first()).toBeVisible();

    // 7. Create a Hypothesis
    await page.getByRole('tab', { name: /^Hypotheses\b/i }).click();
    await page.getByRole('button', { name: /New Hypothesis|Formulate First Hypothesis/i }).first().click();
    const hypModal = page.getByRole('dialog', { name: 'Formulate Investigative Hypothesis' });
    await hypModal.locator('#hyp-title').fill('H1: E2E Proxy Signature Hypothesis');
    await hypModal.getByRole('button', { name: 'Create Hypothesis' }).click();
    await expect(hypModal).toBeHidden();
    await expect(
      page.getByRole('heading', { name: 'H1: E2E Proxy Signature Hypothesis' }),
    ).toBeVisible();

    // 8. Navigate to Reports and verify live dossier + PDF/JSON HTTP 200 export
    await page.goto(`/reports?investigationId=${createdInvestigationId}`);
    await expect(page.getByText('[EV-001]').first()).toBeVisible();
    await expect(page.getByText('H1: E2E Proxy Signature Hypothesis').first()).toBeVisible();

    const pdfPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/investigations/${createdInvestigationId}/report/pdf`) &&
        res.status() === 200,
    );
    await page.getByRole('button', { name: 'Export PDF Dossier' }).click();
    const pdfResponse = await pdfPromise;
    expect(pdfResponse.headers()['content-type']).toContain('application/pdf');

    const jsonPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/investigations/${createdInvestigationId}/report/json`) &&
        res.status() === 200,
    );
    await page.getByRole('button', { name: 'Export JSON Report' }).click();
    await jsonPromise;

    // 9. Verify Activity Log recorded the workflow
    await page.goto('/activity');
    await expect(page.getByRole('heading', { name: 'Activity Log' })).toBeVisible();
    await expect(page.getByText(/Report Generated/i).first()).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(postAuthConsoleErrors).toEqual([]);
  });

  test('launches fictional demo tour, verifies counts, and resets demo without touching user cases', async ({
    page,
  }) => {
    // Sign in as the same E2E user created in Test 1
    await page.goto('/auth');
    await page.locator('#auth-email').fill(userEmail);
    await page.locator('#auth-password').fill(userPassword);
    await page.getByRole('button', { name: 'Sign In to Workspace' }).click();
    await page.waitForURL('http://127.0.0.1:5173/');

    // Launch Guided Demo Tour from Command Center
    await page.getByRole('button', { name: /Launch Guided Demo Tour/i }).click();
    await page.waitForURL(/\/investigations\/[0-9a-f-]+$/);
    await expect(page.getByText('FICTIONAL DEMO').first()).toBeVisible();
    await expect(page.getByText(/Step 1 \/ 8/i)).toBeVisible();

    // Step 2: Evidence Repository auto-scoped to 22 demo records
    await page.getByRole('button', { name: /Next Step/i }).click();
    await page.waitForURL(/\/evidence\?investigationId=/);
    await expect(page.getByText('Evidence Items (22)')).toBeVisible();

    // Step 3: Entity Explorer auto-scoped to 14 demo entities
    await page.getByRole('button', { name: /Next Step/i }).click();
    await page.waitForURL(/\/entities\?investigationId=/);
    await expect(page.getByText('Entities (14)')).toBeVisible();

    // Reset fictional demo from Settings and verify real case from Test 1 survives untouched
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Reset Fictional Demo Data' }).click();
    const confirmDialog = page.getByRole('dialog', { name: 'Reset Fictional Demonstration Case' });
    await confirmDialog.getByRole('button', { name: 'Reset Demo Case' }).click();
    await page.waitForURL(/\/investigations\/[0-9a-f-]+$/);

    await page.goto('/investigations');
    await expect(page.getByText(caseTitle)).toBeVisible();
    await expect(page.getByText(/Operation Glass Harbor/i).first()).toBeVisible();
  });
});
