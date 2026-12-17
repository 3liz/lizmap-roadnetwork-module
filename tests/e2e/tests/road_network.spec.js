// @ts-check
import { test, expect } from '@playwright/test';
import { authenticate, authFile, centerOnReferences, closestMapScale, mapScale, openMap } from './globals.js';

// Zoom scale of the project road_network_tests, see tests/scripts/import_test_data.py
const ZOOM_SCALE = 5000;

/**
 * Check the marker codes and abscissas of the references form of the editing form.
 * @param {import('@playwright/test').Page} page The page
 * @param {Array<string>} values The marker code and abscissa of the point or of the start of the line,
 *                               then those of the end of the line, if any
 */
async function expectEditingMarkers(page, values) {
    const ids = ['rd_editing_marker_code', 'rd_editing_abscissa', 'rd_editing_marker_code_end', 'rd_editing_abscissa_end'];
    for (const [index, value] of values.entries()) {
        await expect(page.locator(`#${ids[index]}`)).toHaveValue(value);
    }
}

/**
 * Count the Lizmap actions run by the page, to wait for their results.
 *
 * When the editing form is opened, the references of the geometry are asked with Lizmap actions:
 * their results fill the references form, and must be received before the test changes it.
 * @param {import('@playwright/test').Page} page The page, with the map opened
 * @returns {Promise<function(): Promise<void>>} A function waiting for the results of the actions run
 */
async function trackActions(page) {
    let sent = 0;
    page.on('request', request => {
        if (request.url().includes('action') && request.method() == 'POST') {
            sent++;
        }
    });
    await page.evaluate(() => {
        window.roadNetworkTestsActionResults = 0;
        window.lizMap.events.on({ actionResultReceived: () => { window.roadNetworkTestsActionResults++; } });
    });
    return async () => {
        await expect.poll(() => page.evaluate(() => window.roadNetworkTestsActionResults)).toBeGreaterThanOrEqual(sent);
    };
}

