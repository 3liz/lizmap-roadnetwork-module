// @ts-check
import { test, expect } from '@playwright/test';
import { authenticate, authFile, centerOnReferences, closestMapScale, mapScale, openMap, waitForService } from './globals.js';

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
 * Count the requests sent to the web service of the module, to wait for their results.
 *
 * When the editing form is opened, the references of the geometry are asked to the web service:
 * their results fill the references form, and must be received before the test changes it.
 * @param {import('@playwright/test').Page} page The page, with the map opened
 * @returns {function(): Promise<void>} A function waiting for the results of the requests
 */
function trackService(page) {
    let sent = 0;
    let finished = 0;
    const isService = request => request.url().includes('/roadnetwork/service/');
    page.on('request', request => { sent += isService(request) ? 1 : 0; });
    page.on('requestfinished', request => { finished += isService(request) ? 1 : 0; });
    return async () => {
        // The results of a request can send other ones: all of them must be finished twice, 200 ms apart
        await expect.poll(async () => {
            const before = sent;
            await page.waitForTimeout(200);
            return sent == before && finished == sent;
        }).toBe(true);
    };
}

/**
 * Send the event of Lizmap for a geometry changed on the map by the user.
 * @param {import('@playwright/test').Page} page The page, with the editing form opened
 * @param {string} layerId The layer ID
 * @param {Array<number>} move The translation of the edited geometry, in map units
 */
