'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Serve a production build with npm run preview. This checks the real UI with
// fixture responses; it does not sign in, launch a Task, or touch saved data.
async function run() {
    const browser = await chromium.launch({
        headless: true,
        executablePath: process.env.FIGRANIUM_TEST_CHROMIUM || undefined,
        args: ['--no-sandbox'],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
        await page.route('**/api/**', async route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/api/auth/me') {
                return route.fulfill({ json: { authenticated: true, user: {
                    id: 'fixture', name: 'Release Test', email: 'fixture@example.test',
                } } });
            }
            if (path === '/api/tasks') {
                if (run.failTasks && route.request().method() === 'GET') {
                    return route.fulfill({ status: 503, json: { error: 'TEST_UNAVAILABLE' } });
                }
                return route.fulfill({ json: [{
                    id: 'fixture-task', name: 'Fixture Task', mode: 'agent', url: 'https://example.test/',
                    actions: [], variables: {}, last_opened: 1, wait: 0,
                }] });
            }
            if (path.endsWith('/cookie-states')) return route.fulfill({ json: [] });
            if (path === '/api/executions') return route.fulfill({ json: { executions: [] } });
            return route.fulfill({ json: {} });
        });
        run.failTasks = true;
        await page.goto(process.env.FIGRANIUM_UI_TEST_URL || 'http://127.0.0.1:4189/');
        await page.getByRole('heading', { name: 'Unable to load Tasks' }).waitFor();
        run.failTasks = false;
        await page.getByRole('button', { name: 'Try again' }).click();
        await page.getByRole('heading', { name: 'Overview' }).waitFor();
        await page.keyboard.press('/');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Search Tasks');
        await page.getByRole('textbox', { name: 'Search Tasks' }).fill('not present');
        await page.getByText('No matching Tasks').waitFor();
        await page.getByRole('button', { name: 'Clear search', exact: true }).last().click();

        const toggle = page.getByRole('button', { name: 'More task creation options' });
        await toggle.focus();
        await page.keyboard.press('ArrowUp');
        const focused = () => page.evaluate(() => document.activeElement.textContent.trim());
        assert.match(await focused(), /Create from a template/);
        await page.keyboard.press('ArrowDown');
        assert.match(await focused(), /Start from scratch/);
        await page.keyboard.press('Escape');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        assert.equal(await toggle.evaluate(el => el === document.activeElement), true);

        await page.getByRole('button', { name: 'Create Task', exact: true }).click();
        const settings = page.getByRole('button', { name: 'Open Task Settings' });
        const configure = page.getByRole('button', { name: 'Configure On Execution triggers and start settings' });
        await configure.waitFor();
        assert.equal(await configure.locator('button').count(), 0);
        await configure.press('Enter');
        const config = page.getByRole('dialog', { name: 'On Execution' });
        await config.waitFor();
        if (process.env.FIGRANIUM_UI_SCREENSHOT) await page.screenshot({ path: process.env.FIGRANIUM_UI_SCREENSHOT });
        await config.getByRole('button', { name: 'Close', exact: true }).click();
        await settings.press('Space');
        await page.getByRole('dialog', { name: 'Task Settings' }).waitFor();
        assert.equal(await config.count(), 0, 'Task Settings must not also open the execution dialog');
    } finally {
        await browser.close();
    }
}

run().then(
    () => console.log('Release UI checks passed in Chromium.'),
    error => { console.error(error); process.exitCode = 1; }
);