test.describe('Road network tools, with the right to use them', () => {

    test.use({ storageState: authFile('roaduser') });

    test('Mini-dock with the list of roads, without error', async ({ page }) => {
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await openMap(page);

        // Mini-dock created by the module, in English
        const dock = page.locator('#road_network');
        await expect(dock).toBeVisible();
        await expect(dock.locator('h3 .text')).toHaveText(/Road network/);
        await expect(page.locator('label[for="rd_toggle_hover"]')).toHaveText('Enable calculation on hover');

        // List of the roads, read with WFS by the script
        await expect.poll(() => page.locator('#rd_road_code_list option').count()).toBeGreaterThan(100);
        expect(errors).toEqual([]);
    });

    test('Center: zoom on the point of the references', async ({ page }) => {
        await openMap(page);
        // Expected scale calculated before the zoom: the scale of the Lizmap state is updated after the view
        const expected = await closestMapScale(page, ZOOM_SCALE);
        await centerOnReferences(page, { road: 'D100', marker: 1, abscissa: 100 });

        // The map is zoomed at the scale of the map closest to the zoom scale of the project
        await expect.poll(() => mapScale(page)).toBe(expected);
    });

    test('Click on the map: references of the clicked point', async ({ page }) => {
        await openMap(page);
        const expected = await closestMapScale(page, ZOOM_SCALE);
        await centerOnReferences(page, { road: 'D100', marker: 1, abscissa: 100 });
        await expect.poll(() => mapScale(page)).toBe(expected);

        // Empty the form, then click on the center of the map, where the point of the references is
        await page.locator('#rd_road_code').fill('');
        await page.locator('#rd_marker_code').fill('0');
        await page.locator('#rd_abscissa').fill('0');
        const map = page.locator('#newOlMap');
        const box = await map.boundingBox();
        if (!box) {
            throw new Error('No map');
        }
        const response = page.waitForResponse(r => r.url().includes('action') && r.request().method() == 'POST');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await response;

        await expect(page.locator('#rd_road_code')).toHaveValue('D100');
        await expect(page.locator('#rd_marker_code')).toHaveValue('1');
        const abscissa = Number(await page.locator('#rd_abscissa').inputValue());
        expect(Math.abs(abscissa - 100)).toBeLessThanOrEqual(5);
    });

    test('Hover tool deactivated when the mini-dock is closed', async ({ page }) => {
        await openMap(page);
        const toggle = page.locator('#rd_toggle_hover');
        await toggle.check();
        await expect(toggle).toBeChecked();

        // Close button of the mini-dock title
        await page.locator('#road_network .btn-roadnetwork-clear').click();
        await expect(page.locator('#mapmenu li.road_network')).not.toHaveClass(/active/);
        await expect(toggle).not.toBeChecked();
    });

    test('Editing form: offset and side of the data', async ({ page }) => {
        await openMap(page);

        // Tree 1 of the demo data: D100, marker 1 + 150 m, 5 m on the left
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
        await page.evaluate(id => window.lizMap.launchEdition(id, '1'), layerId);
        const form = page.locator('#road_network_editing_form');
        await expect(form).toBeAttached();
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D100');
        await expect(page.locator('#rd_editing_offset')).toHaveValue('5');
        await expect(page.locator('#rd_editing_side')).toHaveValue('left');
        await expectEditingMarkers(page, ['1', '150']);

        // The offset block is opened, since the data has an offset
        await expect(page.locator('details.road_network_offset_details')).toHaveAttribute('open', '');

        // The values of the data are set again by the button Reset
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_offset').fill('2');
        await page.locator('#rd_editing_reset_geometry').click();
        await expect(page.locator('#rd_editing_offset')).toHaveValue('5');
    });

    test('Editing form: offset and side of the geometry, without references in the fields', async ({ page }) => {
        await openMap(page);

        // Tree 4 of the demo data: empty fields, geometry at D101, marker 3 + 50 m, 2.5 m on the right
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
        await page.evaluate(id => window.lizMap.launchEdition(id, '4'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D101');
        await expect(page.locator('#rd_editing_offset')).toHaveValue('2.5');
        await expect(page.locator('#rd_editing_side')).toHaveValue('right');
        await expectEditingMarkers(page, ['3', '50']);

        // The values of the geometry are set again by the button Reset
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_offset').fill('1');
        await page.locator('#rd_editing_marker_code').fill('0');
        await page.locator('#rd_editing_reset_geometry').click();
        await expect(page.locator('#rd_editing_offset')).toHaveValue('2.5');
        await expectEditingMarkers(page, ['3', '50']);
    });

    test('Editing form: references of a line, with or without references in the fields', async ({ page }) => {
        await openMap(page);
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_safety_barriers.id);

        // Safety barrier 1 of the demo data: D100, from marker 1 + 120 m to marker 2 + 180 m, 2 m on the right
        await page.evaluate(id => window.lizMap.launchEdition(id, '1'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D100');
        await expect(page.locator('#rd_editing_offset')).toHaveValue('2');
        await expectEditingMarkers(page, ['1', '120', '2', '180']);

        // Safety barrier 4: empty fields, geometry on D102, from marker 2 + 50 m to marker 3 + 100 m, 2.5 m on the left.
        // The road, the offset and the side are read from the middle of the line
        await openMap(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '4'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D102');
        await expect(page.locator('#rd_editing_offset')).toHaveValue('2.5');
        await expect(page.locator('#rd_editing_side')).toHaveValue('left');
        await expectEditingMarkers(page, ['2', '50', '3', '100']);
    });

    test('Editing form: road of the references copied in the hidden field road_code, and saved', async ({ page }) => {
        await openMap(page);

        // Tree 2 of the demo data: D101, marker 2 + 300 m. Its field road_code has the widget Hidden of QGIS.
        // The test can be run again on the same data: the road is changed to another one
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
        const actionsReceived = await trackActions(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '2'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await actionsReceived();
        const field = page.locator('#jforms_view_edition input[name="road_code"]');
        await expect(field).toHaveAttribute('type', 'hidden');
        const road = (await field.inputValue()) == 'D100' ? 'D101' : 'D100';
        const marker = road == 'D100' ? '1' : '5';

        // Road chosen in the references form: copied in the field of the Lizmap editing form
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_road_code').fill(road);
        await page.locator('#rd_editing_road_code').press('Tab');
        await expect(field).toHaveValue(road);

        // Geometry built on this road, then saved
        await page.locator('#rd_editing_marker_code').fill(marker);
        await page.locator('#rd_editing_abscissa').fill('50');
        const action = page.waitForResponse(r => r.url().includes('action') && r.request().method() == 'POST');
        await page.locator('#rd_editing_build_geometry_from_references').click();
        await action;
        const save = page.waitForResponse(r => r.url().includes('saveFeature'));
        await page.locator('#jforms_view_edition__submit_submit').click();
        await save;

        // The road is saved with the feature
        await openMap(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '2'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await expect(field).toHaveValue(road);
        await expect(page.locator('#rd_editing_road_code')).toHaveValue(road);
        await expectEditingMarkers(page, [marker, '50']);
    });

    test('Editing form: road of the references copied in the read-only or disabled field road_code', async ({ page }) => {
        await openMap(page);

        // Safety barrier 2 of the demo data: D101. Its field road_code is not editable in QGIS.
        // Lizmap does not save a read-only field, and the browser does not send a disabled one: not saved
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_safety_barriers.id);
        const actionsReceived = await trackActions(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '2'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await actionsReceived();
        const field = page.locator('#jforms_view_edition input[name="road_code"]');
        await expect(field).toHaveAttribute('readonly', 'readonly');
        await expect(field).toHaveValue('D101');

        // Road chosen in the references form: copied in the field of the Lizmap editing form
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_road_code').fill('D100');
        await page.locator('#rd_editing_road_code').press('Tab');
        await expect(field).toHaveValue('D100');

        // The button Reset restores the road of the data
        await page.locator('#rd_editing_reset_geometry').click();
        await expect(field).toHaveValue('D101');
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D101');

        // Disabled field: copied too
        await field.evaluate(element => { element.disabled = true; });
        await page.locator('#rd_editing_road_code').fill('D102');
        await page.locator('#rd_editing_road_code').press('Tab');
        await expect(field).toHaveValue('D102');
    });

    // Tree 3 exists, and no identifier creates a new tree. The layer demo_trees has no attribute table,
    // but another layer has one: Lizmap 3.9 then stops the event lizmapeditionfeaturemodified.
    for (const { title, featureId, button } of [
        { title: 'existing object, saved', featureId: '3', button: 'submit' },
        { title: 'existing object, canceled', featureId: '3', button: 'cancel' },
        { title: 'new object, canceled', featureId: null, button: 'cancel' },
    ]) {
        test(`Hover tool available again when the editing form is closed: ${title}`, async ({ page }) => {
            await openMap(page);
            const toggle = page.locator('#rd_toggle_hover');
            await toggle.check();

            // The hover tool is deactivated and not available while the form is opened
            const actionsReceived = await trackActions(page);
            const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
            await page.evaluate(([id, fid]) => window.lizMap.launchEdition(id, fid), [layerId, featureId]);
            await expect(page.locator('#road_network_editing_form')).toBeAttached();
            await actionsReceived();
            await expect(toggle).toBeDisabled();
            await expect(toggle).not.toBeChecked();

            // Close the mini-dock, to check that it is opened again with the hover tool available
            await page.locator('#road_network .btn-roadnetwork-clear').click();
            await expect(page.locator('#mapmenu li.road_network')).not.toHaveClass(/active/);

            page.on('dialog', dialog => dialog.accept());
            await page.locator(`#jforms_view_edition__submit_${button}`).click();
            await expect(page.locator('#road_network_editing_form')).toHaveCount(0);
            await expect(page.locator('#mapmenu li.road_network')).toHaveClass(/active/);
            await expect(toggle).toBeEnabled();
            await toggle.check();
            await expect(toggle).toBeChecked();
        });
    }

    test('Popup of a line: split and merge buttons', async ({ page }) => {
        await openMap(page);

        // Safety barrier 1 of the demo data: D100, from marker 1 + 120 m to marker 2 + 180 m, 2 m on the right
        const expected = await closestMapScale(page, ZOOM_SCALE);
        await centerOnReferences(page, { road: 'D100', marker: 1, abscissa: 150, offset: 2, side: 'right' });
        await expect.poll(() => mapScale(page)).toBe(expected);

        // Click on the line, at the center of the map: popup of the barrier
        const box = await page.locator('#newOlMap').boundingBox();
        if (!box) {
            throw new Error('No map');
        }
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        const barrier = page.locator('div.lizmapPopupSingleFeature[data-layer-id^="demo_safety_barriers"]').first();
        await expect(barrier).toBeVisible();

        // Buttons added by the script: the user can edit the layer, with the rights of the project variables
        await expect(barrier.locator('button.road_network_btn[data-action-name="split_line_by_point"]')).toHaveCount(1);
        await expect(barrier.locator('button.road_network_btn[data-action-name="merge_selected_lines"]')).toHaveCount(1);
    });
});

test.describe('Road network tools, in French', () => {

    // New session, with the French language of the browser: the language is kept in the session of Lizmap
    test.use({ storageState: { cookies: [], origins: [] }, locale: 'fr-FR' });

    test('Mini-dock and texts of the script in the language of the user', async ({ page }) => {
        await authenticate(page, 'roaduser', false);
        await openMap(page);
        await expect(page.locator('#road_network h3 .text')).toHaveText(/Graphe routier/);
        await expect(page.locator('label[for="rd_toggle_hover"]')).toHaveText('Activer le calcul au survol');

        // Texts given to the script by the module
        const title = await page.evaluate(() => window.roadNetworkConfig.dict['dock.title']);
        expect(title).toBe('Graphe routier');
    });
});

test.describe('Road network tools, without the right to use them', () => {

    test.use({ storageState: authFile('viewer') });

    test('No mini-dock and no script', async ({ page }) => {
        await page.goto('index.php/view/map?repository=tests&project=road_network_tests');
        await page.waitForFunction(() => window.lizMap && window.lizMap.mainLizmap && window.lizMap.mainLizmap.map);
        await expect(page.locator('#mapmenu li.road_network')).toHaveCount(0);
        expect(await page.evaluate(() => typeof window.roadNetworkConfig)).toBe('undefined');
        expect(await page.evaluate(() => typeof window.lizRoadNetwork)).toBe('undefined');
    });
});