async function moveEditedGeometry(page, layerId, move) {
    await page.evaluate(([id, [x, y]]) => {
        const layer = window.lizMap.map.getLayersByName('editLayer')[0];
        const geometry = layer.features[0].geometry.clone();
        geometry.move(x, y);
        window.lizMap.events.triggerEvent('lizmapeditiongeometryupdated', {
            layerId: id, geometry: geometry, srid: layer.projection.projCode.replace('EPSG:', ''),
        });
    }, [layerId, move]);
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
        const response = waitForService(page, 'references');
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

    test('Editing form: start of the road, and geometry changed on the map', async ({ page }) => {
        await openMap(page);
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_safety_barriers.id);
        const serviceReceived = trackService(page);

        // Safety barrier 1 of the demo data: D100, from marker 1 + 120 m to marker 2 + 180 m, 2 m on the right
        await page.evaluate(id => window.lizMap.launchEdition(id, '1'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await serviceReceived();
        const lineLength = () => page.evaluate(
            () => window.lizMap.map.getLayersByName('editLayer')[0].features[0].geometry.getLength()
        );
        const length = await lineLength();

        // Button Road of the start: the line starts at the start of the road
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_go_to_start_route').click();
        await expectEditingMarkers(page, ['0', '0', '2', '180']);
        await expect.poll(lineLength).toBeGreaterThan(length + 500);
        await serviceReceived();

        // Geometry changed on the map, replaced by its first half: the end references are read from it,
        // then the line is built again from the references
        await page.evaluate(id => {
            const layer = window.lizMap.map.getLayersByName('editLayer')[0];
            const vertices = layer.features[0].geometry.getVertices();
            const line = new window.OpenLayers.Geometry.LineString(vertices.slice(0, Math.ceil(vertices.length / 2)));
            window.lizMap.events.triggerEvent('lizmapeditiongeometryupdated', {
                layerId: id, geometry: line, srid: layer.projection.projCode.replace('EPSG:', ''),
            });
        }, layerId);
        const line = waitForService(page, 'line');
        await line;
        await serviceReceived();
        await expect(page.locator('#rd_editing_marker_code')).toHaveValue('0');
        await expect(page.locator('#rd_editing_marker_code_end')).toHaveValue(/^[01]$/);
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D100');
    });

    test('Editing form: button Create, without reading again the references of the created geometry', async ({ page }) => {
        await openMap(page);
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_safety_barriers.id);
        const serviceReceived = trackService(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '1'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await serviceReceived();

        // Start and end written in the direction opposite to the road: they are swapped, then kept as they are
        const methods = [];
        page.on('request', request => {
            const match = request.url().match(/roadnetwork\/service\/(\w+)/);
            if (match) methods.push(match[1]);
        });
        await page.locator('details.road_network_details > summary').click();
        for (const [id, value] of [['marker_code', '2'], ['abscissa', '50'], ['marker_code_end', '1'], ['abscissa_end', '30']]) {
            await page.locator(`#rd_editing_${id}`).fill(value);
        }
        await page.locator('#rd_editing_build_geometry_from_references').click();
        await expect(page.locator('#lizmap-road-message')).toContainText('The geometry has been created');
        await serviceReceived();
        await expectEditingMarkers(page, ['1', '30', '2', '50']);
        await expect(page.locator('#rd_editing_offset')).toHaveValue('2');

        // Lizmap sends an event for the new geometry: it must not start other requests
        expect(methods).toEqual(['line']);
    });

    test('Editing form: point moved on the map, near then far from the road', async ({ page }) => {
        await openMap(page);

        // Tree 1 of the demo data: D100, marker 1 + 150 m, 5 m on the left
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
        const serviceReceived = trackService(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '1'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await serviceReceived();
        const position = () => page.evaluate(() => {
            const point = window.lizMap.map.getLayersByName('editLayer')[0].features[0].geometry.getVertices()[0];
            return [Math.round(point.x), Math.round(point.y)];
        });
        const before = await position();

        // Near the road: the point is built from its new references, with the same offset
        await moveEditedGeometry(page, layerId, [40, 40]);
        await expect.poll(position).not.toEqual(before);
        await serviceReceived();
        await expect(page.locator('#rd_editing_road_code')).toHaveValue('D100');
        await expect(page.locator('#rd_editing_abscissa')).not.toHaveValue('150');
        await expect(page.locator('#rd_editing_offset')).toHaveValue('5');

        // Far from the road: message, and references not changed
        const abscissa = await page.locator('#rd_editing_abscissa').inputValue();
        const near = await position();
        await moveEditedGeometry(page, layerId, [300000, 300000]);
        await expect(page.locator('#lizmap-road-message')).toContainText('geometry');
        await serviceReceived();
        await expect(page.locator('#rd_editing_abscissa')).toHaveValue(abscissa);
        expect(await position()).toEqual(near);
    });

    test('Editing form: references received after a change of the user are ignored', async ({ page }) => {
        await openMap(page);

        // Responses of the web service received one second later
        await page.route('**/roadnetwork/service/references**', async route => {
            await new Promise(resolve => setTimeout(resolve, 1000));
            await route.continue();
        });
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
        const serviceReceived = trackService(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '1'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_marker_code').fill('3');
        await page.locator('#rd_editing_abscissa').fill('10');
        await serviceReceived();
        await expectEditingMarkers(page, ['3', '10']);

        // The references of the data are still available for the button Reset
        await page.locator('#rd_editing_reset_geometry').click();
        await expectEditingMarkers(page, ['1', '150']);
    });

    test('Editing form: road of the references copied in the hidden field road_code, and saved', async ({ page }) => {
        await openMap(page);

        // Tree 2 of the demo data: D101, marker 2 + 300 m. Its field road_code has the widget Hidden of QGIS.
        // The test can be run again on the same data: the road is changed to another one
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
        const serviceReceived = trackService(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '2'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await serviceReceived();
        const field = page.locator('#jforms_view_edition input[name="road_code"]');
        await expect(field).toHaveAttribute('type', 'hidden');
        const road = (await field.inputValue()) == 'D100' ? 'D101' : 'D100';
        const marker = road == 'D100' ? '1' : '5';

        // Road chosen in the references form: copied in the field of the Lizmap editing form
        await page.locator('details.road_network_details > summary').click();
        await page.locator('#rd_editing_road_code').fill(road);
        await page.locator('#rd_editing_road_code').press('Tab');
        await expect(field).toHaveValue(road);

        // Geometry built on this road, then saved.
        // Not at 50 m: D100, marker 1 + 50 m is an intersection, where the abscissa depends on the chosen edge
        await page.locator('#rd_editing_marker_code').fill(marker);
        await page.locator('#rd_editing_abscissa').fill('70');
        const response = waitForService(page, 'point');
        await page.locator('#rd_editing_build_geometry_from_references').click();
        await response;
        const save = page.waitForResponse(r => r.url().includes('saveFeature'));
        await page.locator('#jforms_view_edition__submit_submit').click();
        await save;

        // The road is saved with the feature
        await openMap(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '2'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await expect(field).toHaveValue(road);
        await expect(page.locator('#rd_editing_road_code')).toHaveValue(road);
        await expectEditingMarkers(page, [marker, '70']);
    });

    test('Editing form: road of the references copied in the read-only or disabled field road_code', async ({ page }) => {
        await openMap(page);

        // Safety barrier 2 of the demo data: D101. Its field road_code is not editable in QGIS.
        // Lizmap does not save a read-only field, and the browser does not send a disabled one: not saved
        const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_safety_barriers.id);
        const serviceReceived = trackService(page);
        await page.evaluate(id => window.lizMap.launchEdition(id, '2'), layerId);
        await expect(page.locator('#road_network_editing_form')).toBeAttached();
        await serviceReceived();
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
            const serviceReceived = trackService(page);
            const layerId = await page.evaluate(() => window.lizMap.config.layers.demo_trees.id);
            await page.evaluate(([id, fid]) => window.lizMap.launchEdition(id, fid), [layerId, featureId]);
            await expect(page.locator('#road_network_editing_form')).toBeAttached();
            await serviceReceived();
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

    test('Popup of a line: split it, then merge the two lines', async ({ page }) => {
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await openMap(page);

        // Safety barrier 3 of the demo data: D102, from marker 1 + 80 m to marker 6 + 150 m, 3 m on the right
        const expected = await closestMapScale(page, ZOOM_SCALE);
        await centerOnReferences(page, { road: 'D102', marker: 5, abscissa: 50, offset: 3, side: 'right' });
        await expect.poll(() => mapScale(page)).toBe(expected);
        const box = await page.locator('#newOlMap').boundingBox();
        if (!box) {
            throw new Error('No map');
        }
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const features = page.locator('div.lizmapPopupSingleFeature[data-layer-id^="demo_safety_barriers"]');
        const splitButton = page.locator('button.road_network_btn[data-action-name="split_line_by_point"]');
        const mergeButton = page.locator('button.road_network_btn[data-action-name="merge_selected_lines"]');

        // Split at the red point, where the map is clicked
        const references = waitForService(page, 'references');
        await page.mouse.click(center.x, center.y);
        await references;
        await expect(features).toHaveCount(1);
        page.once('dialog', dialog => dialog.accept());
        const split = waitForService(page, 'split');
        await splitButton.click();
        expect((await (await split).json()).status).toBe('success');
        await expect(page.locator('#lizmap-road-message')).toContainText('The line has been split in two');

        // Both lines are in the popup of the same point
        await page.mouse.click(center.x, center.y);
        await expect(features).toHaveCount(2);
        const original = page.locator('div.lizmapPopupSingleFeature[data-feature-id="3"]').locator(mergeButton);
        const created = page.locator('div.lizmapPopupSingleFeature:not([data-feature-id="3"])').locator(mergeButton);

        // Merge canceled: the buttons can be used again
        await original.click();
        await expect(original).toHaveText('Feature chosen to merge');
        page.once('dialog', dialog => dialog.dismiss());
        await created.click();
        await expect(created).toHaveText('Choose this feature to merge');
        await expect(created).toBeEnabled();

        // Merge: only the feature chosen first is kept
        await original.click();
        page.once('dialog', dialog => dialog.accept());
        const merge = waitForService(page, 'merge');
        await created.click();
        expect((await (await merge).json()).status).toBe('success');
        await expect(page.locator('#lizmap-road-message')).toContainText('The two features have been merged');
        await expect(features).toHaveCount(1);
        await expect(features).toHaveAttribute('data-feature-id', '3');
        expect(errors).toEqual([]);
    });

    test('Error of the web service: message displayed', async ({ page }) => {
        await openMap(page);
        await page.route('**/roadnetwork/service/point**', route => route.fulfill({
            status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Test error' }),
        }));
        await centerOnReferences(page, { road: 'D100', marker: 1, abscissa: 100 });
        await expect(page.locator('#lizmap-road-message')).toContainText('Test error');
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
