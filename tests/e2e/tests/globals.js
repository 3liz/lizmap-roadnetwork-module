// @ts-check
import { expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

/** Repository of the test projects, created by make import-test-data */
export const REPOSITORY = 'tests';

/** Project with all the project variables of the module */
export const PROJECT = 'road_network_tests';

/**
 * Get the path of the file storing the authentication of a user.
 * @param {string} login The login of the user
 * @returns {string} The path of the file
 */
export function authFile(login) {
    return path.join(DIRECTORY, '..', '.auth', `${login}.json`);
}

/**
 * Authenticate a user in Lizmap, and store the cookies of the session.
 *
 * The password of the test users is their login.
 * @param {import('@playwright/test').Page} page The page
 * @param {string} login The login of the user
 * @param {boolean} store True to store the cookies in the file of the user, see authFile
 */
export async function authenticate(page, login, store = true) {
    await page.goto('admin.php/auth/login');
    await page.locator('input[name="auth_login"]').fill(login);
    await page.locator('input[name="auth_password"]').fill(login);
    await Promise.all([
        page.waitForURL(url => !url.pathname.includes('auth/login')),
        page.locator('input[name="auth_password"]').press('Enter'),
    ]);
    if (store) {
        await page.context().storageState({ path: authFile(login) });
    }
}

/**
 * Open the map of a test project, and wait for Lizmap and the script of the module.
 *
 * The mini-dock of the module is opened by the script once the list of roads is loaded.
 * @param {import('@playwright/test').Page} page The page
 * @param {string} project The name of the project
 */
export async function openMap(page, project = PROJECT) {
    await page.goto(`index.php/view/map?repository=${REPOSITORY}&project=${project}`);
    await page.waitForFunction(() => window.lizMap && window.lizMap.mainLizmap && window.lizMap.mainLizmap.map);
    await expect(page.locator('#mapmenu li.road_network')).toHaveClass(/active/);
}

/**
 * Get the scale denominator of the map.
 * @param {import('@playwright/test').Page} page The page
 * @returns {Promise<number>} The rounded scale denominator
 */
export async function mapScale(page) {
    return page.evaluate(() => Math.round(window.lizMap.mainLizmap.state.map.scaleDenominator));
}

/**
 * Get the scale of the map closest to a given scale, among the resolutions of the map view.
 *
 * It uses the same calculation as the function zoomToPoint of the script.
 * @param {import('@playwright/test').Page} page The page
 * @param {number} scale The wanted scale denominator
 * @returns {Promise<number>} The rounded closest scale denominator
 */
export async function closestMapScale(page, scale) {
    return page.evaluate(wanted => {
        const view = window.lizMap.mainLizmap.map.getView();
        const ratio = window.lizMap.mainLizmap.state.map.scaleDenominator / view.getResolution();
        const scales = view.getResolutions().map(resolution => resolution * ratio);
        const closest = scales.reduce((best, value) => Math.abs(value - wanted) < Math.abs(best - wanted) ? value : best);
        return Math.round(closest);
    }, scale);
}

/**
 * Wait for a response of the web service of the module.
 * @param {import('@playwright/test').Page} page The page
 * @param {string} method The method of the service, for example references
 * @returns {Promise<import('@playwright/test').Response>} The response
 */
export function waitForService(page, method) {
    return page.waitForResponse(response => response.url().includes(`/roadnetwork/service/${method}?`));
}

/**
 * Fill the references of the mini-dock form, and center the map on them.
 * @param {import('@playwright/test').Page} page The page
 * @param {object} references The references
 * @param {string} references.road The road code
 * @param {number} references.marker The marker code
 * @param {number} references.abscissa The abscissa, in meters
 * @param {number} references.offset The offset, in meters
 * @param {string} references.side The side: left or right
 */
export async function centerOnReferences(page, { road, marker, abscissa, offset = 0, side = 'left' }) {
    await page.locator('#rd_road_code').fill(road);
    await page.locator('#rd_marker_code').fill(String(marker));
    await page.locator('#rd_abscissa').fill(String(abscissa));
    await page.locator('#rd_offset').fill(String(offset));
    await page.locator('#rd_side').selectOption(side);
    const response = waitForService(page, 'point');
    await page.locator('#rd_button_center_from_form_references').click();
    await response;
}
