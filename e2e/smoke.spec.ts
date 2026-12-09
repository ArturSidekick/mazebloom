import { expect, test } from '@playwright/test'

test('the page boots without errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1')
  await expect(page.locator('#field')).toBeVisible()
  expect(errors).toEqual([])
})
