// @ts-check
import { test, expect } from '@playwright/test';
import path from 'path';
import { authenticate, centerOnReferences, openMap } from '../tests/globals.js';

/**
 * Screenshots of the tools of the module for the documentation of the QGIS plugin road network,
 * in English and in French, see the target docs-screenshots of tests/Makefile.
 * They are written in the directory DOCS_MEDIA_DIR, with the suffix .fr for French,
 * as JPEG images: the aerial images of the map make heavy PNG files.
 */
const OUTPUT = process.env.DOCS_MEDIA_DIR;

// Quality of the JPEG images
const QUALITY = 85;

// Area of the map page with the map around its center and the mini-dock, in the viewport of 1400 x 900 px,
// without the left dock opened by the popup of the clicked point
const MAP_CLIP = { x: 510, y: 75, width: 890, height: 600 };

/**
 * Wait for the map images, then remove the messages displayed at the top of the map.
 * @param {import('@playwright/test').Page} page The page
 */
async function waitForMap(page) {
    await page.waitForLoadState('networkidle').catch(() => {});
    // Event rendercomplete of OpenLayers: all the tiles are loaded, or 20 s at most
    await page.evaluate(() => new Promise(resolve => {
        const map = window.lizMap.mainLizmap.map;
        map.once('rendercomplete', () => resolve(true));
        map.render();
        setTimeout(() => resolve(false), 20000);
    }));
    await page.waitForTimeout(1000);
    await page.evaluate(() => document.querySelectorAll('#message .alert').forEach(alert => alert.remove()));
}

/**
 * Open the editing form of a feature, with the form of the references opened, and zoom on the feature.
 * @param {import('@playwright/test').Page} page The page
 * @param {string} layerName The name of the layer
 * @param {string} featureId The id of the feature
 */
async function openEditingForm(page, layerName, featureId) {
    const layerId = await page.evaluate(name => window.lizMap.config.layers[name].id, layerName);
    await page.evaluate(([id, fid]) => window.lizMap.launchEdition(id, fid), [layerId, featureId]);
    await expect(page.locator('#road_network_editing_form')).toBeAttached();
    await page.locator('details.road_network_details > summary').click();
    await waitForMap(page);

    // Zoom on the feature, once Lizmap has zoomed on it, with a margin: the geometry is in the OpenLayers 2 editing layer.
    // The extent of a point is enlarged to 150 m, at least
    await page.evaluate(() => {
        const feature = window.lizMap.map.getLayersByName('editLayer')[0].features[0];
        const [xMin, yMin, xMax, yMax] = feature.geometry.getBounds().toArray();
        const margin = Math.max(0, 75 - Math.max(xMax - xMin, yMax - yMin) / 2);
        const map = window.lizMap.mainLizmap.map;
        map.getView().fit(
            [xMin - margin, yMin - margin, xMax + margin, yMax + margin],
            { size: map.getSize(), padding: [150, 150, 150, 450] }
        );
    });
    await waitForMap(page);
}

for (const language of ['en', 'fr']) {
    const suffix = language == 'fr' ? '.fr' : '';

    test.describe(`Screenshots of the documentation, ${language}`, () => {

        // New session in the language of the browser: the language is kept in the session of Lizmap
        test.use({
            storageState: { cookies: [], origins: [] },
            locale: language == 'fr' ? 'fr-FR' : 'en-US',
            viewport: { width: 1400, height: 900 },
        });

        test.skip(!OUTPUT, 'DOCS_MEDIA_DIR is not set');

        test.beforeEach(async ({ page }) => {
            await authenticate(page, 'roaduser', false);
            await openMap(page);
        });

        test('Mini-dock: references of the clicked point, and hover', async ({ page }) => {
            // Zoom on a point of the road, then click on it: the references fill the form, with the red point
            await centerOnReferences(page, { road: 'D100', marker: 1, abscissa: 100 });
            await waitForMap(page);
            const box = await page.locator('#newOlMap').boundingBox();
            if (!box) {
                throw new Error('No map');
            }
            const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            const response = page.waitForResponse(r => r.url().includes('action') && r.request().method() == 'POST');
            await page.mouse.click(center.x, center.y);
            await response;
            await expect(page.locator('#rd_road_code')).toHaveValue('D100');
            await waitForMap(page);
            await page.screenshot({ path: path.join(OUTPUT || '', `lizmap_dock_panel${suffix}.jpg`), clip: MAP_CLIP, quality: QUALITY });

            // Hover: the references of the point under the cursor, near the road D100 going to the north-east
            await page.locator('#rd_toggle_hover').check();
            await page.mouse.move(center.x + 30, center.y - 50);
            await page.mouse.move(center.x + 40, center.y - 60);
            await expect(page.locator('#rd_hover_info')).toBeVisible();
            await expect(page.locator('#rd_hover_info')).toContainText('D100');
            await waitForMap(page);
            await page.screenshot({ path: path.join(OUTPUT || '', `lizmap_dock_hover${suffix}.jpg`), clip: MAP_CLIP, quality: QUALITY });
        });

        test('Editing form: create the geometry of a point from references', async ({ page }) => {
            // Tree 1 of the demo data: D100, marker 1 + 150 m, 5 m on the left
            await openEditingForm(page, 'demo_trees', '1');
            await expect(page.locator('#rd_editing_abscissa')).toHaveValue('150');
            await page.screenshot({ path: path.join(OUTPUT || '', `lizmap_editing_point${suffix}.jpg`), quality: QUALITY });
        });

        test('Editing form: create the geometry of a line from references', async ({ page }) => {
            // Safety barrier 1 of the demo data: D100, from marker 1 + 120 m to marker 2 + 180 m, 2 m on the right
            await openEditingForm(page, 'demo_safety_barriers', '1');
            await expect(page.locator('#rd_editing_abscissa_end')).toHaveValue('180');
            await page.screenshot({
                path: path.join(OUTPUT || '', `lizmap_editing_geometry_from_references${suffix}.jpg`),
                quality: QUALITY,
            });
        });
    });
}
