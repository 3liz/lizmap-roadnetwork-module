// @ts-check
import { test as setup } from '@playwright/test';
import { authenticate } from './globals.js';

// Users of the tests, created by make import-lizmap-acl: roaduser has the right to use the tools, viewer has not
for (const login of ['roaduser', 'viewer']) {
    setup(`authenticate as ${login}`, async ({ page }) => {
        await authenticate(page, login);
    });
}
