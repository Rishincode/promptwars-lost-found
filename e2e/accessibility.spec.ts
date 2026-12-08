import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
}

test('reporting controls stay editable at mobile width and the skip link moves focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await expect(
    page.getByText('Live reporting is unavailable.', { exact: false }).first(),
  ).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to main content' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page
    .getByRole('textbox', { name: 'Description' })
    .fill('Sample navy backpack');
  await page.getByRole('radio', { name: /Found item/ }).check();
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue(
    'Sample navy backpack',
  );
  await expect(page.getByLabel('Private detail 1')).toBeEditable();
  await expect(page.getByLabel('Private detail 2')).toBeEditable();
  await expect(page.getByLabel('Confirmed absent feature')).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Submit found report' }),
  ).toBeDisabled();
  await expect(page.getByLabel('Photo')).toBeEnabled();
  const retry = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/config',
  );
  await page.getByRole('button', { name: 'Check reporting again' }).click();
  expect((await retry).status()).toBe(503);
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue(
    'Sample navy backpack',
  );
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
  await expectAccessible(page);
});

test('keyboard users can complete and close the sample case', async ({
  page,
}) => {
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Run demo case' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const demo = page.getByRole('dialog', { name: 'Demo case' });
  await expect(demo.getByText('Sample data')).toBeVisible();
  await expect(demo.getByRole('button', { name: 'Close demo' })).toBeFocused();
  const verify = demo.getByRole('button', { name: 'Verify ownership' });
  await verify.focus();
  await page.keyboard.press('Enter');
  await expect(
    demo.getByRole('heading', { name: 'Ownership verification' }),
  ).toBeFocused();
  await expectAccessible(page);

  await demo.getByLabel('What initials are on the bag’s inner tag?').fill('MK');
  await demo.getByRole('checkbox', { name: 'Not present' }).nth(1).check();
  await expect(
    demo.getByLabel('Describe the combination lock on the bag.'),
  ).toBeDisabled();
  await demo
    .getByLabel('What small object is in the front pocket?')
    .fill('an orange keyring');
  await demo.getByRole('button', { name: 'Submit answers' }).press('Enter');
  await expect(
    demo.getByRole('heading', { name: 'Awaiting handover' }),
  ).toBeFocused();
  const code = await demo.getByLabel('Handover code').innerText();
  await demo.getByRole('radio', { name: 'Finder' }).check();
  await expect(demo.getByLabel('Handover code', { exact: true })).toHaveCount(
    0,
  );
  await demo.getByLabel('Claimant’s handover code').fill(code);
  await demo.getByRole('button', { name: 'Mark item returned' }).press('Enter');
  await expect(
    demo.getByRole('heading', { name: 'Item returned' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(demo).toBeHidden();
  await expect(page.getByRole('button', { name: 'Resume demo' })).toBeFocused();
});

test('the administrator page has an accessible locked state', async ({
  page,
}) => {
  await page.goto('/admin');
  await expect(
    page.getByRole('heading', { name: 'Manual review' }),
  ).toBeVisible();
  await expect(page.getByLabel('Administrator PIN')).toBeVisible();
  await expectAccessible(page);
});

test('wrong handover code links error to the input and failed verification reaches manual review', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Run demo case' }).click();
  const demo = page.getByRole('dialog', { name: 'Demo case' });
  await demo.getByRole('button', { name: 'Verify ownership' }).click();

  await demo.getByLabel('What initials are on the bag’s inner tag?').fill('MK');
  await demo.getByRole('checkbox', { name: 'Not present' }).nth(1).check();
  await demo
    .getByLabel('What small object is in the front pocket?')
    .fill('an orange keyring');
  await demo.getByRole('button', { name: 'Submit answers' }).click();

  const code = await demo.getByLabel('Handover code').innerText();
  const wrong = code === '000000' ? '000001' : '000000';
  await demo.getByRole('radio', { name: 'Finder' }).check();
  const codeInput = demo.getByLabel('Claimant’s handover code');
  await codeInput.fill(wrong);
  await demo.getByRole('button', { name: 'Mark item returned' }).click();
  await expect(demo.getByRole('alert')).toContainText('did not match');
  await expect(codeInput).toHaveAttribute('aria-invalid', 'true');
  const describedBy = await codeInput.getAttribute('aria-describedby');
  expect(describedBy).toBeTruthy();
  await expect(page.locator(`#${describedBy}`)).toContainText('did not match');
  await expectAccessible(page);

  await demo.getByRole('button', { name: 'Run another demo case' }).click();
  await demo.getByRole('button', { name: 'Verify ownership' }).click();
  for (const attempt of [1, 2]) {
    await demo
      .getByLabel('What initials are on the bag’s inner tag?')
      .fill(`wrong-${attempt}`);
    await demo
      .getByLabel('Describe the combination lock on the bag.')
      .fill('silver');
    await demo
      .getByLabel('What small object is in the front pocket?')
      .fill('wrong');
    await demo.getByRole('button', { name: 'Submit answers' }).click();
  }
  await expect(
    demo.getByRole('heading', { name: 'Manual review needed' }),
  ).toBeFocused();
  await expectAccessible(page);
});
