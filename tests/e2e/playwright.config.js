// @ts-check
import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests of the module, on the docker stack of tests/ with the test data:
 * see tests/README.md.
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
    testDir: './tests',
    // The map page loads the project, the layers and the list of roads
    timeout: 60000,
    expect: {
        timeout: 15000,
    },
    // The tests change the map and the database: one test at a time
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: [['list', { printSteps: true }]],
    use: {
        // URL of Lizmap, see LIZMAP_PORT in tests/Makefile
        baseURL: process.env.LIZMAP_URL || 'http://127.0.0.1:9115',
        viewport: {
            width: 1400,
            height: 900,
        },
        locale: 'en-US',
        screenshot: 'only-on-failure',
        trace: 'on-first-retry',
    },
    projects: [
        {
            name: 'setup',
            testMatch: 'auth.setup.js',
        },
        {
            name: 'chromium',
            use: {
                browserName: 'chromium',
            },
            dependencies: ['setup'],
        },
        {
            // Screenshots of the documentation of the plugin, only run by the target docs-screenshots
            name: 'screenshots',
            testDir: './screenshots',
            use: {
                browserName: 'chromium',
            },
        },
    ],
});
